# Catapultes

La carte **Catapult** recrute un engin de siège pour 65 points. Le raccourci **4** sélectionne la carte. La catapulte utilise la formation libre et les ordres courants de déplacement, de ciblage et de liaison **Link**.

## Caractéristiques

Les valeurs de niveau 1 sont réglables dans l’entrée `catapult` du [catalogue des troupes](../../dist/game.js). Chaque niveau ajoute 1,5 point de dégâts et 1,8 point de pourcentage de résistance. Chaque recrutement fournit un engin à tous les niveaux.

| Paramètre | Valeur de niveau 1 |
| --- | ---: |
| Vitesse | 1,15 tuile/s |
| Points de vie | 160 |
| Portée | 23 tuiles |
| Intervalle de tir | 5,2 s |
| Rayon de dispersion | 3,25 tuiles |
| Dégâts par cible touchée | 26 |
| Rayon d’impact | 2,6 tuiles |

## Déplacement et animations

Le moteur applique la locomotion directe et les règles de contact à un seul corps de rayon 1,75 tuile. Les quatre servants sont des éléments du modèle 3D. Le pointage, les dégâts et les contours de sélection utilisent l’identifiant et les points de vie de l’engin.

Au début du cycle, l’hôte fixe le point visé et suspend la locomotion. Les servants quittent les roues pour manœuvrer le treuil et déposer la pierre. La coupe intervient à 0,94 s et le bras libère la pierre à 1,10 s. Les servants rejoignent les roues avant la reprise du déplacement à 1,95 s. Un nouvel ordre de déplacement reçu pendant le cycle prend effet à l’issue du repositionnement. Le cycle et le modèle partagent les mêmes repères temporels. [Cycle et trajectoire](../../dist/catapult.js) · [Modèle et poses](../../dist/art.js)

## Projectile et dégâts

L’hôte tire vers un point choisi uniformément dans un disque centré sur la visée. La trajectoire suit une vitesse horizontale constante et une accélération verticale constante. Le vol s’arrête au premier contact de la pierre avec la surface du terrain. Les fortifications sont prises en compte par l’explosion au sol via leur emprise.

Au pas qui constate l’impact, les ennemis présents dans le rayon subissent les dégâts via le système de combat commun. Le moteur applique les résistances et crédite la progression d’amélioration selon les points de vie effectivement retirés. Les alliés sont épargnés. Une pierre déjà libérée poursuit son vol si la catapulte est détruite.

Les instantanés hôte publient l’heure de début du cycle et les paramètres de vol. L’invité utilise son horloge de lecture pour animer les servants, le bras et la pierre. Le calcul des dégâts s’exécute chez l’hôte.
