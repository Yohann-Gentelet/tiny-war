# Tiny-War — Refonte de la cavalerie et des déplacements en formation

**Statut :** proposition de conception à analyser avant implémentation  
**Date :** 8 décembre 2026  
**Périmètre :** locomotion, formations, navigation, charge de cavalerie et intégration au moteur existant.

> Ce document synthétise les échanges de conception. Il ne constitue pas un plan d'implémentation validé sur le dépôt. Les noms de composants, paramètres et choix d'architecture proposés sont indicatifs. Le code actuel, ses conventions et ses invariants doivent être examinés avant toute modification.

## 1. Objectifs

Rendre la cavalerie reconnaissable par son comportement, indépendamment de son apparence graphique. Elle ne doit pas être une simple infanterie plus rapide : son accélération, sa décélération, sa maniabilité, la géométrie de ses déplacements et ses actions de combat doivent présenter des différences perceptibles.

Objectifs principaux :

- Déplacement progressif avec inertie et orientation cohérente.
- Rayon de braquage dépendant de la vitesse.
- Déplacement serpentin des formations en colonne, y compris les colonnes de plusieurs individus de large.
- Rotation et déplacement coordonnés des formations.
- Charge de cavalerie comme action de jeu distincte du combat ordinaire.
- Réutilisation des systèmes communs existants et prévention des régressions.
- Possibilité d'observer et de tester les comportements avec les outils de développement.

## 2. Contraintes héritées de Tiny-War

Les règles ci-dessous proviennent des discussions antérieures du projet ; vérifier leur traduction exacte dans le code avant de les modifier.

- Conserver un système commun de déplacement de foule pour toutes les formations et toutes les unités. Éviter un moteur parallèle dédié à la cavalerie.
- Préserver les règles de fluidité temporaire entre squads alliés hors combat. Une formation immobile est normalement celle qui cède le passage en priorité lorsqu'elle peut devenir fluide.
- Les formations défensives serrées, notamment Shield Wall et Block, ne doivent pas devenir fluides lorsqu'elles sont soumises à cette contrainte. Deux formations non fluides ne doivent pas se traverser.
- Si le squad immobile ne peut pas devenir fluide, le squad mobile doit le contourner lorsque possible, puis se reformer ; sinon rechercher une autre trajectoire.
- Conserver le système commun de rotation. Le Shield Wall conserve sa contrainte de positionnement des shieldbearers ; ne pas réintroduire une ancienne rotation spécifique abandonnée.
- Ne pas casser les règles existantes de largeur, de profondeur, de ratio ou d'affectation des individus. Line et Shield Wall doivent conserver leurs règles communes de proportions, sous réserve des contraintes de composition du Shield Wall. Loose doit conserver son redimensionnement attendu.
- Les outils de debug/admin doivent rester isolés et entièrement retirables d'une version de production.

## 3. Colonne serpentine

### 3.1 Comparaison des approches

| Approche | Principe | Appréciation |
|---|---|---|
| Follow the Leader | Un individu suit l'individu précédent | Simple, mais accumulation potentielle des erreurs et raccourcissement des virages |
| Path History Following | Les rangées suivent les positions antérieures d'une tête de colonne | Approche privilégiée |
| Verlet Integration | Particules reliées par des contraintes de distance | Utile pour simuler une corde physique, moins directement adapté à la locomotion autonome |
| Position-Based Dynamics (PBD) | Correction des positions par contraintes | Alternative ou complément si les contraintes de distance le justifient |
| Spring-Damper | Liaisons élastiques amorties | Risque d'oscillation et difficulté de réglage |
| Spline Following | Suivi d'une trajectoire interpolée | Complément possible au suivi d'historique |

### 3.2 Approche privilégiée : Path History Following

La tête de la colonne suit sa trajectoire de navigation. Les rangées suivantes ne tournent pas toutes en même temps autour d'un pivot global : elles parcourent successivement le même chemin. Les positions cibles sont définies à partir de la distance parcourue le long de la trajectoire, et non du temps écoulé.

