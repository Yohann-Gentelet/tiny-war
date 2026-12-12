# Architecture technique proposée

**Repères de lecture.** La proposition initiale s’appuie sur le code de `e55c94b`. Les sections sur le [guidage de foule](#guidage-de-foule-et-traversée-bloclibre) et l’[attaque coordonnée](#attaque-coordonnée-des-bataillons) décrivent des mécanismes intégrés depuis. Pour une extension, suivre le [contrat du moteur de déplacement](../design/movement-engine-architecture.md).

L’hôte connaît les réserves, les obstacles, les positions et les dégâts. Il peut donc décider du placement et de la cohésion à partir des mêmes données. Le navigateur invité utilise le calcul de placement pour l’aperçu puis affiche le résultat reçu. Les deux modes multijoueurs passent par les mêmes commandes de jeu. [Réception des commandes](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/app.js#L168) · [Boucle de simulation](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/app.js#L312)

## Données et responsabilités

| Composant | Proposition |
|---|---|
| Catalogue pur dans un futur `dist/formations.js` | Décrire unités compatibles, places relatives et coefficients. Recevoir rayon et effectif du moteur. Garder les calculs indépendants de Three.js et du DOM. |
| Réserve dans `game.js` | Lire la tête de file avec `squadCount`, y compris un lot numérique ancien. Employer son effectif réel et le niveau de la maison au dépôt. |
| Escouade en bataille | Conserver identifiant, camp, type, ordre, ancre et état de groupe. Employer un compteur de groupes distinct du compteur actuel des unités et flèches. |
| Figurine | Conserver l’identité de l’escouade et une place stable. Les places idéales sont dérivables du patron. Les positions physiques continuent de figurer dans l’état partagé. |
| Vue | Relire positions et états du moteur pour l’empreinte, la désorganisation et l’inspection. Le calcul de statistiques effectives laisse intacts les objets partagés renvoyés par `troopStats`. |

## Du point visé à la pose

1. Une fonction pure `previewDeploy(...)` calcule le résultat avec la réserve courante, le rayon, l’orientation du camp, le tiers de déploiement, les châteaux et les figurines. Elle fournit les places ou le motif du refus. Libre conserve son placement par anneaux. Les patrons nommés exigent que toutes leurs places tiennent après recentrage aux limites.
2. Étendre `deploy(s, team, x, z, type, hold, formation='free')` tout en conservant le retour booléen et les anciens appels. Sur l’hôte, refaire le calcul au moment de la commande. Consommer le lot et créer son groupe uniquement après réussite. Le retour envoyé à l’interface porte le résultat motivé.
3. Envoyer la formation avec l’ordre de dépôt et lier la réponse à un identifiant de commande. Déduire le camp de la connexion. Traiter un ordre dupliqué une seule fois. À la revanche, réinitialiser la sélection, les commandes en attente et les caches visuels associés aux identifiants. [Placement dans `e55c94b`](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/game.js#L95) · [Pose depuis l’interface](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/app.js#L183)

## Déplacement, engagement et dégâts

Regrouper les membres par escouade en une passe par pas de simulation. En marche, l’ancre guide les membres vers des places souples à vitesse bornée. Pour une ligne de soldats, distinguer la détection d’une cible de l’engagement local qui autorise à quitter sa place. Les détours, le contact avec le château et la séparation physique restent prioritaires. Garder les trous après les pertes et supprimer le groupe au départ de son dernier membre. [Détours](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/game.js#L163) · [Collisions](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/game.js#L190)

Lors d’une scission, l’hôte répartit les membres entre deux groupes, chacun avec son ancre. Pour une fusion, l’ordre du joueur désigne deux escouades. Au traitement de l’ordre, l’hôte vérifie qu’elles existent encore, sont distinctes, appartiennent au joueur, sont toutes deux hors combat et remplissent les conditions de type, de formation et de voisinage. Si l’ordre est accepté, il rattache leurs membres à un seul groupe. Dans les deux cas, chaque figurine vivante appartient à exactement une escouade et conserve son identifiant, son niveau, ses PV et son délai d’attaque. Une flèche en vol peut ainsi atteindre sa cible après le changement de groupe. Transmettre les nouvelles appartenances dans le même instantané que les groupes correspondants.

Dans `e55c94b`, le calcul des pertes agrège toutes les sources avant la résistance. Pour appliquer la protection du Bloc, distinguer la mêlée des projectiles par cible. Prendre l’état cohérent connu en début de pas. Pondérer la mêlée des membres protégés, ajouter les autres impacts, appliquer une seule fois la résistance du niveau et plafonner aux PV restants. Créditer la perte réelle. Après séparation, calculer la cohésion qui servira au pas suivant. [Résolution du combat](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/game.js#L267)

### Contrat de déplacement pour les futures unités et formations

Le document de référence décrit le cycle mis en œuvre par l’hôte, les contrats entre composants et les conditions d’intégration d’un type ou d’une formation. [Architecture du moteur de déplacement](../design/movement-engine-architecture.md)

## Commandes en bataille et compatibilité

Lors d’un ordre de fusion entre archers, l’hôte vérifie aussi la posture des deux escouades. Si elles sont éligibles, le groupe fusionné conserve leur posture commune.

La V1 introduit `reform(squadId, formation)`. L’hôte contrôle la propriété, la compatibilité des troupes, la fenêtre hors combat, l’espace disponible et l’absence d’ordre déjà actif. Recalculer les places pour les survivants autour de l’ancre actuelle. L’ordre ne recharge ni PV ni délai d’attaque. Un archer tenu ne peut parcourir que le déplacement interne nécessaire. Le modèle visuel doit continuer d’indiquer sa posture correctement.

Versionner les règles entre pairs et expliquer le rechargement requis en cas d’incompatibilité. Revoir les versions des imports et de l’entrée HTML ensemble. Le serveur local sert le site et la signalisation, et les messages du jeu transitent entre pairs. [Transport local](../../dist/peer.js) · [Transport public](../../dist/public-room.js) · [Entrée du site](../../dist/index.html)

## IA et coût

Conserver son économie, ses priorités de maison et sa cadence. À partir de menaces visibles, proposer Ligne face à deux groupes écartés, Bloc pour des soldats face à une menace de mêlée concentrée et Libre dans les autres cas. Si l’ordre nommé échoue, l’IA peut essayer Libre une fois au même point. Les décisions de reformation suivent les mêmes règles que pour un humain. [IA dans `e55c94b`](https://github.com/Yohann-Gentelet/tiny-war/blob/e55c94ba870a51463147ab777b2d08a3fe316179/dist/opponent.js#L3)

La recherche d’ennemis est déjà quadratique. L’index de groupes et les marqueurs par lot évitent d’ajouter une seconde recherche de toutes les figurines pour chaque membre. Mesurer séparément résolution des cibles, séparation, taille et cadence des instantanés, et temps d’image réel. [Références et budgets de validation](08-tests-et-validation.md)

## Guidage de foule et traversée Bloc–Libre

Cette section décrit le moteur implémenté sur `jib`. Le problème venait du plan de contournement par escouade. Le Bloc traitait une Libre alliée comme un obstacle à contourner et le plan pouvait demander à l’escouade traversée de rester à ses positions. Désormais, le Bloc suit son ordre avec ses rangs. Les unités Libres proches anticipent son déplacement, s’écartent vers un flanc accessible et retrouvent la zone de leur escouade après le passage. [`updateAlliedPassages`](../../dist/allied-passage.js) · [`crowdSteering`](../../dist/game.js)

### Choix du modèle

| Approche étudiée | Application au moteur |
|---|---|
| **Steering Behaviors, approche retenue** | Combiner la progression vers un but, la séparation entre voisins, le rappel vers le groupe et l’évitement anticipé. Ces composantes se superposent au déplacement existant et utilisent son index de voisinage. La règle de priorité donne au Bloc le rôle d’obstacle mobile face à la foule. [Craig Reynolds, GDC 1999](https://www.red3d.com/cwr/steer/gdc99/) |
| **Social Force Model** | Le modèle de Helbing et Molnár combine une vitesse souhaitée, des effets répulsifs et des effets attractifs. Cette idée inspire la séparation et le rappel. Une intégration complète des accélérations ajouterait un état dynamique et des paramètres à régler alors que le moteur produit déjà un déplacement borné par pas. [Dirk Helbing et Péter Molnár, 1995](https://doi.org/10.1103/PhysRevE.51.4282) |
| **RVO et ORCA** | L’évitement réciproque raisonne sur les vitesses. ORCA partage par défaut la responsabilité de l’évitement entre les deux agents et résout un petit programme linéaire par agent. Dans Tiny War, un rang se déplace comme un ensemble et possède la priorité face à une foule. Le choix du guidage local permet de garder ces contraintes dans le solveur de contacts existant. [Optimal Reciprocal Collision Avoidance](https://gamma-web.iacs.umd.edu/ORCA/) |

### Représentation et ordre d’exécution

- **Libre** dispose d’un patron en quinconce pour trouver ses positions au déploiement. L’écart de référence est `freeSpacing(r) = 2r + 0,34` tuile. En bataille, l’identité et l’ordre restent attachés à l’escouade et les membres utilisent leurs positions physiques. Le moteur laisse `squad.slots` indéfini pour Libre. [`formations`, `freeSpacing`](../../dist/formations.js) · [`deploy`](../../dist/game.js)
- **Bloc et autres comportements rigides** utilisent le marqueur `group.rigid` du pas courant. Il couvre les formations rigides du [catalogue](../../dist/formations.js) (Bloc et Mur de boucliers), l’escorte de boucliers, les piques en cours de plantation ou plantées et les équipes de longbow stationnaires. Un Bloc garde son ancre et ses places relatives. Le mouvement d’une Libre n’a pas besoin de connaître la spécialisation de l’allié qui la fait céder. [`passageIntent`](../../dist/game.js) · [`advanceAnchor`](../../dist/game.js)
- **État d’exécution**. `squadRuntime` contient les détours par escouade, les cibles de retour aux rangs et, pour une Libre au repos, le centre de retour `crowdHome`. `softPassages` indexe les croisements souples par paire dans la partie. `crowdRoutes` peut mémoriser deux coins de détour par unité. Ces caches utilisent des `WeakMap`. Les données propres au pas, comme l’empreinte `rigidArea`, sont portées par le groupe de simulation. Un nouvel ordre de mouvement invalide les détours individuels et le retour à l’ancienne zone. [`squadRuntime`](../../dist/game.js) · [Croisements souples](../../dist/allied-passage.js) · [`applyRedirect`](../../dist/game.js)

À chaque pas de 50 ms de la boucle du jeu, `fight` établit le voisinage, les positions de groupe et les intentions. `updateAlliedPassages` permet ensuite aux rangs de poursuivre leur marche normale lorsque la Libre peut céder. Les ancres avancent, puis les unités proposent leurs mouvements individuellement. Le moteur vérifie les contacts entre rangs avant de les appliquer, résout le combat puis sépare physiquement les survivants et actualise l’état des escouades. L’hôte exécute ces calculs. L’invité reçoit les positions et les appartenances dans l’instantané ordinaire et les places idéales en sont retirées. [`tick`](../../dist/app.js) · [`fight`](../../dist/game.js) · [`snapshot`](../../dist/game.js)

### Comment une Libre libère la trajectoire d’un Bloc

1. **Prévoir l’espace occupé.** La première unité Libre qui examine une formation rigide voisine déclenche le calcul de son empreinte pour ce pas. `rigidFootprint` projette les membres vivants et leurs rayons dans un repère centré sur l’escouade. L’axe avant suit en priorité le déplacement effectif de l’ancre, puis l’objectif de marche, puis l’axe Z au repos. Pour un point relatif `(x, z)` et une direction unitaire `(dx, dz)`, ses coordonnées sont `avant = x*dx + z*dz` et `latéral = x*dz − z*dx`. L’empreinte est prolongée vers l’avant selon sa largeur, jusqu’à 5,5 tuiles et dans la limite de la distance connue à l’objectif. Si l’ancre bouge encore sans objectif exposé, le code utilise une distance de référence de 2,2 tuiles. Au repos, le prolongement vaut zéro. [`rigidFootprint`](../../dist/game.js)
2. **Laisser chaque unité choisir un flanc.** `yieldToRanks` élargit l’empreinte du rayon de l’unité Libre, avec une marge de 0,18 tuile latéralement et 0,22 en profondeur. Une unité déjà dans l’empreinte prolongée vise le bord latéral le plus proche, avec 0,05 tuile de dégagement. Si le trajet est fermé par le terrain ou le bord de la carte, elle essaie l’autre côté. Une unité située en dehors peut contourner le rectangle par ses coins lorsque son chemin le coupe. Si plusieurs formations sont proches, le premier choix valide est départagé par la proximité longitudinale. `passageFits` vérifie les segments contre l’empreinte des châteaux et des barricades, agrandie du rayon de la figurine. [`yieldToRanks`](../../dist/game.js) · [`passageFits`](../../dist/game.js)
3. **Retrouver sa zone ou reprendre son ordre.** Une Libre en marche rejoint la destination déjà commandée. Une Libre immobile mémorise le centre de sa zone avant de céder et y revient dans un rayon de confort de `0,48 × freeSpacing(r) × √effectif`. Une unité qui devrait recouper le passage d’un rang en mouvement attend sur son côté. Si le retour direct coupe un Bloc à l’arrêt et que la destination est accessible, elle peut contourner par un coin. Ce retour porte sur une zone commune. Chaque unité conserve le choix de sa position finale. [`command`, `crowdHome`](../../dist/game.js)

### Séparation, cohésion et franchissement

`crowdSteering` écarte les voisins de la même escouade présents à moins de `freeSpacing(r) + 0,08` tuile. Le rappel vers le centre s’active au-delà de `freeSpacing(r) × (0,65 × √effectif + 1,2)` et s’efface pendant un détour par un coin. `moveTroop` mélange cette correction à l’avancée vers le but, borne le déplacement à la vitesse autorisée et valide le segment modifié. À l’approche du ralliement, la correction garde une composante de progression pour éviter que les derniers arrivants restent bloqués par les premiers. [`crowdSteering`](../../dist/game.js) · [`moveTroop`](../../dist/game.js)

Pour un château ou une barricade, `crowdDetour` réemploie le détour rectangulaire. Chaque coin reçoit un coût lié aux alliés de la même escouade dans un rayon de 5 tuiles. Une ouverture chargée devient moins intéressante qu’un flanc accessible. Le détour retenu est conservé tant que le but reste proche de celui enregistré et que le tronçon suivant est praticable. [`crowdDetour`](../../dist/game.js)

Entre formations souples alliées, `updateAlliedPassages` suit les croisements par paire. Plusieurs contacts peuvent concerner une même escouade. Sur des trajets presque parallèles, les rangs suivent leur ancre habituelle et leurs places se décalent selon le contact le plus proche de chaque figurine. À un angle marqué, chaque escouade prend son propre axe de marche pour guider l’évitement latéral. Une Libre réagit aux individus proches sur cet axe. Les ordres et les ancres continuent d’avancer pendant ces ajustements.

Une escouade à rangs déjà immobile au début du contact mémorise ses places nominales accessibles. Elle reprend ces places après la fin de ses contacts et termine son retour à 0,025 tuile ou moins de ses cibles. Un contact souple est réévalué chaque pas, notamment lors d’un changement d’objectif, d’orientation ou de places. Les détours préparés autour d’un obstacle rigide gardent leur suivi par étapes et peuvent être abandonnés après 2,5 s sans progrès suffisant. [Préparation et suivi](../../dist/allied-passage.js) · [`restorePositions`, `recoveryPositions`](../../dist/allied-passage.js)

### Priorités de collision et limites

- **Libre face à un rang rigide.** La séparation vise la somme des deux rayons. Pour deux membres d’escouades alliées distinctes dont une seule est rigide, la correction de contact est appliquée à l’unité souple. Une Libre rendue rigide par son rôle conserve la priorité de séparation et continue d’avancer. Pour une formation à rangs rigides, `stopBlockedRanks` peut suspendre le déplacement du groupe et revenir à son ancre précédente si une trajectoire de membre rencontre un autre rang rigide ou un allié déjà en train de combattre. Le contournement préparé reste disponible pour les rangs. [`separateUnits`](../../dist/game.js) · [`stopBlockedRanks`](../../dist/game.js)
- **Croisement souple.** Le facteur `0,88` s’applique à la somme des rayons pour deux alliés d’escouades distinctes partageant un passage actif, quand les deux groupes sont souples et qu’aucun ne combat ou ne subit de dégâts pendant le pas. Si une seule escouade avance, l’escouade immobile absorbe 75 % de la correction. Les ennemis, les rangs rigides et les unités d’un même groupe restent hors de ce mécanisme. La reformation peut réduire séparément la distance de contact entre membres d’un même groupe. [`separateUnits`](../../dist/game.js)
- **Terrain et cas saturés.** Un flanc fermé est écarté et un retour qui couperait un rang peut être différé. La recherche d’itinéraire reste locale, ce qui limite la couverture des parcours avec plusieurs obstacles successifs. En foule saturée, des contacts résiduels peuvent subsister à la fin d’un pas malgré les itérations supplémentaires du solveur. [`rectangleDetour`](../../dist/game.js) · [`separateUnits`](../../dist/game.js)

### Validation et coût observé

L’index des unités utilise des cellules de 8 tuiles. L’évitement réutilise les voisins déjà récupérés pendant le pas et l’empreinte rigide est calculée au plus une fois par groupe dans ce pas. La recherche de nouvelles rencontres s’exécute toutes les 0,25 s et filtre les couples par leur emprise. En présence d’une catapulte, `separateUnits` adapte la taille des cellules de contact (`cellSize`) au diamètre de l’engin. Le solveur effectue au plus six itérations ordinaires. Sur un contact résiduel détecté lors d’une traversée ou d’un écartement devant un rang, il peut monter à vingt itérations au total sur les seules cellules voisines. [`unitNeighbors`](../../dist/game.js) · [Recherche de passages](../../dist/allied-passage.js) · [`separateUnits`](../../dist/game.js)

**Résultats historiques.** Les essais ci-dessous accompagnent la correction des croisements successifs (`e9be560`).

- **Tests.** La suite comptait alors 106 tests. Les nouveaux scénarios vérifient la progression sur chaque demi-seconde échantillonnée et le retour en formation après les contacts. Ils couvrent deux Lignes immobiles sur un seul trajet, une Ligne sollicitée par deux groupes mobiles, les croisements de face et à angle droit, le dépassement et le changement de formation. Les régressions Bloc–Libre couvrent notamment une Libre de 60 soldats au bord du terrain. Les essais en navigateur local couvrent une traversée Bloc–Libre et une Ligne de soldats traversant deux Lignes d’archers immobiles. [Tests de traversée](../../tests/tactical.test.mjs)
- **Mesures Node 24.22.3.** Le 95e percentile du pas de simulation est de **3,0 ms** dans le scénario mixte à 600 unités et de **13,4 ms** avec cinq traversées Bloc–Libre simultanées. Le cas ciblé utilise cinq couloirs centrés sur X = −24,5, −12,25, 0, 12,25 et 24,5. Chacun contient 40 soldats en Bloc et 80 soldats en Libre à l’arrêt, avec les vagues automatiques désactivées. Les Blocs démarrent à Z = 48, les Libres à Z = 33 et le ralliement des Blocs est à Z = 20. Quatre essais sont mesurés après un essai de chauffe, sur les pas 90 à 309 de chaque essai, avec un pas de 0,05 s. Les chronos portent sur `step`, hors rendu et réseau. L’épreuve de cinq traversées est une mesure ponctuelle. [Banc de mesure du scénario mixte](../../tests/tactical-benchmark.mjs)

Depuis la racine du dépôt, rejouer la suite et le banc standard.

```powershell
node --test
node tests/tactical-benchmark.mjs ../dist/game.js free 11 --extended
```

## Attaque coordonnée des bataillons

L’hôte utilise le même ordre de bataillon pour l’attaque par sélection et pour le glisser-déposer sur une escouade ennemie. Un trajet peut alterner ralliements et points d’attaque. L’ordre continue à l’étape suivante après l’engagement et la reformation. Une escouade indépendante continue de traiter ses ordres avec le ciblage ordinaire. [`attackSquads`, `updateLinkedAttacks`](../../dist/game.js)

### Objectif et attribution

Si la cible fait partie d’un bataillon, l’objectif comprend les escouades qui y appartiennent au moment de l’ordre. Le moteur suit aussi les escouades qui portent encore l’identifiant de ce bataillon, par exemple après une fusion adverse. L’élimination de l’escouade cliquée laisse les autres membres dans l’objectif. Une escouade ennemie indépendante ou une vague de milice forme un objectif unique.

Le moteur applique ces priorités à chaque attribution.

1. **Garder les attributions vivantes.** Une escouade garde sa cible tant qu’elle existe. La disparition d’une cible libère uniquement les escouades qui la poursuivaient. Les attributions encore valides comptent dans la charge des cibles.
2. **Estimer le temps jusqu’à portée.** Le coût part de la distance entre centres, diminuée de la portée de l’attaquant et du rayon du groupe adverse, puis divisée par la vitesse de marche de l’attaquant. En cas d’obstacle, l’estimation utilise le premier détour du moteur et ajoute deux secondes au coût. La cavalerie bénéficie d’un avantage de deux secondes contre les archers, cohérent avec son bonus de dégâts.
3. **Répartir l’effort.** Les attaquants encore libres passent par coût minimal croissant, puis par identifiant d’escouade. Chaque cible déjà attribuée reçoit une pénalité de huit secondes par attaquant. Une escouade peut donc renforcer un engagement proche quand partir vers une autre cible coûterait davantage. Le clic initial ajoute une préférence de 0,05 seconde à sa cible et l’ordre des escouades côté hôte départage les égalités restantes.

[`attackApproachCost` et `assignLinkedTargets`](../../dist/game.js) servent à répartir les escouades. Le déplacement réel continue d’utiliser les détours et collisions du moteur. L’estimation utilise le premier détour disponible et peut sous-estimer un parcours fermé par plusieurs obstacles. Le choix de garder une cible vivante privilégie la stabilité quand les adversaires bougent. Un nouvel ordre du joueur reste prioritaire.

### Approche, contact et reformation

- **Approche.** Le moteur translate la disposition initiale du bataillon vers l’avant de l’objectif, avec une marge de quatre tuiles. Il actualise cette destination au plus toutes les 0,65 seconde. Les escouades reprennent l’allure commune de Link, plafonnée par la plus lente. Le premier contact, l’arrivée d’une escouade près de sa position d’approche ou l’absence de point d’approche praticable déclenche la poursuite, pour que les autres escouades puissent engager sans attendre un alignement exact.
- **Contact.** Chaque escouade poursuit sa cible via le système de combat existant. Les formations souples laissent leurs membres se déplacer vers les cibles accessibles. Un ennemi au contact peut être traité en priorité si la cible attribuée est hors de portée. Le Bloc continue de s’appuyer sur son ancre et ses rangs. Quand le front est à portée, l’ancre s’arrête et les membres sans cible à portée restent dans leurs rangs. Les collisions, dégâts et spécialisations restent gérés par le moteur ordinaire.
- **Retour en formation.** Une fois l’objectif éliminé et les survivants sortis du contact, le moteur translate les positions d’origine autour du centre des survivants. Il cherche une emprise libre pour l’ensemble jusqu’à dix tuiles autour du point souhaité, dans huit directions. Si l’espace est temporairement occupé, il retente après une seconde. Les rangs qui ont subi des pertes sont recalculés pour l’effectif restant. La Libre retrouve sa zone par le guidage de foule. Le moteur reprend l’étape suivante lorsque les escouades ont retrouvé leurs positions et leurs rangs.
- **Interruption.** Un ralliement remplace l’attaque. Délier une escouade la retire de l’attaque commune et lui donne un ralliement local. Les escouades qui restent liées poursuivent le plan. La scission d’une aile et le regroupement automatique sont suspendus pour les escouades qui exécutent l’attaque ou sa reformation.

Les tests automatisés couvrent l’ordre envoyé à l’hôte par un invité, la répartition sur deux cibles, la poursuite après la perte de la cible initiale, la reformation après une perte et la reprise ou le remplacement d’un trajet. [Tests d’attaque de bataillon](../../tests/tactical.test.mjs)
