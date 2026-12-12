# Risques, hypothèses et décisions

## Choix de Bryan

| Décision prise pendant l’étude | Conséquence pour la feuille de route |
|---|---|
| Commandement progressif | Choix au déploiement dans le MVP. En V1, sélection et reformation d’une escouade déjà déployée et hors combat. |
| Rangs souples | Les membres gardent leurs places en marche et peuvent les quitter pour un engagement local. |
| Carte actuelle jusqu’en V1 | Utiliser l’espace disponible, les châteaux et les collisions. Une véritable zone de terrain vient après la V1 à titre expérimental. |

## Précisions de Bryan après le plan initial

| Décision | Conséquence en jeu |
|---|---|
| Engagement local de la ligne de soldats | L’aile au contact engage. Le reste du rang maintient la formation et continue d’avancer. |
| Scission après engagement prolongé | L’aile occupée et le reste de la ligne deviennent deux entités indépendantes. La fin du combat laisse subsister ces deux groupes. |
| Fusion sur ordre du joueur | Deux groupes alliés de même type de troupe et de même formation qui restent côte à côte deviennent éligibles lorsque tous deux sont hors combat. Le joueur peut les laisser indépendants ou donner l’ordre de les réunir. |
| Posture des archers | Deux groupes d’archers doivent aussi partager la même posture pour fusionner. Le groupe issu de la fusion garde cette posture. |
| Seuil de scission | 3 secondes d’engagement et au moins 3 tuiles entre les membres les plus proches des parties. |
| Effectif minimal | Un soldat seul peut former une escouade autonome et fusionner ultérieurement. |
| Voisinage pour la fusion | 2 secondes consécutives côte à côte et hors combat, au plus un pas de rang entre les bords. |
| Niveaux différents | La fusion est permise et chaque figurine garde son niveau, ses caractéristiques et ses PV. |
| Plafond de fusion | Deux fois l’effectif d’un lot du type concerné au niveau le plus élevé parmi les membres. |

Bryan a validé ces cinq propositions comme base d’implémentation et d’essai. [Règles de gameplay](03-conception-gameplay.md)

**Évolution du plafond de fusion.** Le commit `a48d79e` a remplacé la formule historique ci-dessus par un plafond de 100 unités pour l’ensemble de la sélection. Dans le [moteur](../../dist/game.js), `mergeSelectionIssue` compare l’effectif total à `MAX_SQUAD_SIZE`. Le [test tactique](../../tests/tactical.test.mjs) « the 100-troop limit applies to the whole merge order » vérifie le refus d’une fusion de 51 et 50 unités. Cette évolution décrit le comportement testé. La validation définitive du nouveau plafond par Bryan reste à confirmer.

## Arbitrages entre les quatre travaux spécialisés

| Question | Motif du choix proposé |
|---|---|
| Quelle fidélité historique est possible avec trois maisons ? | Les termes Ligne et Bloc décrivent des dispositions reconnaissables. Un schiltron ou un carré de piquiers ajouterait une promesse sur l’équipement que le jeu actuel ne simule pas. Les récits discutés de Crécy incitent aussi à garder un nom générique pour les archers. |
| Faut-il conserver les rangs jusque dans la mêlée ? | Un corps rigide se lirait bien mais changerait le ciblage, les collisions et l’accès au château. Les places souples donnent une silhouette en marche et laissent les combattants répondre au contact. |
| Quelle représentation peut tenir sur téléphone ? | Des copies 3D de chaque membre augmenteraient les maillages à une échelle où les détails se perdent. Un schéma agrandi dans le village et une empreinte calculée sur le terrain couvrent deux besoins distincts. |
| Quel effet justifie une caractéristique supplémentaire ? | La largeur modifie déjà les opportunités de contact. Une protection de mêlée limitée au Bloc donne un effet lisible et testable. Des jauges de moral et de fatigue impliqueraient des décisions de récupération que le joueur ne peut actuellement pas prendre. |
| Qui tranche si la place change entre aperçu et dépôt ? | L’hôte connaît l’état simulé au moment de la commande. Son résultat motivé évite un message de succès erroné et conserve la réserve en cas de refus. |

## Incertitudes et critères de décision

| Risque ou hypothèse | Épreuve décisive | Suite proposée |
|---|---|---|
| La ligne est utile seulement comme dessin. | Cibles latéralement séparées puis cible excentrée. Comparer les temps d’engagement et les participants à la première salve ou au premier contact. | Ajuster la géométrie si le bénéfice ou le coût ne se retrouve pas dans le combat. |
| Le bloc domine par un seuil de survie. | Tester cinq puis six coups au niveau 1, ajouter des projectiles et observer les améliorations et l’issue du duel. | Régler un coefficient à la fois après avoir vérifié l’empreinte et la durée réelle en ordre. |
| Les groupes restent bloqués ou oscillent près d’un château. | Tester le passage de plusieurs groupes, l’acquisition partielle d’une cible et le regroupement après pertes. | Vérifier les priorités de mouvement et les seuils de cohésion avant la recette du MVP. |
| La prévisualisation ou la désorganisation est illisible. | Tester les deux camps, le zoom initial, le tactile et le clavier, puis faire expliquer un refus et une perte de protection. | Revoir en priorité le contour, le texte du statut et le sélecteur. |
| Les données de groupe pénalisent le rendu ou le réseau. | Comparer les 95es percentiles et les octets à scène identique, en solo et sur les deux transports. | Examiner l’indexation des membres, les maillages de l’aperçu et les champs redondants des instantanés. |
| Le chevron reproduit Libre ou Ligne. | Comparer objectif dans l’axe et contacts décalés, puis vérifier que le joueur perçoit le compromis. | Conserver cette expérience après V1 seulement si son rôle propre est démontré. |

**Statut.** Bryan a autorisé le démarrage du développement. Les multiplicateurs, les seuils de cohésion et les budgets de recette restent à éprouver sur les jalons implémentés. Les résultats disponibles au moment de la décision concernent le jeu de référence. Les points de passage et leurs dépendances figurent dans le [plan intégral](10-plan-de-developpement.md). Les [tests](08-tests-et-validation.md) et les [scénarios d’équilibrage](07-equilibrage.md) précisent comment lever les incertitudes.
