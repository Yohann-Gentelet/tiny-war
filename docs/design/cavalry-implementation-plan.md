# Tiny War — Plan d’implémentation de la cavalerie

Plan retenu le 8 décembre 2026 pour la branche `jib`. La référence de comparaison est `dfb8f36`, sous Node 24.22.3. Les paramètres de jeu sont à éprouver par des essais appariés. [Proposition de conception](tiny-war-cavalry-design.md) · [Architecture tactique](../tactical-system/06-architecture-technique.md)

## Architecture et arbitrages

L’hôte conserve la simulation. Dans `fight`, les intentions et les passages déterminent les cibles, l’ancre avance, puis `moveTroop` prépare les mouvements. La cinématique individuelle s’insère après le guidage et avant la validation des déplacements. Les contacts peuvent interrompre un mouvement. Les dégâts, la séparation et l’actualisation des escouades gardent leurs responsabilités. L’invité interpole les positions et les caps. [Moteur](../../dist/game.js) · [Passages](../../dist/allied-passage.js)

| Choix | Contrat |
|---|---|
| Locomotion | Accélération, freinage et rotation progressifs pour tous les cavaliers, disque de rayon 0,74. Même navigation et même séparation pour les six formations. |
| Géométrie | Distinguer patron nominal, cible effective d’un membre pendant le pas, position physique. Conserver les dimensions et l’affectation existantes. |
| Colonne | Serpentin propre à la marche en Column, réservée aux cavaliers. Le ralliement désigne son centre. Turn prime pendant la manœuvre et conserve les étapes. |
| Charge | Ordre explicite à une escouade montée autonome. L’avantage anti-milice des lourds devient une variante commandée. |
| Réseau | Garder vitesse, historiques et registre des impacts privés à l’hôte. Sérialiser seulement les informations nécessaires au joueur. |

## Phases et validation

### 0 — Référence reproductible

- **Objectif et dépendances.** Avant tout changement moteur, compléter le banc tactique avec des compositions légales pour Free, Line, Column, deux largeurs, cinq croisements et des bataillons mixtes. Le mode historique du banc remonte à `e55c94b`. Pour ce travail, utiliser `dfb8f36`.
- **Mesures.** Scènes symétriques, graines, ordres et durées identiques. Mesurer CPU p50/p95 du pas, octets par état, arrivée, erreur de rang, contacts persistants, survivants et tas après collecte sur plusieurs cycles de vie. [Banc existant](../../tests/tactical-benchmark.mjs) · [Recette](../../tests/README.md)
- **Acceptation.** Les 163 tests initiaux passent. Au p95, marche de 300 unités en Free/Line à 0,62/1,09 ms, combat mixte de 300 à 1,49/1,60 ms, combat mixte de 600 à 4,06/5,22 ms. États respectifs de 64 745/63 850, 74 375/72 955 et 141 964/140 358 octets. Les scènes de marche existantes emploient des fantassins et des archers. Conserver une mesure montée indépendante.

### 1 — Vitesse et cap individuels

- **Objectif.** Après la référence, intégrer le mouvement souhaité par le guidage avec la vitesse du rôle, la cadence du bataillon et les contraintes de terrain. Utiliser le cap existant et un état longitudinal privé. [Mouvement](../../dist/game.js) · [Rôles](../../dist/specializations.js)
- **Algorithme.** Borner les variations par le temps simulé. Anticiper l’arrêt par la distance de freinage et calculer la rotation par `v / max(R0, v² / aLatMax)`. Autoriser la manœuvre lente près d’une place. Vérifier les segments du trajet, subdiviser les grands pas localement. Un rejet, une correction de contact ou un étourdissement ne fournissent aucun élan.
- **Tests et acceptation.** À 25, 50 et 100 ms, vérifier démarrage, freinage, virage, demi-tour, mur, redirection, arrêt et reprise. Couvrir les caps de mêlée et de fin de Turn, les mouvements sans cible, les spécialisations et les escortes. Le cavalier rejoint aussi une place derrière lui. La simulation non montée conserve les résultats des scènes témoins.

### 2 — Géométrie effective et rotation

- **Objectif.** Après la locomotion, conserver `formationSlots`, `formationColumns` et l’affectation des boucliers comme sources du patron. Le déploiement, les aperçus et les vérifications d’emprise finale en dépendent. Les cibles effectives alimentent marche, cohésion, passage et arrivée. [Formations](../../dist/formations.js)
- **Algorithme.** L’angle commandé devient visible dès Turn. L’angle physique progresse. Limiter translation et rotation combinées selon la distance réalisable par le rang extérieur. Garder le centre fixe au repos et l’ordre de marche en mouvement. Limiter les réaffectations aux changements justifiés.
- **Tests et acceptation.** Turn mobile, immobile, remplacé ou refusé. Ligne montée large, mur mixte de 44 soldats, dernier bouclier perdu, largeurs de Line et Shield Wall, profondeur de Column, Loose redimensionnée, Free et Loose sans rangs fixes après reformation. Erreur maximale de 0,06 tuile à la fin de la reformation. [Suite tactique](../../tests/tactical.test.mjs)

### 3 — Colonne serpentine et passages

