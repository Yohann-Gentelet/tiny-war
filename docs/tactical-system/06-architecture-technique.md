# Architecture technique proposée

L’hôte connaît les réserves, les obstacles, les positions et les dégâts. Il peut donc décider du placement et de la cohésion à partir des mêmes données. Le navigateur invité utilise le calcul de placement pour l’aperçu puis affiche le résultat reçu. Les deux modes multijoueurs passent par les mêmes commandes de jeu. [Réception des commandes](../../dist/app.js#L168) · [Boucle de simulation](../../dist/app.js#L312)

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
3. Envoyer la formation avec l’ordre de dépôt et lier la réponse à un identifiant de commande. Déduire le camp de la connexion. Traiter un ordre dupliqué une seule fois. À la revanche, réinitialiser la sélection, les commandes en attente et les caches visuels associés aux identifiants. [Placement actuel](../../dist/game.js#L95) · [Pose depuis l’interface](../../dist/app.js#L183)

## Déplacement, engagement et dégâts

Regrouper les membres par escouade en une passe par pas de simulation. En marche, l’ancre guide les membres vers des places souples à vitesse bornée. Pour une ligne de soldats, distinguer la détection d’une cible de l’engagement local qui autorise à quitter sa place. Les détours, le contact avec le château et la séparation physique restent prioritaires. Garder les trous après les pertes et supprimer le groupe au départ de son dernier membre. [Détours](../../dist/game.js#L163) · [Collisions](../../dist/game.js#L190)

Lors d’une scission, l’hôte répartit les membres entre deux groupes, chacun avec son ancre. Pour une fusion, l’ordre du joueur désigne deux escouades. Au traitement de l’ordre, l’hôte vérifie qu’elles existent encore, sont distinctes, appartiennent au joueur, sont toutes deux hors combat et remplissent les conditions de type, de formation et de voisinage. Si l’ordre est accepté, il rattache leurs membres à un seul groupe. Dans les deux cas, chaque figurine vivante appartient à exactement une escouade et conserve son identifiant, son niveau, ses PV et son délai d’attaque. Une flèche en vol peut ainsi atteindre sa cible après le changement de groupe. Transmettre les nouvelles appartenances dans le même instantané que les groupes correspondants.

Le calcul actuel des pertes agrège toutes les sources avant la résistance. Pour appliquer la protection du Bloc, distinguer la mêlée des projectiles par cible. Prendre l’état cohérent connu en début de pas. Pondérer la mêlée des membres protégés, ajouter les autres impacts, appliquer une seule fois la résistance du niveau et plafonner aux PV restants. Créditer la perte réelle. Après séparation, calculer la cohésion qui servira au pas suivant. [Résolution du combat](../../dist/game.js#L267)

## Commandes en bataille et compatibilité

Lors d’un ordre de fusion entre archers, l’hôte vérifie aussi la posture des deux escouades. Si elles sont éligibles, le groupe fusionné conserve leur posture commune.

La V1 introduit `reform(squadId, formation)`. L’hôte contrôle la propriété, la compatibilité des troupes, la fenêtre hors combat, l’espace disponible et l’absence d’ordre déjà actif. Recalculer les places pour les survivants autour de l’ancre actuelle. L’ordre ne recharge ni PV ni délai d’attaque. Un archer tenu ne peut parcourir que le déplacement interne nécessaire. Le modèle visuel doit continuer d’indiquer sa posture correctement.

Versionner les règles entre pairs et expliquer le rechargement requis en cas d’incompatibilité. Revoir les versions des imports et de l’entrée HTML ensemble. Le serveur local sert le site et la signalisation, et les messages du jeu transitent entre pairs. [Transport local](../../dist/peer.js) · [Transport public](../../dist/public-room.js) · [Entrée du site](../../dist/index.html)

## IA et coût

Conserver son économie, ses priorités de maison et sa cadence. À partir de menaces visibles, proposer Ligne face à deux groupes écartés, Bloc pour des soldats face à une menace de mêlée concentrée et Libre dans les autres cas. Si l’ordre nommé échoue, l’IA peut essayer Libre une fois au même point. Les décisions de reformation suivent les mêmes règles que pour un humain. [IA actuelle](../../dist/opponent.js#L3)

La recherche d’ennemis est déjà quadratique. L’index de groupes et les marqueurs par lot évitent d’ajouter une seconde recherche de toutes les figurines pour chaque membre. Mesurer séparément résolution des cibles, séparation, taille et cadence des instantanés, et temps d’image réel. [Références et budgets de validation](08-tests-et-validation.md)
