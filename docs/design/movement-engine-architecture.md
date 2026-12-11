# Architecture du moteur de déplacement

Ce document décrit les contrats du moteur de Tiny War issus du chantier de consolidation, avec la règle actuelle de réorientation de la cavalerie. Le contrat porte sur les ordres, la conduite, la locomotion et la pose publiée. Les résultats des mesures et les réserves du chantier sont conservés dans son plan. [Matrice de clôture](movement-engine-consolidation-plan.md#matrice-de-clôture)

## Responsabilités des composants

| Composant | Responsabilité actuelle |
|---|---|
| Client, ordres et transport | `app.js` exécute la simulation côté hôte. `duel-orders.js` transmet les ordres aux fonctions publiques du moteur, filtre les anciennes manches et déduplique les commandes invitées. Le moteur valide l’ordre avec l’état courant. Le transport transmet l’ordre, sa réponse et les instantanés. [Ordres](../../dist/duel-orders.js) · [Boucle hôte](../../dist/app.js#L1074) |
| Orchestration de l’hôte | `step` avance le temps, découpe le pas aux échéances des vagues et appelle `fight`. Dans `fight`, `game.js` résout les objectifs, constitue les groupes, choisit les cibles individuelles, compose les déplacements et applique les résultats. [Pas public](../../dist/game.js#L3056) · [Simulation](../../dist/game.js#L2563) |
| Types, rôles et plafonds | `game.js` fournit les statistiques de base et par niveau. `specializations.js` fournit les statistiques effectives, les cibles d’escorte ou de manœuvre et les interruptions de rôle. `fight` combine vitesse effective, plafond d’escorte, coefficient de formation et cadence de bataillon applicable. [Catalogue](../../dist/game.js#L24) · [Rôles](../../dist/specializations.js) |
| Formations et places | `formations.js` définit compatibilité, rigidité, rythme, géométrie des places et affectation. `game.js` gère les identités de rang, l’ancre, la rotation, les cibles effectives et la cohésion. En marche de Colonne, `column-path.js` échantillonne une trace bornée et propose des places dans les virages. [Patrons](../../dist/formations.js) · [Place effective](../../dist/game.js#L1158) · [Trace](../../dist/column-path.js) |
| Navigation et passages | `allied-passage.js` choisit les détours de formation, les offsets de serpentin ou le guidage local et la récupération après passage. Dans `game.js`, `moveTroop` choisit le détour local, prend en compte la portée et compose le vecteur guidé lorsque la situation autorise le guidage de foule. [Passages](../../dist/allied-passage.js#L262) · [Conduite](../../dist/game.js#L2364) |
| Locomotion et résolution physique | L’infanterie et les archers utilisent le déplacement direct. `mounted-motion.js` intègre la cavalerie par sous-pas. `game.js` valide les propositions, résout les contacts, projette sur le terrain, calcule la propulsion retenue et l’utilise pour la charge. [Intégrateur](../../dist/mounted-motion.js) · [Validation des mouvements](../../dist/game.js#L2898) · [Séparation](../../dist/game.js#L1897) |
| Vue invitée et observation | `snapshot` publie l’état ordinaire, dont la pose, le cap et l’appartenance à l’escouade. `guest-playback.js` interpole les poses par identifiant et les caps par le plus court angle. Le rendu consomme cette vue. La console et le banc insèrent leurs observations dans des copies instrumentées. [Instantané](../../dist/game.js#L104) · [Interpolation](../../dist/guest-playback.js) · [Instrumentation](../../dev/admin/server.mjs#L67) |

## Cycle de déplacement d’une unité

1. **Résoudre l’ordre.** L’hôte traite les entrées publiques telles que `rallySquads`, `redirect`, `turnSquad` ou `orderEscort`. Sur chaque pas, `fight` établit les objectifs d’escouade, la cadence des bataillons, les passages et la place de chaque membre. Le choix individuel tient ensuite compte de l’engagement, de la portée, du rôle et de l’état de l’unité.
2. **Composer la conduite.** `moveTroop` transforme la cible retenue en progression jusqu’à sa portée ou jusqu’au détour. Le guidage éligible ajuste cette progression dans les limites du pas. Les rangs en reformation, les passages et les foules libres ont leurs propres conditions d’éligibilité.
3. **Proposer et valider le mouvement.** Un déplacement direct fournit sa destination et son cap. La cavalerie fournit d’abord une intention, puis `mountedStep` propose la pose, la vitesse et l’arc. Le terrain peut couper l’arc après un préfixe valide. Le blocage relatif peut refuser un rang entier. En grand pas, le balayage compare un trajet monté aux positions des autres corps au même instant.
4. **Appliquer la pose acceptée et résoudre le contact.** Les droits d’impact de charge du pas proviennent de l’élan déjà armé. Les piques peuvent les interrompre lors de la collecte des coups. Le moteur écrit les mouvements admis, applique les dégâts, retire les morts, puis sépare et remet au sol les survivants. Il calcule la propulsion retenue sur la pose corrigée et la transmet à la charge pour le pas suivant.
5. **Terminer les états et publier.** Le pas évalue la fin des ordres et actualise les rangs et la cohésion. Il termine les étapes des trajets liés, puis avance les routes de ralliement. La boucle normale avance de 50 ms et envoie un instantané tous les deux pas en duel, avec des envois supplémentaires liés aux ordres. [Résolution du pas](../../dist/game.js#L2882) · [Bilan et cohésion](../../dist/game.js#L2968)

## Contrats entre les composants

### De la formation à la conduite

Les places nominales sont relatives à l’ancre et sont associées aux membres par leur identifiant. `orderedSlot` résout leur position sur le terrain à partir du patron orienté ou de la trace de Colonne active. Le consommateur tient aussi compte des offsets de serpentin, des cibles de passage ou de récupération applicables et des limites du terrain. Le suivi d’un rang en rotation mesure le déplacement de sa place sur le pas lorsque l’affectation, le patron et la trace concordent. Les autres cas utilisent la vitesse d’ancre disponible. À la fin effective d’un ralliement, l’ancre peut avoir parcouru une distance pendant le pas tout en transmettant une vitesse terminale nulle. [Avance de l’ancre](../../dist/game.js#L1252) · [Suivi de rang](../../dist/game.js#L2814)

### De la conduite à la locomotion

Les distances sont en tuiles, le temps en secondes, les vitesses en tuiles/s et les caps en radians depuis `+Z`. Le vecteur local se reconstruit par `localStep × (sin(bearing), cos(bearing))`.

| Donnée | Sens dans le moteur |
|---|---|
| `bearing`, `localStep` | Cap et longueur du vecteur composé pour le pas. La longueur ne croît pas avec la distance au but à guidage et budget identiques. |
| `budget` | Budget de conduite en tuiles pour `dt`. Le quotient `budget / dt` borne la consigne de vitesse. L’élan déjà acquis décroît selon le freinage applicable. |
| `remaining`, `stop` | Distance initiale jusqu’au bord de la portée et point de référence `{x,z,reach}`. L’intégrateur réévalue l’écart après chaque sous-pas. Un mouvement d’éloignement reste compté dans l’arc parcouru. |
| `heading`, `targetSpeed`, `through` | Cap demandé à l’arrêt, vitesse de suivi de place et poursuite sans freinage anticipé sur la portée, respectivement. Un arrêt fixe vise une vitesse terminale nulle. |
| `fits(from,to)` et `path` | Le moteur fournit le contrôle de terrain de chaque segment. Le tableau optionnel reçoit la pose, l’arc parcouru et le pivot cumulé par sous-pas pour le balayage du pas. |

`moves` contient des destinations directes `{x,z,heading}` et, jusqu’à l’intégration, les intentions montées. `mountedStep` renvoie `{x,z,heading,speed,travelled,pivot}`. En mouvement, le rayon est au moins `max(0.7, vitesse² / 6)`. À vitesse nulle, le cavalier pivote dans le sens du plus court écart signé, à 3 rad/s au maximum. Un cap demandé est atteint à 1° près. Une consigne de cap reçue en mouvement laisse le cavalier freiner sur le cap courant avant de pivoter. [Production de la consigne](../../dist/game.js#L2649) · [Intégrateur](../../dist/mounted-motion.js)

### De la pose acceptée à ses consommateurs

Le bilan recompose la pose par **déplacement accepté + corrections de contact et de terrain**. Pour la cavalerie, l’hôte projette la correction nette sur la corde du déplacement accepté et borne la fraction retenue entre zéro et un. Cette fraction s’applique à l’arc, à la vitesse motrice et au changement de cap lié à l’arc. Une rotation à l’arrêt est comptabilisée séparément et apporte zéro propulsion. La charge utilise le cap ainsi publié. Les vitesses motrices, traces et droits individuels restent dans l’état privé de l’hôte. [Bilan monté](../../dist/game.js#L3322) · [Armement de charge](../../dist/game.js#L876)

## Règles et invariants à préserver

Sur les cartes générées, le contour de déplacement inclut le terrain découvert autour de la zone de déploiement. Le brouillard et l’hôte utilisent le même contour en coordonnées du monde, quelle que soit l’orientation de la caméra. Les ordres, les détours et la projection des unités y appliquent leur marge de dégagement habituelle. Les falaises et les obstacles conservent leurs règles de franchissement.

- **Trajectoire et corrections.** Une poussée seule procure zéro propulsion et zéro droit d’impact. L’arc retenu reste compris entre zéro et l’arc accepté. Le segment monté refusé par le terrain laisse la pose et le cap du dernier segment admis et annule la vitesse de sortie. Une interruption ou un refus collectif peut annuler la propulsion du pas. En déplacement libre, vérifier les bornes sur la vitesse effectivement transmise après chaque sous-pas. Pour le profil monté actuel, les sous-pas durent au plus 50 ms, l’accélération vaut 7 tuiles/s² et le freinage 10 tuiles/s². [Intégrateur](../../dist/mounted-motion.js) · [Témoins de bilan](../../tests/mounted-contract.test.mjs)
- **Portée des contrôles.** Le test d’emprise d’une place, le contrôle d’un segment monté, le refus relatif des rangs et la projection finale couvrent des objets différents. Le déplacement direct repose sur les détours, le contrôle applicable aux rangs et la séparation finale. Le balayage en grand pas est spécialisé pour les paires incluant la cavalerie. Il couvre les adversaires et les alliés d’escouades distinctes lorsqu’un des groupes est rigide ou combattant. Sa recherche suppose au plus 5 tuiles/s par corps, et son déclenchement utilise le rayon monté de 0,74 tuile. À corde quasi nulle, le bilan peut retenir zéro malgré un arc parcouru. Toute extension qui dépasse ces hypothèses doit adapter et éprouver les contrôles concernés. [Limites structurelles du chantier](movement-engine-consolidation-plan.md#limites-structurelles-et-travaux-restants)
- **Identités, contacts et arrivée.** Garder les affectations tant que le même rang reste valide. Rééchantillonner le suivi lors d’un changement d’affectation, de trace ou d’ordre. Préserver la priorité des formations rigides et les exceptions de séparation existantes. Un croisement allié souple éligible utilise le facteur 0,88 et, lorsque seul un groupe avance, le partage 25/75 applicable. L’assemblage interne d’une Colonne montée en fin de ralliement réutilise le facteur de reformation 0,65 jusqu’à ce que les rangs soient rejoints. La fin d’un Turn valide le cap atteint par la locomotion. L’état `waiting` décrit la fin de l’ordre. Le repos se vérifie sur la pose, le cap et la propulsion. [Séparation](../../dist/game.js#L2033) · [Fin d’ordre](../../dist/game.js#L2361)

## Points d’extension autorisés

| Besoin | Point d’extension existant |
|---|---|
| Type utilisant une locomotion existante | Catalogue `troops`, progression `upgrades` et statistiques dérivées dans `game.js`. Le chemin direct couvre les unités autres que `cavalry`. |
| Forme, espacement, compatibilité ou cadence de rang | Catalogue et fonctions de patron dans `formations.js`. Les ordres et états de rang restent traités par `game.js`. Une nouvelle règle de trace ou de passage relève du module qui en est propriétaire. |
| Aptitude modifiant vitesse, portée, mobilité, escorte ou cible de manœuvre | Fonctions de rôle de `specializations.js`, consultées par `fight`. Le rôle fournit les paramètres, une cible ou une interruption au moteur. |
| Cinématique individuelle distincte | L’implémentation actuelle sélectionne le chemin monté par des tests explicites sur `type==='cavalry'`. Ajouter une deuxième cinématique ou partager le chemin monté avec un nouveau type demande une décision explicite dans le moteur commun, avec traitement de l’intégration, du balayage, de l’interruption et du bilan. |

**Mécanismes à réutiliser.** La nouvelle unité passe par les mêmes entrées d’ordre, le choix de cible et de portée, les détours et le guidage éligible, l’affectation et le suivi de rang, les validations du terrain et des contacts, la séparation, le bilan de propulsion et la publication d’instantanés. Ces responsabilités restent dans leurs composants respectifs. Le rendu et les capacités d’unité consomment les résultats du moteur.

## Procédure d’intégration d’un nouveau type d’unité

1. **Définir son enveloppe.** Choisir locomotion, vitesse, rayon, portée, limites de contrôle et formations compatibles. Vérifier les hypothèses du balayage et du bilan avant d’introduire un profil différent.
2. **Déclarer le type et ses règles.** Compléter `troops` et `upgrades`, puis les capacités dans `specializations.js` et les compatibilités dans `formations.js` si nécessaire. Examiner l’effet de l’ajout au catalogue sur les villages et le plafond d’améliorations dérivés. Vérifier déploiement, placement, réserve et paramètres par niveau. [Données du moteur](../../dist/game.js#L24)
3. **Raccorder les consommateurs concernés.** Vérifier les branchements par type dans l’hôte et le chemin de déplacement réellement emprunté. Pour un type exposé aux joueurs, vérifier la carte et les commandes de recrutement, la représentation et le pointage. Vérifier les listes de choix de l’IA si elle doit recruter ce type. [Village](../../dist/village.js) · [Rendu et sélection](../../dist/art.js) · [IA](../../dist/opponent.js)
4. **Valider par les points d’entrée de production.** Déployer, transmettre les ordres applicables, avancer la simulation et examiner la pose acceptée puis publiée. Pour une livraison, vérifier la compatibilité des règles entre pairs et les versions de cache de l’entrée HTML et des imports concernés. [Guide du dépôt](../../AGENTS.md#moteur-de-déplacement)

## Tests obligatoires pour une extension

| Quand | Contrôle obligatoire |
|---|---|
| Toute extension du déplacement | Exécuter `node --test` et `node tests/movement-characterization.mjs`. Ajouter ou adapter un témoin qui déploie le type concerné, donne un ordre public et observe la progression, l’arrivée et la reprise sur nouvel ordre. Vérifier cap, pose et propulsion selon le profil, ainsi que l’équivalence avec et sans observation lorsque le chemin est instrumenté. [Banc de caractérisation](../../tests/movement-characterization.mjs) |
| Consigne ou locomotion modifiée | Vérifier indépendance de la direction, du budget et de l’arrêt, plafonds, freinage transmis, virage, cap seul, perte d’intention, but fixe et, lorsqu’ils s’appliquent, place mobile et poursuite. Pour un chemin monté ou sous-échantillonné, couvrir les pas de 25, 50 et 100 ms et un pas assez long pour exercer le balayage. [Tests du contrat monté](../../tests/mounted-contract.test.mjs) |
| Rayon, vitesse ou géométrie modifiés | Exercer terrain, refus total et partiel, contacts mixtes en mouvement, obstacle rouvert, interruption et poussée sans propulsion. Mesurer la pose acceptée et la correction, puis vérifier l’arc retenu et les droits d’impact lorsque le type en dispose. |
| Formation, affectation ou passage modifiés | Exercer stabilité des identités, erreur de rang, départ, arrêt, pivot, perte ou réaffectation, ainsi que sortie d’un passage sur nouvel ordre lorsque ces transitions sont utilisées. Comparer les trajectoires et le repos sur une fenêtre de pas. [Tests tactiques](../../tests/tactical.test.mjs) · [Tests de cavalerie](../../tests/cavalry.test.mjs) |
| Ordres, publication ou instrumentation modifiés | Vérifier les entrées hôte et invité, l’encodage et la lecture des poses et caps si concernés, ainsi que la concordance du moteur de développement et du moteur ordinaire si les points de sonde changent. [Transport public](../../test/public-room.test.js) · [Lecture invitée](../../test/guest-playback.test.js) · [Console](../../dev/admin/admin.test.mjs) |

La suite actuelle fournit des témoins réutilisables, avec une couverture détaillée centrée sur la cavalerie. Vérifier que le nouveau type ou patron est effectivement observé par le témoin ajouté. [Couverture et garanties manquantes](movement-engine-consolidation-plan.md#couverture-des-extensions-du-contrat)