1. Utiliser une référence de tête de colonne, idéalement virtuelle si compatible avec l'existant.
2. Enregistrer un historique spatial de sa trajectoire.
3. Déterminer le centre de chaque rangée à une distance longitudinale donnée derrière la tête.
4. Orienter chaque rangée selon la tangente locale ; utiliser sa normale pour placer les individus latéralement.
5. Transmettre ces positions cibles au système de déplacement de foule commun. Les positions cibles ne sont pas des téléportations.

Formule conceptuelle :

```text
P(i,j) = C(s - i*d) + j*w*N(s - i*d)
```

- `C` : trajectoire paramétrée par longueur d'arc ; `s` : distance parcourue par la tête.
- `i` : indice de rangée ; `d` : espacement longitudinal.
- `j` : indice latéral centré (éventuellement demi-entier) ; `w` : espacement latéral.
- `N` : normale locale à la trajectoire.

La méthode doit fonctionner pour une colonne simple et une colonne de plusieurs individus de large. Elle est une propriété de la formation Column, pas exclusivement de la cavalerie. Son activation pour l'infanterie doit être étudiée séparément pour éviter une régression.

### 3.3 Cas limites à traiter dans le plan technique

- Initialisation de l'historique à l'arrêt, lors d'une création de squad ou d'une transition vers Column.
- Arrêts, redémarrages, changements de destination, trajectoires courtes, demi-tours et virages serrés.
- Changement de largeur/profondeur, pertes d'individus, réaffectation des slots et changement de formation.
- Courbures importantes : les décalages latéraux peuvent se chevaucher ou sortir de la zone navigable. Les positions doivent rester des objectifs compatibles avec la navigation et les collisions.
- Lissage des tangentes sans raccourcir artificiellement les virages ou franchir les obstacles.
- Historique borné par les besoins de la formation, sans croissance mémoire illimitée.
- Cohérence avec les mouvements de foule, les règles de fluidité et la simulation à différents pas de temps.

Références de recherche :

