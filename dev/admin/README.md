# Console de développement Tiny War

Lancer `node --watch dev/admin/server.mjs`, puis ouvrir [le jeu de développement](http://127.0.0.1:4174/). Le serveur écoute sur `127.0.0.1` et accepte la variable `PORT`. Le mode `--watch` redémarre le serveur quand son code change. Actualiser la page pour charger la nouvelle version. Ouvrir **Console de développement** en bas à gauche. Le panneau se trouve dans l’onglet hôte, en solo ou en duel HTTP entre onglets sur la même machine.

## Utilisation

Les onglets en haut de la console donnent accès aux réglages de **Temps**, **Carte**, **Troupes** (maisons et escouades), **Plateau** (tours et hitbox), **Camps** (contrôle des camps en solo) et **Village** (profil local). Utiliser les flèches gauche et droite pour passer d’un onglet à l’autre au clavier.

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

- [combat-instrumentation.mjs](combat-instrumentation.mjs) observe les calculs dans la copie du moteur servie en développement. Le format structuré des événements est séparé du stockage borné dans [combat-log.js](combat-log.js) et de la fenêtre dans [combat-log-view.js](combat-log-view.js), pour permettre de réutiliser seulement les éléments voulus dans un futur mode de jeu.

- [server.mjs](server.mjs) est le point d’entrée de développement. Il sert le jeu depuis `dist/`, ajoute le panneau à la page hôte, interpose des modules et adapte en mémoire l’interface pour distinguer le camp contrôlé du rôle réseau. Les sources de production ne sont pas modifiées. Les parties locales utilisent le gestionnaire HTTP et la signalisation habituels du [serveur de production](../../server.mjs). Le serveur de développement annonce une adresse locale dans l’invitation.
- [training-ground.js](training-ground.js) définit la graine et les limites de la plaine. Le serveur adapte la copie de `terrain.js` avant le calcul des pentes, des rivières et de la végétation. L’hôte, l’invité et le rendu utilisent ainsi le même relief.
- [session.js](session.js) garde la référence du match créé par le moteur et active séparément les décisions de l’IA pour chaque camp. Les modules de production utilisent leurs points d’entrée habituels.
- [actions.js](actions.js) contient les manipulations réservées aux essais. Les quantités de lots, les durées, les spécialisations, les déploiements et les ordres passent par le moteur ou le gestionnaire existant. Les ajustements directs de niveau, de réserve et de plateau sont appliqués dans la simulation de l’hôte. L’invité reçoit les instantanés ordinaires du jeu. Le serveur n’expose aucun endpoint d’administration.
- La publication statique utilise exclusivement le contenu de `dist/`. Le lanceur de production `node server.mjs` sert les fichiers de `dist/` et les routes de signalisation. Il ne charge aucun fichier de `dev/admin/`. Ses exports `serveGame` et `serveAsset` servent uniquement à réutiliser les gestionnaires HTTP, sans dépendance au lanceur de développement.

## Suppression complète

Arrêter le lanceur de développement et supprimer le dossier `dev/admin/`, y compris ses tests et ce guide. Il n’existe ni script npm ni import de production à retirer. Continuer à lancer le jeu avec `node server.mjs` ou `npm start` et à publier `dist/`. Les exports génériques du serveur peuvent rester en place.

Lancer `node --test` pour la suite complète, ou `node --test dev/admin/admin.test.mjs` pour cette console. Les tests comparent notamment le HTML servi en production et vérifient que le serveur fonctionne dans un dossier sans copie de la console.
