# Console de développement Tiny War

Lancer `node --watch dev/admin/server.mjs`, puis ouvrir [le jeu de développement](http://127.0.0.1:4174/). Le serveur écoute sur `127.0.0.1` et accepte la variable `PORT`. Le mode `--watch` redémarre le serveur quand son code change. Actualiser la page pour charger la nouvelle version. Ouvrir **Console de développement** en bas à gauche. Le panneau se trouve dans l’onglet hôte, en solo ou en duel HTTP entre onglets sur la même machine.

## Utilisation

Les onglets en haut de la console donnent accès aux réglages de **Temps**, **Carte**, **Troupes** (maisons et escouades), **Plateau** (tours, hitbox, protection et tir), **Camps** (contrôle des camps en solo) et **Village** (profil local). Utiliser les flèches gauche et droite pour passer d’un onglet à l’autre au clavier.

Dans **Village**, modifier la graine, les marques de service, la recherche, le niveau de la maison des archers, les provisions et les exercices terminés, puis cliquer sur **Enregistrer le profil**. Le jeu applique les changements au village de cet onglet et aux prochains départs en solo. **Préparer un nouveau profil** remplit le formulaire avec une nouvelle graine et les valeurs de départ. Le profil est stocké dans le navigateur à l’adresse de développement.

## Terrain d’essai

Chaque manche démarre au **printemps**, à **midi**, sous un ciel **dégagé** avec **0 % de neige**. L’heure du jour est figée et la simulation tourne à vitesse normale. Ces conditions sont rétablies à chaque relance, même si tu as choisi une autre carte.

La carte par défaut (graine `11248107`) offre plusieurs zones pour comparer des essais en solo. Les coordonnées sont celles de l’onglet **Troupes** et restent identiques quand la caméra change de camp.

- **Batailles en plaine** — le rectangle central de X −70 à 70 et Z −40 à 40 est plat, sans arbre ni eau. Par exemple, place les Bleus en (0, 20) et les Rouges en (0, −20).
- **Contournement** — un escarpement coupe le trajet direct de (−100, −45) à (−100, −10). Les deux extrémités sont praticables.
- **Visibilité et relief** — un bois se trouve près de (85, −30) et une rivière passe près de (−145, 35).

Chaque nouvelle partie commence avec toutes les maisons des deux camps au niveau 3, sans spécialisation, et cinq lots en réserve par type. Les cases des tours et des hitbox sont décochées au début de chaque manche. Le camp rouge est sous contrôle manuel en solo.

Dans **Temps**, choisir **Printemps**, **Été**, **Automne** ou **Hiver** pour modifier immédiatement la végétation, le parcours du soleil et les températures de la partie. **Aléatoire** reprend la saison associée à la graine actuelle pour la manche en cours. Le changement de saison conserve les unités, l’heure et la neige au sol.

Dans **Carte**, **Graine actuelle** affiche l’identifiant de la carte. Saisir un entier de 0 à 4 294 967 295 dans **Graine de la carte**, puis cliquer sur **Relancer sur cette carte** pour démarrer une partie sur le terrain correspondant. Un message confirme la graine chargée. La même graine et la même saison reproduisent les variétés et les couleurs des fleurs. Le même terrain est réutilisé pour les manches suivantes dans cet onglet. Vider le champ et relancer rétablit le terrain d’essai. Les autres graines utilisent le relief ordinaire du jeu. En duel local, l’invité suit le changement de saison ou le redémarrage de l’hôte. Avant la première partie, fermer la fenêtre de choix de l’adversaire pour accéder à la console, puis rouvrir le menu du jeu.

En solo, cliquer sur **Blue ⇄** ou **Red ⇄** en haut à gauche pour changer de camp. Le raccourci est disponible quand les deux camps sont en contrôle manuel. Il fonctionne aussi au clavier et au toucher. Le camp sélectionné dans **Troupes** reste indépendant.

Pour les deux camps en solo, déposer une carte sur tout terrain libre ou saisir les coordonnées dans **Troupes → Terrain libre**. La formation entière doit tenir sur le terrain et respecter les collisions. Les boutons de déploiement des tours conservent leurs règles. En duel local, chaque joueur garde son camp et ses zones de déploiement.

Dans **Troupes**, les escouades générées ou déployées depuis la réserve restent sur place comme celles des joueurs. Donner un ordre séparé pour les déplacer.

Dans **Plateau**, **Toujours afficher les troupes des deux camps** révèle les unités des deux camps, y compris derrière le relief et les arbres, dans l’onglet hôte. L’option est activée à l’ouverture du jeu et conserve son réglage entre les manches. Le ciblage manuel reste limité aux ennemis visibles par le camp contrôlé. La visibilité des unités pour les combats, l’IA et l’invité suit les règles habituelles.

Les cases **Unités** et **Escouades** de la section **Hitbox** affichent indépendamment les rayons de collision en cyan et les emprises des escouades au sol en orange. L’affichage est local à l’onglet hôte.

Dans **Plateau → Hitbox**, cocher **Relèves** pour suivre les remplacements dans les rangs. Un cercle rose indique une place à combler. Un trait vert la relie au remplaçant choisi. À son arrivée, le cercle passe sur la place qu’il vient de libérer si un autre rang suit. Une place sans trait n’a aucune réserve affectée. L’affichage se limite au camp contrôlé si **Toujours afficher les troupes des deux camps** est décoché.

Pour l’essayer, placer 18 fantassins en **Tenir** sur six files et trois rangs, puis leur opposer une Ligne avec un ordre d’attaque. Passer à **×0,25** et observer une perte centrale. Le deuxième rang rejoint le front puis le troisième comble le vide au deuxième rang. Comparer avec un seul rang en élargissant la formation avant le contact. Les [scénarios automatisés](../../tests/README.md#relèves-de-linfanterie) permettent de répéter exactement les mêmes pertes.

Pour le **Cercle**, resserrer 44 fantassins en **Tenir** sur trois anneaux et disposer des archers adverses d’un seul côté. Une fois les réserves proches épuisées, suivre un remplaçant venant du côté opposé. Le trait vert indique sa destination. Le soldat longe son anneau pour contourner le centre. La place reste vulnérable pendant ce trajet.

Dans **Temps**, les boutons règlent directement la vitesse de simulation, de **Pause** à **×20**. Le bouton actif est surligné. Utiliser les flèches du clavier pour changer la vitesse quand un bouton a le focus. La pause arrête l’horloge, les déplacements, les combats et les décisions de l’IA. Les commandes restent disponibles. Le réglage s’applique à toute la partie, y compris à l’invité en duel local. Chaque nouvelle manche revient à ×1. Le menu du jeu continue aussi à suspendre la partie solo.

**Ouvrir le journal de combat** affiche les événements enregistrés chez l’hôte, même lorsque la fenêtre était fermée. Chaque impact indique l’attaquant, la cible, les dégâts de base, les bonus ou malus et leurs causes, la résistance, la réduction cumulée par la défense et les PV réellement perdus. Les coups résolus ensemble sont détaillés sous la perte totale de la cible. Les dégâts excédentaires, interceptions, tirs manqués et tirs dont la cible a disparu sont distingués. Le journal conserve les 1 000 derniers événements de la manche. Il permet de filtrer, parcourir ou effacer ces événements.

### Essais de formations

Dans **Plateau → Essais de formations**, choisir une scène puis **Relancer en solo sur le terrain d’essai**. Cette commande **remplace la partie solo** et rétablit la carte d’essai. Elle est indisponible en duel. La caméra cadre le centre, les repères **Unités** et **Relèves** sont activés et la simulation est en pause. Dans **Temps**, cliquer sur **Avancer de 50 ms** pour examiner un seul pas ou choisir **×0,25** pour suivre le combat. Le temps affiché à côté du bouton est celui de la simulation. Les boutons de vitesse existants fonctionnent aussi en duel, le pas manuel est réservé au solo.

| Scène | Observation à reproduire |
|---|---|
| Deux contre un | Un fantassin rouge reste de face pendant que son voisin contourne le garde bleu. Le garde conserve sa position. |
| Percée | Les deux rouges ont reçu une attaque explicite. Le garde central a 1 PV. Le premier pas ouvre la place. Au douzième pas en Assaut, le premier rouge est dans la tolérance de la place et la réserve bleue lui barre le deuxième rang. Relancer en Engager et Tenir. Une attaque explicite reste possible dans les trois postures. |
| Relève | Comparer les départs à 3, 1,4 et 1,05 tuiles. La relève ferme le front, rencontre l’ennemi en chemin ou reste derrière un ennemi déjà entré. Dans ces essais et ceux du cavalier seul, les armes sont en récupération pendant 100 s pour isoler les contacts. |
| Cavalier | Le cavalier vise l’archer derrière cinq gardes. Comparer un front intact, une perte et trois pertes. Les essais automatisés élargissent ce même front à neuf gardes. |
| Plaine, Passage et Aile | Opposer 16 fantassins de chaque camp. Comparer Ligne et Bloc en Tenir dans la plaine puis dans un goulet de 2,32 tuiles. Pour l’aile décalée, les défenseurs bleus sont en Engager. Suivre ceux qui frappent derrière leur cible. |
| Feu frontal, Feux croisés et Pivot | Les six archers visent le même soldat. Activer **Zone de protection des boucliers**. Comparer le Mur et le Cercle de 18 porteurs. Le pivot commence à 2,10 s. Distinguer couverture possible et interception dans le journal. |
| Obstacle | Douze archers contournent une barricade. Comparer les arrivées en Ligne, Libre et ordre dispersé. Activer **Portée de tir** au repos. Le banc automatique ajoute une cible à 16 s pour mesurer la première salve. |
| Charge, Passage monté et Piques | Les neuf montures partent avec la même distance d’élan disponible. Rejouer en Ligne, Colonne et Coin. Le passage est un ralliement. Les deux essais de piques démarrent à 2 s, installation terminée. Utiliser les repères de cavalerie et le journal pour vérifier les impacts. |

Les [scènes](formation-scenes.js) emploient des lots temporaires, les ordres du jeu et des états initiaux contrôlés, dont les pertes et les orientations de flanc. Les séquences d’installation des piques et de préparation du pivot passent par les pas du moteur. La console conserve le tir aléatoire du jeu. Pour les comparaisons chiffrées, utiliser les [bancs à graine fixée](../../tests/README.md#formations-sans-recul-individuel).

### Recul individuel

Dans **Plateau → Recul individuel · expérience**, choisir la même **Situation** puis lancer successivement **7A · Sans recul** et **7B · Avec recul**. Chaque bouton remplace le solo, centre la caméra et met la partie en pause. Le choix de situation prépare le prochain essai. La version et le nom de la scène en cours restent affichés dans **Plateau** et **Temps**. Le duel ne propose aucun lancement. **Nettoyer le plateau**, relancer une partie normale ou ouvrir un essai de formations termine l’expérience.

1. Choisir **Défenseur isolé**. Dans **Temps**, avancer sept fois de **50 ms**. Comparer la place du bleu par rapport aux deux rouges. Continuer à **×0,25** pour observer les frappes et le maintien du poste.
2. Rejouer **Appui de face**, **Appui de côté** puis **Trois rangs**. Le deuxième bleu est placé à 1,40 tuile dans les trois cas. Cette distance laisse un pas libre. Comparer avec les rangs réels de la Ligne et du Bloc, plus serrés.
3. Dans **Attaque de flanc**, le garde commence tourné de côté. Dans **Dos au mur**, la barricade ferme le recul. **Pont simulé** reproduit un passage de 2,40 tuiles entre deux barricades. Le jeu ne possède pas de pont natif.
4. Dans **Percée vers la réserve**, surveiller le premier rouge à franchir le front et distinguer un contournement de l’entrée au centre. Comparer avec **Contact prolongé**, où la récupération des armes dure 100 s pour isoler le mouvement. Dans **Piques face à la charge**, la préparation dure 2 s avant le début de l’essai. Vérifier les impacts avec le journal et les repères de cavalerie.

Avec **Unités** et **Toujours afficher les troupes des deux camps**, un trait rose marque le dernier recul accepté pendant 1,5 s de simulation. Le cartouche indique sa direction. Le compteur détaille le dernier soldat, l’heure, les adversaires au contact, les appuis et la distance réelle. Une absence de recul peut aussi venir d’un obstacle ou d’un ordre en cours. Pour tester la lecture à l’œil nu, masquer **Unités** et **Relèves** avant de lancer le temps puis rejouer avec les repères. Comparer les observations aux [mesures de 7B](../../tests/README.md#expérience-de-recul-individuel).

### Appuis et pression

Le jeu libre et les duels appliquent d’emblée la pression collective et la percée de cavalerie. **Nettoyer le plateau** quitte le mode de comparaison et rétablit ces règles. Le choix **Recul collectif** isole la poussée de l’infanterie avec la charge historique pour reproduire les anciennes mesures.

Sur `test7b`, ouvrir **Plateau → Appuis et pression · solo**. Le menu réunit les [séries A à G](pressure-scenes.js), les [charges de cavalerie H](charge-scenes.js) et les [12 témoins du recul individuel](retreat-scenes.js). Chaque lancement remplace le solo et le met en pause. **7A** conserve le comportement de référence et **7B.1** active le recul individuel. Pour 7B.2, **Pression observée** mesure les efforts sur les trajectoires de 7A et **Recul collectif** autorise les déplacements. Les scènes H comparent directement **7A** et **7B.2 · Percée de cavalerie**. Le panneau historique **Recul individuel** appelle encore 7B.1 « 7B ». Les essais sont indisponibles en duel.

1. Choisir **A3 · Ligne 3×3 contre 3×1**, puis **Frappes → Différées de 100 s**. Décocher **Repères et diagnostic**, lancer **7B.2 · Pression observée** et regarder les files. Essayer de prévoir quelles unités soutiennent le premier rang. Les troupes continuent de poursuivre leur cible même pendant la récupération des armes.
2. Cocher **Repères et diagnostic** et **Toujours afficher les troupes des deux camps**. Relancer la scène, puis ouvrir **Temps** et cliquer une fois sur **Avancer de 50 ms en pause · solo**. Les scènes A à E démarrent à 7,25 s après la mise en place. Le premier relevé apparaît à 7,30 s. Replier la console pour dégager la vue ou sélectionner un autre **Soldat observé**.
3. Suivre la file du rouge entouré de jaune. Le vert relie les appuis admis et le pointillé rose indique un refus expliqué dans le panneau. Le trait cyan montre le cap, le trait orange le contact. Les cercles dorés situent le premier front observé et les blancs le front actuel. Les flèches du cartouche indiquent les deux efforts opposés. Pour alléger la vue, masquer séparément les repères dans **Plateau**.
4. Rejouer **A5** pour opposer deux formations aussi profondes. Essayer **C2** pour voir le deuxième rang se retourner, **C4** pour observer les défenseurs pivoter vers le flanc et **C6** pour comparer la file centrale aux deux autres. Sur **D6**, avancer sept fois de 50 ms depuis le lancement et repérer le moment où le renfort contribue. Passer à **×0,25** pour suivre la suite du combat.
5. Revenir aux frappes **Actives** et relancer la même scène en **7A**, **7B.1** puis **7B.2 · Pression observée**. Comparer les contacts, les pertes et les relèves. Le trait rose plein de 7B.1 matérialise un recul accepté. Dans **Pression observée**, même un bilan positif durable ne provoque aucun pas. **Nettoyer le plateau** termine l’essai.

Le [diagnostic](pressure-view.js) donne l’effort par contact pour une attaque active. Le **net** est la pression moins la résistance. La **persistance** suit ce bilan dans le temps et s’efface à la rupture du contact. Le poids d’un appui inclut ce qu’il relaie du rang suivant. Éviter d’additionner deux fois ce relais. Un contact sans attaque active ou une unité hors chaîne ne fournit aucun pronostic de recul. Les [mesures de référence](../../tests/README.md#pression-collective-en-observation) permettent de contrôler les valeurs après l’essai.

### Recul collectif

Dans **Plateau → Appuis et pression · solo**, choisir **Frappes → Différées de 100 s**. Lancer **7B.2 · Recul collectif**. Pour juger la lisibilité, essayer une première fois sans **Repères et diagnostic**, puis relancer avec les repères. Ce choix persiste entre les versions. Les secondes ci-dessous partent de la fin de la préparation. L’horloge de **Temps** indique déjà 7,25 s à cet instant.

| Situation | À regarder |
|---|---|
| E1 · Deux Blocs | Les quatre rangs rouges font face à deux rangs bleus. Avancer de trois pas de 50 ms pour examiner la première proposition, puis à ×0,25 pour suivre la file entière. Comparer la place occupée par les rouges et la place libérée par les bleus. |
| E2 · Même affrontement au mur | Le deuxième rang est bloqué. Examiner le motif du refus pour le bleu central. Le bilan de pression peut rester positif. |
| E3 · Rangs autonomes | Comparer à E1. Chaque rang est une Ligne commandée séparément. La transmission dépend du placement et du cap. |
| B1 · Neuf contre neuf | Le Bloc rouge concentre ses soldats face au centre de la Ligne bleue en Tenir. Observer le centre puis les ailes à 1, 3 et 5 secondes. Rejouer en **7A** et en **7B.1**. |
| E4 · Réaction des ailes | Reprendre B1 avec les bleus en Engager. Suivre la réaction des soldats aux extrémités et les nouveaux angles de contact. |
| B2 · Douze contre douze | Revenir aux frappes **Actives** et suivre le deuxième rang bleu. Activer les repères de relève pour distinguer l’absence temporaire d’un soldat de la place à reprendre après une perte. |

Les traces roses indiquent les reculs acceptés, les jaunes la progression dans l’espace cédé et les violettes le retour au poste. Elles couvrent 1,5 s de simulation. Consulter **Soldat observé** dans **Temps** ou **Plateau** pour distinguer une proposition, un refus et un déplacement accepté. Le cumul additionne les reculs acceptés du soldat depuis le début de l’essai, même s’il est ensuite revenu à son poste.

Le passage d’un rouge au-delà du front de départ est compatible avec un front bleu encore intact. Vérifier si le rouge a également dépassé un défenseur vivant ou simplement suivi sa file. Voir le [banc du deuxième contrôle](../../tests/README.md#recul-collectif-et-progression).

### Percée du front

Dans **Plateau → Appuis et pression · solo**, choisir **B4 · Bloc 4×4 contre Ligne 16×1**. Différer les frappes, masquer les repères et lancer **7B.2 · Recul collectif**. Dans **Temps**, choisir ×0,5. L’horloge part de 7,25 s. Vers 12 à 13 s, regarder la jonction du centre bleu avec chaque aile. Les quatre gardes centraux sont toujours en vie. Deux rouges peuvent entrer dans les intervalles obliques et se retourner contre les ailes. Rejouer en **7A** puis avec les frappes actives.

Dans le groupe **G · Percée du front**, les deux camps conservent seize soldats. Modifier un seul paramètre par rapport à B4.

| Situation | Ce qui change | À observer |
|---|---|---|
| G1 | Les rouges s’étalent en Ligne sur un rang. | Le front reste droit avant les pertes. |
| G2 | Le Bloc part un quart de tuile à droite. | Les passages peuvent se former à des instants différents. |
| G3 | La Ligne bleue passe de Tenir à Engager. | Les ailes se rabattent et attaquent les appuis du Bloc. |
| G4 | Le Bloc doit d’abord parcourir quatre tuiles. | Les rangs se resserrent pendant l’approche et la percée arrive plus tard. |

Un rouge peut dépasser le front initial tout en restant devant les mêmes défenseurs. Le [banc de percée](../../tests/README.md#percée-entre-deux-défenseurs-vivants) suit le franchissement entre deux voisins vivants. Le retour des gardes exige ensuite un trajet libre.

### Percée de cavalerie

En jeu libre, laisser de l’élan à une escouade de cavalerie indépendante et hors mêlée. Faire un clic droit sur un cavalier sans glisser ou un appui long au toucher. Choisir l’éclair **Charge an enemy squad**, puis cliquer sur un ennemi visible. Une attaque ordinaire ne déclenche pas la percée. Pour retrouver les conditions de H1, déployer les défenseurs sur un seul rang et laisser de l’espace derrière eux.

Dans **Plateau → Appuis et pression · solo**, ouvrir **H · Charge de cavalerie**, choisir **H1** et lancer **7B.2 · Percée de cavalerie**. La charge rouge est déjà ordonnée. Les frappes restent actives. Dans **Temps**, choisir **×0,5** et suivre le compteur **Depuis le départ**. Il exclut le temps de préparation, plus long pour les piques.

| Scène | Observation suggérée |
|---|---|
| H1 · 3 cavaliers face à 9 soldats sur un rang | Vers 3 s, suivre le choc. Vers 5 s, mettre en pause derrière les gardes. Reprendre pour voir la boucle, la ligne se refermer puis les chevaux revenir. Rejouer avec **7A · Sans recul**. |
| H2 · 3 cavaliers face à un Bloc de 5 × 3 | Comparer la place disponible derrière le premier rang et la position des chevaux après la frappe. |
| H3 · 3 cavaliers face à 9 piquiers | Observer l’interception avant le choc et la perte d’élan. |
| H4 · 9 cavaliers face à 17 soldats | Repérer les chevaux qui trouvent un passage et ceux qui restent en mêlée. |

Avec **Repères et diagnostic** et la vue des deux camps, **Plateau** et **Temps** indiquent combien de cavaliers vivants se trouvent entièrement derrière le dernier rang initial, leur centre encore dans la largeur du front. Le total peut redescendre pendant le virage. Le deuxième compteur suit les gardes vivants écartés de leur place initiale. Les dénominateurs sont les effectifs de départ. Le [banc de charge](../../tests/README.md#percée-de-cavalerie) vérifie séparément le passage, le retour et le maintien de la vitesse.

Pour donner un nouvel ordre, prendre le contrôle du camp rouge. Le retour après la boucle reprend l’attaque ordinaire. Une nouvelle charge exige de dégager l’escouade, d’attendre sa récupération et de désigner une cible avec **Charge**. **Nettoyer le plateau** retire les repères de la scène et rend le jeu libre.

### Grandes batailles

Choisir **F · Grandes batailles** dans le même menu. La caméra cadre les deux armées au lancement. Commencer en **Recul collectif** avec les frappes différées et les repères masqués. Dans **Temps**, avancer de trois pas de 50 ms puis reprendre à ×0,25. Rejouer avec les repères de mouvement et le front seuls pour suivre une file.

- **F1 et F2** opposent 36 soldats à 36. Les bleus tiennent une Ligne de 18 files sur deux rangs. En F1, le Bloc rouge de six files sur six rangs attaque le centre. Comparer les six files touchées aux ailes. En F2, les rouges se répartissent sur deux rangs face aux 18 files bleues.
- **F4** reprend F1 avec une barricade au dos des bleus. Sélectionner le même défenseur au centre et vérifier le motif des refus.
- **F3** oppose 108 soldats à 108. Chaque camp aligne trois Blocs de 36 côte à côte. Chaque Bloc rouge reçoit un ordre d’attaque sur le Bloc bleu en face. Observer les deux jonctions entre Blocs, puis relancer avec les frappes actives pour examiner les premières pertes.

Le [banc collectif](../../tests/pressure-comparison.mjs) reprend ces placements et ces ordres avec `node tests/pressure-comparison.mjs --collective F1 F2 F3 F4`.

### Protection et tir

Dans **Plateau → Protection et tir**, les deux options sont indépendantes et décochées en début de manche. Elles suivent les unités vivantes affichées, y compris les adversaires visibles. Elles respectent le réglage **Toujours afficher les troupes des deux camps**.

- **Zone de protection des boucliers** affiche en vert les positions qu’un porteur peut protéger pour au moins une direction de tir admise. Le rectangle plus marqué derrière lui correspond à un tir de face. Pour un tir oblique, le couloir tourne selon l’axe du projectile. L’interception exige une interposition effective au moment de l’impact.
- **Portée de tir des unités à distance** trace les contours bleus et rouges des archers à pied, des archers montés et des catapultes. La portée des archers tient compte du niveau, de la spécialisation, de l’installation de l’arc long, de la marche ou de la garde et du relief. Le contour échantillonne la distance de tir au sol, indépendamment de la visibilité de la cible, de la précision et du temps de recharge.

Pour observer la couverture des boucliers, mettre la simulation en pause et choisir la spécialisation **Shieldbearers** pour les fantassins bleus dans **Troupes → Maison**. Déployer un lot en **Free** ou **Shield Wall** devant des archers bleus en Tenir, face à des archers rouges situés à portée des Bleus. Donner aux Rouges un ordre d’attaque sur les archers bleus. Reprendre à **×0,25** et observer les tirs adressés aux archers dans le journal. Une interception indique **Tir intercepté**, la cible visée et les PV perdus par le porteur. Rejouer avec les boucliers décalés ou tournés de flanc.

Pour une relève sous les tirs, déployer un Mur ou un Cercle de porteurs en Tenir avec des archers alliés à l’abri. Activer **Relèves** et suivre les positions lorsque le premier rang subit une perte. Le trait vert désigne le remplaçant. Sa couverture dépend de son cap et de sa position physique au moment de chaque impact. La [recette automatisée](../../tests/README.md#couverture-des-boucliers) compare le passage des flèches dans une brèche et le retour effectif de la protection. Les porteurs disposent des commandes de déplacement et de formation ordinaires.

Dans **Points de recrutement**, les points illimités et la réinitialisation à 150 concernent le camp choisi dans **Maison**. Les points illimités évitent le paiement sans changer le solde. Le multiplicateur de gain, de ×0,5 à ×5, s'applique aux deux camps. Ces réglages reviennent à leur valeur normale à chaque nouvelle manche.

La section **Débogage de la cavalerie** propose cinq couches indépendantes. Les traces montrent les positions après résolution des collisions et conservent jusqu’à 64 points par cavalier sur les dix dernières secondes simulées. **Conduite sur un pas** trace le vecteur local demandé depuis la position de départ du cavalier. **Vitesse motrice** indique sa vitesse retenue dans le cap final, avec une longueur correspondant à une seconde de déplacement. Les cercles montrent le rayon d’un arc de virage parcouru pendant le pas, lorsque le cavalier a conservé de la propulsion. Un pivot à l’arrêt conserve la trace au même endroit et ne produit aucun cercle. Les libellés de charge reprennent la phase de combat de chaque escouade. Les couches sont visibles uniquement chez l’hôte et ne modifient pas la simulation.

Dans le menu radial d’une escouade contrôlée par l’hôte, **Supprimer cette escouade** retire immédiatement l’escouade et ses unités, sans remboursement. La commande fonctionne aussi pendant la pause. Les projectiles déjà tirés continuent leur course.

Dans **Temps**, décocher **Figer l’heure du jour** pour faire repartir le cycle à l’heure affichée. La recocher pour conserver cette heure pendant que les troupes, le combat et le chronomètre continuent. Le curseur **Heure du jour** et les boutons **Aube**, **Midi**, **Crépuscule** et **Minuit** modifient immédiatement l’éclairage, même en pause. En été, **Aube** règle l’heure à 06:00 et **Crépuscule** à 22:00. Si la case est cochée, l’heure choisie reste fixe. L’invité voit le même éclairage.

Dans **Météo**, choisir **Automatique**, **Dégagé**, **Nuageux**, **Pluie**, **Orage** ou **Neige**. La température initiale et ses limites sont tirées au sort selon la saison. La température évolue ensuite avec l’heure et les conditions. En mode automatique, les précipitations tombent sous forme de neige à 0 °C ou moins. Au-dessus de 0 °C, un tirage de précipitations sur cinq donne un orage en début de manche ou par temps nuageux. Sous la pluie, chaque réévaluation a 10 % de chances de déclencher un orage. Le ciel dégagé dure 14 à 22 minutes de jeu avant une réévaluation et a 50 % de chances de se prolonger. Par temps nuageux, le ciel peut rester nuageux, se dégager ou passer aux précipitations, chacune avec une chance sur trois, quelles que soient les conditions précédentes.

Les modes manuels restent actifs jusqu’au prochain choix et peuvent forcer la pluie, l’orage ou la neige à n’importe quelle température. Revenir à **Automatique** adapte les précipitations en cours à la température et relance un intervalle complet. L’éclairage et les précipitations évoluent progressivement pendant six secondes à chaque changement, même en pause. Passer de **Pluie** à **Orage** permet de voir les traînées plus denses et mieux alignées, ainsi que les éclairs. Le curseur **Enneigement** règle directement la couverture au sol. La neige fond uniquement au-dessus de 0 °C, plus vite sous la pluie que par temps dégagé ou nuageux. Les conditions et l’enneigement sont partagés avec l’invité. [Guide complet de la météo](../../docs/weather.md)

Dans **Plateau**, les tours ouest et est restent verrouillées jusqu’à ce que leurs cases soient cochées. Chaque tour peut être déverrouillée dès le début de la manche. Une tour verrouillée conserve son propriétaire, sa recharge et sa progression de capture. Ces réglages s’appliquent aussi à l’invité et à l’IA.

Chaque manche de développement commence avec les vagues de milice suspendues. Activer l’IA bleue, l’IA rouge ou **IA contre IA** relance automatiquement les vagues des deux camps. La case **Suspendre les vagues de milice** permet de les suspendre puis de reprendre le compte à rebours. La première vague part dès la reprise. Les unités déjà déployées et l’entraînement des maisons continuent pendant la suspension.

Cocher **Mode passif** neutralise les attaques des deux camps et des châteaux, et retire les projectiles déjà en vol. Les troupes gardent leur camp, leurs ordres de déplacement et les collisions entre ennemis. Décocher la case réactive le combat. Le mode passif se désactive à la manche suivante.

1. Choisir le camp et la maison. Le niveau accepte les valeurs de 0 à 10. Les modifications s’appliquent aux futurs déploiements et conservent la réserve et la fraction de formation déjà acquise. Le niveau 0 verrouille la maison, suspend sa formation et remet sa progression à zéro. Une spécialisation peut être remplacée à partir du niveau 3 ou retirée à tout moment. Un retour sous le niveau 3 retire la spécialisation.
2. Utiliser **Ajouter en réserve** pour créer de 1 à 50 lots entraînés. **Générer et déployer un lot** place immédiatement un lot supplémentaire. **Déployer la réserve** consomme le lot le plus ancien. Pour un déploiement hors tour, les champs X et Z permettent de choisir la position. Le château bleu est du côté des Z positifs et le rouge du côté des Z négatifs.
3. Sélectionner une tour ou les deux pour remettre leur recharge à zéro ou rétablir leur neutralité. Les troupes présentes peuvent reprendre la capture normalement. **Nettoyer le plateau** retire les troupes, groupes, projectiles et barricades, et efface les captures en cours. Les propriétaires des tours, leurs recharges, les réserves, les châteaux et les horloges conservent leurs valeurs. La prochaine vague de milice arrive à l’heure prévue.
4. Dans **Camps**, confier indépendamment le bleu et le rouge à l’IA. Quand un seul camp est confié à l’IA, les commandes du jeu passent à l’autre camp. Si les deux camps sont en mode manuel, **Camp contrôlé dans le jeu** permet de choisir le camp. Les boutons **Camp** de la section Maison règlent le camp des actions de l’onglet **Troupes**. Les ordres de la console pour le rouge sont disponibles tant que ce camp est en mode manuel. Une nouvelle manche solo ordinaire remet les deux camps en mode manuel et revient au bleu.
5. Cliquer sur **IA contre IA** pour lancer une partie solo depuis la console ou confier la partie solo en cours aux deux IA. Le titre de la console indique le mode observation. Décocher l’IA d’un camp permet de reprendre les commandes sans relancer la manche.

## Architecture et frontières

- [combat-zones.js](combat-zones.js) trace les protections et les portées sur le canevas de [hitboxes.js](hitboxes.js). Il réutilise les seuils de `shieldTarget` et les calculs de portée du moteur. Seules les unités transmises au rendu sont consultées. Les contours sont projetés sur le terrain et leur cache reste local à la console.

- [combat-instrumentation.mjs](combat-instrumentation.mjs) observe les calculs dans la copie du moteur servie en développement. Le format structuré des événements est séparé du stockage borné dans [combat-log.js](combat-log.js) et de la fenêtre dans [combat-log-view.js](combat-log-view.js), pour permettre de réutiliser seulement les éléments voulus dans un futur mode de jeu.

- [server.mjs](server.mjs) est le point d’entrée de développement. Il sert le jeu depuis `dist/`, ajoute le panneau à la page hôte, interpose des modules et adapte en mémoire l’interface pour distinguer le camp contrôlé du rôle réseau. Les sources de production ne sont pas modifiées. Les parties locales utilisent le gestionnaire HTTP et la signalisation habituels du [serveur de production](../../server.mjs). Le serveur de développement annonce une adresse locale dans l’invitation.
- [training-ground.js](training-ground.js) définit la graine et les limites de la plaine. Le serveur adapte la copie de `terrain.js` avant le calcul des pentes, des rivières et de la végétation. L’hôte, l’invité et le rendu utilisent ainsi le même relief.
- [session.js](session.js) garde la référence du match créé par le moteur et active séparément les décisions de l’IA pour chaque camp. Les modules de production utilisent leurs points d’entrée habituels.
- [actions.js](actions.js) contient les manipulations réservées aux essais. Les quantités de lots, les durées, les spécialisations, les déploiements et les ordres passent par le moteur ou le gestionnaire existant. Les ajustements directs de niveau, de réserve et de plateau sont appliqués dans la simulation de l’hôte. L’invité reçoit les instantanés ordinaires du jeu. Le serveur n’expose aucun endpoint d’administration.
- La publication statique utilise exclusivement le contenu de `dist/`. Le lanceur de production `node server.mjs` sert les fichiers de `dist/` et les routes de signalisation. Il ne charge aucun fichier de `dev/admin/`. Ses exports `serveGame` et `serveAsset` servent uniquement à réutiliser les gestionnaires HTTP, sans dépendance au lanceur de développement.

## Suppression complète

Arrêter le lanceur de développement et supprimer le dossier `dev/admin/`, y compris ses tests et ce guide. Il n’existe ni script npm ni import de production à retirer. Continuer à lancer le jeu avec `node server.mjs` ou `npm start` et à publier `dist/`. Les exports génériques du serveur peuvent rester en place.

Lancer `node --test` pour la suite complète, ou `node --test dev/admin/admin.test.mjs` pour cette console. Les tests comparent notamment le HTML servi en production et vérifient que le serveur fonctionne dans un dossier sans copie de la console.
