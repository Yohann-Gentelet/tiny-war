# Interface et représentation visuelle

Le joueur doit pouvoir prédire où son lot apparaîtra, comprendre un refus et reconnaître une formation qui perd l’ordre. À 390 × 260 pixels de canevas au zoom initial, la projection actuelle donne environ 2,32 pixels CSS horizontaux par tuile. Le tampon de rendu en représente environ 1,86. Le nom et le schéma agrandi dans le village sont donc aussi importants que la silhouette des figurines. [Projection de la caméra](../../dist/art.js#L127)

## Approches comparées

| Approche | Lecture offerte | Coût et limite |
|---|---|---|
| Schéma dans la carte de maison | Compare les silhouettes et leurs compromis à toute taille d’écran. | Faible. La vignette seule ne renseigne pas sur les obstacles au point visé. |
| **Schéma et places au sol** | Montre le choix et la position que le moteur peut accepter. | Modéré. Partager le calcul de l’empreinte et actualiser l’aperçu quand le pointeur, le stock ou l’occupation changent. Approche proposée. |
| Figurines 3D transparentes | Reproduit les modèles à leur taille réelle à fort zoom. | Élevé. Chaque copie ajoute quatre maillages par soldat, six par archer mobile et douze par cavalier. Les détails se perdent à l’échelle initiale. [Modèles](../../dist/art.js#L19) |

## Avant et après le dépôt

La sélection d’une maison ouvre un bandeau commun dans le village, hors du carrousel mobile. Chaque option porte un nom, des rangées de points et un avantage accompagné de son coût. L’interface de production suit l’anglais du jeu. Pour les archers, un contrôle distinct permet de choisir l’avance ou la tenue sur écran tactile.

L’aperçu au sol utilise la taille réelle du plus ancien lot. Il montre les places recentrées aux limites et, pour Libre, les emplacements de remplacement. Une croix, un motif interrompu et une raison textuelle distinguent une empreinte refusée. L’invité peut voir une empreinte valide devenue occupée avant réception de son ordre par l’hôte. La réponse de l’hôte détermine alors le message et la dépense de réserve.

En bataille, les figurines dessinent la formation avec leurs positions réelles. Un contour continu, pointillé ou rompu et un libellé de groupe indiquent l’ordre, la reformation ou la désorganisation. L’inspection présente le camp, les effets actifs et la portée réellement appliquée. Les anneaux existants des archers tenus gardent leur sens. Réserver les indicateurs détaillés au groupe inspecté pour préserver la lecture d’une mêlée.

## Commandes proposées

| Entrée | Sélection et confirmation | Cas à protéger |
|---|---|---|
| Souris | Choisir la maison ou utiliser 1–3, survoler pour prévisualiser, cliquer ou déposer. Le clic droit conserve le raccourci de tenue des archers. | Après un panoramique, le relâchement termine le déplacement de caméra. |
| Toucher | Choisir l’ordre, toucher le terrain pour poser l’aperçu, confirmer avec le bouton. Le glisser-déposer direct reste disponible. | L’aperçu et le motif d’un refus doivent être accessibles sans survol. Un geste annulé ne donne aucun ordre. |
| Clavier | 1–3 choisissent la maison, Tab atteint les options, les flèches déplacent le repère sur le plateau focalisé, Entrée confirme, Échap annule. | Garder le focus visible et annoncer le résultat dans la zone de statut. |

En V1, distinguer la sélection d’une escouade déjà déployée du placement d’un renfort au moyen d’un mode d’inspection explicite et d’une liste accessible. Montrer les positions atteintes au cours d’une reformation et respecter la préférence de réduction des mouvements pour les effets décoratifs.

## Rendu et recette

Dessiner les places avec des géométries réutilisées par style. Le calcul du monde produit l’orientation, la caméra assure le retournement pour rouge. Effacer l’aperçu à l’annulation ou à la revanche et éviter de recalculer la totalité du placement à chaque image sur un pointeur immobile. Le plateau possède déjà une conversion écran–monde et un outil de sélection de figurine. [Rendu et sélection](../../dist/art.js#L139) · [Entrées du plateau](../../dist/app.js#L183) · [Cours du village](../../dist/village.js#L86)

Faire reconnaître une formation et son compromis au zoom initial, y compris depuis le camp rouge. Examiner ensuite au zoom 3 le lien entre un soldat hors rang et la perte d’effet. Les formats d’écran, tâches utilisateur et objectifs chiffrés sont consignés dans la [stratégie de validation](08-tests-et-validation.md).