- **Objectif.** Après les phases 1 et 2, conserver une tête virtuelle et une trace privée de longueur bornée. Initialiser depuis les rangées formées, y compris les rangs incomplets dans chaque camp.
- **Algorithme.** Échantillonner le chemin accepté en distance cumulée. Chaque rangée lit le centre et la normale locale à sa profondeur. Vérifier les segments balayés par les files, leur espacement et le terrain. Chercher un flanc accessible, ralentir ou attendre. Retenir la trace encore occupée par la queue sur arrêt et redirection. Prévoir l’emprise finale centrée au but et la convergence aux étapes étroites.
- **Transitions.** Priorité aux cibles des passages et à Turn. Réamorcer depuis les rangs réels après une manœuvre ou un changement de patron. Conserver les survivants par identifiant après pertes, et les décalages de Link. La tangente locale peut évoluer pendant un même passage.
- **Tests et acceptation.** Parcours en S, trajet court, demi-tour, bord, barricade, arrêt et reprise, retrait de la tête, Resize, Merge, Link, capture de tour. Rangs arrière dans le virage parcouru, deux files du bon côté, arrivée au centre et mémoire bornée. Rejouer les croisements successifs, obliques, à deux flancs et bloqués.
- **Fluidité.** Conserver la priorité à l’immobile éligible, la correction de 75 %, le facteur 0,88 en croisement autorisé et 0,65 en reformation interne. Le Bloc, le mur de boucliers, les piques, les escortes et les groupes au contact conservent leurs priorités.

### 4 — Cycle de vie de l’ordre de charge

- **Objectif.** Après validation du déplacement, ajouter `charge(squad, target)` à la voie d’ordres de l’hôte. Vérifier propriété, type, autonomie, cible ennemie vivante, état de manche, mode passif, reformation, engagement initial et récupération avant toute mutation. La cible désigne le groupe ou la vague du membre choisi. [Ordres](../../dist/duel-orders.js)
- **États.** Préparation, accélération par propulsion réelle, armement individuel, consommation au premier coup admissible, mêlée et récupération. Borner la fenêtre des retardataires et la durée sans progrès.
- **Tests et acceptation.** Remplacement de route, ordre répété, refus atomique, pause, cible disparue, pique, ordre de mouvement ultérieur, revanche et fin de partie. Un ordre invalide préserve l’action en cours. Empêcher la transmission des droits d’impact par fusion ou liaison.

### 5 — Impacts, interface et équilibre

- **Objectif.** Brancher le droit d’impact sur le premier coup admissible de chaque cavalier. Résoudre le coup par `strike` avec portée, cap, vitesse acquise, disponibilité d’attaque, protection du Bloc, résistance, PV et crédit économique existants. Donner priorité à l’interruption par pique dans le même pas.
- **Lourds.** Transférer l’effet sur miliciens groupés vers l’impact commandé, supprimer le bonus de vitesse et le déclenchement automatiques. Conserver coût et caractéristiques ordinaires. Un membre éloigné du contact ne reçoit aucun effet collectif.
- **Interface.** Action en roue pour cavalerie autonome, choix de l’ennemi à la souris ou au toucher, motif de refus. Aligner la version de règles et les imports de cache. [Client](../../dist/app.js)
- **Tests et acceptation.** Mesurer dégâts et crédit exacts, arrières retardés, cible morte, piques dans les deux ordres d’itération, archers, Bloc et milice isolée ou groupée. Essais appariés aux niveaux 1, 5 et 10 en inversant les camps. Vérifier depuis l’invité, répéter le paquet, rejouer une manche. Les valeurs d’armement, bonus et récupération restent des paramètres d’équilibrage.

## Recette et extensions

À chaque jalon, exécuter `node --test`, les scénarios ciblés et les bancs appariés. Consigner matériel, version, paramètres et écarts. Examiner une hausse reproductible supérieure à 10 % du p95 des scènes sans cavalerie. Cibles documentaires de 25 ms par pas à 300 unités, 33 ms par image à 100 unités sur téléphone et +25 % maximum d’octets par état comparable. Caractériser les saturations à 600. Mesurer la mémoire après destruction et revanche. [Budgets](../tactical-system/08-tests-et-validation.md)

La recette humaine comprend un duel sur deux appareils et la reconnaissance de la cavalerie sans sprites distinctifs par quatre observateurs sur cinq. La console locale permet pause, ralenti, contrôle des deux camps et affichage des emprises. Conserver toute instrumentation visuelle dans le répertoire amovible de développement. [Console](../../dev/admin/README.md)

Les allures nommées, l’endurance, la cohésion comme modificateur de jeu, la charge de l’IA, les capsules, Column pour l’infanterie, Wedge et la charge en bataillon mixte sont des extensions indépendantes.

## Reprise de l’implémentation — 8 décembre 2026

L’arbre de travail local de `jib` contient la première implémentation des phases 0 à 5. Les 183 tests de `node --test` passent à la transmission, dont 20 nouveaux dans [la suite cavalerie](../../tests/cavalry.test.mjs). Le dernier passage complet a pris 8 secondes. Le moteur, les modules de locomotion et de trace, l’ordre hôte, la roue d’actions, le rôle lourd et la version de règles 22 sont présents. Les changements sont encore en cours de recette.

- Vérifier à nouveau les deux largeurs en fin de marche, les bords, le virage bloqué puis rouvert, Turn mobile, les pertes et les passages successifs. Un premier essai du banc signalait 0,15 tuile d’erreur finale sur la colonne étroite avant une correction de la convergence finale. Rejouer après cette correction.
- Finaliser les cas de charge à plusieurs rangs, le remplacement et la disparition de cible, l’impact contre Bloc, le mode passif, l’état de récupération et le duel invité. Contrôler les chemins d’ordres publics, y compris March et le ralliement général.
- Comparer les bancs étendus et le [banc cavalerie](../../tests/cavalry-benchmark.mjs) sur la version de référence et sur la version finale, avec chauffe, cinq répétitions et les mêmes scénarios. Vérifier la mesure des cycles mémoire et de la fusion réellement terminée. Ajouter les résultats finaux et les limites dans [la recette](../../tests/README.md).
- Vérifier le client et l’interface de développement. Distinguer les essais automatisés, les essais locaux en navigateur et les validations nécessitant un téléphone physique, un second appareil ou des observateurs.
