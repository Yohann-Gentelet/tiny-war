# Tiny War — Réserves de validation de la refonte tactique

## Reprise rapide

**Étapes 4 et 5 validées avec réserves. Étapes 6 et 7A validées. Expérience 7B autorisée, décision en attente.** Les pistes ci-dessous restent à discuter avec Bryan. La validation d’une étape laisse ses réserves ouvertes jusqu’à une nouvelle décision explicite.

| Étape | État | Sujet à reprendre |
| --- | --- | --- |
| 1 · Référence | Validée | Aucune réserve exprimée |
| 2 · Contact | Validée | Aucune réserve exprimée |
| 3 · Réorientation | Validée | Aucune réserve exprimée |
| 3.1 · Réglages par unité et spécialisation | Validée | Aucune réserve exprimée |
| 4 · Commandement | Validée avec réserves | [4A · Commandes](#4a--commandes) et [4B · Réactions](#4b--réactions) |
| 5 · Relèves | Validée avec réserves | [5A · Bloc et Ligne en mêlée](#5a--bloc-et-ligne-en-mêlée) |
| 6 · Couverture des boucliers | Validée | [Recette de l’étape 6](../../tests/README.md#couverture-des-boucliers) |
| 7A · Formations sans recul | Validée | [Résultats et référence](../../tests/README.md#formations-sans-recul-individuel) et [observations différées](#revue-de-la-version-sans-recul) |
| 7B.1 · Recul individuel | Prototype conservé | [Comparaison](../../tests/README.md#expérience-de-recul-individuel) et [essais en solo](../../dev/admin/README.md#recul-individuel) |
| 7B.2 · Pression collective | Deux premiers contrôles validés. Décision en attente | [Reprise](reprise-7b.md) et [grandes batailles](../../dev/admin/README.md#grandes-batailles) |
| 7B.2 · Charge de cavalerie | Expérience en solo, à évaluer | [Essais H1 à H4](../../dev/admin/README.md#percée-de-cavalerie) et [résultats](../../tests/README.md#percée-de-cavalerie) |

**Branches.** La référence 7A est `dc9ae50` sur `tactical-change`. Après l’interruption, Bryan a demandé de conserver l’expérience et son [document de reprise](reprise-7b.md) dans un commit sur une nouvelle branche `test7b` et de la pousser. Cette autorisation concerne cette sauvegarde. Ne pas fusionner dans `tactical-change` ni basculer sur `jib`. Vérifier `git status --short --branch` et préserver le travail local avant toute intervention.

**Références.** Le [plan de refonte du combat tactique](https://chatgpt.com/space/page_5732853ccd5c8191b8ab1da59c62baef) définit l’ordre des étapes. Le [contrat du moteur](movement-engine-architecture.md) décrit le comportement en place. Lire la section concernée et les [recettes de test](../../tests/README.md) avant de proposer un changement. Avancer une étape à la fois et soumettre les décisions de conception à Bryan.

## 4A · Commandes

**Réserve de Bryan.** Appliquer Tenir, Engager ou Assaut aux formations paraît lourd. Il souhaite pouvoir commander ses troupes plus vite et plus naturellement. Le geste précis qui pose problème reste à isoler.

**Parcours à observer.** Déployer deux escouades, modifier la posture de l’une, sélectionner les deux, appliquer une posture commune, donner un déplacement puis changer de posture en combat. Refaire le parcours à la souris et au tactile, en solo puis comme invité. Noter les gestes, les resélections, les erreurs de destinataire et la visibilité de la posture active pendant un ordre. Vérifier aussi la fusion manuelle de postures différentes.

**Piste à comparer avec l’existant.** Garder le sélecteur à portée de la sélection courante et rendre son état lisible sans rouvrir de panneau. Comparer les gestes et erreurs avant de retenir un changement. L’interface sait déjà gérer une sélection mixte et appliquer une commande à plusieurs escouades.

**Entrées utiles.** [app.js](../../dist/app.js) contient `updatePostureControls`, `selectedOwned` et `mergePostureDialog`. Voir aussi [index.html](../../dist/index.html), [style.css](../../dist/style.css), [art.js](../../dist/art.js) et l’action `posture` de [duel-orders.js](../../dist/duel-orders.js). Préserver la distinction entre la posture mémorisée et l’ordre actif, le choix à la fusion et la confidentialité des ordres en duel.

## 4B · Réactions

**Réserve de Bryan.** Chaque formation devrait-elle réagir différemment à une même posture ? En Engager, il a vu le Bloc rompre ses rangs pour aller au contact. Il s’interroge sur une meilleure réponse. Le degré de liberté du Bloc reste à décider.

**Comparaison proposée.** Rejouer le même contact au centre puis sur une aile avec Ligne, Bloc, Mur et Cercle dans chacune des trois postures. Faire reculer l’adversaire. Distinguer une réaction autonome d’un ordre d’attaque explicite. Relever les soldats qui quittent leur place, le nombre de combattants capables de frapper, les trous du front, l’avance de l’ancre et le poste final.

**Hypothèse à soumettre.** En Engager, tester un Bloc qui avance groupé, avec une liberté locale du premier rang. Comparer à la réponse actuelle en plaine puis dans un passage. Vérifier qu’il apporte un appui réel sans reproduire l’enveloppement de la Ligne, dont Bryan apprécie la capacité à déborder un front plus court. Cette question rejoint la différenciation des formations prévue à l’étape 7.

**Acquis à préserver.** Les nouvelles escouades commencent en Tenir et conservent la dernière posture choisie après déplacement. Après un retrait adverse lors d’une réaction autonome, Engager revient au poste et Assaut conserve le terrain gagné. Après élimination de la cible d’une attaque ordonnée, distinguer le nouveau poste de la posture mémorisée.

**Entrées utiles.** Voir le [contrat des postures](movement-engine-architecture.md#posture-et-position-défendue), [game.js](../../dist/game.js) pour `setPosture`, `squadActiveOrder`, `postReaction`, `lineContact` et `fight`, puis [formations.js](../../dist/formations.js) pour la rigidité et les places. Dans [tactical.test.mjs](../../tests/tactical.test.mjs), le cas des deux ailes mesure une Ligne face au Bloc. Inverser les rôles pour étudier le Bloc qui réagit.

## 5A · Bloc et Ligne en mêlée

**Réserve de Bryan.** Dans le Bloc, les remplaçants semblent parfois incapables de passer. En combat, il a aussi observé une relève peu efficace dans la Ligne. La cause reste inconnue. La posture exacte, les dimensions, le type d’ordre et la géométrie du contact pendant ces essais restent à relever.

**Premier essai reproductible proposé.** Lancer `node --watch dev/admin/server.mjs`, ouvrir le [terrain de développement](http://127.0.0.1:4174/) et activer **Plateau → Hitbox → Unités et Relèves** à **×0,25**. Le [guide de la console](../../dev/admin/README.md) décrit les commandes. Le cercle rose indique la place à combler, le trait vert indique le soldat affecté.

1. Sur terrain plat, comparer un Bloc de 20 fantassins en 4 × 5 et une Ligne de 18 en 6 × 3. Ce sont des témoins proposés. Pour isoler ensuite l’effet de la forme, rejouer à effectif égal. Placer les défenseurs en Tenir au poste et donner l’ordre d’attaque uniquement à l’adversaire.
2. Comparer une perte centrale hors contact, la même perte sous pression frontale, puis un contact décentré et deux pertes dans la même file. Retirer l’attaquant sans déplacer les défenseurs. Vérifier si le remplaçant repart dès que le passage se libère. Refaire avec les deux camps inversés.
3. Enregistrer la posture, l’ordre actif, les identifiants, les places et les positions physiques à la perte, à l’affectation, au premier mouvement, au premier coup et à l’arrivée. Noter la durée d’arrêt, le corps ou obstacle interposé, les franchissements et la reprise de la cascade.

| Observation | Vérification dans [game.js](../../dist/game.js) |
| --- | --- |
| Aucun cercle rose | Vérifier `group.atPost`, `group.holdsRanks` et `recordBreaches`. La relève exige Tenir au poste. Un ordre en cours peut la suspendre. |
| Cercle rose sans trait | Vérifier `reserveSectors` dans [formations.js](../../dist/formations.js), puis `setAvailableReserve` et `assignRelief`. Chercher une réserve au contact, déjà affectée ou immobilisée. |
| Trait vert sans progression | Dans `fight`, examiner la priorité donnée au combat et aux passages alliés. Puis comparer le trajet de `reliefApproach` et `moveTroop` à la pose admise après `stopBlockedRanks`, `sweepContacts` et `separateUnits`. |
| Le soldat combat avant d’arriver | Mesurer séparément la capacité à bloquer l’ennemi et l’occupation de la place. Vérifier la reprise après dégagement. |
| Le rang suivant ne part pas | Contrôler `updateRelief`, la tolérance `RANK_SETTLED` et la réouverture de la place source par `openRelief`. La cohésion et `inRank` ne prouvent pas l’arrivée. |

**Référence et limites.** En Ligne 6 × 3 sans opposition, les deux arrivées ont été mesurées à 0,60 s et 1,20 s après la perte. Ces délais servent de témoin hors mêlée. Une réserve bloquée par un corps réel ou en train de frapper peut légitimement attendre. Rechercher surtout un arrêt persistant après dégagement, une affectation perdue ou un trajet refusé alors qu’un passage existe.

**À préserver.** La cascade suit chaque arrivée physique. Les réserves de la Ligne, du Bloc et du Mur restent locales. Seul le Cercle peut emprunter tout l’anneau intérieur en contournant le centre. Garder les collisions et la possibilité d’exploiter une brèche en cours de relève. Avant une correction, conserver un scénario qui reproduit le défaut, puis comparer le résultat avec et sans observation par la console.

## Contrôles et suivi

Depuis la racine avec Node 24, choisir les contrôles ciblés puis les deux contrôles complets pour toute évolution du mouvement.

```powershell
node --test tests/posture-combat.test.mjs tests/posture-merges.test.mjs tests/posture-ai.test.mjs tests/line-engagement.test.mjs test/public-room.test.js
node --test tests/tactical.test.mjs tests/circle.test.mjs dev/admin/admin.test.mjs
node tests/relief-benchmark.mjs
node tests/relief-benchmark.mjs --circle
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --cascade
node --test
node tests/movement-characterization.mjs
```

Le dernier contrôle de l’étape 5 comptait 645 tests réussis. Le dépassement depuis `z=49` reste hors du seuil historique de `dfb8f36` depuis avant la refonte. Comparer également `z=45`. Pour chaque réserve, ajouter la scène exacte, le diagnostic confirmé, la décision de Bryan, les fichiers et tests modifiés, les résultats avant/après et la validation finale. Conserver l’observation initiale.

## Validation de l’étape 6

Bryan a validé la section **Sixième étape proposée · Remplacer l’escorte par la couverture des boucliers** du [plan](https://chatgpt.com/space/page_5732853ccd5c8191b8ab1da59c62baef). Les réserves 4A, 4B et 5A restent des sujets séparés. Distinguer une place occupée, un bouclier correctement orienté et une interception effective. Une relève empêchée ne doit pas être masquée par une protection artificielle.

Pour la reprise, lire le [contrat des boucliers](movement-engine-architecture.md#couverture-des-boucliers) et rejouer les [essais de couverture](../../tests/README.md#couverture-des-boucliers). Les repères de protection et de portée de la [console de développement](../../dev/admin/README.md#protection-et-tir) complètent ces essais.

## Revue de la version sans recul

Bryan a validé 7A et signalé des comportements qui dépendent de la situation. Il souhaite les reprendre au cas par cas après la refonte. Les cas précis restent à décrire avec lui. Les comparaisons de la Ligne et du Bloc éclairent les observations 4B et 5A. Les trois réserves 4A, 4B et 5A restent ouvertes. Repartir des [essais de formations](../../dev/admin/README.md#essais-de-formations) et du [contrat des ouvertures](movement-engine-architecture.md#ouvertures-locales-en-assaut).

Le jeu reste en 7A pendant la revue. La première expérience de recul individuel est conservée comme témoin. Bryan a validé le calcul des appuis et des efforts, puis le recul coordonné, la progression dans l’espace libéré et les relèves lors des affrontements entre Ligne et Bloc. Il a demandé une légère augmentation de la réactivité et des scénarios de plus grande ampleur. Après le troisième contrôle, Bryan a retenu le raffinement de l’expérience. Le [contrôle de percée](../../tests/README.md#percée-entre-deux-défenseurs-vivants) examine la continuité des appuis et les intervalles entre défenseurs vivants. Attendre sa décision avant toute intégration.
