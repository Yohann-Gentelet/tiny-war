# Recette du système tactique

Depuis la racine du dépôt, avec Node 24.

```powershell
node --test
node tests/tactical-benchmark.mjs baseline free 11 --extended
node tests/tactical-benchmark.mjs ../dist/game.js free 11 --extended
node tests/tactical-benchmark.mjs ../dist/game.js line 11 --extended
node tests/tactical-balance.mjs
```

Le serveur local se lance avec `node server.mjs`, puis le jeu s’ouvre sur [localhost:4173](http://localhost:4173/).

La recette de fusion ajoute deux scénarios qui font capturer une tour par une Ligne de cavaliers, redirigent la Ligne, puis déploient un renfort en Ligne depuis la tour capturée. Chaque scénario vérifie aussi le délai de recharge et la réponse à un ordre répété. Les mesures chiffrées ci-dessous datent de la version tactique avant cette fusion.

## Vérifications réalisées

- **Moteur.** Les tests couvrent les stocks anciens et entraînés, le placement aux limites et les refus atomiques, les châteaux, la séparation, le ciblage, les projectiles, la résistance, la cohésion et les ordres validés par l’hôte. En Libre, la simulation et l’économie ont aussi donné les mêmes états que `e55c94b` sur 1 500 pas appariés, après retrait des nouvelles métadonnées des escouades.
- **Premier contact.** Pour chacun des deux camps et sur chaque flanc, une cible latérale reçoit le premier coup du soldat le plus proche. Les 19 autres soldats parcourent 0,105 tuile pendant le même pas de 50 ms. Après un contact bref, le soldat revient à portée de sa place. La scission d’un soldat isolé a été exercée au seuil de 3 s, à 2,99 et à 3 tuiles.
- **Contrôles.** Le solo a accepté les dépôts Libre à la souris et Ligne au clavier. Un panoramique relâché sur un emplacement valide a conservé la réserve. Le parcours tactile simulé dans une vue de 390 × 844 a confirmé une Ligne d’archers en tenue avec un bouton distinct et a conservé le lot après annulation du geste.
- **Duel local HTTP.** Dans deux onglets du navigateur, l’invité rouge a déployé un Bloc, l’a reformé en Ligne et a fusionné deux autres Lignes de 20 soldats. Les deux vues ont affiché le même groupe de 40. Une revanche après deux votes a vidé les listes et rétabli les améliorations initiales. Une invitation émise par l’ancienne interface a affiché une demande de rechargement sur la nouvelle.

## Simulation et réseau

Intel Core i5-13600KF, Node 24.22.3, pas de 50 ms. Une partie de chauffe, puis cinq répétitions par scénario, avec les mêmes ancres et graines pour chaque version. Les archers tenus restent hors de portée. Les mesures de marche couvrent la progression vers le centre et celles du combat mixte couvrent les secondes 9 à 18. Le chronométrage exclut le rendu, la sérialisation et le transport. Le volume est celui d’un état JSON avant transport, échantillonné tous les deux pas.

| Scène | Pas p95, référence → Libre → Ligne | État p95, référence → Libre → Ligne |
|---|---:|---:|
| Archers tenus, 100 | 0,05 → 0,13 → 0,14 ms | 12 604 → 14 172 → 14 458 o |
| Archers tenus, 300 | 0,29 → 0,60 → 0,61 ms | 37 088 → 42 090 → 42 838 o |
| Archers tenus, 600 | 0,79 → 1,73 → 1,81 ms | 73 794 → 84 127 → 85 397 o |
| Marche, 100 | 0,14 → 0,19 → 0,24 ms | 15 236 → 16 445 → 16 387 o |
| Marche, 300 | 0,64 → 1,01 → 1,31 ms | 45 087 → 48 657 → 48 413 o |
| Marche, 600 | 1,75 → 2,76 → 3,87 ms | 89 947 → 96 970 → 96 379 o |
| Combat mixte, 100 | 0,14 → 0,14 → 0,18 ms | 19 803 → 21 620 → 22 353 o |
| Combat mixte, 300 | 0,92 → 1,00 → 1,39 ms | 51 508 → 55 691 → 57 493 o |
| Combat mixte, 600 | 2,93 → 2,98 → 3,96 ms | 95 525 → 104 026 → 106 310 o |

## Premiers essais d’équilibrage

- **Ligne.** Les essais des deux postures d’archers utilisent 100 paires par combinaison de niveau et de disposition des cibles, avec inversion des camps et alternance de l’ordre de création. Aux niveaux 1, 5 et 10, la première salve touche plus de cibles accessibles sur deux flancs et inflige moins de dégâts contre une seule cible excentrée. Au niveau 1 en tenue, le gain moyen sur deux flancs est de 1,77 PV, avec un intervalle apparié approximatif à 95 % de 1,48 à 2,06 PV. Sur un seul flanc, la perte moyenne est de 1,47 PV, avec un intervalle de 0,92 à 2,02 PV.
- **Bloc.** Le groupe arrête son ancre au contact pour tenir ses rangs. Les coefficients testés restent ceux du plan. En duel d’infanterie sans soutien, le Bloc a mis 0,65 à 1,60 s de plus pour tomber à la moitié de ses PV après le premier coup, selon le niveau et l’ordre de création. Son château a aussi subi davantage de dégâts dans cette configuration. Sans adversaire de campagne, le premier coup au château arrive 4,20 à 4,75 s plus tard. Les scénarios avec renforts et compositions mixtes restent à éprouver pour l’équilibrage.

## Recette restante

Toucher sur téléphone réel, temps d’image et appels de dessin sur les appareils de recette, mesure du transport sur deux appareils, signalisation publique HTTPS, et compréhension des formations et des refus auprès de cinq joueurs.
