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

Les [six scènes de défense](combat-defense.mjs) séparent l’orientation, la disparition des places et la désignation de la victime d’une flèche.

| Situation | Constat reproductible à `baf6777` | Point de contrôle pour la suite |
| --- | --- | --- |
| Piquier de niveau 3 et cavalier à 7 tuiles | Pique installée à 1,25 s. Le cavalier est orienté vers elle et reçoit un ordre d’attaque ordinaire. Face et dos donnent le premier coup après 1,50 s et une perte de 9,2 PV. De dos, le piquier pivote de 180° pendant le pas de frappe. | Distinguer réaction au flanc et interception frontale. Le temps d’étourdissement restant en fin de pas vaut 1,15 ou 1,20 s selon l’ordre de création. |
| Deux pertes aux places 4 et 5 du premier rang, puis du second dans une scène séparée | Après 50 ms et 3 s, les 16 survivants gardent leurs affectations et les deux positions restent vides. La Ligne reste déclarée cohérente dans les deux cas. | Préserver l’identité des survivants. Mesurer séparément la cohésion et l’occupation réelle à moins d’un demi-espacement du centre de chaque place initiale. |
| Un archer à 9 tuiles, trois fantassins et un porteur interposé à 1,4 tuile | Tir unique à 0,05 s, impact à 0,70 s, perte de 2,838 PV. Sans escorte, le fantassin central est touché. Avec escorte, le porteur reçoit le coup. | Préserver la cible initiale et le décompte unique des dégâts. Tester à nouveau l’interposition à la suppression de l’ordre d’escorte. |

Une seconde après l’impact, sans escorte, le centre des trois fantassins a avancé de 1,64 tuile. Avec escorte, il reste en place et le porteur avance de 1,39 tuile. Le rapport distingue le déplacement de l’état d’engagement, car une unité peut être déplacée par ses voisines.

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
