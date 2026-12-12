# Tests et validation

## Résultats déjà obtenus sur le moteur d’origine

L’étude a mesuré les modules JavaScript de `jib` au commit `e55c94b` avec Node. Les parcours sur écran et les essais des nouvelles formations étaient alors prévus pour la recette.

| Vérification réalisée | Résultat et conditions |
|---|---|
| Stock et placement | Pour chacun des deux camps, le château refuse un dépôt en son centre. Le lot de 20 soldats reste disponible et peut ensuite être posé sur terrain valide. |
| Effectifs et largeurs | Les effectifs aux niveaux 1 et 10 sont 20/29, 10/19 et 5/14 pour soldats, archers et cavaliers. Sur sol dégagé au niveau 1, largeurs observées entre centres extrêmes de 4,64, 3,36 et 3,20 tuiles. |
| Archers tenus hors de portée | Sur i5‑13600KF et Node 24.22.3, 60 pas de chauffe puis 240 pas de 0,05 s. Avec 100/300/600 unités, temps d’un pas au 95e percentile de 0,22/0,24/0,76 ms. Enveloppes JSON correspondantes de 13 027/38 167/75 982 octets avant transport. |
| Combat mixte | Sur la même référence de bureau, après une partie de chauffe, cinq combats démarrent chacun à 300 figurines de niveau 1. Par camp, six lots de soldats, deux d’archers mobiles et deux de cavaliers. Sur 900 pas mesurés entre 9 et 18 s après dépôt, médiane de 0,78 ms et 95e percentile de 0,99 ms. Sur les envois simulés tous les deux pas, enveloppe JSON au 95e percentile de 50 047 octets. |

Le scénario mixte utilise des réserves préparées pour lancer tous les lots ensemble. Les camps sont symétriques en profondeur. Les effectifs baissent pendant la mesure. La taille est celle de la sérialisation de l’enveloppe `{type:'state',game}`. Le chronométrage du pas exclut la sérialisation, le rendu et le transport. Le cas immobile et le combat mixte ont des charges différentes.

## Recette par jalon

