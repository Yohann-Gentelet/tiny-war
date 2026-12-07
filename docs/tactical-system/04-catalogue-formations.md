# Catalogue des formations

Les trois ordres du MVP sont Libre, Ligne et Bloc. Le chevron appartient aux expériences après la V1. Pour les silhouettes du MVP, `n` désigne l’effectif du lot déployé et le pas entre centres vaut `2 × rayon + 0,12` tuile. Le premier rang regarde le château adverse. Le dernier rang incomplet est centré.

| Ordre | Soldats | Archers en marche ou tenus | Cavaliers | Exemple de rangs au niveau 1 |
|---|---|---|---|---|
| Libre | Oui | Oui | Oui | 20 soldats en 5 + 5 + 5 + 5, hors obstruction |
| Ligne | Oui | Oui | Oui | 10 archers en 7 + 3, 5 cavaliers sur un rang |
| Bloc | Oui | — | — | 20 soldats en 4 + 4 + 4 + 4 + 4 |
| Chevron expérimental | — | — | À éprouver | 5 cavaliers en 1 + 2 + 2, bras décalés |

## Ordre libre

**Référence et rôle.** Comportement historique du moteur de Tiny War. Il convient à une zone déjà occupée et à des figurines devant réagir indépendamment. Il sert de témoin à chaque essai d’équilibrage.

**Forme et caractéristiques.** Grille initiale de `ceil(√n)` colonnes. Les places bloquées sont cherchées sur les anneaux autour de l’ancre. Chaque unité conserve ses statistiques de maison puis suit sa cible. Après le départ, le front occupé dépend de ces trajectoires.

**Conditions et transition.** Toutes les maisons peuvent le déployer dans leur tiers si l’effectif entier trouve sa place. En V1, choisir Libre hors combat libère les places de l’ordre précédent. **MVP, complexité faible.** La difficulté principale est de préserver le placement actuel et les anciennes entrées de stock. [Déploiement de référence](../../dist/game.js#L95)

## Ligne

**Inspiration et rôle.** Le front de fantassins est attesté dans les sources médiévales. Étendre cette famille aux trois types sert la couverture latérale du jeu. L’exacte disposition des archers à Crécy reste discutée. [Recherche historique](02-recherche-historique.md)

**Forme et caractéristiques.** Largeur de `min(n, ceil(2√n))` colonnes. Au niveau 1, la largeur entre centres extrêmes vaut 9,28 tuiles pour les soldats, 6,72 pour les archers et 6,40 pour les cavaliers. La portée, la cadence et la vitesse individuelles sont celles de la maison.

**Gain et coût.** Deux contacts écartés peuvent être pris en charge plus tôt. Une cible unique sur un côté est plus loin pour l’aile opposée. L’empreinte large peut être refusée à un point où Libre trouverait des places.

**Conditions et transition.** L’empreinte entière doit être valide. Dans une ligne de soldats, l’aile au contact peut engager pendant que le reste maintient ses rangs. Un contact bref permet le regroupement, un engagement prolongé peut donner naissance à deux escouades indépendantes. La tenue des archers reste prioritaire. **Ligne au MVP, complexité moyenne**, après l’identité d’escouade et les places stables. Le jalon de la [scission et de la fusion](03-conception-gameplay.md) reste à fixer.

## Bloc

**Inspiration et rôle.** Les groupes d’infanterie serrés, notamment les *schiltrons* mobiles, inspirent la silhouette. Tiny War l’attribue aux soldats génériques. Le carré suisse historique associait des équipements spécialisés. [Recherche historique](02-recherche-historique.md)

**Forme et caractéristiques.** Largeur de `ceil(√(n/1,5))` colonnes. Vitesse proposée ×0,88. Pour un membre à sa place dans un bloc cohérent d’au moins trois survivants, dégâts de mêlée reçus ×0,90. Le coût de vitesse vaut tant que Bloc est sélectionné. Les projectiles et les dégâts au château suivent leurs règles usuelles.

**Gain et coût.** Durée de présence accrue au contact contre un trajet plus lent et une couverture étroite. Un groupe peut s’étirer en contournant un château et perdre sa protection. Au niveau 1, une réduction de 10 % peut faire passer de cinq à six le nombre de coups pour éliminer un soldat. [Seuils et économie](07-equilibrage.md)

**Conditions et transition.** Sol suffisant pour tout le bloc au dépôt. La désorganisation et la reformation suspendent la protection. **MVP, complexité moyenne à élevée**, après la cohésion et la distinction des sources de dégâts.

## Chevron de cavalerie

**Inspiration et forme.** Les témoignages sur la pointe de cavalerie varient selon le lieu et l’époque. La silhouette d’essai comprend une tête et deux bras obliques. À cinq cavaliers, les deux paires se décalent d’un demi-pas latéralement par rang et d’un pas en profondeur. [Sources sur le *cuneus*](02-recherche-historique.md)

**Hypothèse de jeu.** Pendant la marche cohérente, limiter l’acquisition des cibles éloignées sur les côtés à la moitié du rayon usuel. Une cible déjà en mêlée reçoit la réaction normale. Les cavaliers progressent plus fidèlement sur leur axe, mais la tête arrive seule et le groupe intercepte moins bien sur les côtés. Les caractéristiques individuelles et la préférence pour les archers demeurent applicables.

**Conditions et priorité.** Appliquer les mêmes contraintes de place et de reformation hors combat que pour les autres ordres nommés. **Expérience après V1, complexité moyenne.** Comparer un objectif dans l’axe et des contacts décalés, face à Libre et Ligne. Conserver le chevron seulement si le joueur peut exploiter et reconnaître une différence reproductible.
