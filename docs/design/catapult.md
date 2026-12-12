# Catapultes

La carte **Catapult** recrute un engin de siège. Le raccourci **4** sélectionne la carte. La catapulte utilise la formation libre et les ordres courants de déplacement, de ciblage et de liaison **Link**.

## Caractéristiques

Dans le [catalogue du moteur](../../dist/game.js), `catapult` définit le coût, les caractéristiques de base, la dispersion et le rayon d’impact. `upgrades.catapult` définit les gains de dégâts et de résistance. Consulter `troopStats('catapult', level)` pour les valeurs effectives. Chaque recrutement fournit un seul engin à tous les niveaux.

## Déplacement et animations

Le moteur applique la locomotion directe et les règles de contact à un seul corps de rayon `catapult.radius`. Les quatre servants sont des éléments du modèle 3D. Le pointage, les dégâts et les contours de sélection utilisent l’identifiant et les points de vie de l’engin.

Au début du cycle, l’hôte fixe le point visé et suspend la locomotion. Les servants quittent les roues pour manœuvrer le treuil et déposer la pierre. La coupe précède la libération de la pierre par le bras. Les servants rejoignent les roues avant la reprise du déplacement. Un nouvel ordre de déplacement reçu pendant le cycle prend effet à l’issue du repositionnement. Le moteur et le [modèle 3D](../../dist/art.js) partagent les repères temporels de [`siegeCycle`](../../dist/catapult.js).

## Projectile et dégâts

L’hôte tire vers un point choisi uniformément dans un disque centré sur la visée. La trajectoire suit une vitesse horizontale constante et une accélération verticale constante. Le vol s’arrête au premier contact de la pierre avec la surface du terrain. Les fortifications sont prises en compte par l’explosion au sol via leur emprise.

Au pas qui constate l’impact, les ennemis présents dans le rayon subissent les dégâts via le système de combat commun. Le moteur applique les résistances et crédite la progression d’amélioration selon les points de vie effectivement retirés. Les alliés sont épargnés. Une pierre déjà libérée poursuit son vol si la catapulte est détruite.

Les instantanés hôte publient l’heure de début du cycle et les paramètres de vol. L’invité utilise son horloge de lecture pour animer les servants, le bras et la pierre. Le calcul des dégâts s’exécute chez l’hôte.