| Jalon | Scénarios | Résultat attendu |
|---|---|---|
| Référence et placement | Rejouer Libre sur les deux camps. Inclure ancien stock entier, lot objet, amélioration après entraînement, effectif incomplet, bord, ligne de déploiement, château et allié sur une place. | À état identique, l’aperçu donne les positions réellement occupées. Refuser un patron incomplet conserve exactement le lot. |
| Bataille | Rangs en marche, acquisition par un membre, détour près du château, perte au milieu d’un rang, dernier survivant, regroupement. Tester les deux seuils de cohésion et la durée de stabilité. | Les figurines atteignent leurs places par leur mouvement réel. Les collisions restent valides, le groupe vide disparaît et les états correspondent à ce qu’on peut observer. |
| Engagement local et scission | Présenter une cible à gauche de vingt soldats en ligne. Comparer un contact bref et un engagement prolongé, puis répéter à droite. | Seule l’aile proche engage. Le reste avance en formation. Après un contact bref, l’aile revient. Après la scission, deux groupes autonomes subsistent, y compris à la fin du combat. |
| Fusion sur ordre | Maintenir deux lignes de soldats alliées hors combat côte à côte au-delà du délai d’éligibilité. Vérifier qu’elles restent indépendantes, puis ordonner leur fusion. Tenter aussi l’ordre avec des formations, types ou camps différents, après un simple croisement et après éloignement. | Deux groupes compatibles restent distincts tant que le joueur ne donne aucun ordre. Après un ordre valide, l’hôte et l’invité voient un seul groupe réunissant exactement leurs survivants. Un ordre inéligible laisse les deux groupes intacts. |
| Fusion et combat | Donner l’ordre avec une seule escouade engagée, puis avec les deux engagées. En multijoueur, engager une escouade entre l’envoi et le traitement de l’ordre. | L’hôte refuse la fusion dès qu’une escouade est en combat. Les deux groupes restent distincts. |
| Seuils et singleton | Tester immédiatement avant et au seuil de 3 secondes, en deçà et à partir de 3 tuiles, y compris avec un seul soldat détaché. | La scission a lieu dès que les deux conditions sont réunies. Le soldat seul reste une entité valide. |
| Voisinage, niveaux et plafond | Tester avant et à 2 secondes de voisinage continu dans la limite d’un pas de rang entre les bords. Fusionner des lots de niveaux différents puis essayer au plafond et une figurine au-delà. | L’ordre au plafond réussit. Au-delà, les deux escouades restent intactes. Chaque figurine garde son niveau, ses caractéristiques et ses PV. |
| Posture des archers | Pour deux lignes alliées hors combat et côte à côte, ordonner la fusion en avance/avance, tenue/tenue puis avance/tenue. | Les deux premières combinaisons permettent la fusion et conservent la posture commune. La troisième laisse deux groupes avec leurs postures respectives. |
| Combat et économie | Mêlée et projectiles sur le même soldat, flèche de tour, cible déjà éliminée, résistance à haut niveau, tirs des archers tenus/avançants, priorité des cavaliers et double destruction des châteaux. | Pondération unique de la mêlée protégée, PV et charge fondés sur les pertes effectives, égalité possible au même pas. |
| IA et multijoueur | Solo puis deux navigateurs sur HTTP local et HTTPS public. Dépôt depuis l’invité, empreinte périmée, commande répétée, versions incompatibles, menu solo et revanche à deux votes. | L’hôte applique une seule dépense par ordre accepté et fournit le motif d’un refus. Les deux vues convergent. La revanche réinitialise groupes, caches et commandes. |
| V1 | Reformation hors combat et en contact, place occupée, seconde commande en cours de changement, reprise du combat avant la fin. Inclure des archers tenus et un projectile déjà en vol. | Seule une escouade éligible se reforme. L’interruption permet le combat, le regroupement reprend ensuite. Positions, PV et délais d’attaque restent cohérents. |

À la révision `e55c94b`, le guide proposait un test de fumée Node sur l’économie initiale et le manifeste déclarait uniquement le démarrage. Pour rejouer les contrôles aujourd’hui, utiliser les [commandes courantes](../../tests/README.md#commandes-courantes). Les [tests de stratégie](../../test/strategy.test.js) couvrent l’économie et les [tests tactiques](../../tests/tactical.test.mjs) exercent notamment l’aperçu du déploiement et la reformation.

## Lisibilité, charge et décision de livraison

Sur ordinateur 1280 × 720 et mobile 390 × 844, exercer les deux camps aux zooms 1 et 3, à la souris, au clavier et au toucher. Inclure un dépôt refusé et un panoramique terminé au-dessus d’une zone valide. Demander à cinq joueurs de reconnaître Ligne et Bloc, d’expliquer leur principal compromis et d’identifier la raison d’un refus. Cible initiale de quatre réussites sur cinq pour chaque tâche.

Sur les mêmes scènes et appareils avant/après, relever le temps de simulation et le temps d’image au 95e percentile, les appels de dessin, les octets par état, les retards et les erreurs d’envoi. Examiner marche, mêlée dense et tirs à 100, 300 et 600 figurines. Budgets **proposés** : moins de 25 ms par pas à 300 figurines sur le poste de référence, au plus 33 ms par image à 100 figurines sur le téléphone de recette, et au plus 25 % d’octets supplémentaires à scène identique. Le palier 600 sert à caractériser les saturations. Reporter le modèle du téléphone et les versions de navigateur avec les résultats.

Compléter ces vérifications fonctionnelles et de charge par les parties appariées du [protocole d’équilibrage](07-equilibrage.md). La géométrie seule ne permet pas de conclure à l’intérêt tactique d’un choix.
