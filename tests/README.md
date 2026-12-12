# Tests et mesures de Tiny War

## Commandes courantes

Depuis la racine du dépôt avec Node 24, choisir les contrôles selon le comportement touché.

| Besoin | Commande ou référence |
|---|---|
| Suite automatisée complète | `npm test` ou directement `node --test` |
| Économie et règles générales | `node --test test/strategy.test.js` |
| Formations et ordres | `node --test tests/tactical.test.mjs` |
| Cavalerie | `node --test tests/cavalry.test.mjs tests/mounted-contract.test.mjs` |
| Caractérisation du déplacement | `node tests/movement-characterization.mjs` |
| Visibilité | `node --test test/visibility.test.js` |
| Synchronisation | `node --test test/state-sync.test.js test/guest-playback.test.js test/public-room.test.js` |
| Console | `node --test dev/admin/admin.test.mjs` |
| Équilibrage de l’IA | [Exemples en tête du banc](ai-balance.mjs) |

Pour une extension du déplacement, suivre les [contrôles obligatoires](../docs/design/movement-engine-architecture.md#tests-obligatoires-pour-une-extension). La caractérisation se lance séparément de `npm test` et lit la révision Git `dfb8f36`. Examiner aussi les valeurs de `historicalAssertion`. Le départ à `z=49` peut manquer le seuil historique sans faire échouer le banc. La [matrice de clôture](../docs/design/movement-engine-consolidation-plan.md#matrice-de-clôture) conserve cette réserve en ligne H.

## Recette du système tactique

Les recettes tactiques et de cavalerie ci-dessous conservent leurs conditions d’origine. Les nombres de tests, les versions de règles et les performances décrivent les révisions mesurées à l’époque.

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

## Livraison cavalerie sur `jib` — 8 décembre 2026

### Rejouer les mesures

Avec Node 24.22.3 depuis la racine du dépôt. Extraire les modules de `dfb8f36` dans un dossier temporaire permet de tester les deux versions sans changer de branche et avec les mêmes bancs.

```powershell
node --test
$refDir = Join-Path ([System.IO.Path]::GetTempPath()) ('tiny-war-dfb8f36-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $refDir | Out-Null
$zip = Join-Path $refDir 'reference.zip'
git archive --format=zip --output=$zip dfb8f36 dist package.json
Expand-Archive -LiteralPath $zip -DestinationPath $refDir
$ref = ([uri](Join-Path $refDir 'dist/game.js')).AbsoluteUri
node tests/tactical-benchmark.mjs $ref free 11 --extended --compare ../dist/game.js
node tests/tactical-benchmark.mjs $ref line 11 --extended --compare ../dist/game.js
node tests/cavalry-benchmark.mjs $ref 5 --compare ../dist/game.js
node --expose-gc tests/cavalry-benchmark.mjs $ref 5
node --expose-gc tests/cavalry-benchmark.mjs ../dist/game.js 5
node tests/cavalry-balance.mjs $ref
node tests/cavalry-balance.mjs
```

Intel Core i5-13600KF, Windows, pas de 50 ms. Chaque banc de temps fait une chauffe et cinq répétitions. Les bancs alternent l’ordre des deux versions à chaque répétition. Le banc tactique reprend la même graine pour les deux versions et son empreinte cumule les cinq états finaux sérialisés. Le banc monté inverse les camps à chaque répétition. On chronomètre le pas moteur seul et on mesure un message JSON d’état tous les deux pas, avant transport et sans rendu. Le tas est mesuré dans un processus distinct pour chaque version.

### Marche montée, passages et mémoire

Chaque cellule donne la référence puis le résultat local. L’arrivée exige que les unités aient terminé leur ordre, avec une tolérance de 0,2 tuile pour le centre formé et de 3,5 tuiles en Libre. L’erreur de rang est évaluée à 50 s pour les groupes à l’arrivée et les groupes stationnaires formés. Les contacts persistants sont échantillonnés toutes les 0,5 s sous 88 % de la somme des rayons, avec une tolérance de 0,001 tuile.

| Scène | Unités | Pas p50 / p95 (ms) | État p95 (o) | Dernière arrivée (s) | Erreur de rang finale (tuile) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Libre | 40 | 0,078 / 0,117 → 0,081 / 0,138 | 12 379 → 12 383 | 8,95 → 9,60 | — |
| Ligne | 40 | 0,119 / 0,218 → 0,168 / 0,302 | 11 978 → 11 980 | 8,75 → 9,00 | 0,000 → 0,003 |
| Colonne, deux files | 40 | 0,114 / 0,200 → 0,151 / 0,273 | 12 010 → 12 005 | 8,70 → 9,05 | 0,000 → 0,006 |
| Colonne, une file | 40 | 0,116 / 0,194 → 0,163 / 0,264 | 12 158 → 13 349 | 8,75 → 9,10 | 0,000 → 0,006 |
| Deux passages successifs | 48 | 0,124 / 0,357 → 0,138 / 0,398 | 10 049 → 10 127 | 10,50 → 10,80 | 0,008 → 0,008 |
| Croisement oblique | 28 | 0,100 / 0,194 → 0,114 / 0,228 | 8 428 → 8 423 | 20,45 → 20,45 | 0,000 → 0,006 |
| Deux flancs autour d’une foule | 36 | 0,141 / 0,681 → 0,160 / 0,618 | 9 090 → 9 181 | 11,75 → 20,65 | 0,000 → 0,006 |
| Contournement d’un Bloc | 28 | 0,079 / 0,140 → 0,091 / 0,203 | 6 205 → 6 318 | 13,45 → 16,75 | 0,000 → 0,006 |
| Barricade retirée après 9,5 s | 8 | 0,030 / 0,050 → 0,043 / 0,078 | 3 138 → 3 138 | 22,35 → 25,15 | 0,000 → 0,006 |
| Bataillons Colonne et Bloc | 140 | 0,523 / 0,749 → 0,585 / 0,889 | 39 249 → 39 239 | 19,80 → 20,20 | 0,000 → 0,002 |

Tous les ordres des dix scènes aboutissent dans les deux versions. Le nombre de survivants est égal à l’effectif initial dans ces essais en mode passif. Aucun couple ne reste sous le seuil de contact sur deux échantillons consécutifs. Le passage à deux flancs est le plus lent à terminer avec la locomotion montée. Après reprise, les deux largeurs de Colonne sont à moins de 0,006 tuile d’erreur finale en ligne droite, sous le seuil de 0,06. Le plus grand écart de volume sur le banc monté est de +9,8 % pour la Colonne à une file.

Après trois cycles de chauffe, les 16 cycles mesurés fusionnent chacun deux colonnes en une escouade de 16 cavaliers, attendent la fin de la reformation, font marcher la formation, détruisent les cavaliers et créent l’état neuf d’une revanche. Le tas après collecte va de 6,46 à 7,16 Mio sur la référence et de 6,93 à 7,79 Mio sur le résultat local. La médiane des cinq derniers cycles est de 6,69 → 7,22 Mio. Les deux séries se terminent en dessous de leur premier échantillon. La mesure porte sur le tas Node du moteur, indépendamment du rendu et des connexions navigateur.

### Charge et équilibre

Cinq graines par camp et par combinaison, avec alternance de l’ordre de création. Le banc compare une ligne montée en attaque normale et la même ligne avec charge. Les archers et le Bloc sont essayés aux niveaux 1, 5 et 10. Les piques et les lourds sont essayés aux niveaux 5 et 10, où les spécialisations sont disponibles. Le banc mesure la première perte effective et le crédit de dégâts trois secondes après ce contact.

| Cible | Niveau | Première perte moyenne en PV, attaque → charge | Crédit moyen après 3 s, attaque → charge |
| --- | ---: | ---: | ---: |
| Archers | 1 | 18,00 → 22,00 | 108,00 → 120,00 |
| Archers | 5 | 7,42 → 11,14 | 118,78 → 126,21 |
| Archers | 10 | 52,79 → 72,91 | 255,17 → 266,15 |
| Bloc | 1 | 3,60 → 7,20 | 32,40 → 43,20 |
| Bloc | 5 | 9,63 → 16,06 | 77,07 → 86,70 |
| Bloc | 10 | 11,58 → 17,03 | 104,24 → 115,14 |
| Piques en place | 5 | 4,82 → 4,82 | 48,17 → 51,38 |
| Piques en place | 10 | 8,69 → 8,69 | 84,55 → 84,55 |
| Milicien isolé | 5 | 7,00 → 11,00 | 49,00 → 57,00 |
| Milicien isolé | 10 | 9,50 → 13,50 | 60,00 → 60,00 |
| Milice groupée | 5 | 14,00 → 90,00 | 98,00 → 168,60 |
| Milice groupée | 10 | 19,00 → 95,00 | 127,80 → 204,55 |

Le gain des lourds contre la milice groupée est concentré sur l’impact commandé. Face aux piques, les tests inversent l’ordre des unités dans le pas et vérifient que le cavalier étourdi perd son propre bonus. Le gain total à trois secondes peut inclure des impacts d’autres cavaliers. Les tests suivent aussi le crédit après résistance et plafonnement aux PV, la disparition d’une cible, les retardataires, le remplacement d’ordre, la pause, les refus et la récupération.

Pour situer la disparition du passif, l’attaque ordinaire des lourds de `dfb8f36` produisait 82 et 174 PV de perte au premier contact de la milice groupée aux niveaux 5 et 10. Les valeurs de 90 et 95 PV ci-dessus demandent une charge. Ce banc mesure des affrontements prescrits et sert à comparer les paramètres de l’impact.

### Charge CPU du moteur et volume réseau

| Scène | Libre p50 / p95 (ms) | Ligne p50 / p95 (ms) | Libre p95 (o) | Ligne p95 (o) |
| --- | ---: | ---: | ---: | ---: |
| Archers tenus, 100 | 0,099 / 0,185 → 0,100 / 0,163 | 0,108 / 0,223 → 0,108 / 0,214 | 18 291 → 18 291 | 17 465 → 17 465 |
| Archers tenus, 300 | 0,349 / 0,495 → 0,354 / 0,489 | 0,356 / 0,509 → 0,359 / 0,518 | 53 629 → 53 629 | 51 231 → 51 231 |
| Archers tenus, 600 | 1,533 / 2,030 → 1,550 / 2,007 | 1,588 / 2,020 → 1,611 / 2,104 | 106 546 → 106 546 | 101 880 → 101 880 |
| Marche, 100 | 0,246 / 0,415 → 0,249 / 0,355 | 0,396 / 0,617 → 0,415 / 0,676 | 22 019 → 22 019 | 21 704 → 21 704 |
| Marche, 300 | 0,792 / 1,181 → 0,776 / 1,089 | 1,441 / 1,801 → 1,430 / 1,855 | 64 755 → 64 755 | 63 860 → 63 860 |
| Marche, 600 | 1,872 / 2,477 → 1,858 / 2,437 | 3,285 / 4,240 → 3,297 / 4,101 | 128 764 → 128 764 | 127 134 → 127 134 |
| Combat mixte, 100 | 0,400 / 0,619 → 0,410 / 0,666 | 0,452 / 0,693 → 0,519 / 0,924 | 30 382 → 30 310 | 29 748 → 29 800 |
| Combat mixte, 300 | 2,148 / 2,698 → 2,007 / 2,598 | 2,183 / 2,898 → 2,250 / 3,154 | 74 385 → 75 327 | 72 965 → 73 065 |
| Combat mixte, 600 | 5,268 / 6,491 → 5,251 / 6,423 | 7,121 / 9,300 → 6,459 / 8,508 | 141 974 → 142 049 | 140 368 → 137 370 |

Les douze scènes sans cavalerie produisent les mêmes empreintes d’état final et les mêmes volumes. Leur plus forte hausse du p95 agrégé est de 9,6 % pour la marche de 100 fantassins et archers en Ligne (0,617 → 0,676 ms). Sur le banc, le p95 maximal à 300 unités est de 3,15 ms sur un budget de 25 ms. À 600 unités, le combat mixte en Ligne atteint 8,51 ms au p95, avec des p95 par répétition de 8,18 à 8,68 ms. Le maximum atteint en volume est de 142 049 o, soit environ 1,42 Mo/s en JSON à 10 instantanés par seconde avant transport. La hausse de volume maximale est de 1,3 % sur le banc tactique.

### Vérifications des chemins d’ordre

- **Automatisation moteur et transport.** Les 199 tests passent. La suite vérifie les rotations à 25, 50 et 100 ms, les segments rejetés, les deux largeurs en S avec perte de la tête, Turn en marche, le bord, le demi-tour à la reprise, la barricade retirée, la capture et les passages. Elle suit March et le ralliement général via leurs points d’entrée moteur. Le test du salon public fait passer les paquets invités par le codec binaire de PeerJS et le traitement d’ordres de l’hôte. Il rejoue le même identifiant, vérifie les refus et soumet un paquet d’une ancienne manche après la revanche.
- **Navigateur local.** Chrome 158 avec WebGL a chargé le client de production et le duel HTTP du serveur de développement. Deux onglets ont négocié WebRTC et la version de règles 22. L’invité rouge a choisi une cible dans la roue à la souris. L’hôte a accepté, publié la phase de préparation et comptabilisé les dégâts à la reprise. La répétition du paquet a rendu le même accusé côté hôte. Après deux votes de revanche, l’invité a conservé le camp rouge et a donné une nouvelle charge par appui long tactile simulé. Une charge donnée directement par l’hôte est aussi entrée en préparation. Les deux options d’emprises de la console ont activé le calque côté hôte.
- **Salon public.** Deux onglets Chrome ont rejoint une invitation PeerJS Cloud depuis le jeu servi en HTTPS local. Le canal binaire a transmis la version 22 et les instantanés de préparation. Une charge rouge a abouti à des dégâts calculés par l’hôte. Dans les instantanés de développement, la suspension des vagues est représentée par `null`, une valeur que PeerJS peut encoder.
- **Rejouer le duel local.** Lancer `node dev/admin/server.mjs`, créer un salon, puis rejoindre l’invitation dans un autre onglet. Mettre la partie en pause dans la console. Générer un Bloc bleu à (10, 30) et une cavalerie rouge à (10, −30). Dans l’onglet rouge, ouvrir la roue par clic droit ou appui long, sélectionner la charge et toucher ou cliquer le Bloc. Vérifier la préparation en pause, puis reprendre pour observer l’impact et la récupération. Après la revanche, vérifier le retour du temps à ×1 et répéter la charge côté rouge. Activer les cases **Unités** et **Escouades** côté hôte.

### Contrôles sur appareils et auprès des joueurs

- Jouer le parcours sur un téléphone physique, avec un duel sur deux appareils via PeerJS Cloud. Observer le choix de cible au doigt, la réception des ordres et les délais de transport entre appareils.
- Chronométrer le rendu à 100 unités sur le téléphone de recette. Le budget est de 33 ms par image. Relever les appels de dessin et la fluidité de la lecture réseau.
- Demander à cinq observateurs de reconnaître la cavalerie à sa locomotion, en masquant les sprites distinctifs. Le seuil attendu est de quatre reconnaissances sur cinq. Relever aussi la compréhension de la roue et des refus.
