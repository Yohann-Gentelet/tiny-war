# Tests et mesures de Tiny War

Les [réserves de validation de la refonte tactique](../docs/design/tactical-change-reserves.md) regroupent les observations de Bryan et les scénarios à reprendre par étape.

## Commandes courantes

Depuis la racine du dépôt avec Node 24, choisir les contrôles selon le comportement touché.

| Besoin | Commande ou référence |
|---|---|
| Suite automatisée complète | `npm test` ou directement `node --test` |
| Économie et règles générales | `node --test test/strategy.test.js` |
| Formations et ordres | `node --test tests/tactical.test.mjs` |
| Postures, fusions et IA | `node --test tests/posture-combat.test.mjs tests/posture-merges.test.mjs tests/posture-ai.test.mjs` |
| Couverture des boucliers et IA | `node --test tests/shield-coverage.test.mjs test/shield-ai.test.js` |
| Références de combat et journal de la console | `node --test tests/combat-reference.test.mjs` |
| Cavalerie | `node --test tests/cavalry.test.mjs tests/mounted-contract.test.mjs` |
| Caractérisation du déplacement | `node tests/movement-characterization.mjs` |
| Visibilité | `node --test test/visibility.test.js` |
| Synchronisation | `node --test test/state-sync.test.js test/guest-playback.test.js test/public-room.test.js` |
| Console | `node --test dev/admin/admin.test.mjs` |
| Équilibrage de l’IA | [Exemples en tête du banc](ai-balance.mjs) |