- [Snake: Smooth and Accurate Following Behaviour](https://www.dotnetcodegeeks.com/2015/09/snake-smooth-and-accurate-following-behaviour.html)
- [Formation Movement for Real-Time Strategy Games](https://andrewtc.dev/thesis/)
- Craig Reynolds : Steering Behaviors for Autonomous Characters (suivi de chemin et déplacement autonome).

Ces références sont des pistes à examiner, non des dépendances obligatoires.

## 4. Locomotion individuelle de la cavalerie

### 4.1 Modèle proposé

Utiliser un modèle cinématique simplifié à courbure limitée, intégré aux steering behaviors et au moteur commun. Il n'est pas nécessaire de simuler la biomécanique détaillée d'un cheval.

| Propriété | Infanterie | Cavalerie (cible qualitative) |
|---|---|---|
| Vitesse maximale | Plus faible | Plus élevée |
| Accélération/décélération | Plus réactive | Progressive |
| Inertie | Faible | Plus marquée |
| Rotation sur place | Selon système actuel | Limitée, surtout en mouvement |
| Déplacement latéral | Selon système actuel | Limité |
| Rayon de braquage | Faible | Croissant avec la vitesse |
| Empreinte de collision | Selon système actuel | Potentiellement capsule orientée |

Une capsule orientée est une piste, pas un prérequis. Évaluer son coût et son impact sur la navigation, les collisions et les performances avant de changer les formes existantes.

### 4.2 Rayon de braquage dynamique

Relation cinématique illustrative :

```text
R_min(v) = max(R0, v² / a_lat_max)
```

`R0` est le rayon minimal nominal et `a_lat_max` une limite d'accélération latérale du modèle de jeu. Traiter séparément le comportement à vitesse presque nulle afin de permettre des manœuvres lentes cohérentes. La navigation et l'évitement local doivent respecter les contraintes de locomotion plutôt que les contourner par une rotation ou un déplacement instantané.

### 4.3 Allures (option ultérieure)

| Allure | Vitesse relative illustrative | Usage dans le jeu |
|---|---:|---|
| Pas | 20 % | Manœuvres lentes |
| Trot | 40 % | Déplacement standard |
| Galop modéré | 70 % | Déplacement rapide |
| Galop maximal | 100 % | Vitesse maximale |

Ces pourcentages sont des hypothèses d'équilibrage, pas des données historiques ou physiologiques. Le moteur pourrait sélectionner automatiquement l'allure en fonction du mouvement demandé. Un contrôle joueur supplémentaire reste optionnel.

## 5. Autres formations et rotations

Pour une formation en ligne qui tourne, les individus à l'extérieur de la courbe parcourent davantage de distance que ceux à l'intérieur. La rotation collective ne doit pas imposer aux individus des vitesses impossibles ; ralentir la rotation si nécessaire.

| Formation | Comportement proposé |
|---|---|
| Column | Suivi serpentin de la trajectoire |
| Line | Rotation coordonnée avec vitesses individuelles différentielles |
| Loose | Espacement et déformation souples, dans les limites existantes |
| Block | Rotation coordonnée, déformation limitée |
| Wedge | Préservation de la structure triangulaire, si disponible |
| Shield Wall | Conserver les contraintes existantes de composition et de placement |

Ne pas créer un algorithme indépendant de rotation par formation. Distinguer la production des positions cibles (géométrie de formation) de leur réalisation (déplacement individuel commun).

## 6. Combat : charge de cavalerie

Introduire une action de jeu distincte, avec une machine à états et des événements explicites, sans remplacer le moteur de combat existant.

États conceptuels :

```text
Preparation -> Acceleration -> Charging -> Impact -> Melee ou Recovery
```

Les transitions, interruptions, annulations et priorités d'ordres doivent être définies à partir de l'architecture actuelle. Les effets sont des mécaniques abstraites de RTS, pas une simulation de tactiques réelles.

Statistiques possibles :

| Statistique | Rôle abstrait dans le jeu |
|---|---|
| Charge Power | Puissance de l'action spéciale |
| Charge Resistance | Résistance aux effets de l'action |
| Charge Bonus | Bonus temporaire de dégâts du jeu |
| Disruption | Désorganisation temporaire de la formation |
| Cohesion | Capacité à maintenir la formation |
| Stamina | Endurance disponible |
| Recovery Time | Durée de récupération |

Exigences d'intégration :

- Conserver la résolution des interactions au niveau individuel lorsque le moteur fonctionne à ce niveau.
- Ne pas appliquer d'effet global à tous les individus adverses sur un simple contact entre squads.
- Ne pas répéter le bonus à chaque tick ; définir des événements de combat idempotents.
- Ne pas autoriser de téléportation, de changement instantané d'orientation ni de traversée automatique des autres unités.
- Conserver les collisions et les règles de fluidité existantes.
- Prévoir une fin d'action cohérente et la possibilité d'interrompre une charge dans le système d'ordres.

Les valeurs d'équilibrage et le détail des états sont à définir après validation de la locomotion.

## 7. Endurance et cohésion (option ultérieure)

L'endurance pourrait modifier les capacités de déplacement et la disponibilité des actions. Exemple purement illustratif sur une échelle de 0 à 100 : coût par seconde de 0 au pas, 0,2 au trot, 0,9 au galop modéré et 2,4 au galop maximal. Ces valeurs ne doivent pas être considérées comme définitives ; la récupération et les règles d'équilibrage restent à définir.

La cohésion peut être dérivée de mesures observables : écart aux slots, orientation relative et dispersion des individus. Définir les métriques et leur normalisation avant de les utiliser pour affecter le gameplay.

Éviter de coupler ces options à la première implémentation de la locomotion. Les ajouter seulement si elles améliorent le comportement et le gameplay.

## 8. Architecture conceptuelle

```text
Squad Controller           Ordres, états du squad
        |
Formation Controller       Géométrie, slots, historique de colonne
        |
Crowd Movement             Navigation, évitement, collisions et fluidité
        |
Locomotion Controller      Contraintes de déplacement individuelles
        |-- Infantry Profile
        `-- Cavalry Profile

Charge Controller          États et événements de charge
        |-- Interface avec les ordres et la locomotion
        `-- Interface avec le moteur de combat existant
```

Ces noms ne prescrivent ni des fichiers ni des classes. Réutiliser les abstractions existantes, adapter les interfaces et éviter les services redondants. Le lien entre navigation, évitement et contraintes cinématiques peut nécessiter un retour d'information ou une résolution commune ; le schéma représente les responsabilités, non un pipeline irréversible.

## 9. Proposition de découpage

| Phase | Périmètre | Priorité |
|---|---|---|
| 0 | Audit du code, tests de référence, plan technique et invariants | Bloquante |
| 1 | Accélération, décélération et inertie | Très haute |
| 2 | Rayon de braquage et orientation dynamique | Très haute |
| 3 | Déplacement serpentin des colonnes | Très haute |
| 4 | Déplacement différentiel des formations et intégration | Haute |
| 5 | Machine à états de la charge | Haute |
| 6 | Intégration des événements et effets de charge au combat | Haute |
| 7 | Endurance et allures | Optionnelle |
| 8 | Cohésion dynamique | Optionnelle |
| 9 | Comportements IA spécifiques | Ultérieure |

Les phases 1 et 2 peuvent être réunies si elles sont indissociables dans l'architecture réelle. Aucun changement de code ne doit être commencé avant la validation du plan de phase 0.

## 10. Vérification et non-régression

- Comparer le comportement de l'infanterie avant et après l'introduction du profil de locomotion de cavalerie.
- Tester déplacement droit, accélération, freinage, arrêts, virages serrés, changements de destination et mouvements en espace encombré.
- Tester une colonne de 1 et plusieurs individus de large, sa création, ses virages, les pertes et les changements de formation.
- Vérifier l'absence de chevauchements persistants, téléportations, oscillations excessives ou croissance illimitée de l'historique.
- Vérifier toutes les règles de fluide/non-fluide, notamment les formations défensives serrées, les contournements et les reformations.
- Préserver les règles existantes de rotation, de ratio et de placement des shieldbearers. Inclure des tests de régression pour Line, Shield Wall et Loose.
- Tester les états d'action de charge et l'absence d'application répétée des bonus, les annulations et la récupération.
- Comparer performances et allocations mémoire sur plusieurs tailles de squads, avec les mêmes scénarios et réglages qu'avant.
- Utiliser des tests déterministes lorsque l'architecture le permet. Compléter par des scénarios visuels reproductibles.

### Outils de debug proposés

Visualisation des trajectoires historiques, slots, tangentes, vecteurs de vitesse, rayons de braquage, obstacles, états de formation et états de charge. Prévoir des scénarios reproductibles avec la console admin existante. Toute instrumentation de debug doit rester indépendante et supprimable de la production.

## 11. Décisions restant ouvertes

- API réelle de locomotion, représentation du temps et ordre de mise à jour des systèmes.
- Format de l'historique de trajectoire et stratégie de lissage compatible avec les obstacles.
- Gestion des transitions de formation et de l'affectation des slots.
- Portée de la colonne serpentine pour l'infanterie.
- Faisabilité de la capsule orientée.
- Paramètres d'accélération, de vitesse, de courbure et d'espacement adaptés à l'échelle du jeu.
- Interaction avec l'IA et les ordres existants.
- Paramètres d'équilibrage des actions de charge, cohésion et endurance.
- Budget CPU/mémoire et seuils d'acceptation mesurés sur le jeu actuel.

## 12. Workflow Codex proposé

1. **GPT-6.2 Astra, réflexion élevée, mode Plan :** lire ce document, les instructions du dépôt et le code ; cartographier les systèmes existants, identifier les invariants et les risques ; rédiger un plan par phases avec fichiers réels et tests d'acceptation. Ne pas modifier le code source.
2. Valider le plan. Conserver celui-ci à côté de ce document, par exemple `docs/plans/cavalry-implementation-plan.md`, en respectant les conventions du projet.
3. **GPT-6.2 Sol, réflexion élevée :** implémenter une phase à la fois, vérifier les tests et les comportements existants, rendre compte des changements et consigner les décisions. Ne pas anticiper les phases suivantes sans validation.
4. Utiliser la réflexion moyenne pour les tâches isolées et peu ambiguës (documentation, réglages simples, instrumentation), et réserver le niveau maximal aux problèmes particulièrement difficiles si nécessaire.
5. Faire une revue indépendante ciblée avec Astra sur les changements transversaux ou les régressions difficiles à expliquer.

### Critère final

Le joueur doit pouvoir reconnaître la cavalerie par son comportement de locomotion, même sans les sprites. Cette amélioration ne doit pas se faire au prix de régressions dans les formations existantes ou d'une duplication du moteur commun.
