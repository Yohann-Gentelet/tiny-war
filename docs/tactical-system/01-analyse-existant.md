# Analyse de l’existant

Au commit `e55c94b` sur `jib`, Tiny War représente déjà chaque combattant sur le terrain. L’escouade existe dans la réserve. Au dépôt, elle devient une série de figurines autonomes. La première dépendance du système tactique est de conserver ce lien après leur apparition. [Création et déploiement](../../dist/game.js#L95)

## Terrain, réserve et économie

Les châteaux sont centrés en z = ±56 sur une carte de 64 × 120 tuiles. Ils occupent chacun 5,4 × 3,7 tuiles et disposent de 1 000 PV. Bleu déploie entre z = 20 et 60 et rouge entre −60 et −20. Le moteur tient compte du rayon des figurines aux bords et autour du château. Arbres, pierres et chemin sont dessinés par le moteur graphique. [Constantes du terrain](../../dist/game.js#L1) · [Décor](../../dist/art.js#L50)

Une amélioration initiale débloque la maison choisie. Les maisons ouvertes recrutent en parallèle. Le stock, sans plafond dans le modèle actuel, contient des lots avec effectif et date de formation. Le lecteur accepte aussi l’ancien format numérique. La tête de file fixe l’effectif au dépôt, tandis que le niveau courant de la maison fixe les caractéristiques en bataille. Une amélioration en cours de recrutement conserve la proportion de formation accomplie. La jauge se remplit avec les PV réellement retirés, y compris au château. Le premier achat coûte 600 points de charge, les suivants augmentent de 50, pour 20 achats au plus par camp. [Réserve et améliorations](../../dist/game.js#L52)

| Troupe | Effectif niv. 1 → 10 | Entraînement niv. 1 → 10 | PV | Dégâts niv. 1 | Vitesse en tuiles/s | Portée niv. 1 | Intervalle | Rayon |
|---|---:|---:|---:|---|---:|---|---:|---:|
| Soldat | 20 → 29 | 15 → 12,75 s | 20 | 4 | 2,1 | 1,05 | 0,85 s | 0,52 |
| Archer | 10 → 19 | 18 → 12,6 s | 12 | 3 | 1,9 | 10 en marche, 16 en tenue | 1,2 s | 0,50 |
| Cavalier | 5 → 14 | 23 → 15,8 s | 26 | 4, plus 2 contre un archer | 4,2 | 1,35 | 0,9 s | 0,74 |

## Du dépôt à l’impact

1. Le moteur place les membres sur une grille de largeur `ceil(√n)`, au pas de deux rayons plus 0,12 tuile. Il centre le dernier rang et ajuste l’ancre près des limites. Il cherche des places autour du point lorsque des cases sont occupées. Le lot est débité en une fois si tous les membres tiennent. [Placement](../../dist/game.js#L95)
2. Chaque figurine cherche une cible puis avance, ou reste immobile si c’est un archer en tenue. La cavalerie préfère les archers proches, à moins d’être déjà engagée à portée de mêlée. Les unités contournent les châteaux et se séparent au moyen d’une grille spatiale, avec priorité aux archers tenus. [Détours](../../dist/game.js#L163) · [Séparation](../../dist/game.js#L190)
3. Les flèches visent l’identifiant d’une cible ou le château. Au-delà de cinq tuiles, la précision des archers décroît avec la distance, plus vite contre la cavalerie. À l’impact, les dégâts sont agrégés, réduits par la résistance et plafonnés aux PV restants. Une double destruction de château au même pas donne une égalité. [Simulation](../../dist/game.js#L267)

## Composants réutilisables et limites

| Composant | Comportement observé | Conséquence pour les formations |
|---|---|---|
| [Application](../../dist/app.js#L168) | L’hôte avance de 0,05 s par pas et diffuse l’état entier tous les deux pas. Le placement peut annoncer la tenue d’archers même après un refus. | Valider l’empreinte sur l’hôte et faire dépendre la confirmation de son résultat. |
| [Adversaire solo](../../dist/opponent.js#L3) | Dès 5 s puis toutes les 3 s, il essaie une amélioration et un dépôt. Il lit la réserve et la menace visible, notamment les archers bleus avancés. | Réutiliser sa cadence, ses informations et les actions partagées. |
| [Village](../../dist/village.js#L86) et [champ de bataille](../../dist/art.js#L127) | Cour sélectionnable, glisser-déposer, touches 1–3, caméra retournée pour rouge, zoom et survol de figurine. Les décors sont instanciés, les figurines assemblent plusieurs maillages. | Ajouter un sélecteur commun et une empreinte peu coûteuse, accessibles au tactile. |
| [Transports local](../../dist/peer.js) et [public](../../dist/public-room.js) | Le serveur HTTP local et PeerJS en HTTPS assurent la signalisation. Le duel se joue entre pairs. | Vérifier les changements de commandes et d’instantanés sur les deux parcours. |

La recherche d’ennemis compare chaque figurine aux autres. La séparation peut effectuer six passes. Ces coûts et ceux du rendu réagissent différemment à une mêlée dense. Les mesures sur le moteur d’origine et leurs conditions sont conservées dans le [protocole de validation](08-tests-et-validation.md).