Pour une extension du déplacement, suivre les [contrôles obligatoires](../docs/design/movement-engine-architecture.md#tests-obligatoires-pour-une-extension). La caractérisation se lance séparément de `npm test` et lit la révision Git `dfb8f36`. Examiner aussi les valeurs de `historicalAssertion`. Le départ à `z=49` peut manquer le seuil historique sans faire échouer le banc. La [matrice de clôture](../docs/design/movement-engine-consolidation-plan.md#matrice-de-clôture) conserve cette réserve en ligne H.

## Refonte tactique · Étape 1 sur `tactical-change`

Le moteur de référence est celui de `jib` à la révision `baf6777`. Les scènes utilisent ses règles existantes. Les résultats décrivent ce que fait le jeu au départ. Lors des étapes suivantes, examiner les écarts observés avant de changer une attente.

### Rejouer les combats

Depuis la racine avec Node 24 et le dossier `dev/admin/` présent, exécuter les commandes suivantes. Le premier rapport sert à comparer deux versions sans bruit de chronométrage. Conserver le premier fichier puis produire un second rapport après chaque modification.

```powershell
node tests/combat-reference.mjs --behavior | Set-Content -Encoding utf8 "$env:TEMP/tiny-war-baf6777.json"
node tests/combat-reference.mjs
node --test tests/combat-reference.test.mjs
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --extended
```

Le [banc de combat](combat-reference.mjs) rejoue dix scènes sur le terrain classique en été, sans milice, avec une graine de 42 réinitialisée à chaque partie et des pas de 50 ms. Chaque groupe est déployé puis translaté vers sa position initiale. Les commandes de combat passent par `executeOrder`. Le clic et le glisser désignent ici les ordres produits par [l’interface](../dist/app.js). Les essais ne simulent pas la souris.

Les deux camps défendent à tour de rôle. Les huit scènes à plusieurs groupes sont aussi jouées dans les deux ordres de création, soit **36 variantes** au total. Le [test automatique](combat-reference.test.mjs) rejoue deux fois chaque variante. Il vérifie la reproductibilité, sans imposer que les anomalies constatées persistent.

À chaque pas, le banc compare l’instantané de l’invité et les places des formations entre le moteur ordinaire et une copie équipée des [sondes de la console](../dev/admin/combat-instrumentation.mjs). Les victimes et variations de PV sont confrontées au [journal de combat](../dev/admin/combat-log.js), y compris le pas d’une mort. Les deux pertes imposées avant le premier pas sont exclues de ce décompte.

**Résultat de départ.** Les 7 640 pas d’une série complète concordent entre les deux moteurs. La suite `node --test` passe avec 455 tests. Le contrôle distinct `node tests/movement-characterization.mjs` retrouve la réserve historique documentée plus haut. Au départ à `z=49`, l’infanterie se trouve à `z=19,44` au moment du dépassement, contre `z=20,58` à `dfb8f36`. Le critère historique exige une valeur supérieure à 20. Le départ à `z=45` le respecte. Le code de déplacement est inchangé pendant cette étape.

### Clic et glisser sur un archer

Dans les [quatre scènes d’attaque](combat-attack.mjs), un fantassin en Libre part quatre tuiles devant une Ligne de deux rangs de neuf. Un décalage latéral de 0,1 tuile évite un contact parfaitement symétrique. L’archer reste immobile et son tir est suspendu pour isoler la mêlée. Les distances de 4 et 6 tuiles partent du premier rang, soit 2,84 et 4,84 derrière le deuxième. Durée observée de 18 s, 20 unités déployées, premier contact à 1,55 s dans les quatre cas.

| Ordre et profondeur | Défenseurs frappés par l’attaquant | Défenseurs qui le frappent | Passage des rangs | Premier coup sur l’archer | Mort de l’attaquant |
| --- | --- | --- | --- | --- | --- |
| Clic · 4 | Aucun | 4 | 3,30 puis 4,70 s | 5,40 s, 20 PV perdus au total | 9,70 s |
| Clic · 6 | Centre du premier rang à 1,60 s | 1 | Aucun | Aucun | 13,85 s |
| Glisser · 4 | Aucun | 2 | Aucun | Aucun | 8,40 s |
| Glisser · 6 | Aucun | 2 | Aucun | Aucun | 8,25 s |

Le passage est mesuré lorsque l’attaquant en progression franchit le segment entre ses deux voisins adverses encore vivants. Dépasser la profondeur initiale du rang ne suffit pas. Au clic à 4, les neuf soldats de chaque rang sont encore vivants au passage. L’espace libre entre les deux défenseurs vaut alors 1,07 puis 1,18 tuile pour un diamètre de 1,04. Le rapport distingue aussi les immobilités, possibles en plein combat.

**Écart à la révision de départ.** À `baf6777`, dans `enemyNearby` de [game.js](../dist/game.js), le clic donnait priorité à la cible désignée lorsqu’elle entrait dans le rayon de recherche. Pour le glisser, `focus.rally` écartait les adversaires hors cible même au contact. Dans ces essais, le fantassin mourait sans rendre un coup après les deux glissers. L’étape 2 corrige cet écart.

### Piques, pertes et boucliers

À l’étape 1, les six scènes de défense séparaient l’orientation, la disparition des places et la désignation de la victime d’une flèche. Le [script de défense actuel](combat-defense.mjs) suit les nouvelles règles de couverture décrites à l’étape 6.

| Situation | Constat reproductible à `baf6777` | Point de contrôle pour la suite |
| --- | --- | --- |
| Piquier de niveau 3 et cavalier à 7 tuiles | Pique installée à 1,25 s. Le cavalier est orienté vers elle et reçoit un ordre d’attaque ordinaire. Face et dos donnent le premier coup après 1,50 s et une perte de 9,2 PV. De dos, le piquier pivote de 180° pendant le pas de frappe. | Distinguer réaction au flanc et interception frontale. Le temps d’étourdissement restant en fin de pas vaut 1,15 ou 1,20 s selon l’ordre de création. |
| Deux pertes aux places 4 et 5 du premier rang, puis du second dans une scène séparée | Après 50 ms et 3 s, les 16 survivants gardent leurs affectations et les deux positions restent vides. La Ligne reste déclarée cohérente dans les deux cas. | Préserver l’identité des survivants. Mesurer séparément la cohésion et l’occupation réelle à moins d’un demi-espacement du centre de chaque place initiale. |
| Un archer à 9 tuiles, trois fantassins et un porteur interposé à 1,4 tuile | Tir unique à 0,05 s, impact à 0,70 s, perte de 2,838 PV. Sans escorte, le fantassin central est touché. Avec escorte, le porteur reçoit le coup. | Voir la [recette de l’étape 6](#couverture-des-boucliers) pour le contrôle actuel de la cible initiale et du décompte unique des dégâts. |

À cette révision, une seconde après l’impact, sans escorte, le centre des trois fantassins a avancé de 1,64 tuile. Avec escorte, il reste en place et le porteur avance de 1,39 tuile. Ces mesures concernent l’ancienne escorte, supprimée à l’étape 6. Le rapport distingue le déplacement de l’état d’engagement, car une unité peut être déplacée par ses voisines.

### Coût du moteur à la révision de départ

Sur Intel Core i5-13600KF avec Node 24.22.3, le [banc de charge](tactical-benchmark.mjs) en Ligne utilise une chauffe et cinq répétitions avec les graines 42 à 46. La colonne `deployed` indique l’effectif initial réel. Les noms historiques des paliers reposaient sur d’anciennes tailles d’escouade. Chaque cellule donne **effectif déployé · temps par pas en ms · octets par état**, les deux mesures au 95e percentile.

| Scène | Palier 100 | Palier 300 | Palier 600 |
| --- | ---: | ---: | ---: |
| Archers en position | 100 · 0,191 · 17 939 | 300 · 0,436 · 51 705 | 600 · 0,798 · 102 354 |
| Marche | 92 · 0,259 · 20 537 | 272 · 0,759 · 58 684 | 540 · 1,593 · 115 531 |
| Combat mixte | 132 · 0,513 · 42 267 | 312 · 1,721 · 78 444 | 624 · 4,300 · 142 783 |

Le combat mixte est mesuré entre 9 et 18 s, pendant que les effectifs diminuent. Le temps couvre `step` seul. Le volume est celui de l’enveloppe JSON avant transport, tous les deux pas. Le rendu, la sérialisation et le réseau sont exclus du chronométrage. Refaire la mesure sur la même machine pour toute comparaison.

Pour les dix petites scènes, le rapport complet ajoute `p95ms` et `p95Bytes` sur cinq répétitions du moteur ordinaire, après le passage de contrôle, en réunissant les variantes de chaque scène. Ces mesures incluent toute la scène, y compris les pas après la mort de l’attaquant.

## Refonte tactique · Étape 2 sur `tactical-change`

Le [contrat de contact](../docs/design/movement-engine-architecture.md#contact-pendant-une-attaque-ordonnée) distingue l’objectif de l’ordre, la victime du coup et le trajet admis. Depuis la racine, rejouer les cas suivants avec Node 24.

```powershell
node --test tests/combat-contact.test.mjs tests/combat-routes.test.mjs tests/combat-reference.test.mjs
node tests/combat-reference.mjs --behavior
node tests/movement-characterization.mjs
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --ordered
```

Dans les **16 variantes de l’attaque de l’archer**, le fantassin arrive au contact à 1,55 s et frappe le centre du premier rang à 1,60 s. Il échange les coups avec ce défenseur jusqu’à leur mort simultanée à 13,85 s. Aucun rang franchi, aucun dégât sur l’archer. Ce résultat est commun aux deux distances, aux deux commandes, aux deux camps et aux deux ordres de création. Les 20 variantes de défense donnent les mêmes résultats qu’à `baf6777` pour les piques, les pertes et les flèches avec ou sans escorte.

Les [tests de contact](combat-contact.test.mjs) ajoutent les contrôles suivants.

- Un adversaire sur le côté laisse passer l’attaquant. Si un autre défenseur barre l’axe, il prend le coup, même quand le voisin latéral est plus proche.
- À largeur libre de 1,26 tuile, le fantassin passe et le cavalier doit ouvrir le passage. Avec une approche décalée, les tests encadrent aussi le diamètre de chacun à −0,03, 0 et +0,01 tuile, avec des pas de 25 à 500 ms. Le cas étroit neutralise les coups pour isoler l’effet de l’élan.
- Un survivant qui couvre physiquement une place vacante reste un obstacle. Face à 18 attaquants, les deux rangs immobiles gardent leur position pendant dix secondes, dégâts neutralisés. Le test distingue le contournement par les extrémités d’un passage entre défenseurs.

Les [tests de trajet](combat-routes.test.mjs) envoient les ordres par le gestionnaire invité de l’hôte. L’escouade seule et le bataillon reprennent le parcours après le combat, sautent un objectif déjà éliminé et acceptent un nouvel ordre, y compris pendant la mêlée.

Sur la même machine qu’à l’étape 1, une comparaison alternée des deux moteurs avec le [banc étendu](tactical-benchmark.mjs) donne les mêmes empreintes finales et les mêmes volumes au 95e percentile pour les neuf scènes automatiques. À 624 unités en combat mixte, le temps par pas au 95e percentile passe de 4,315 à 4,268 ms.

Le scénario `--ordered` isole les attaques explicites. Les 540 fantassins des deux camps, répartis en cinq couloirs, visent tous la dernière escouade adverse de leur couloir. Les dégâts sont neutralisés pour garder la même population. Entre 9 et 18 s, sur cinq répétitions après chauffe, le 95e percentile passe de 3,905 à 4,379 ms par pas et de 117 629 à 117 560 octets par état. Les positions finales diffèrent entre les deux moteurs. L’écart de temps inclut donc le changement des trajectoires et des contacts, en plus du coût de sélection de la cible. Ces mesures excluent le rendu et le transport.

## Refonte tactique · Étape 3 sur `tactical-change`

Le [contrat d’orientation](../docs/design/movement-engine-architecture.md#orientation-en-mêlée) distingue le cap du combattant, le front du rang et la direction de la menace. Les réglages initiaux donnent à la mêlée ordinaire un secteur de ±60° et à l’infanterie un pivot de 240°/s en combat. La pique installée couvre ±45° et pivote à 90°/s. Les montures gardent leur locomotion. Les dégâts par coup restent inchangés.

```powershell
node --test tests/combat-orientation.test.mjs tests/cavalry.test.mjs tests/mounted-contract.test.mjs
node tests/combat-reference.mjs --behavior
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --ordered
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --extended
```

Le [test d’orientation](combat-orientation.test.mjs) reprend la [scène du piquier](combat-defense.mjs) de niveau 3. Le cavalier démarre à sept tuiles, orienté vers lui. Les temps sont mesurés depuis l’ordre donné après l’installation de la pique. Le tableau donne les résultats avec des pas de 50 ms pour une charge.

| Angle initial | Premier coup du cavalier | Première frappe de la pique | Coups du cavalier avant la riposte |
| --- | ---: | ---: | ---: |
| Face, 0° ou 45° | Aucun en 6 s | 1,50 s | 0 |
| Flanc, ±90° | 1,85 s | 2,00 s | 1 |
| Dos, 180° | 1,85 s | 3,00 s | 2 |

Sur les deux camps et dans les deux ordres de création, le surcroît de délai par rapport à la face reste de 0,50 s sur le flanc et de 1,50 s dans le dos aux pas de 25, 50 et 100 ms. L’attaque ordinaire et la charge présentent les mêmes délais. Le premier coup reçu par le piquier coûte respectivement 3,784 et 7,568 PV. Une pique qui touche retire 9,2 PV et immobilise la monture pendant 1,20 s. À l’instant où les deux peuvent frapper, une pique frontale prête supprime le bonus de charge et conserve le coup ordinaire du cavalier.

**Point d’équilibrage.** De face, la pique renouvelle l’immobilisation toutes les 0,90 s dans cette scène à 50 ms. Le cavalier reste hors de portée de son arme pendant les six secondes observées. Ce blocage existait à l’étape 2. Vérifier son intérêt en combat de groupe avant de modifier la durée. À portée, une monture immobilisée peut encore donner des coups ordinaires.

Les contrôles couvrent aussi le retour au cap d’installation, un leurre derrière le piquier, deux attaques opposées sur le Cercle, le premier coup après un pivot monté, les vues des deux camps et l’interpolation du cap invité. Les 16 attaques contre l’archer de l’étape 2, les quatre variantes de pertes et les huit variantes de tirs avec ou sans escorte reproduisent leurs résultats. Le [test de l’aile en marche](tactical.test.mjs) conserve la scène à 1,099 tuile, où le rang emporte le soldat hors de portée pendant le pivot. À 1,06 tuile, le même soldat a le temps de frapper.

Sur la même machine, en alternant les moteurs des étapes 2 et 3 pendant cinq répétitions après chauffe, le 95e percentile passe de 2,576 à 2,721 ms pour 540 fantassins en attaque commandée, et de 4,406 à 4,530 ms pour 624 unités en combat mixte. Les six scènes de marche et de tenue de position gardent les mêmes empreintes finales. Les combats changent de déroulement. Comparer les moteurs dans une même série pour limiter l’effet de la charge de la machine.

## Refonte tactique · Étape 3.1 sur `tactical-change`

Le [guide de réglage](../docs/design/movement-engine-architecture.md#réglage-des-vitesses-et-des-secteurs-de-frappe) indique où modifier la vitesse de pivot et l’angle total de frappe. Le [test des profils](combat-profiles.test.mjs) change temporairement une valeur à la fois, puis restaure le profil. Il vérifie l’héritage par niveau et spécialisation, les deux phases de la pique, la priorité frontale, les pivots montés et l’indépendance du freinage et des virages en mouvement.

```powershell
node --test tests/combat-profiles.test.mjs tests/combat-orientation.test.mjs
node tests/combat-reference.mjs --behavior
node --test
node tests/movement-characterization.mjs
```

La comparaison avec l’étape 3 couvre les 36 variantes du [banc de référence](combat-reference.mjs) et 144 approches du [piquier](combat-defense.mjs). Ces dernières combinent six angles (0°, 45°, 46°, 90°, −90°, 180°), deux commandes, deux camps, deux ordres de création et trois durées de pas (25, 50 et 100 ms). Chaque approche dure 7,25 s au minimum, jusqu’au premier pas complet atteignant cette durée.

Les empreintes des séries d’instantanés invités sont identiques avant et après sur **32 024 pas**. Les mesures de premier coup, les caps avant et après le coup, les pertes de PV et les immobilisations reproduisent les résultats de l’étape 3. Les paramètres montés conservent exactement 3 rad/s.

## Refonte tactique · Étape 4 sur `tactical-change`

Le [contrat des postures](../docs/design/movement-engine-architecture.md#posture-et-position-défendue) donne les points de réglage et les priorités d’ordre.

```powershell
node --test tests/posture-combat.test.mjs tests/posture-merges.test.mjs tests/posture-ai.test.mjs
node --test tests/tactical.test.mjs tests/line-engagement.test.mjs tests/combat-routes.test.mjs test/public-room.test.js test/visibility.test.js
node --test
node tests/movement-characterization.mjs
```

Dans [tactical.test.mjs](tactical.test.mjs), les trois essais `left-wing` utilisent la même Ligne de neuf soldats et le même retrait par petits pas. Mesurer le déplacement maximal de l’ancre, l’appui de l’autre aile, le poste final et le nombre d’escouades. Le témoin sous le feu vérifie qu’un tir isolé ne déplace personne en Tenir. En Assaut, les tirs répétés ne renouvellent pas la distance autorisée.

Dans [line-engagement.test.mjs](line-engagement.test.mjs), une Ligne de 36 fantassins reçoit l’attaque d’une Ligne de 18. Identifier les ailes par leur position initiale au-delà du front adverse. Vérifier la reprise du délai de frappe et la position du soldat par rapport au dernier rang ennemi vivant au moment du coup. Observer les deux camps, le clic et le glisser, puis les rangs simples de 24 contre 12 aux pas de 25, 50 et 100 ms. Le cas décentré vérifie qu’un soldat peut encore rejoindre le combat quand l’ancre a épuisé sa course. Les deux retraits distinguent le décrochage complet d’un adversaire isolé resté sur place.

Dans [posture-combat.test.mjs](posture-combat.test.mjs), comparer aussi les coups des deux ailes contre un Bloc, la reprise des places, le retour d’un soldat isolé, le freinage monté et la perte de vue. Rejouer l’attaque finale depuis une garde de tour au clic et au glisser, seul et en bataillon. Les étapes intermédiaires sont couvertes dans [combat-routes.test.mjs](combat-routes.test.mjs). Le témoin de retrait compare chaque pas avec et sans observation du combat.

En duel local, ouvrir une salle sur ordinateur et rejoindre le lien dans une vue tactile. Poser des chevaliers et sélectionner Assaut côté invité. Côté hôte, attribuer deux postures distinctes à deux escouades compatibles, sélectionner les deux et vérifier le choix proposé à la fusion. Après les deux votes, resélectionner les chevaliers invités, vérifier Assaut puis choisir Engager et donner un ralliement. Vérifier la distinction entre la posture et l’ordre actif, la flèche et l’anneau, puis l’accès aux commandes en portrait et paysage. [Contrôles du protocole et de la visibilité](../test/public-room.test.js)

## Refonte tactique · Étape 5 sur `tactical-change`

### Relèves de l’infanterie

Dans la [console de développement](../dev/admin/README.md), activer **Plateau → Hitbox → Relèves** et ralentir à **×0,25**. Attaquer un Mur de boucliers sur trois rangs en **Tenir**. Le cercle rose indique la place à combler et le trait vert désigne le remplaçant. À l’arrivée du deuxième rang au front, le cercle doit passer au deuxième rang. Il disparaît lorsque le troisième a rejoint le deuxième. Rejouer sur un seul rang pour vérifier que les ailes restent en place. Voir le [contrat des relèves](../docs/design/movement-engine-architecture.md#relève-locale-de-linfanterie).

```powershell
node --test tests/tactical.test.mjs tests/circle.test.mjs tests/posture-combat.test.mjs tests/line-engagement.test.mjs dev/admin/admin.test.mjs
node tests/relief-benchmark.mjs
node tests/relief-benchmark.mjs --circle
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --relief
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --cascade
node tests/combat-reference.mjs --behavior
node --test
node tests/movement-characterization.mjs
```

Pour comparer deux moteurs, garder une copie du dossier `dist` antérieur à l’étape 5 avec ses imports. Pour [relief-benchmark.mjs](relief-benchmark.mjs), ajouter `--baseline` suivi du chemin de son `game.js`. Pour [tactical-benchmark.mjs](tactical-benchmark.mjs), remplacer le premier `../dist/game.js` par l’URL `file:///` du fichier conservé, puis ajouter `--compare ../dist/game.js`.

**Une perte centrale en Ligne.** Le scénario place 18 fantassins au poste, avec la graine 42 et un pas de 50 ms pendant cinq secondes. Le premier essai mesure l’arrivée sans adversaire. Le second envoie un fantassin vers un archer derrière le front et neutralise les frappes pour isoler le passage. Le franchissement est mesuré quand le centre de l’attaquant dépasse le front d’origine.

| Disposition | Arrivées sans adversaire depuis la perte | Franchissement sous pression avant les relèves | Franchissement avec les relèves |
| --- | --- | --- | --- |
| 18 × 1 | Aucune réserve | 0,75 s | 0,75 s |
| 9 × 2 | 0,60 s | 0,75 s | Aucun en 5 s |
| 6 × 3 | Front à 0,60 s, milieu à 1,20 s | 0,75 s | Aucun en 5 s |

Sans adversaire, la réserve directe commence à avancer au premier pas. Dès 0,10 s, un autre fantassin ne tient plus au centre du trou. Le remplaçant atteint la place à 0,60 s. Avec deux pertes dans la même file en 9 × 2, ces instants passent à 0,50 s et 1,00 s pour la diagonale. Ni l’ancre ni les autres gardes du front ne dérivent. Sous pression, le contact peut empêcher le franchissement **et** suspendre la relève avant l’arrivée. Le cas `fatal` en 6 × 3 reproduit cette situation après un coup mortel réel. Vérifier séparément la position des corps, le franchissement et l’arrivée à la tolérance de rang. Le seul indicateur `inRank` ne distingue pas ces situations.

**Cascade.** Dans le relevé `arrivals`, contrôler l’identifiant et l’erreur de position à chaque arrivée. Sur trois rangs, le dernier soldat doit rester à sa place si le premier remplaçant est arrêté avant le front. Les tests de la Ligne, du Mur, du Bloc à cinq rangs et du Cercle à trois anneaux vérifient le déplacement physique et les places des voisins. Vérifier également deux pertes dans la même file, une perte au milieu, le passage bloqué et le changement de posture pendant la deuxième relève. Le test de la console rejoue le déploiement, la marche, le pivot et le ralliement suivant pour les deux camps.

**Contrôles de référence.** Les mesures avec et sans observation doivent retrouver les mêmes mouvements. Sur les 36 variantes de combat comparées avant et après l’étape, seules les deux variantes `line-front-losses` changent. Les places vacantes passent de l’avant à l’arrière dans les files 4 et 5. La correction de la cascade conserve les 36 résultats de la première version de l’étape 5. Pour le déplacement depuis z = 49, le critère historique de `dfb8f36` reste hors seuil comme avant l’étape. Vérifier également le départ à z = 45.

**Coût observé sous Node 24.22.3.** Les deux scénarios déploient 540 soldats en 30 Lignes et provoquent quatre vagues de 30 pertes simultanées. Après échauffement, cinq répétitions alternées donnent 600 pas mesurés par moteur, dont 20 avec pertes. Ces mesures locales portent sur la simulation seule et varient avec la charge de la machine.

| Comparaison | Médiane par pas | 95ᵉ percentile | 95ᵉ percentile des pas avec pertes |
| --- | --- | --- | --- |
| `--relief` en 9 × 2, avant l’étape 5 puis avec relèves | 0,416 → 0,479 ms | 0,661 → 0,796 ms | 0,697 → 0,962 ms |
| `--cascade` en 6 × 3, première version de l’étape 5 puis correction | 0,497 → 0,530 ms | 0,906 → 0,819 ms | 1,192 → 1,240 ms |

Le scénario `--cascade` vérifie la présence physique sur les 180 places initiales du deuxième rang. Après la dernière vague, les cinq répétitions donnent chacune 120 places vacantes avant la correction et aucune après.

### Cercle sous le feu d’un seul côté

Dans [circle.test.mjs](circle.test.mjs), un Cercle de 44 soldats en **Tenir**, de diamètre 7, répartit ses effectifs sur trois anneaux de 21, 14 et 9 places. Des impacts mortels espacés au même endroit vérifient que les 23 réservistes atteignent successivement la périphérie. La première relève prend 0,75 s et les deux dernières 4,85 s. La 24ᵉ perte laisse la place vide. Les autres essais couvrent les volées rapprochées, les cinq brèches adjacentes, le rappel en cours de trajet, les passages serrés et la présence d’un archer allié au centre dans les deux camps.

Le mode `--circle` de [relief-benchmark.mjs](relief-benchmark.mjs) oppose ce Cercle à 20 archers à 12 unités de son centre, avec la graine 42. Les archers choisissent leurs cibles pendant 30 secondes. Les tirs déjà partis terminent leur course. Dix secondes d’impacts légers contrôlés laissent ensuite les réserves terminer leur trajet sans reconstruction hors combat. Utiliser `--baseline` avec le `game.js` conservé avant l’extension des relèves à tout l’anneau.

| Instant | Places extérieures occupées avant / après | Survivants avant / après |
| --- | --- | --- |
| 20 s | 17 / 19 | 33 / 33 |
| 30 s | 16 / 20 | 28 / 28 |
| 40 s | 15 / 21 | 27 / 26 |

Le relevé compte les occupants réellement arrivés à leur place. La tenue du périmètre et les pertes se mesurent séparément. Sur cinq répétitions alternées des 30 premières secondes sous Node 24.22.3, la médiane locale par pas passe de 0,087 à 0,092 ms et le 95ᵉ percentile de 0,146 à 0,148 ms.

## Refonte tactique · Étape 6 sur `tactical-change`

### Couverture des boucliers

Lancer la [console de développement](../dev/admin/README.md) et rejouer les essais en Tenir. Un porteur en Libre puis en Mur, interposé face aux archers adverses, doit intercepter les tirs adressés aux alliés derrière lui. Comparer avec un décalage sur le côté, une orientation de flanc et deux porteurs sur le même axe. Dans le journal, contrôler la cible visée, le destinataire effectif et une seule perte de PV pour chaque flèche réussie. Refaire le test avec un Cercle abritant des archers au centre et suivre le trajet physique des remplaçants après une perte. Un porteur affecté à la relève protège selon sa position et son cap à l’impact. Rejouer aussi les marches liées et le retour au poste après un ordre ordinaire.

```powershell
node --test tests/shield-coverage.test.mjs test/shield-ai.test.js tests/combat-reference.test.mjs test/public-room.test.js dev/admin/admin.test.mjs
node tests/shield-benchmark.mjs
```

Les [tests de couverture](shield-coverage.test.mjs) exercent le tir réel, l’orientation, les brèches, les protections superposées, les tirs manqués, les changements de pose pendant le vol et les escouades liées ou indépendantes. Les [scènes de référence](combat-defense.mjs) contrôlent le décompte du journal et le maintien au poste. Les [tests de l’IA](../test/shield-ai.test.js) vérifient l’interposition par des ordres ordinaires, la visibilité de la menace et l’indépendance des postes. Voir aussi le [contrat des boucliers](../docs/design/movement-engine-architecture.md#couverture-des-boucliers).

Avec des tirs isolés par pas de 50 ms, après la perte d’un porteur au front, un réserviste porteur à distance égale d’un fantassin ordinaire arrive à la place du Mur à +0,95 s et intercepte son premier tir mesuré à +0,70 s. Dans le Cercle de 36 fantassins, ces instants valent +1,10 s et +0,80 s. Si le porteur est immobilisé dans le scénario du Mur, le fantassin ordinaire rejoint la place à +0,70 s et les flèches continuent de la traverser. Ces résultats se répètent dans les deux camps et avec ou sans liaison des escouades. Les instants d’interception correspondent aux impacts échantillonnés pendant les essais.

**Coût de l’interception.** Le [banc local](shield-benchmark.mjs) compare à la révision `77a0173` avec une graine de 42, 20 répétitions de chauffe et 80 mesurées en alternance sous Node 24.22.3. Les 64 flèches ont déjà été tirées vers les défenseurs et arrivent dans le même pas de 50 ms. Les tirs sont isolés de la mêlée et les porteurs restent à leur poste. Les variantes ajoutent des réserves éloignées de l’impact.

| Porteurs | Pas p50 avant → après | Pas p95 avant → après | Candidats après, moyenne / maximum par tir |
| ---: | ---: | ---: | ---: |
| 192 | 0,267 → 0,273 ms | 0,478 → 0,545 ms | 28,64 / 30 |
| 384 | 0,348 → 0,363 ms | 0,576 → 0,626 ms | 28,64 / 30 |

Dans cette mesure, les 64 tirs atteignent chacun la cible arrière avant le changement et chacun le premier bouclier après. Chaque tir produit une seule perte, et les sondes laissent l’état moteur identique. Le nombre de candidats dans `shieldTarget` était nul auparavant pour ces porteurs indépendants. Il reste identique après ajout de 192 réservistes éloignés. Les temps portent sur le pas moteur entier, sans rendu ni réseau. Ils peuvent varier d’une exécution à l’autre.

**Duel.** Dans le navigateur, le déploiement direct en Mur et sa roue ont été exercés en solo. L’invité d’un duel HTTP de développement a déployé en Libre puis demandé le Mur. L’invité annonçant la version de règles 64 simulée et l’hôte en version 65 ont refusé mutuellement leur connexion dans le client de production. Pour la validation, rejouer depuis l’hôte et l’invité et comparer les poses et les impacts. L’ancienne commande d’escorte a été retirée des menus et des ordres.

## Refonte tactique · Étape 7A sur `tactical-change`

### Formations sans recul individuel

Version validée par Bryan, conservée dans `dc9ae50`. Les [ouvertures en Assaut](../docs/design/movement-engine-architecture.md#ouvertures-locales-en-assaut) reposent sur les corps, le terrain et les déplacements admis. Le cavalier conserve sa conduite montée. Aucun réglage de dégâts ou de projectile ne change. Les [essais en console](../dev/admin/README.md#essais-de-formations) permettent d’observer le résultat pas à pas. Les réserves [4A, 4B et 5A](../docs/design/tactical-change-reserves.md) restent ouvertes.

Depuis la racine du dépôt avec Node 24, sur la carte classique sans vagues, graine de combat 42 et pas de 50 ms pour les comparaisons. Les trois bancs de formations rejouent les deux versions du moteur, ordinaire et instrumentée par le journal de combat. Ils comparent à chaque pas les instantanés invités et les places des escouades. Le premier essai d’une série change la seule formation, à effectif, niveau, spécialisation, posture, objectif et distance initiale au front comparables. Une variante change ensuite une condition annoncée.

```powershell
node --test tests/assault-opening.test.mjs tests/breach-contact.test.mjs dev/admin/admin.test.mjs
node tests/formation-infantry.mjs
node tests/formation-protection.mjs
node tests/formation-cavalry.mjs
node tests/breach-benchmark.mjs dist/game.js
node tests/breach-benchmark.mjs dist/game.js --sweep
node --test
node tests/movement-characterization.mjs
```

**Référence de comparaison.** L’option `--json` des trois bancs et du banc de percée donne les relevés déterministes, sans durée CPU. Ce dernier émet un objet par ligne. La copie de travail de l’étape 6 comprenait des modifications locales absentes de `77a0173`. Son moteur et ses dépendances JavaScript sont conservés localement dans `.openai/step7/before/dist/`. Pour refaire les mesures comparées, passer les deux chemins dans cet ordre. Le répertoire `.openai/` est ignoré par Git. Les scènes et les tableaux ci-dessous restent dans le dépôt.

```powershell
node tests/breach-benchmark.mjs .openai/step7/before/dist/game.js dist/game.js
node tests/breach-benchmark.mjs .openai/step7/before/dist/game.js dist/game.js --sweep
```

L’archive locale `.openai/step7/reference-7a.zip` contient la version sans recul, la console, les tests, les guides, la copie du moteur précédent et les relevés. Pour rejouer cette version, décompresser dans un dossier de travail distinct et lancer les quatre bancs depuis sa racine. Comparer les sorties `--json` aux fichiers `infantry.json`, `protection.json`, `cavalry.json` et `breach.jsonl` de `.openai/step7/`. Pour la caractérisation historique, utiliser le dépôt avec son historique Git. L’archive seule ne contient pas `dfb8f36`.

#### Percée et course à la place

Dans [la scène de percée](breach-scenes.mjs), une Ligne de deux rouges en Assaut attaque à 1,10 tuile le garde central à 1 PV d’une Ligne bleue 9 × 2 en Tenir. Le garde tombe à 0,05 s. À 0,60 s le premier rouge est à (0,229, −0,622) avant 7A et (0, −0,055) avec 7A. Il atteint la tolérance de la place à cet instant. Sur les cinq secondes mesurées, le deuxième rang bloque toujours le franchissement. Un seul bleu meurt et les rouges conservent 36 et 36 PV contre 56 et 36 auparavant. La prise de la place expose donc davantage la pointe.

Avec un seul garde à 60 PV, le second rouge atteint (1,104, −0,152) à 0,60 s contre (0,864, −0,713) auparavant. Le garde a 16 PV après cinq secondes dans les deux cas. [Les essais de contact](assault-opening.test.mjs) isolent aussi le contournement sans coups, l’obstacle rouvert, les pertes contiguës, la profondeur des rangs et le remplacement de l’ordre.

Dans les [courses isolées](breach-contact.test.mjs), les coups sont différés, la cible est un archer à cinq tuiles derrière le premier rang. Les deux camps et les deux ordres de création sont exercés. Coordonnées longitudinales dans le sens d’attaque, premier rang à zéro.

| Départ du fantassin | Attaquant à 3 s | Réserve à 3 s | Issue |
|---:|---:|---:|---|
| 3,00 | −1,10 | +0,020 | La relève atteint la place à 0,65 s. |
| 1,40 | −0,165 | +0,875 | Contact en chemin. Aucun des deux ne termine son entrée. |
| 1,05 | +0,090 | +1,160 | L’assaillant passe le plan à 0,60 s. Après son élimination provoquée, la réserve termine sa relève. |

Un cavalier à cinq tuiles termine à −1,283 face au rang intact, −0,523 après une perte et +3,760 après trois pertes. Les centres des deux gardes bordant un trou simple sont distants de 2,32 tuiles. Il faut 2,52 tuiles pour passer à cheval. Une file de quatre suivants laisse identiques la trajectoire et les PV du premier cavalier arrêté par les piques. La charge ne se réarme pas.

#### Ligne et Bloc

[Seize fantassins par camp](formation-infantry.mjs), niveau 1 sans spécialisation, front bleu aligné à Z = 0, attaquants en Ligne à cinq tuiles. Durée de 45 s. Un frappeur a porté au moins un coup dans les cinq secondes suivant le premier impact. Les relèves sont des arrivées physiques au front puis aux rangs intérieurs. Une même réserve peut arriver plusieurs fois. Les intrus sont des adversaires distincts traversant une file vacante du front initial, hors contournements. Ce repère fixe s’applique à Tenir.

| Situation | Défense | Frappeurs | Coups bleus | Relèves front / intérieur | Files traversées / intrus | Vivants bleus / rouges |
|---|---|---:|---:|---:|---:|---:|
| Plaine | Ligne | 10 | 164 | 4 / 0 | 4 / 4 | 0 / 10 |
| Plaine | Bloc | 6 | 178 | 0 / 0 | 2 / 2 | 0 / 9 |
| Passage de 2,32 | Ligne | 2 | 80 | 2 / 0 | 0 / 0 | 11 / 11 |
| Passage de 2,32 | Bloc | 2 | 95 | 3 / 5 | 0 / 0 | 12 / 10 |
| Même passage | Bloc sans réduction | 2 | 80 | 3 / 6 | 0 / 0 | 11 / 11 |
| Passage de 4,64 | Ligne | 4 | 159 | 4 / 0 | 2 / 3 | 6 / 6 |
| Passage de 4,64 | Bloc | 4 | 167 | 1 / 10 | 2 / 2 | 7 / 6 |
| Aile décalée, Engager | Ligne | 11 | 241 | — | — | 7 / 0 |
| Aile décalée, Engager | Bloc | 11 | 210 | — | — | 0 / 5 |

Dans le passage étroit, six réservistes du Bloc réalisent huit relèves, deux réservistes de la Ligne en réalisent deux. Le contrôle en mémoire neutralise uniquement le facteur de mêlée de 10 % du Bloc. Les 95 coups reçus sous protection représentent 38 points épargnés avant plafonnement des pertes. Sans cette protection, la profondeur du Bloc reste utile aux relèves et son avantage en coups portés disparaît dans cet essai. Après une perte centrale imposée à 0,75 s, le Bloc porte 95 coups, le Bloc témoin 81 et la Ligne 65.

En plaine, 12 adversaires passent par l’extérieur du Bloc contre 8 autour de la Ligne. Décaler l’offensive de 3,48 tuiles donne une première brèche à 13,65 s contre le Bloc et 23 s contre la Ligne en Tenir. En Engager sur cette aile, six bleus de la Ligne débordent et frappent derrière leur cible contre un du Bloc. Les égalités de distance en mêlée rendent les résultats tardifs sensibles à l’arrondi des positions initiales. Le banc aligne les places sur celles du déploiement direct.

#### Boucliers et archers

[Dix-huit porteurs de niveau 3](formation-protection.mjs) protègent un soldat contre six archers de niveau 1. Les ratios comptent les interceptions parmi les tirs réussis sur 10,5 s. De face, le Mur et le Cercle arrêtent chacun 34/34. Sous deux axes, les deux arrêtent 16/16 de face. Le Mur arrête 0/18 sur le côté et le Cercle 18/18.

Après l’ordre de pivot à 2,10 s, le Mur couvre les trois trajectoires latérales après 1,35 s, intercepte la première flèche latérale après 2,10 s et finit sa manœuvre après 3,20 s. Deux tirs passent pendant le pivot. Le soldat protégé se décale de 1,07 tuile pendant cette rotation. Bilan du Mur sur toute la scène, 4/16 de face et 17/18 de côté. Le Cercle couvre déjà le flanc, intercepte après 0,85 s et finit sa rotation après 0,40 s.

Après une perte centrale à 2,60 s sous feu frontal prolongé, le Mur arrête 53/53 et le Cercle à anneau unique 37/53, contre 52/53 pour ce Cercle sans perte imposée. Avec une file du Mur alignée sur la cible et une perte à 4 s, la réserve directe intercepte deux tirs avant son arrivée à +0,85 s. En supprimant aussi cette réserve, la relève oblique prend 1,40 s et deux tirs passent.

Douze archers contournent une barricade et se rallient en (0, −9). L’arrivée est mesurée sur la même ligne Z = −5 pour tous. Le dernier mouvement est le dernier déplacement supérieur à 10⁻⁸ tuile avant l’apparition d’une cible en (0, −22) à 16 s. La portée est échantillonnée en 25 points sur cette transversale. L’angle est l’écart entre les directions extrêmes de la première salve.

| Archers | Passage gauche / droite | Arrivées | Dernier mouvement | Points à portée d’au moins un / des douze | Tireurs | Angle |
|---|---:|---:|---:|---:|---:|---:|
| Ligne | 3 / 9 | 9,85–12,25 s | 14,35 s | 25 / 13 | 12 | 30,23° |
| Libre | 6 / 6 | 7,75–11,50 s | 12,90 s | 16 / 0 | 8 | 19,64° |
| Ordre dispersé | 6 / 6 | 7,30–9,65 s | 10,70 s | 25 / 5 | 12 | 36,25° |

Libre répartit ses archers sur les deux chemins, avec 3,75 s entre la première et la dernière arrivée. L’ordre dispersé s’immobilise ici le premier mais laisse un intervalle transversal maximal de 4,50 tuiles, contre 1,12 en Ligne. Sans barricade, la Ligne ouvre un angle de 30,23° contre 24,90° en ordre dispersé et 17,39° en Libre. L’avantage angulaire dépend donc du parcours.

#### Cavalerie

[Neuf montures de niveau 1](formation-cavalry.mjs) en Tenir, sans spécialisation, tête à neuf tuiles, durée de neuf secondes après l’ordre. Le banc relève l’élan moteur retenu avant chaque coup, les droits d’impact, les coups réellement bonifiés et les piques reçues. Deux contournements de la Ligne sont exclus des franchissements centraux. Dans le passage fixe de 3,60 tuiles, la monture entière doit être sortie.

| Formation | Brèche de trois pertes | Frappeurs initiaux sur 1,5 s | Impacts bonifiés | Premier bonus, temps et vitesse | Sorties du passage | Bonus piques face / flanc |
|---|---:|---:|---:|---|---:|---:|
| Ligne | 5 / 9 | 4 | 2 | 3,80 s à 2,95 tuiles/s | 3 / 9 | 0 / 1 |
| Colonne | 9 / 9 | 3 | 2 | 3,80 s à 3,39 tuiles/s | 9 / 9 | 0 / 1 |
| Coin | 7 / 9 | 3 | 1 | 3,70 s à 3,80 tuiles/s | 7 / 9 | 1 / 1 |

La Colonne évacue le passage en 4,95 s. Aucun cavalier ne franchit la ligne de piques de face. La pointe du Coin est arrêtée à 2 s avec 6,38 tuiles d’élan. Son unique bonus frontal vient d’un suivant à 7,45 s. Sur le flanc, la pointe frappe à 2,35 s avant l’interruption à 2,80 s. Sans charge, les trois attaques de cavalerie produisent zéro bonus. Les archers montés infligent 15, 18 et 15 impacts de tir, sans charge.

#### Coût et contrôles

[Mesure locale](breach-benchmark.mjs) sous Node 24.22.3. Deux parties de chauffe et sept mesurées, versions alternées, cinq secondes simulées par partie. Médiane des moyennes par pas de `step` sans sonde, hors rendu et réseau. Les temps des fonctions internes sont pris séparément avec sondes.

| Scène | Pas simulé | Avant | 7A |
|---|---:|---:|---:|
| Deux contre dix-huit | 50 ms | 0,04047 ms | 0,04057 ms |
| Mêlée de 216 unités | 50 ms | 0,48022 ms | 0,53394 ms |
| Deux contre dix-huit | 200 ms | 0,08310 ms | 0,08651 ms |
| Mêlée de 216 unités | 200 ms | 0,54234 ms | 0,58790 ms |

Dans la mêlée dense à 50 ms, le surcoût mesuré atteint 11,2 %. La recherche d’ouvertures prend 0,0446 ms par pas et la séparation passe de 0,0476 à 0,0460 ms. Les 7 358 appels reçoivent au total 634 251 entrées des cellules voisines. Dans le petit combat, l’ajout de vingt soldats éloignés laisse les 3 572 entrées inchangées. Le pas de 200 ms exerce le balayage, qui passe de 0,0231 à 0,0249 ms dans la mêlée dense. À ce pas long, la relève peut bloquer l’accès que l’attaquant gagne à 50 ms. Les temps CPU varient selon la machine et la charge.

La suite complète passe de 695 à 739 tests réussis. La caractérisation face à `dfb8f36` respecte le seuil depuis Z = 45 (dépassement à 6,10 s, infanterie à Z = 23,108). Depuis Z = 49, le dépassement reste hors du seuil historique à 8,05 s et Z = 19,437. Cet écart antérieur est conservé. Un [test invité](breach-contact.test.mjs) compare commande locale, rejeu, instantané filtré, delta et lecture des poses. Dans deux onglets du duel HTTP local, après un ordre invité en Assaut avec 22 fantassins par camp, les deux vues affichaient 14 défenseurs bleus à 1 min 51 s. La signalisation HTTPS publique n’est pas exercée par cet essai.

## Refonte tactique · Étape 7B sur `test7b`

La version intégrée applique ensemble la pression et la percée en solo et en duel. Lancer `node --test tests/live-combat.test.mjs tests/charge-breakthrough.test.mjs tests/charge-compatibility.test.mjs`. Le [test du jeu courant](live-combat.test.mjs) importe directement le moteur et les ordres. Il déploie les escouades, les rapproche sur terrain libre après stabilisation puis vérifie la poussée et la traversée à partir des ordres invités et des états transmis. La répétition du même ordre de charge conserve son résultat.

Pour contrôler l’interface en duel HTTP local, déployer les chevaliers chez l’hôte et la cavalerie chez l’invité. Après les deux votes de préparation, attendre qu’une cible soit visible. Depuis l’onglet invité, faire un clic droit sur un cavalier, choisir **Charge an enemy squad** et cliquer sur un chevalier. Comparer la course et le choc dans les deux vues. Distinguer l’acceptation de l’ordre du franchissement. Une défense sur deux rangs peut arrêter les cavaliers.

Dans la console, les [contrôles de pression](pressure-physics.test.mjs) vérifient aussi le passage de 7B.1 à l’observation sur une même partie puis le rétablissement du jeu courant à la sortie du mode d’observation.

Les relevés ci-dessous décrivent les contrôles successifs. Le [banc](pressure-comparison.mjs) sélectionne explicitement les témoins historiques. Le mode `--collective` conserve la charge historique pour isoler les effets de l’infanterie. Les scènes H en 7B.2 utilisent les deux mécanismes du jeu courant.

### Pression collective en observation

Le premier point de contrôle de 7B.2 couvre les situations, les chaînes d’appuis et le bilan des efforts. Le [contrat du moteur](../docs/design/movement-engine-architecture.md#pression-collective-en-observation) décrit le calcul. Pour examiner les liens sur le terrain, suivre le [parcours de la console](../dev/admin/README.md#appuis-et-pression). Dans la section historique **Expérience de recul individuel** ci-dessous, « 7B » désigne 7B.1.

Depuis la racine, sous Node 24, choisir les contrôles utiles.

```sh
node --test tests/pressure-physics.test.mjs tests/pressure-comparison.test.mjs dev/admin/pressure-view.test.mjs dev/admin/admin.test.mjs
node tests/pressure-comparison.mjs
node tests/pressure-comparison.mjs --reference A3
node tests/pressure-comparison.mjs --initial --variants A3 A5 C2 D6
node tests/pressure-comparison.mjs --initial --raw C6
```

Le [banc](pressure-comparison.mjs) écrit un objet JSON par répétition mesurée. Sans argument, il rejoue les [24 scènes](../dev/admin/pressure-scenes.js) pendant 20 s à pas de 50 ms, avec frappes actives puis différées de 100 s. La graine des combats vaut 42. Les entrées A à D sont communes à la console et au banc. Les 12 témoins historiques conservent leur [banc séparé](retreat-comparison.mjs). Le délai des frappes conserve la poursuite et le contact. Le mode passif les modifierait.

- Les trois versions donnent 144 lignes. Chaque répétition compare à chaque pas les instantanés complet et invité, ainsi que les places des escouades, avec et sans collecte. 7B.2 est également comparé à 7A sur ces mêmes états. 7B.1 possède son propre témoin puisque son recul peut modifier les trajectoires. Toute divergence inattendue interrompt la commande.
- `--reference` charge uniquement 7A. `--initial` limite la mesure aux cinq premiers pas après la préparation. `--variants` ajoute l’échange des camps, l’ordre de création inversé, six décalages latéraux du front attaquant (±0,05, ±0,10 et ±0,25 tuile) et les pas de 25 et 100 ms. Ces variantes sont indépendantes. `--raw` joint les trajectoires et les événements de la version examinée. Restreindre la sortie aux scènes voulues.
- `first` résume le premier contact corporel admissible, en moyenne sur les paires dans le sens attaquant vers défenseur. `ranks` compte les quatre premiers rangs de l’attaquant puis les soldats hors chaîne. `peakNet` mesure le maximum du bilan moyen. Dans `observations`, consulter `active` pour identifier les attaques effectives et les liens de chaque file. Le temps `t` part de la fin de la préparation. Les horodatages bruts conservent les 7,25 s de mise en place.
- `frontPass` date le passage à une tuile derrière le front initial. `around` signale un passage après avoir débordé la largeur initiale, `inside` une entrée par l’intérieur et `beyond` le dépassement de toute la profondeur initiale par l’intérieur. `flankEntry` suit séparément le groupe lancé sur le côté. Distinguer une ouverture, une perte et un passage derrière un défenseur vivant en consultant aussi `opening`, `firstLoss`, `centerLoss`, `pastLiving` et `reserveHit`. Aucun de ces événements ne prouve à lui seul un déplacement sous pression.

#### Résultats au premier contrôle

Les 48 paires 7A et 7B.2 donnent les mêmes états contrôlés sur 400 pas. Les cinq premiers relevés des 24 scènes sont aussi comparés entre le moteur servi en développement et celui du banc dans [admin.test.mjs](../dev/admin/admin.test.mjs). Les deux utilisent la même plaine d’entraînement. Les valeurs suivantes sont des indices expérimentaux par contact au premier pas, avec les frappes différées.

| Scène | Rangs attaquants contre défenseurs | Pression | Résistance | Bilan |
|---|---|---:|---:|---:|
| A1 | 1 contre 1 | 1,00 | 1,00 | 0,00 |
| A2 | 2 contre 1 | 1,60 | 1,00 | +0,60 |
| A3 | 3 contre 1 | 1,95 | 1,00 | +0,95 |
| A4 | 4 contre 1 | 2,10 | 1,00 | +1,10 |
| A5 | 3 contre 3 | 1,95 | 1,95 | 0,00 |
| A6 | 6 contre 3 | 2,10 | 1,95 | +0,15 |

Les témoins en Ligne de trois de front sur plusieurs rangs utilisent une escouade par rang. Le redimensionnement public ne permet pas cette largeur pour une seule Ligne de cette profondeur. La comparaison isole les positions et les caps au premier contact. Après la reprise des mouvements, ces escouades agissent indépendamment. À géométrie égale, le bilan initial est nul en B5 (Ligne et Bloc) et B6 (Ligne et Mur avec les mêmes boucliers).

Sur A3, A5, C2 et D6, la commande courte avec variantes produit 264 lignes et 88 paires 7A et 7B.2 identiques sur les cinq premiers pas. Inverser les camps ou la création des unités conserve le premier relevé. Les décalages de signes opposés donnent le même bilan initial. Sur A3, il passe de +0,95 à +0,94, +0,93 et +0,82 quand le décalage augmente. Sur A5, il reste nul. Changer la durée du pas conserve le bilan instantané de départ. Comparer la persistance à temps simulé égal.

En C1, les rangs espacés donnent 1,00 puis 1,60 à 0,55 s et 1,95 à 1,20 s. En C2, les soldats de dos retrouvent leur pleine contribution après le pivot à 0,80 s. En C6, la perte au deuxième rang laisse 1,00 au centre contre 1,95 sur chaque aile au premier pas. En D6, le renfort apporte son appui à 0,35 s et la pression passe de 1,60 à 1,95. En D4, les piques plantées sont hors du calcul. Ces relevés évaluent le choix des appuis. La lisibilité et la pertinence tactique restent à valider avec Bryan.

### Recul collectif et progression

Le deuxième contrôle couvre la déformation du front et la réaction aux ouvertures. Voir le [parcours en solo](../dev/admin/README.md#recul-collectif) et le [contrat de déplacement](../docs/design/movement-engine-architecture.md#recul-collectif-et-progression). Depuis la racine, sous Node 24, choisir les essais à reproduire.

```sh
node --test tests/collective-retreat.test.mjs tests/pressure-comparison.test.mjs dev/admin/pressure-view.test.mjs dev/admin/admin.test.mjs
node tests/pressure-comparison.mjs --collective
node tests/pressure-comparison.mjs --collective --release B1 B2 E1 E2
node tests/pressure-comparison.mjs --collective --variants B1 E1 E2
node tests/pressure-comparison.mjs --collective --initial --raw E1 E2
```

Avec `--collective`, la colonne 7B.2 utilise le recul collectif. Les 28 scènes A à E donnent 168 répétitions de 20 s avec les deux réglages de frappe et les trois versions. La graine de combat vaut 42 et le pas 50 ms. Chaque version a son propre témoin sans observation. Le banc compare les instantanés complet et invité et les places à chaque pas. Sans `--collective`, le protocole du premier contrôle reste disponible.

#### Lire une trajectoire

- Dans `motion`, `firstRetreat` et `firstAdvance` datent les premiers pas collectifs acceptés. Les distances `retreat`, `advance` et `return` s’additionnent sur tous les soldats. Avec `--raw`, examiner `movements` dans chaque relevé de `observations` pour retrouver le soldat concerné et les motifs de refus. Le prototype 7B.1 ne signale que les reculs achevés.
- `positions` distingue le soldat central initial, l’ancre, le poste défendu et le centre des survivants de son escouade. `firstBack` date un recul du centre d’au moins 0,05 tuile, quelle qu’en soit la cause. Après une sortie, `firstHome` date le premier retour de ce même soldat à 0,06 tuile de sa position initiale, y compris sur un front de largeur paire. En cas de perte, son remplaçant ne reprend pas sa mesure.
- `peakPushed` compte au maximum les survivants du front initial à plus de 0,06 tuile en arrière. `peakBow` mesure la plus grande différence absolue entre le centre et la moyenne des deux ailes initiales encore en vie. `peakWidth` mesure l’écart latéral maximal entre les extrêmes. `reliefs` recense les transferts de place de défenseurs observés dans `updateRelief`.
- `inside` date l’entrée d’un attaquant une tuile derrière le front de départ par l’intérieur. `pastLiving` exige aussi qu’il soit au moins une tuile derrière un survivant de ce front dans le même couloir, à un rayon de soldat près. Examiner `around` pour un contournement. Une poussée peut déplacer tout le front sans ouvrir le passage.

#### Résultats au deuxième contrôle

Ces relevés précèdent l’augmentation de la réactivité demandée après validation. Les commandes ci-dessus exécutent désormais le [réglage du troisième contrôle](#troisième-contrôle-de-la-pression-collective).

Le recul en tuiles est celui du défenseur central à 5 s, frappes différées. Les pertes **bleues / rouges** sont relevées à 20 s dans une autre répétition, frappes actives. Les deux premières versions donnent les mêmes pertes sur ces scènes. Les temps partent de la fin de la préparation, à 7,25 s dans la console.

| Scène | Attaque rouge contre défense bleue | Recul en 7B.2 | Pertes 7A et 7B.1 | Pertes 7B.2 |
|---|---|---:|---:|---:|
| B1 | Bloc 3×3 contre Ligne 9×1 en Tenir | 1,336 | 5 / 0 | 7 / 1 |
| E4 | Même combat en Engager | 1,034 | 6 / 8 | 4 / 9 |
| B2 | Bloc 4×3 contre Ligne 6×2 | 0,469 | 4 / 4 | 6 / 6 |
| B3 | Bloc 4×4 contre Ligne 8×2 | 0,713 | 4 / 6 | 6 / 5 |
| B4 | Bloc 4×4 contre Ligne 16×1 | 1,380 | 4 / 4 | 8 / 4 |
| E1 | Bloc 3×4 contre Bloc 3×2 | 0,786 | 3 / 3 | 3 / 3 |
| E2 | Même combat avec un mur derrière les bleus | 0,000 | 3 / 3 | 3 / 3 |

**Espace et retour.** En E1, la première file cède à 0,15 s et la progression commence à 0,20 s. E3 reproduit le recul avec des rangs commandés séparément. En E2, le mur interdit le pas malgré un bilan positif. A1 et A5, à profondeur égale, n’enregistrent aucun recul collectif. Avec `--release`, le banc fige pertes et dégâts à 5 s puis retire artificiellement les attaquants. Frappes différées, le centre revient à 5,65 s en B2, 5,70 s en B1 et 5,85 s en E1. Il n’a pas quitté sa place en E2.

**Combat.** En B1 le centre tombe à 12 s. À 12,40 s, les rouges passent derrière le front initial sans dépasser un défenseur vivant dans le même couloir. En E4, les ailes réagissent, le centre survit et les neuf rouges tombent. En B2, les quatre relèves se produisent après des pertes et aucune ne se produit à frappes différées. En B4, un dépassement au sens de `pastLiving` intervient à 16,95 s après des pertes. Frappes différées, aucune des scènes B1 à B4 n’enregistre ce dépassement.

**Sensibilité.** Un contrôle court sur 7B.2 seule mesure le centre à 3 s, frappes différées, sur les onze configurations de `--variants` pour B1, E1 et E2. L’échange des camps et l’ordre de création inversé conservent le résultat. En B1 le recul vaut 0,971, 0,976 et 0,785 tuile aux pas respectifs de 25, 50 et 100 ms. Deux interruptions de contact à 100 ms retardent la reprise de la pression. À 50 ms, un décalage initial de ±0,25 tuile ramène le recul entre 0,632 et 0,637. E1 reste entre 0,449 et 0,455 à alignement égal selon le pas. E2 reste bloqué dans les onze cas. Ces résultats dépendent du placement et du rythme de simulation. Une seule graine ne permet pas de conclure à l’équilibre des formations.

### Troisième contrôle de la pression collective

La [console solo](../dev/admin/README.md#grandes-batailles) et le [banc](pressure-comparison.mjs) partagent les mêmes préparations. Les [tests de compatibilité](pressure-compatibility.test.mjs) exercent la réponse des ailes en Tenir, Engager et Assaut, le remplacement d’une marche liée depuis le camp invité, le pivot, la relève après perte, l’interception d’une flèche en reculant et la charge contre une pique plantée. La transmission des instantanés filtrés et des différences passe par les modules du jeu en mémoire. La pression demeure réservée au solo expérimental.

```sh
node --test tests/pressure-compatibility.test.mjs tests/pressure-comparison.test.mjs tests/collective-retreat.test.mjs
node tests/pressure-comparison.mjs --collective
node tests/pressure-comparison.mjs --collective --legacy
node tests/pressure-comparison.mjs --collective --variants --seconds=3 B1 E1 E2 F1
node tests/pressure-comparison.mjs --collective --release B1 B2 E1 F1
node tests/pressure-performance.mjs
```

Au troisième contrôle, le banc collectif couvrait les 32 scènes A à F, chaque fois sur les trois versions, avec frappes actives puis différées. Les 12 témoins R1 à R12 de `--legacy` reprennent dans l’ordre les scènes de [recul individuel](../dev/admin/retreat-scenes.js), avec leur placement fixe. R10 impose les frappes différées. Le banc historique indépendant reste inchangé. Pour le protocole court, `--seconds=3` conserve trois secondes simulées à chaque durée de pas. Les variantes modifient un seul paramètre à la fois.

Les grandes scènes utilisent 36 soldats par camp en F1, F2 et F4 et 108 en F3. F3 juxtapose trois Blocs par camp. Le front et les pertes couvrent tous les groupes, tandis que `anchor`, `centroid` et `post` suivent l’escouade du défenseur central. Les rangs cinq et six constituent des réserves physiques et ne prolongent pas la chaîne d’effort.

Dans les résultats collectifs, `fighters` compte par camp les auteurs distincts d’impacts. La valeur est nulle à frappes différées même si des soldats poussent. `peakSupports` indique, sur chaque rang de deux à quatre, le maximum de soldats ayant transmis un effort d’attaque ou de résistance dans un pas. Seule la sonde 7B.2 possède cette information. `redHp` et `blueHp` totalisent les PV restants des combattants initiaux. Avec `--release`, ces totaux et les pertes sont figés avant le retrait.

`reliefs` conserve les arrivées effectives. Une relève entamée puis privée de son remplaçant ou de sa destination compte dans `reliefInterrupted`. Un trajet encore affecté, même bloqué, figure dans `reliefPending`. Ces mesures portent sur les défenseurs et distinguent le déplacement physique d’une simple affectation.

#### Réactivité et stabilité du front

Sur B1 avec frappes différées, la plage de recul du centre à 3 s aux pas de 25, 50 et 100 ms passe de 0,785–0,976 à 1,087–1,114 tuile. En E1 les trois pas donnent 0,510–0,517 et en F1 0,505–0,513. E2 reste bloqué. La géométrie conserve un effet sensible. Avec un décalage initial de ±0,25 tuile au pas de 50 ms, B1 descend à 0,649 et F1 à 0,386–0,390. Les variations de contact liées aux voisins restent à examiner lors du réglage.

Le [test de retour](collective-retreat.test.mjs) reprend R7 et R11. Avant correction, les frappes différées donnaient respectivement 12 et 38 inversions sur 20 s à 50 ms. Un début de retour tombait dans le bref intervalle nécessaire pour rétablir la pression. Après correction les deux témoins donnent zéro inversion, avec et sans frappes. Dans un essai supplémentaire, un renfort autonome à un pas de rang derrière le garde du pont attend aussi et reprend sa place quand les attaquants encore vivants reçoivent un ordre de retrait.

#### Combats du troisième contrôle

Les deux colonnes de recul indiquent le déplacement en tuiles dans l’axe d’attaque à 5 s, frappes différées. La moyenne porte sur le premier rang bleu initial. Une valeur négative signifie que le rang avance en moyenne malgré l’enfoncement de son centre. Les pertes **bleues / rouges** proviennent des répétitions avec frappes actives à 20 s, graine 42, pas de 50 ms.

| Scène | Centre en 7B.2 | Front moyen en 7B.2 | Pertes 7A | Pertes 7B.1 | Pertes 7B.2 |
|---|---:|---:|---:|---:|---:|
| B1 · Neuf en Tenir | 1,393 | 0,360 | 5 / 0 | 5 / 0 | 5 / 3 |
| E4 · Neuf en Engager | 1,137 | −0,760 | 6 / 8 | 6 / 8 | 5 / 9 |
| B2 · Douze par camp | 0,493 | 0,284 | 4 / 4 | 4 / 4 | 6 / 6 |
| B3 · Seize, deux rangs bleus | 0,800 | 0,347 | 4 / 6 | 4 / 6 | 6 / 6 |
| B4 · Seize, un rang bleu | 1,397 | 0,351 | 4 / 4 | 4 / 4 | 8 / 4 |
| F1 · 36, attaque centrale | 0,861 | 0,267 | 6 / 6 | 6 / 6 | 10 / 10 |
| F2 · 36, deux fronts larges | 0 | 0 | 22 / 16 | 22 / 16 | 22 / 16 |
| F3 · 108, trois Blocs | 0 | 0 | 18 / 18 | 18 / 18 | 18 / 18 |
| F4 · 36, au mur | 0 | 0 | 6 / 6 | 6 / 6 | 6 / 6 |

En F1 six assaillants au premier contact font plier huit positions du front initial à 5 s. Le premier rang rouge progresse de 0,664 tuile en moyenne. En F2 et F3, les dix-huit contacts initiaux sont équilibrés. En F4 la barricade empêche les files de reculer. En retirant les attaquants à 5 s, le centre retrouve son poste à 5,85 s en F1, 6,15 s en B1, 5,65 s en B2 et 5,90 s en E1.

En D5 la réserve d’archers est touchée à 13,25 s contre 14,30 s en 7A. Le premier passage derrière le front de départ à 5,25 s précède la première perte bleue à 11,75 s. Ce passage accompagne le déplacement du front. Aucun dépassement selon le critère `pastLiving` ne l’accompagne. En R11, face à deux assaillants seulement, le centre survit en 7B.1 et tombe en 7A et en 7B.2. Distinguer ce témoin de B1 et E4 où les deux camps ont neuf soldats chacun.

En B2 quatre relèves se terminent et deux restent en cours en 7B.2. En F2 les trois versions enregistrent 14 arrivées et quatre interruptions. En F3 les 18 déplacements de relève en cours à 20 s ne sont pas des transferts achevés.

En B3, 7A termine quatre relèves. En 7B.2 les réservistes centraux ont cédé environ 1,26 tuile lorsque quatre places se libèrent à 12 s. Un contrôle des affectations en mémoire en retrouve deux à 14 s et quatre à 15 s. Le combat les rattrape. À 20 s deux affectations subsistent, sans départ physique enregistré. Elles ne figurent donc pas dans `reliefPending`. Une place affectée n’indique pas à elle seule une relève en cours de déplacement.

#### Réserves de la revue indépendante

Sur une file témoin de trois contre un, un garde ayant déjà cédé 0,304 tuile à 1 s recule encore de 0,828 sur les deux secondes suivantes quelle que soit sa posture. Un ordre explicite d’attaque sur le premier assaillant le maintient sur place pendant ces deux secondes, avec 40 refus pour ordre prioritaire. Cette priorité conserve la maîtrise d’une manœuvre. Elle peut aussi servir à bloquer artificiellement une poussée au contact. La décision sur une attaque explicite sans déplacement reste ouverte.

Sur cette file avec les coups différés, à 6 s, la limite de 2,32 tuiles est atteinte aux pas de 25, 50 et 100 ms. Le recul tombe à 1,005 tuile à 250 ms, hors cadence normale. La distance parcourue dans un grand pas peut rompre le contact et remettre à zéro la persistance. Le réglage n’établit pas l’indépendance au pas de temps.

#### Protocole de performance

Exécuter le [banc de performance](pressure-performance.mjs) seul, après les autres tests. `--quick` vérifie le déroulement et ne donne pas une référence de coût. Chaque cas est répété avec la même graine de combat, les mêmes poses initiales et les frappes différées. Le cas élémentaire place les deux attaquants en file. Le cas distant écarte les deux armées de F3 de 20 tuiles supplémentaires.

La rotation de l’ordre des trois versions limite le biais de chauffe. Après trois répétitions de chauffe, neuf répétitions chronomètrent chacune 100 appels de 50 ms simulées à `step`, sans dessin ni collecte de la console. L’état final doit se répéter à l’identique pour chaque version. `medianStepMs` et `p95StepMs` décrivent les 900 durées individuelles. `medianMeanMs` est la médiane des neuf moyennes par pas. Le seuil expérimental du plan vise moins de 10 % de surcoût médian par rapport à 7A dans la mêlée dense. Un résultat sous Node ne mesure pas la fluidité du navigateur.

#### Coût mesuré au troisième contrôle

Campagne isolée sous Node 24.22.3. Les durées sont en millisecondes par pas. Le surcoût compare les médianes de pas de 7B.2 et 7A avant arrondi.

| Cas | 7A | 7B.1 | 7B.2 | Surcoût | 95e centile 7A | 95e centile 7B.2 |
|---|---:|---:|---:|---:|---:|---:|
| Deux contre un | 0,120 | 0,124 | 0,164 | +35,9 % | 0,193 | 0,259 |
| B1 · Neuf contre neuf | 0,158 | 0,169 | 0,335 | +112,0 % | 0,239 | 0,524 |
| F2 · Front large, 72 soldats | 0,630 | 0,636 | 1,085 | +72,2 % | 0,831 | 1,793 |
| F3 · Mêlée, 216 soldats | 3,268 | 3,407 | 4,274 | +30,8 % | 3,983 | 5,902 |
| F1 · Reculs simultanés, 72 soldats | 0,648 | 0,657 | 0,994 | +53,5 % | 0,719 | 1,148 |
| Armées éloignées, 216 soldats | 1,528 | 1,543 | 1,569 | +2,7 % | 1,833 | 1,902 |
| F4 · Front bloqué, 72 soldats | 0,960 | 0,960 | 1,347 | +40,2 % | 1,100 | 1,560 |

En F3, les médianes des neuf moyennes sont de 3,348, 3,418 et 4,355 ms, soit +30,1 % entre 7A et 7B.2. Les deux indicateurs dépassent l’objectif. La différence entre les armées éloignées et les armées en contact oriente la prochaine recherche vers le calcul des appuis et les contrôles de déplacement. Elle n’isole pas le coût de chaque fonction. Ces mesures portent sur une machine et une graine, sans rendu ni réseau.

### Percée entre deux défenseurs vivants

Après le troisième contrôle, Bryan a demandé de revoir le choc de quatre rangs contre un. La référence du prototype est `c15b159` sur `test7b`. La comparaison conserve 7A et 7B.1. Le [contrat des appuis et des ouvertures](../docs/design/movement-engine-architecture.md#maintenir-la-poussée-et-exploiter-une-brèche) décrit le changement. Les [essais en solo](../dev/admin/README.md#percée-du-front) réunissent B4 et quatre variantes G, ce qui porte le catalogue A à G à 36 scènes.

#### Pourquoi tester une rupture locale

- À Leuctres, [Xénophon, Helléniques VI, 4, 12–14](https://beta.perseus.tufts.edu/urn:cts:greekLit:tlg0032.tlg001.perseus-eng2:6.4/) décrit la concentration des Thébains face à un secteur particulier et les difficultés de la cavalerie adverse. La [synthèse d’Adrastos Omissi](https://eprints.gla.ac.uk/226192/) rappelle que plusieurs explications du rôle de la profondeur restent en discussion. Le rapport quatre contre un sert ici de cas d’essai, sans prétention de loi historique.
- Dans [Bannerlord, notes e1.4.1](https://www.taleworlds.com/en/News/350), les soldats cherchent à rester de front pendant la charge. [La version 1.4.5](https://www.taleworlds.com/en/News/602) permet aussi de quitter brièvement une formation dense pour frapper. L’idée retenue est d’articuler maintien du rang et initiative au contact.
- Dans [Total War, Rome II, correctif 3](https://wiki.totalwar.com/w/Total_War_ROME_II:_Patch_3.html), la profondeur contribue à la résistance aux charges frontales de cavalerie. Le [manuel des capacités](https://r2encv2.totalwar.com/en/manual/single-player/0085_enc_page_battle_play_phase_conflict_abilities/index.html) distingue masse, fatigue et aptitude à tenir en phalange. Ces exemples justifient d’évaluer la résistance locale séparément des dégâts. Ils ne donnent aucune formule de percée d’infanterie applicable à Tiny War.

#### Protocole et résultats

```sh
node --test tests/pressure-comparison.test.mjs tests/pressure-compatibility.test.mjs tests/collective-retreat.test.mjs
node tests/pressure-comparison.mjs --collective B4 G1 G2 G3 G4 B1 E1 E2 F1 F4
node tests/pressure-comparison.mjs --collective --legacy R7 R11
node tests/pressure-comparison.mjs --collective --seconds=10 --release B4 G2
```

Le banc compare chaque pas avec et sans observation. Même graine 42, pas de 50 ms, 20 s à partir du lancement de la scène, hors mise en place. `inside` date le passage une tuile derrière le front de départ par l’intérieur. Sur un seul rang sans attaque de flanc, `lineCrossing` demande un passage entre deux voisins initiaux vivants. Le segment qui les relie doit s’ouvrir assez pour un corps. Le centre de l’assaillant passe du côté opposé entre les deux marges, puis se trouve au moins un rayon derrière le segment courant et celui du franchissement. Une arrivée par le bout de la Ligne est exclue. C’est une mesure discrète de percée locale. Elle ne prouve ni l’effondrement de toute la Ligne ni le passage du reste de l’armée.

Les premiers essais ont rejoué les mêmes placements avec les deux adaptateurs de `c15b159`. En B4, après cinq secondes sans frappes, le centre reculait de 1,397 tuile. Il recule maintenant de 2,079 tuiles. Dans l’ancien prototype, un rouge dépassait le front initial à 11,40 s sans passer entre deux gardes vivants en 20 s. Le tableau compare les temps du nouveau prototype. Les pertes sont données dans l’ordre **bleus / rouges**, avec frappes actives à 20 s.

| Scène | Percée sans frappes | Percée avec frappes | Première perte en 7B.2 | Pertes 7A et 7B.1 | Pertes 7B.2 de `c15b159` | Pertes 7B.2 révisée |
|---|---:|---:|---:|---:|---:|---:|
| B4 · Bloc 4×4 contre Ligne 16×1 | 5,20 s | 5,65 s | 10,75 s | 4 / 4 | 8 / 4 | 8 / 0 |
| G1 · Deux Lignes | aucune | aucune | 12 s | 16 / 16 | 16 / 16 | 16 / 16 |
| G2 · Décalage de 0,25 tuile | 5,15 s | 5,15 s | 10,60 s | 5 / 3 | 7 / 4 | 6 / 3 |
| G3 · Ligne en Engager | aucune | aucune | 16,55 s | 10 / 12 | 8 / 14 | 8 / 14 |
| G4 · Quatre tuiles d’approche | 8,10 s | 8,25 s | 13,70 s | 4 / 4 | 6 / 4 | 6 / 2 |

Aucune percée au sens de `lineCrossing` dans ces cinq scènes en 7A, en 7B.1 ou avec le prototype précédent. En B4 les gardes centraux sont repoussés vers l’arrière et les passages se forment aux deux jonctions avec les ailes. Avec les frappes différées, la percée apparaît à 5,275 / 5,20 / 5,30 s pour des pas de 25 / 50 / 100 ms. L’inversion des camps et de l’ordre de création conserve la possibilité de percer. Sur G4 à 100 ms, l’intervalle reste trop étroit dans l’essai court de 10 s. La cadence normale est de 50 ms. Les résultats d’une graine et le contraste entre B4 et G3 invitent à vérifier l’équilibrage sur d’autres batailles avant adoption.

**Autres contrôles.** En contre-attaque commandée à +1 s, la file A3 cède encore environ 0,83 tuile en deux secondes. En E1 les deux rangs bleus reculent ensemble. Un ordre de marche reprend la priorité. E2 et F4 restent bloqués par le terrain. R7 et R11 conservent zéro inversion à 50 ms, avec ou sans coups. Si le banc retire les assaillants à +5 s en B4, le garde central rejoint sa place à +6,50 s. Si les rouges reçoivent simplement un ordre de retrait en pleine mêlée à +6 s, la revue a observé un blocage physique encore présent à +13 s dans les deux versions de 7B.2. L’acceptation d’une commande ne garantit pas le dégagement.

#### Coût après raffinement

Même [protocole de performance](#protocole-de-performance) sous Node 24.22.3, frappes différées, sans collecte de diagnostic. Les valeurs sont des médianes de pas en millisecondes. La console du navigateur était ouverte en pause pendant ce relevé. Comparer les versions dans une même série, car le temps de base varie avec la charge du poste. Le chronomètre mesure uniquement le moteur.

| Cas | 7A | 7B.1 | 7B.2 | Surcoût 7B.2 face à 7A |
|---|---:|---:|---:|---:|
| Deux contre un | 0,224 | 0,225 | 0,315 | +40,7 % |
| B1 · Neuf contre neuf | 0,302 | 0,316 | 0,729 | +141,7 % |
| F2 · Front large, 72 soldats | 1,138 | 1,250 | 1,843 | +62,0 % |
| F3 · Mêlée, 216 soldats | 6,236 | 6,273 | 7,781 | +24,8 % |
| F1 · Reculs simultanés, 72 soldats | 1,575 | 1,742 | 2,651 | +68,3 % |
| Armées éloignées, 216 soldats | 2,779 | 2,808 | 2,880 | +3,6 % |
| F4 · Front bloqué, 72 soldats | 1,659 | 1,616 | 2,170 | +30,8 % |

En F3, les deux indicateurs donnent un surcoût voisin de 25 % (+24,8 % sur les pas, +25,4 % sur les moyennes des répétitions). Le 95e centile passe de 8,597 à 10,755 ms. L’objectif exploratoire de 10 % reste dépassé. La réduction des recherches de voisins inutiles ne suffit pas à valider le coût. La comparaison avec les +30,8 % de la campagne historique ne permet pas d’attribuer tout l’écart à cette optimisation.

### Percée de cavalerie

Sur `test7b`, sous Node 24, exécuter `node --test tests/charge-breakthrough.test.mjs tests/charge-compatibility.test.mjs`. Les [scènes H](../dev/admin/charge-scenes.js) utilisent le même plateau, les mêmes ordres et les mêmes effectifs que [la console](../dev/admin/README.md#percée-de-cavalerie). Les cavaliers partent à douze tuiles du front. Les bleus sont en Tenir. Les frappes sont actives dans les deux versions. La graine des essais est celle de `combat-reference.mjs`. Le début du chronométrage correspond au départ de la charge.

Au pas de 50 ms, environ cinq secondes après le départ, le navigateur donne les positions suivantes. Le comptage utilise le dernier rang et la largeur du front avant le choc. Un cavalier vivant doit avoir dégagé le dernier rang de la somme des deux rayons. Un garde compte comme déplacé dès que l’écart à sa place initiale dépasse le seuil de `trackCharge` dans [pressure-view.js](../dev/admin/pressure-view.js). Les nombres décrivent cet instant et peuvent diminuer au retour.

| Scène | Cavaliers derrière la formation | Gardes hors de leur rang |
|---|---:|---:|
| H1 · 7A, Ligne de neuf | 0/3 | 0/9 |
| H1 · Percée, même Ligne | 3/3 | 9/9 |
| H2 · Percée, Bloc de trois rangs | 0/3 | 0/15 |
| H3 · Percée, piques plantées | 0/3 | 0/9 |
| H4 · Percée, Ligne de dix-sept | 5/9 | 15/17 |

En **H1**, les essais à 25, 50, 100 et 200 ms contrôlent la vitesse retenue et l’espace entre les corps jusqu’à la sortie. Les trois cavaliers restent en mouvement. Les neuf défenseurs survivent au premier passage. À 50 ms, le premier choc survient vers 3,15 s. Le dernier garde revient à moins d’un dixième de tuile de sa place vers 7,85 s. Les cavaliers reviennent au contact par l’arrière et le total des dégâts au premier passage reste limité aux trois frappes avec leur bonus initial.

Pour isoler la profondeur, un même cavalier charge **H2** avec et sans les deux rangs de soutien. Il passe seulement après leur disparition. Les témoins comprennent aussi la ligne au mur, le manque d’élan, les piques au centre avec deux ailes exposées, le changement de cible, l’ordre de parcours inversé et une ligne en mouvement. La [compatibilité](charge-compatibility.test.mjs) couvre le déploiement, la reprise sur ordre, le mode désactivé, les vues des deux camps et la parité avec le journal de combat.

**Limite de H4.** Les cavaliers en surnombre sur un même passage peuvent rester en mêlée. Dans les relevés des six premières secondes, cinq atteignent l’arrière à 25, 50 et 100 ms. À 200 ms, trois seulement dégagent le front et poursuivent jusqu’à quatre tuiles derrière lui. La sensibilité au pas long et les virages près des obstacles restent à examiner lors des prochains réglages.

### Expérience de recul individuel

7A est le témoin sans recul. Le [prototype](../dev/admin/retreat-experiment.mjs) s’active uniquement pour la partie d’essai en solo ou pour une répétition du banc. Le [contrat expérimental](../docs/design/movement-engine-architecture.md#expérience-de-recul-individuel-en-solo) décrit son insertion dans le déplacement commun. Ce recul individuel reste réservé aux comparaisons.

Depuis la racine avec Node 24, lancer les vérifications et les mesures séparément.

```powershell
node --test tests/retreat-physics.test.mjs tests/retreat-orders.test.mjs tests/retreat-comparison.test.mjs dev/admin/admin.test.mjs
node tests/retreat-comparison.mjs
node tests/retreat-comparison.mjs --raw
node tests/retreat-comparison.mjs --bench
node --test
node tests/movement-characterization.mjs
```

Le [banc](retreat-comparison.mjs) réutilise les [douze situations de la console](../dev/admin/retreat-scenes.js). Il ajoute un ordre pendant le recul et deux retours au poste, soit quinze comparaisons. Chaque situation conserve effectifs, identifiants, ordres, positions et graine de combat 42. Terrain plat, printemps clair, vagues suspendues, pas de 50 ms. Chaque version tourne avec et sans observation. Le témoin sans prototype et la copie désactivée doivent coïncider. Le banc compare les instantanés hôte et invité et les places à chaque pas. Les [tests de la console](../dev/admin/admin.test.mjs) confrontent aussi les poses, les PV et les reculs du terrain d’essai à ceux du banc.

#### Lecture des combats

Observer 20 s à partir de la situation prête. Le chronomètre de la console inclut les 2 s d’installation des piques ou les 7,25 s de préparation des groupes de neuf. Les temps ci-dessous partent de la fin de cette préparation. Le mode `--raw` ajoute les trajectoires et les événements de recul datés à l’heure du moteur. La première entrée mesure le centre d’un rouge vivant à Z ≥ 1, même après un détour. L’entrée centrale exige aussi |X| ≤ 0,58. Compter la chute du garde séparément de ces entrées.

| Situation | Reculs du garde en 7B | Dérive maximale en Z en 7B | Mort du garde, 7A → 7B | Pertes bleues / rouges, 7A → 7B |
|---|---:|---:|---|---|
| Défenseur isolé | 3 | 0,766 | 6,35 → 6,45 s | 1 / 0 → 1 / 0 |
| Appui de face | 0 | 0 | 6,35 → 6,35 s | 1 / 0 → 1 / 0 |
| Appui de côté | 1 | 0,26 | 6,35 → 6,35 s | 1 / 0 → 1 / 0 |
| Trois rangs | 0 | 0 | 6,35 → 6,35 s | 1 / 0 → 1 / 0 |
| Attaque de flanc | 3 | 0,766 | 6,35 → 6,45 s | 1 / 0 → 1 / 0 |
| Dos au mur | 0 | 0 | 6,35 → 6,35 s | 1 / 0 → 1 / 0 |
| Pont simulé | 4 | 1,04 | 6,35 → 7,05 s | 1 / 0 → 1 / 0 |
| Percée vers la réserve | 1 | 0,26 | 10,70 → 10,70 s | 2 / 0 → 2 / 0 |
| Piques face à la charge | 0 | 0 | Survit aux deux essais | 0 / 3 → 0 / 3 |
| Contact prolongé | 10 | 2,073 | Survit aux deux essais | 0 / 0 → 0 / 0 |
| Neuf en Ligne | 1 | 0,26 | 6,10 s → survit | 1 / 2 → 0 / 2 |
| Neuf en Bloc | 0 | 0 | Survit aux deux essais | 0 / 2 → 0 / 2 |

**Percée.** En visant la réserve à cinq tuiles, les rouges passent à côté du garde à 1,15 s puis atteignent le couloir central à 2,30 s dans les deux versions. La réserve subit ses trois propres reculs à 3,35, 5,45 et 7,55 s au contact direct. Le seul franchissement créé par 7B survient dans le témoin artificiel sans frappe pendant 100 s. Première entrée à 8,95 s, entrée centrale à 12,85 s, déplacement latéral maximal du garde de 1,26 tuile. Dans les autres situations, aucune entrée avant 20 s. Un assaut dont la cible meurt peut s’arrêter à cet endroit.

**Appuis et largeur.** Un camarade à 1,40 tuile bloque le recul en regardant le contact. Tourné de côté, il laisse le garde céder une fois. Le troisième rang ne change ni les pertes ni la survie. Ces appuis sont des escouades individuelles. À l’espacement natif de 1,16 tuile, un corps de diamètre 1,04 peut à lui seul bloquer le pas de 0,26 même de dos. Les piques plantées restent fixes. La charge montée ne compte pas comme pression d’infanterie.

**Formations de neuf.** En Ligne, deux rouges frappent le centre à 0,15 s. En 7B, le pas achevé à 0,25 s permet aux voisins d’intervenir avant la chute du garde. Il finit avec 52 PV, ses voisins avec 8 et 4. La Ligne perd 140 → 116 PV et le dernier rouge tombe à 18,10 → 12,15 s. En Bloc, deux soldats se partagent les coups d’emblée. La perte reste de 108 PV et le dernier rouge tombe à 12,05 s. Ces deux géométries illustrent un avantage défensif local. Elles ne suffisent pas à établir une supériorité générale de la profondeur.

**Ordres et oscillations.** Une inversion est un changement de sens en Z d’au moins 0,05 tuile depuis l’extrême précédent. Aucun va-et-vient répété pendant la pression. En 7B, la Ligne a une inversion au retour. Un ralliement à Z = 6 après 0,20 s interrompt le recul à 0,19 et provoque une inversion. Le garde reçoit l’ordre mais meurt bloqué dans les deux versions. Le [témoin des marches liées](retreat-orders.test.mjs) vérifie séparément une arrivée après fin du contact. Dans les deux essais prolongés supplémentaires, le banc enlève les attaquants à 20 s et suit dix secondes de retour, sans compter ce retrait comme une perte. Le garde déployé et celui arrivé par ordre reviennent dans la tolérance de 0,06 tuile à 21,30 s en 7B. Leurs postes restent inchangés en 7A.

#### Coût de 7B

Trois exécutions de `node tests/retreat-comparison.mjs --bench` sous Node 24.22.3. Chaque exécution alterne les trois versions, avec douze répétitions de chauffe et neuf chronométrées par version. Chaque répétition mesure cent pas de 50 ms de simulation, hors placement, journal, rendu et réseau. Le tableau donne la médiane des trois médianes en millisecondes par pas.

| Combat | 7A | Prototype désactivé | 7B | Écart 7B − 7A |
|---|---:|---:|---:|---:|
| Deux contre un | 0,011098 | 0,011616 | 0,013654 | +0,002556 ms (+23,0 %) |
| 216 fantassins | 0,563591 | 0,571716 | 0,585837 | +0,022246 ms (+3,9 %) |

Sur le petit combat, les médianes vont de 0,011063 à 0,011573 ms en 7A et de 0,013407 à 0,014727 ms en 7B. Dans la mêlée dense, les intervalles se chevauchent (0,538164 à 0,587598 ms et 0,577415 à 0,589015 ms). L’état final des 216 fantassins est identique entre les variantes. Ce cas renseigne sur le coût des vérifications dans des rangs serrés. Il ne chiffre pas un pic de reculs simultanés. Les [consignes de reprise](../docs/design/reprise-7b.md) précisent les contrôles déjà effectués.

#### Lecture par le joueur

Rejouer les [situations en solo](../dev/admin/README.md#recul-individuel) sans les repères puis avec eux. Noter une réponse par situation avant de consulter les résultats. Un point par prédiction correcte sur les quatre suivantes.

- Entre les deux orientations du second bleu, laquelle laisse reculer le garde ?
- Le garde dos au mur va-t-il céder ?
- L’entrée vers la réserve est-elle avancée par le recul ?
- En Ligne, qui reçoit les coups après le premier cycle ?

Comparer les deux scores sur quatre et relever les confusions entre recul, contournement, relève et retour au poste. Aucun score humain n’a été recueilli à ce stade. Une annotation lisible dans la console ne garantit pas la compréhension en partie normale.

## Recette du système tactique

Les recettes tactiques et de cavalerie ci-dessous conservent leurs conditions d’origine. Les nombres de tests, les versions de règles et les performances décrivent les révisions mesurées à l’époque.

Depuis la racine du dépôt, avec Node 24.

```powershell
node --test
node tests/tactical-benchmark.mjs baseline free 11 --extended
node tests/tactical-benchmark.mjs ../dist/game.js free 11 --extended
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --extended
node tests/tactical-balance.mjs
```

Le serveur local se lance avec `node server.mjs`, puis le jeu s’ouvre sur [localhost:4173](http://localhost:4173/).

La recette de fusion ajoute deux scénarios qui font capturer une tour par une Ligne de cavaliers, redirigent la Ligne, puis déploient un renfort en Ligne depuis la tour capturée. Chaque scénario vérifie aussi le délai de recharge et la réponse à un ordre répété. Les mesures chiffrées ci-dessous datent de la version tactique avant cette fusion.

## Vérifications réalisées

- **Moteur.** Les tests couvrent les stocks anciens et entraînés, le placement aux limites et les refus atomiques, les châteaux, la séparation, le ciblage, les projectiles, la résistance, la cohésion et les ordres validés par l’hôte. En Libre, la simulation et l’économie ont aussi donné les mêmes états que `e55c94b` sur 1 500 pas appariés, après retrait des nouvelles métadonnées des escouades.
- **Premier contact.** Pour chacun des deux camps et sur chaque flanc, une cible latérale reçoit le premier coup du soldat le plus proche. Les 19 autres soldats parcourent 0,105 tuile pendant le même pas de 50 ms. Après un contact bref, le soldat revient à portée de sa place. La scission d’un soldat isolé a été exercée au seuil de 3 s, à 2,99 et à 3 tuiles.
- **Contrôles.** Le solo a accepté les dépôts Libre à la souris et Ligne au clavier. Un panoramique relâché sur un emplacement valide a conservé la réserve. Le parcours tactile simulé dans une vue de 390 × 844 a confirmé une Ligne d’archers en tenue avec un bouton distinct et a conservé le lot après annulation du geste.
- **Duel local HTTP.** Dans deux onglets du navigateur, l’invité rouge a déployé un Bloc, l’a reformé en Ligne et a fusionné deux autres Lignes de 20 soldats. Les deux vues ont affiché le même groupe de 40. Une revanche après deux votes a vidé les listes et rétabli les améliorations initiales. Une invitation émise par l’ancienne interface a affiché une demande de rechargement sur la nouvelle.

## Simulation et réseau

Intel Core i5-13600KF, Node 24.22.3, pas de 50 ms. Une partie de chauffe, puis cinq répétitions par scénario, avec les mêmes ancres et graines pour chaque version. Les archers tenus restent hors de portée. Les mesures de marche couvrent la progression vers le centre et celles du combat mixte couvrent les secondes 9 à 18. Le chronométrage exclut le rendu, la sérialisation et le transport. Le volume est celui d’un état JSON avant transport, échantillonné tous les deux pas.

| Scène | Pas p95, référence → Libre → Ligne | État p95, référence → Libre → Ligne |
|---|---:|---:|
| Archers tenus, 100 | 0,05 → 0,13 → 0,14 ms | 12 604 → 14 172 → 14 458 o |
| Archers tenus, 300 | 0,29 → 0,60 → 0,61 ms | 37 088 → 42 090 → 42 838 o |
| Archers tenus, 600 | 0,79 → 1,73 → 1,81 ms | 73 794 → 84 127 → 85 397 o |
| Marche, 100 | 0,14 → 0,19 → 0,24 ms | 15 236 → 16 445 → 16 387 o |
| Marche, 300 | 0,64 → 1,01 → 1,31 ms | 45 087 → 48 657 → 48 413 o |
| Marche, 600 | 1,75 → 2,76 → 3,87 ms | 89 947 → 96 970 → 96 379 o |
| Combat mixte, 100 | 0,14 → 0,14 → 0,18 ms | 19 803 → 21 620 → 22 353 o |
| Combat mixte, 300 | 0,92 → 1,00 → 1,39 ms | 51 508 → 55 691 → 57 493 o |
| Combat mixte, 600 | 2,93 → 2,98 → 3,96 ms | 95 525 → 104 026 → 106 310 o |

## Premiers essais d’équilibrage

- **Ligne.** Les essais des deux postures d’archers utilisent 100 paires par combinaison de niveau et de disposition des cibles, avec inversion des camps et alternance de l’ordre de création. Aux niveaux 1, 5 et 10, la première salve touche plus de cibles accessibles sur deux flancs et inflige moins de dégâts contre une seule cible excentrée. Au niveau 1 en tenue, le gain moyen sur deux flancs est de 1,77 PV, avec un intervalle apparié approximatif à 95 % de 1,48 à 2,06 PV. Sur un seul flanc, la perte moyenne est de 1,47 PV, avec un intervalle de 0,92 à 2,02 PV.
- **Bloc.** Le groupe arrête son ancre au contact pour tenir ses rangs. Les coefficients testés restent ceux du plan. En duel d’infanterie sans soutien, le Bloc a mis 0,65 à 1,60 s de plus pour tomber à la moitié de ses PV après le premier coup, selon le niveau et l’ordre de création. Son château a aussi subi davantage de dégâts dans cette configuration. Sans adversaire de campagne, le premier coup au château arrive 4,20 à 4,75 s plus tard. Les scénarios avec renforts et compositions mixtes restent à éprouver pour l’équilibrage.

## Recette restante

Toucher sur téléphone réel, temps d’image et appels de dessin sur les appareils de recette, mesure du transport sur deux appareils, signalisation publique HTTPS, et compréhension des formations et des refus auprès de cinq joueurs.

## Livraison cavalerie sur `jib` — 8 décembre 2026

### Rejouer les mesures

Avec Node 24.22.3 depuis la racine du dépôt. Extraire les modules de `dfb8f36` dans un dossier temporaire permet de tester les deux versions sans changer de branche et avec les mêmes bancs.

```powershell
node --test
$refDir = Join-Path ([System.IO.Path]::GetTempPath()) ('tiny-war-dfb8f36-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $refDir | Out-Null
$zip = Join-Path $refDir 'reference.zip'
git archive --format=zip --output=$zip dfb8f36 dist package.json
Expand-Archive -LiteralPath $zip -DestinationPath $refDir
$ref = ([uri](Join-Path $refDir 'dist/game.js')).AbsoluteUri
node tests/tactical-benchmark.mjs $ref free 11 --extended --compare ../dist/game.js
node tests/tactical-benchmark.mjs $ref line 11 --extended --compare ../dist/game.js
node tests/cavalry-benchmark.mjs $ref 5 --compare ../dist/game.js
node --expose-gc tests/cavalry-benchmark.mjs $ref 5
node --expose-gc tests/cavalry-benchmark.mjs ../dist/game.js 5
node tests/cavalry-balance.mjs $ref
node tests/cavalry-balance.mjs
```

Intel Core i5-13600KF, Windows, pas de 50 ms. Chaque banc de temps fait une chauffe et cinq répétitions. Les bancs alternent l’ordre des deux versions à chaque répétition. Le banc tactique reprend la même graine pour les deux versions et son empreinte cumule les cinq états finaux sérialisés. Le banc monté inverse les camps à chaque répétition. On chronomètre le pas moteur seul et on mesure un message JSON d’état tous les deux pas, avant transport et sans rendu. Le tas est mesuré dans un processus distinct pour chaque version.

### Marche montée, passages et mémoire

Chaque cellule donne la référence puis le résultat local. L’arrivée exige que les unités aient terminé leur ordre, avec une tolérance de 0,2 tuile pour le centre formé et de 3,5 tuiles en Libre. L’erreur de rang est évaluée à 50 s pour les groupes à l’arrivée et les groupes stationnaires formés. Les contacts persistants sont échantillonnés toutes les 0,5 s sous 88 % de la somme des rayons, avec une tolérance de 0,001 tuile.

| Scène | Unités | Pas p50 / p95 (ms) | État p95 (o) | Dernière arrivée (s) | Erreur de rang finale (tuile) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Libre | 40 | 0,078 / 0,117 → 0,081 / 0,138 | 12 379 → 12 383 | 8,95 → 9,60 | — |
| Ligne | 40 | 0,119 / 0,218 → 0,168 / 0,302 | 11 978 → 11 980 | 8,75 → 9,00 | 0,000 → 0,003 |
| Colonne, deux files | 40 | 0,114 / 0,200 → 0,151 / 0,273 | 12 010 → 12 005 | 8,70 → 9,05 | 0,000 → 0,006 |
| Colonne, une file | 40 | 0,116 / 0,194 → 0,163 / 0,264 | 12 158 → 13 349 | 8,75 → 9,10 | 0,000 → 0,006 |
| Deux passages successifs | 48 | 0,124 / 0,357 → 0,138 / 0,398 | 10 049 → 10 127 | 10,50 → 10,80 | 0,008 → 0,008 |
| Croisement oblique | 28 | 0,100 / 0,194 → 0,114 / 0,228 | 8 428 → 8 423 | 20,45 → 20,45 | 0,000 → 0,006 |
| Deux flancs autour d’une foule | 36 | 0,141 / 0,681 → 0,160 / 0,618 | 9 090 → 9 181 | 11,75 → 20,65 | 0,000 → 0,006 |
| Contournement d’un Bloc | 28 | 0,079 / 0,140 → 0,091 / 0,203 | 6 205 → 6 318 | 13,45 → 16,75 | 0,000 → 0,006 |
| Barricade retirée après 9,5 s | 8 | 0,030 / 0,050 → 0,043 / 0,078 | 3 138 → 3 138 | 22,35 → 25,15 | 0,000 → 0,006 |
| Bataillons Colonne et Bloc | 140 | 0,523 / 0,749 → 0,585 / 0,889 | 39 249 → 39 239 | 19,80 → 20,20 | 0,000 → 0,002 |

Tous les ordres des dix scènes aboutissent dans les deux versions. Le nombre de survivants est égal à l’effectif initial dans ces essais en mode passif. Aucun couple ne reste sous le seuil de contact sur deux échantillons consécutifs. Le passage à deux flancs est le plus lent à terminer avec la locomotion montée. Après reprise, les deux largeurs de Colonne sont à moins de 0,006 tuile d’erreur finale en ligne droite, sous le seuil de 0,06. Le plus grand écart de volume sur le banc monté est de +9,8 % pour la Colonne à une file.

Après trois cycles de chauffe, les 16 cycles mesurés fusionnent chacun deux colonnes en une escouade de 16 cavaliers, attendent la fin de la reformation, font marcher la formation, détruisent les cavaliers et créent l’état neuf d’une revanche. Le tas après collecte va de 6,46 à 7,16 Mio sur la référence et de 6,93 à 7,79 Mio sur le résultat local. La médiane des cinq derniers cycles est de 6,69 → 7,22 Mio. Les deux séries se terminent en dessous de leur premier échantillon. La mesure porte sur le tas Node du moteur, indépendamment du rendu et des connexions navigateur.

### Charge et équilibre

Cinq graines par camp et par combinaison, avec alternance de l’ordre de création. Le banc compare une ligne montée en attaque normale et la même ligne avec charge. Les archers et le Bloc sont essayés aux niveaux 1, 5 et 10. Les piques et les lourds sont essayés aux niveaux 5 et 10, où les spécialisations sont disponibles. Le banc mesure la première perte effective et le crédit de dégâts trois secondes après ce contact.

| Cible | Niveau | Première perte moyenne en PV, attaque → charge | Crédit moyen après 3 s, attaque → charge |
| --- | ---: | ---: | ---: |
| Archers | 1 | 18,00 → 22,00 | 108,00 → 120,00 |
| Archers | 5 | 7,42 → 11,14 | 118,78 → 126,21 |
| Archers | 10 | 52,79 → 72,91 | 255,17 → 266,15 |
| Bloc | 1 | 3,60 → 7,20 | 32,40 → 43,20 |
| Bloc | 5 | 9,63 → 16,06 | 77,07 → 86,70 |
| Bloc | 10 | 11,58 → 17,03 | 104,24 → 115,14 |
| Piques en place | 5 | 4,82 → 4,82 | 48,17 → 51,38 |
| Piques en place | 10 | 8,69 → 8,69 | 84,55 → 84,55 |
| Milicien isolé | 5 | 7,00 → 11,00 | 49,00 → 57,00 |
| Milicien isolé | 10 | 9,50 → 13,50 | 60,00 → 60,00 |
| Milice groupée | 5 | 14,00 → 90,00 | 98,00 → 168,60 |
| Milice groupée | 10 | 19,00 → 95,00 | 127,80 → 204,55 |

Le gain des lourds contre la milice groupée est concentré sur l’impact commandé. Face aux piques, les tests inversent l’ordre des unités dans le pas et vérifient que le cavalier étourdi perd son propre bonus. Le gain total à trois secondes peut inclure des impacts d’autres cavaliers. Les tests suivent aussi le crédit après résistance et plafonnement aux PV, la disparition d’une cible, les retardataires, le remplacement d’ordre, la pause, les refus et la récupération.

Pour situer la disparition du passif, l’attaque ordinaire des lourds de `dfb8f36` produisait 82 et 174 PV de perte au premier contact de la milice groupée aux niveaux 5 et 10. Les valeurs de 90 et 95 PV ci-dessus demandent une charge. Ce banc mesure des affrontements prescrits et sert à comparer les paramètres de l’impact.

### Charge CPU du moteur et volume réseau

| Scène | Libre p50 / p95 (ms) | Ligne p50 / p95 (ms) | Libre p95 (o) | Ligne p95 (o) |
| --- | ---: | ---: | ---: | ---: |
| Archers tenus, 100 | 0,099 / 0,185 → 0,100 / 0,163 | 0,108 / 0,223 → 0,108 / 0,214 | 18 291 → 18 291 | 17 465 → 17 465 |
| Archers tenus, 300 | 0,349 / 0,495 → 0,354 / 0,489 | 0,356 / 0,509 → 0,359 / 0,518 | 53 629 → 53 629 | 51 231 → 51 231 |
| Archers tenus, 600 | 1,533 / 2,030 → 1,550 / 2,007 | 1,588 / 2,020 → 1,611 / 2,104 | 106 546 → 106 546 | 101 880 → 101 880 |
| Marche, 100 | 0,246 / 0,415 → 0,249 / 0,355 | 0,396 / 0,617 → 0,415 / 0,676 | 22 019 → 22 019 | 21 704 → 21 704 |
| Marche, 300 | 0,792 / 1,181 → 0,776 / 1,089 | 1,441 / 1,801 → 1,430 / 1,855 | 64 755 → 64 755 | 63 860 → 63 860 |
| Marche, 600 | 1,872 / 2,477 → 1,858 / 2,437 | 3,285 / 4,240 → 3,297 / 4,101 | 128 764 → 128 764 | 127 134 → 127 134 |
| Combat mixte, 100 | 0,400 / 0,619 → 0,410 / 0,666 | 0,452 / 0,693 → 0,519 / 0,924 | 30 382 → 30 310 | 29 748 → 29 800 |
| Combat mixte, 300 | 2,148 / 2,698 → 2,007 / 2,598 | 2,183 / 2,898 → 2,250 / 3,154 | 74 385 → 75 327 | 72 965 → 73 065 |
| Combat mixte, 600 | 5,268 / 6,491 → 5,251 / 6,423 | 7,121 / 9,300 → 6,459 / 8,508 | 141 974 → 142 049 | 140 368 → 137 370 |

Les douze scènes sans cavalerie produisent les mêmes empreintes d’état final et les mêmes volumes. Leur plus forte hausse du p95 agrégé est de 9,6 % pour la marche de 100 fantassins et archers en Ligne (0,617 → 0,676 ms). Sur le banc, le p95 maximal à 300 unités est de 3,15 ms sur un budget de 25 ms. À 600 unités, le combat mixte en Ligne atteint 8,51 ms au p95, avec des p95 par répétition de 8,18 à 8,68 ms. Le maximum atteint en volume est de 142 049 o, soit environ 1,42 Mo/s en JSON à 10 instantanés par seconde avant transport. La hausse de volume maximale est de 1,3 % sur le banc tactique.

### Vérifications des chemins d’ordre

- **Automatisation moteur et transport.** Les 199 tests passent. La suite vérifie les rotations à 25, 50 et 100 ms, les segments rejetés, les deux largeurs en S avec perte de la tête, Turn en marche, le bord, le demi-tour à la reprise, la barricade retirée, la capture et les passages. Elle suit March et le ralliement général via leurs points d’entrée moteur. Le test du salon public fait passer les paquets invités par le codec binaire de PeerJS et le traitement d’ordres de l’hôte. Il rejoue le même identifiant, vérifie les refus et soumet un paquet d’une ancienne manche après la revanche.
- **Navigateur local.** Chrome 158 avec WebGL a chargé le client de production et le duel HTTP du serveur de développement. Deux onglets ont négocié WebRTC et la version de règles 22. L’invité rouge a choisi une cible dans la roue à la souris. L’hôte a accepté, publié la phase de préparation et comptabilisé les dégâts à la reprise. La répétition du paquet a rendu le même accusé côté hôte. Après deux votes de revanche, l’invité a conservé le camp rouge et a donné une nouvelle charge par appui long tactile simulé. Une charge donnée directement par l’hôte est aussi entrée en préparation. Les deux options d’emprises de la console ont activé le calque côté hôte.
- **Salon public.** Deux onglets Chrome ont rejoint une invitation PeerJS Cloud depuis le jeu servi en HTTPS local. Le canal binaire a transmis la version 22 et les instantanés de préparation. Une charge rouge a abouti à des dégâts calculés par l’hôte. Dans les instantanés de développement, la suspension des vagues est représentée par `null`, une valeur que PeerJS peut encoder.
- **Rejouer le duel local.** Lancer `node dev/admin/server.mjs`, créer un salon, puis rejoindre l’invitation dans un autre onglet. Mettre la partie en pause dans la console. Générer un Bloc bleu à (10, 30) et une cavalerie rouge à (10, −30). Dans l’onglet rouge, ouvrir la roue par clic droit ou appui long, sélectionner la charge et toucher ou cliquer le Bloc. Vérifier la préparation en pause, puis reprendre pour observer l’impact et la récupération. Après la revanche, vérifier le retour du temps à ×1 et répéter la charge côté rouge. Activer les cases **Unités** et **Escouades** côté hôte.

### Contrôles sur appareils et auprès des joueurs

- Jouer le parcours sur un téléphone physique, avec un duel sur deux appareils via PeerJS Cloud. Observer le choix de cible au doigt, la réception des ordres et les délais de transport entre appareils.
- Chronométrer le rendu à 100 unités sur le téléphone de recette. Le budget est de 33 ms par image. Relever les appels de dessin et la fluidité de la lecture réseau.
- Demander à cinq observateurs de reconnaître la cavalerie à sa locomotion, en masquant les sprites distinctifs. Le seuil attendu est de quatre reconnaissances sur cinq. Relever aussi la compréhension de la roue et des refus.
