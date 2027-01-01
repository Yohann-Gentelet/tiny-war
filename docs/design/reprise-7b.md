# Tiny War — Reprise de l’expérience 7B

## Décision actuelle · intégration de 7B.2

Bryan a validé le comportement observé jusqu’au prototype `5d69346` sur `test7b`. La pression collective, le recul, l’exploitation des ouvertures et la percée de cavalerie sont actifs ensemble en solo et en duel. Le [contrat du moteur](movement-engine-architecture.md#recul-collectif-et-progression) et les [tests du jeu courant](../../tests/live-combat.test.mjs) décrivent cette version. Les témoins 7A et 7B.1 restent disponibles dans la [console](../../dev/admin/README.md#appuis-et-pression).

Les réglages ultérieurs pourront reprendre la sensibilité au pas, la charge sur grand front et le coût des mêlées denses. Les sections suivantes retracent les contrôles antérieurs. Cette décision remplace leurs demandes de validation et leurs restrictions au solo de développement. La publication et les autres étapes restent séparées.

## Historique · charge de cavalerie en 7B.2

Bryan a apprécié la nouvelle poussée du Bloc et demandé une traversée sous conditions, une désorganisation temporaire des défenseurs et un retour différé des cavaliers. La branche de travail reste **`test7b`**. La sauvegarde Git précédente est **`c15b159`**. Préserver les modifications et les fichiers non suivis des deux raffinements. Ne pas modifier `dist/`, les duels, les réserves 4A, 4B, 5A ou les cas différés de 7A. Aucune adoption, étape 8, intégration, publication ni opération Git d’écriture sans accord.

- Sur le [plateau solo](http://127.0.0.1:4174/), comparer [H1 à H4](../../dev/admin/README.md#percée-de-cavalerie). Lancer `node --watch dev/admin/server.mjs` à la racine si nécessaire. Commencer par H1 à ×0,5. Comparer à 7A puis regarder le Bloc, les piques et le front large.
- Le [contrat de charge](movement-engine-architecture.md#percée-de-cavalerie) décrit le partage des cibles, le contrôle du passage et le retour. La [recette](../../tests/README.md#percée-de-cavalerie) distingue les cavaliers déjà derrière les défenseurs, les gardes déplacés et les cavaliers revenus au contact. La charge ne se réarme pas au retour.
- GPT-6.2 Sol a préparé les scènes et les compteurs en niveau élevé puis les contrôles de compatibilité en niveau moyen. La revue indépendante de GPT-6.3 Astra en niveau élevé a permis de corriger les cas de la ligne en marche, de la disparition d’une cible et des piques déjà plantées.
- Sous Node 24.22.3, `node --test --test-concurrency=4` a réussi 826 tests sur 826. Les 16 tests des deux fichiers de charge passent aussi séparément. La caractérisation des mouvements conserve les résultats historiques du chantier pour Z = 45 et l’écart connu pour Z = 49. Dans le navigateur, H1 a été vérifiée en 7A et en percée, puis H2, H3 et H4 en percée. La production et les duels restent en 7A.
- **À évaluer avec Bryan.** Observer l’amplitude des écarts, le délai de reformation et la boucle de retour. Sur H4, les cavaliers ne franchissent pas tous le front. Le résultat varie encore lors des pas de 200 ms. Conserver les limites précédentes concernant le coût des combats d’infanterie denses.

## Historique · percée du front en 7B.2

Bryan a choisi de raffiner la pression collective après le troisième contrôle. Le prototype précédent est sauvegardé dans `c15b159` sur `test7b`. Le nouveau travail est local à cette branche et l’activation reste réservée au solo de développement. Conserver 7A en production et en duel. Ni adoption, ni clôture de l’étape 7, ni passage à l’étape 8 sans accord. Conserver les réserves 4A, 4B, 5A et le report des situations de 7A. Aucun commit, push, changement de branche ou déploiement sans autorisation.

- Commencer par [B4 et les variantes G](../../dev/admin/README.md#percée-du-front). Le Bloc maintient ses appuis et exploite en Assaut un passage physique entre deux gardes encore vivants. Le contre-exemple G3 montre l’intervention des ailes en Engager. Le [bilan avec les sources](../../tests/README.md#percée-entre-deux-défenseurs-vivants) sépare le franchissement de la simple déformation du front.
- Le [contrat des files](movement-engine-architecture.md#maintenir-la-poussée-et-exploiter-une-brèche) précise la priorité d’une contre-attaque immobile. La revue a fait corriger le cas E1 où le deuxième rang empêchait le premier de céder et pouvait le pousser artificiellement. Les ordres de déplacement gardent la priorité. Un décrochage peut rester physiquement bloqué.
- Les missions ciblées sont terminées. GPT-6.2 Sol a recherché les références de jeux en niveau moyen et traité les scénarios et les coûts en niveau élevé. GPT-6.3 Astra a fait la revue indépendante en niveau élevé. Bryan privilégie ces niveaux et réserve le niveau très élevé aux problèmes qui le justifient.
- Sous Node 24.22.3, les 808 tests passent. Les 30 trajectoires brutes de 7B.1 concordent avec le troisième contrôle. La caractérisation des mouvements conserve l’écart connu à Z = 49. Le banc a vérifié 72 comparaisons de 20 s avec et sans observation et 12 essais de retrait de 10 s. B4 et G1 à G4 ont été lancées dans le navigateur. Les duels en réseau ne font pas partie de cette expérience.
- **Validation à demander.** Examiner la lisibilité de l’ouverture, la différence de pertes entre Tenir et Engager, la dépendance au pas de simulation dans G4 et le coût de la mêlée dense avant une éventuelle intégration.

**Historique du troisième contrôle de 7B.2.** Bryan a validé le plan révisé, les cinq décisions de conception, le contrôle des appuis et des efforts puis les affrontements Ligne contre Bloc. Il a autorisé la suite sur `test7b` jusqu’à la décision sur la pression collective. Ne pas commencer l’étape 8. Aucun commit, push, changement de branche, fusion ou publication sans son accord.

## Troisième contrôle · raffinement retenu

L’autorisation couvre les ordres, rôles et compatibilités (7B.2.6), les comparaisons, la console et les performances (7B.2.7), puis la revue indépendante et le bilan (7B.2.8). Bryan a confirmé une légère augmentation de la réactivité sans modification de la distance maximale. Les [quatre grandes scènes](../../dev/admin/README.md#grandes-batailles) sont opérationnelles. Conserver les mesures du deuxième contrôle pour comparer les effets du réglage.

Après l’interruption, les deux missions de GPT-6.2 Sol en `high` étaient terminées. Les contrôles de compatibilité, le banc et les scènes ont été retrouvés. Sol a aussi réalisé le bilan comparatif. GPT-6.3 Astra en `xhigh` a repris les régressions du pont et de la Ligne de neuf. Une autre instance du même modèle a repris la revue indépendante. Le défaut provenait du retour au poste pendant une brève rupture de contact. Les gardes et leurs appuis attendent désormais pendant la poursuite rapprochée. Un appui dont le garde a reculé sans lui peut retrouver sa place.

Les [résultats du troisième contrôle](../../tests/README.md#troisième-contrôle-de-la-pression-collective) décrivent le réglage, les témoins historiques, la compatibilité, les pertes et les relèves. L’augmentation de la réponse à un effort persistant réduit l’écart entre les pas de 25, 50 et 100 ms en B1. Un décalage initial d’un quart de tuile garde un effet marqué. Sur le pont et la Ligne de neuf à 50 ms, les inversions répétées ont disparu.

- Les 805 tests de `node --test --test-concurrency=4` ont réussi sous Node 24.22.3. Les 14 tests ciblés du recul comprennent les ruptures de contact, le retrait public des poursuivants et la séparation de l’appui. Les neuf tests de compatibilité incluent les vues hôte et invité et le transport en mémoire. Les duels en jeu restent en 7A.
- La caractérisation du déplacement et les 30 résultats de recul individuel concordent avec les références locales. L’écart historique à Z = 49 demeure. Les 32 scènes de pression et les 12 témoins historiques ont produit 261 comparaisons de 20 s entre exécutions avec et sans observation. Les 87 cas du seul recul collectif ont été rejoués après la dernière correction. Les cas F1 à F4 ont été vérifiés dans la console, y compris le cadrage de F3 et les refus de terrain de F4.
- Pour la validation, commencer par **F1** et **F2** en différant les frappes, puis observer **F3** et **F4**. Comparer **B1** et **E4** avec frappes actives. En B1 le centre tombe. En E4 les ailes prennent part au combat et le centre survit. Regarder aussi le pont et la Ligne de neuf du groupe des témoins historiques.

Le [chronométrage isolé](../../tests/README.md#coût-mesuré-au-troisième-contrôle) dépasse l’objectif exploratoire de 10 % en mêlée dense. Avec 216 soldats, le pas médian passe de 3,268 à 4,274 ms, soit +30,8 %. Le surcoût des mêmes effectifs éloignés est de 2,7 %. La campagne ne mesure pas le rendu.

**Choix au moment du troisième contrôle.** Conserver 7A en production dans l’attente de son choix entre adoption, raffinement et abandon de la pression collective. La revue a reproduit une immunité au recul pendant une attaque explicite au contact. Il faut décider si une cible désignée par le joueur doit suffire à empêcher tout recul même lorsque l’attaquant ne se déplace plus. Les réserves 4A, 4B, 5A et le report des situations de 7A restent inchangés. La validation de cette expérience ne clôt pas automatiquement l’étape 7.

## Deuxième contrôle validé

L’autorisation concerne les outils de développement sur `test7b`. Conserver le jeu et les duels en 7A, le prototype individuel 7B.1 et le calcul de pression seul du premier contrôle. Le nouveau mode **7B.2 · Recul collectif** ajoute uniquement les déplacements de l’expérience. Le plan de la conversation complète le plan général qui décrivait encore le recul individuel. Aucun changement de branche, commit, push, fusion ou publication n’est autorisé.

Les trois missions interrompues ont été reprises et terminées. GPT-6.3 Astra en `xhigh` a vérifié le [recul coordonné et la progression](movement-engine-architecture.md#recul-collectif-et-progression). Deux agents GPT-6.2 Sol en `high` ont repris les [contrôles physiques et la console](../../tests/collective-retreat.test.mjs) et les [mesures comparatives](../../tests/pressure-comparison.mjs). Le banc mesure désormais le retour par rapport à la position initiale réelle du défenseur, y compris sur les fronts de largeur paire. Le travail de 7B.2 reste dans la copie locale à partir de `4c6826c`, avec des fichiers non suivis à préserver.

1. Sous Node 24, lancer `node --watch dev/admin/server.mjs` si nécessaire et ouvrir [la console](http://127.0.0.1:4174/). Suivre le [parcours de recul collectif](../../dev/admin/README.md#recul-collectif) d’abord sans repères puis avec eux. Le décompte de chaque essai commence à 7,25 s sur l’horloge de la console.
2. Comparer **E1** et **E2** avec les frappes différées. À 7,40 s, la file centrale peut reculer en terrain libre. Contre le mur, le même bilan de pression aboutit à un refus. Le terrain libéré en E1 permet le premier pas de progression à 7,45 s.
3. Comparer **B1** et **E4** avec les frappes actives en ne changeant que la posture bleue. Dans ces essais, le centre en Tenir tombe après 12 s. En Engager, les ailes se rabattent et le centre survit. Vérifier ensuite **B2** pour les relèves après des pertes. Demander à Bryan si la déformation du front et la réaction des ailes lui paraissent crédibles et prévisibles avant la suite.

Les [résultats du deuxième contrôle](../../tests/README.md#recul-collectif-et-progression) séparent recul, progression, franchissement et relève. Les [règles expérimentales](movement-engine-architecture.md#recul-collectif-et-progression) limitent la poussée aux contacts actifs et aux déplacements acceptés. Les seuils de déclenchement, la vitesse, le plafond de recul et le délai de retour sont des hypothèses d’essai. En B1 la continuité du contact reste sensible au décalage initial et au pas de 100 ms. La lisibilité et l’équilibre restent à évaluer.

Sous Node 24.22.3, `node --test --test-concurrency=3` a réussi 790 tests sur 790. Les 168 répétitions du banc collectif ont conservé les états vérifiés avec et sans observation. La caractérisation des déplacements est identique à la référence locale de 7A, y compris l’écart historique à Z = 49. Les 30 trajectoires du banc de recul individuel concordent avec celles de 7B.1. Le navigateur a servi à vérifier le recul accepté et refusé, la progression, les deux postures, la pause, le masquage, les légendes sur écran étroit et le nettoyage du plateau.

Conserver les réserves 4A, 4B, 5A et le report des comportements situationnels de 7A. Le contrôle complet des rôles et des ordres, la campagne de performance et la revue indépendante relèvent des étapes ultérieures.

## Premier contrôle validé · pression en observation

1. Vérifier la branche et le travail local avant toute intervention. `4c6826c` est le point de départ de 7B.2. Les fichiers de la nouvelle expérience peuvent être non suivis. Préserver la copie de travail. Aucune autorisation de commit, de push, de fusion ou de publication n’accompagne ce changement de branche.
2. Pour reproduire le premier contrôle, suivre le [parcours de pression collective](../../dev/admin/README.md#appuis-et-pression). Comparer d’abord la profondeur à front égal, puis la rupture d’un appui et l’arrivée d’un renfort.
3. Vérifier les [comparaisons de pression](../../tests/README.md#pression-collective-en-observation) et le [contrat expérimental](movement-engine-architecture.md#pression-collective-en-observation). Le jeu normal conserve 7A. Le prototype de recul individuel évalué précédemment porte désormais le nom **7B.1**. Le mode **7B.2 · Pression observée** mesure la pression sur les trajectoires de 7A, sans activer ce recul.

Le plan révisé autorise l’étude d’une contribution des rangs arrière à l’attaque et à la défense. La géométrie, le cap et la continuité des contacts déterminent une contribution dégressive et plafonnée. Le périmètre initial couvre les fantassins. Le repli coordonné limité, dépendant de l’espace physiquement disponible, était exclu de ce premier contrôle.

### État après l’interruption de 7B.2

Les travaux locaux des trois agents ont été retrouvés sur `test7b`. La [sonde](../../dev/admin/pressure-experiment.mjs) et les [contrôles physiques](../../tests/pressure-physics.test.mjs) ont été réalisés avec GPT-6.3 Astra en `xhigh`. Les [scènes](../../dev/admin/pressure-scenes.js), le [banc](../../tests/pressure-comparison.mjs), la [lecture des appuis](../../dev/admin/pressure-view.js) et le correctif de sélection sur le flanc ont été réalisés avec GPT-6.2 Sol en `high`.

- Les 24 scènes ont produit 144 lignes sur 20 s et les quatre scènes de contrôle 264 lignes courtes avec variantes. Les états comparés de 7A et 7B.2 sont identiques. Les 30 trajectoires du banc de recul individuel concordent avec la sauvegarde de 7B.1.
- Un contrôle complémentaire a rejoué les 12 témoins historiques de la console avec la sonde de pression. Le scénario de contact prolongé impose les frappes différées. Les 23 paires disponibles ont conservé les mêmes instantanés complet et invité et les mêmes places qu’en 7A pendant 20 s.
- Sous Node 24.22.3, `node --test --test-concurrency=3` a réussi 776 tests sur 776, dont la sélection du flanc en C4. Un contrôle de deux escouades liées sur 513 pas a conservé les vues et les places du déploiement à la seconde arrivée, avec un nouvel ordre au contact. La caractérisation du déplacement conserve le critère réussi à Z = 45 et l’écart historique à Z = 49. Ne pas corriger cet écart dans cette expérience.
- Pour reproduire le contrôle visuel, commencer par **A3** à 7,30 s, comparer **A5** et **C2**, puis **C4** et **D6**. Le navigateur a servi à vérifier les trois modes, le choix manuel, le masquage, les frappes, la pause, le ralenti et le nettoyage du plateau. En C4, le premier relevé suit désormais une attaque effective au centre du flanc touché. Le défenseur visé par l’ordre peut se trouver hors du contact.
- Les mesures n’établissent ni le réalisme des pondérations ni la compréhension par le joueur. Le coût d’un repli coordonné et ses conséquences tactiques restent à étudier après accord. Les mesures de performances historiques ci-dessous portent uniquement sur 7B.1.

## Historique de 7B.1

Les résultats ci-dessous décrivent le prototype sauvegardé à `4c6826c`. Dans ces sections, « 7B » désigne 7B.1. La comparaison et la revue de ce premier prototype sont terminées. L’adoption du recul reste à décider avec Bryan.

## Retrouver la bonne version

- **7A validée** correspond à `dc9ae50ffd6ae4ac521259ba9a8fe4a064755198` sur `tactical-change`. Le jeu normal et les duels utilisent toujours cette version. Le dossier `dist/` de l’expérience lui est identique.
- **7B expérimentale** est conservée sur `test7b`, branche demandée par Bryan après l’interruption. Son autorisation porte sur le commit de sauvegarde et le push de cette nouvelle branche sur `origin`. Elle ne vaut ni validation, ni autorisation de fusion, de publication Pages ou de nouvelle opération Git d’écriture. Les consignes de Bryan sur ces branches remplacent la consigne locale indiquant `jib`.
- Lire le [plan validé](https://chatgpt.com/space/page_5732853ccd5c8191b8ab1da59c62baef), les [réserves](tactical-change-reserves.md), le [contrat du moteur](movement-engine-architecture.md), [AGENTS.md](../../AGENTS.md) et les consignes locales applicables. Vérifier la branche et l’état du dépôt avant toute modification. Préserver les travaux non commités et les fichiers non suivis.

```powershell
git rev-parse --show-toplevel
git status --short --branch
git log -1 --oneline
git diff --stat dc9ae50 HEAD -- dist
node --version
```

Le dernier diff doit être vide pour le point de sauvegarde. La version Node de référence est 24.22.3. Les références Git et les scénarios versionnés suffisent pour reprendre sur une autre machine. Sur le poste d’origine, `.openai/step7/reference-7a.zip` contient aussi l’archive témoin de 7A. Son SHA-256 est `C119B36D0A727050BE25C1E07E9CF1CA250DD20D0741D125220E807E78D6ABD4`. Préserver cette archive.

## Travaux terminés et responsabilités

| Mission | Résultat et points d’entrée |
|---|---|
| Prototype, GPT-6.3 Astra xhigh | [Adaptateur en mémoire](../../dev/admin/retreat-experiment.mjs) et [12 tests physiques](../../tests/retreat-physics.test.mjs). Le pas maximal vaut 0,26 tuile. Un répit de 2 s suit le dernier déplacement accepté. Seuls les appuis proches orientés vers le contact comptent. Les corps, obstacles et ordres demeurent prioritaires. |
| Intégration de la console | [Serveur](../../dev/admin/server.mjs), [panneau](../../dev/admin/panel.js), [repère du dernier recul](../../dev/admin/retreat-view.js) et [contrôles en développement](../../dev/admin/admin.test.mjs). Activation explicite par partie solo. Le nettoyage du plateau termine l’expérience. Aucune donnée de recul ajoutée aux instantanés. |
| Comparaison et bilan, GPT-6.2 Sol high | [12 situations partagées](../../dev/admin/retreat-scenes.js), [banc de 15 paires](../../tests/retreat-comparison.mjs), [assertions](../../tests/retreat-comparison.test.mjs) et [résultats détaillés](../../tests/README.md#expérience-de-recul-individuel). Après interruption, les 30 trajectoires et les 18 médianes de performance ont été vérifiées à partir des données conservées. |
| Contrôles, GPT-6.2 Sol high | [Ordres, marches liées, relèves et vues hôte/invité](../../tests/retreat-orders.test.mjs). Suite et caractérisation terminées après reprise. |
| Revue indépendante, GPT-6.3 Astra xhigh | Trois défauts reproduits puis corrigés dans le prototype. Le mode passif clôt le pas entamé. Les gardes déployés et arrivés par ralliement retrouvent leur poste. Un retour encombré attend sa libération sans pousser les trois alliés du témoin. La revue a rejoué les corrections. |

Si une modification est demandée, conserver ces affectations et donner à chaque agent le seul contexte utile. Éviter les modifications concurrentes des mêmes fichiers. Ne pas relancer les travaux terminés à la seule lecture du message d’interruption.

## Montrer les deux versions à Bryan

Lancer `node --watch dev/admin/server.mjs` puis ouvrir [la console locale](http://127.0.0.1:4174/). Dans **Console de développement → Plateau → Recul individuel · expérience**, choisir la situation et relancer **7A · Sans recul**, puis **7B · Avec recul**. Chaque lancement remplace le solo et démarre en pause. Dans **Temps**, employer **Avancer de 50 ms** ou **×0,25**. Les [instructions de lecture](../../dev/admin/README.md#recul-individuel) expliquent le repère rose et son masquage.

| Situation à montrer | Ce qui distingue les deux versions |
|---|---|
| Défenseur isolé, Appui de face, Appui de côté | Après sept pas, l’isolé a reculé de 0,26 tuile en 7B. À 1,40 tuile derrière lui, un appui de face l’empêche de céder et un appui de côté le laisse reculer. La survie du garde soutenu est identique dans les deux orientations. À 1,16 tuile, un camarade peut bloquer le pas par sa seule présence. |
| Neuf en Ligne, Neuf en Bloc | Après 7,25 s de préparation, le centre de la Ligne tombe à +6,10 s en 7A. En 7B il cède à +0,25 s, les voisins se partagent les coups et les neuf survivent. Le Bloc garde ses neuf soldats dans les deux versions. |
| Percée vers la réserve, Contact prolongé | Avec les armes actives, les rouges passent à +1,15 s puis atteignent l’axe à +2,30 s dans les deux versions. Seul le témoin artificiel aux frappes différées crée un franchissement supplémentaire à +8,95 s en 7B. Le garde y recule dix fois en 20 s et dérive de 2,073 tuiles en Z. |
| Dos au mur, Pont simulé, Piques face à la charge | Aucun recul dans le mur ni pour les piques plantées. Le passage entre deux barricades simule le pont. Le garde y survit 6,35 → 7,05 s, sans différence de pertes. |

**Avis technique provisoire.** Conserver 7A pour le jeu. Le gain défensif de la Ligne est mesurable mais dépend du placement. Les combats armés testés ne montrent aucune percée plus rapide. L’orientation de l’appui devient difficile à distinguer du blocage physique en rangs serrés. Une partie de la lecture vient du repère de développement. Aucun joueur n’a encore fourni de score de compréhension. Proposer le [test en quatre questions](../../tests/README.md#lecture-par-le-joueur) avant de conclure.

## Vérifications et limites

- `node --test` a réussi **756 tests sur 756** sous Node 24.22.3, contre 739 en 7A et 695 avant 7A. `npm test` appelle la même commande.
- `node tests/movement-characterization.mjs` a renvoyé le code 0. Face à `dfb8f36`, le départ à Z = 45 respecte le critère à 6,10 s et Z = 23,108. Le départ à Z = 49 reste hors du seuil historique à 8,05 s et Z = 19,437. Cet écart est antérieur à la refonte. Ne pas le corriger ici.
- `node tests/retreat-comparison.mjs` rejoue les paires à graine 42 et pas de 50 ms. L’option `--raw` ajoute les trajectoires. La console et le banc reproduisent les mêmes poses et pertes sur 20 s. Les contrôles navigateur ont couvert les boutons 7A et 7B, les appuis, le Bloc, le pas manuel, le repère, le masquage et le nettoyage du plateau. Cette expérience vise le solo. Aucun nouvel essai de signalisation HTTPS n’a été réalisé.
- `node tests/retreat-comparison.mjs --bench` se lance seul, sans suite concurrente. Trois séries donnent 0,01110 → 0,01365 ms par pas pour trois soldats et 0,56359 → 0,58584 ms pour 216. Les plages denses se chevauchent. Le rendu et le réseau sont exclus. Voir le [protocole de mesure](../../tests/README.md#coût-de-7b).
- Les fichiers locaux `.openai/step7b/retreat.jsonl`, `perf.jsonl`, `suite.log` et `movement.log` sont ignorés par Git. Ils se régénèrent avec les commandes ci-dessus. Ne pas confondre cette absence sur une autre machine avec une tâche inachevée.

## Décisions différées sur le recul individuel

1. Recueillir l’avis de Bryan sur la décision tactique, la prévisibilité du recul et la maîtrise des ordres. Un ralliement pendant le recul interrompt le pas, mais un soldat encerclé peut mourir avant de se dégager.
2. Si Bryan écarte 7B, garder la référence 7A et retirer l’expérience de la version retenue avant validation finale. Si Bryan souhaite la retenir, convenir avec lui du périmètre d’intégration et des vérifications supplémentaires en production et en duel. La sauvegarde `test7b` est une expérimentation locale au solo.
3. Attendre la validation explicite de Bryan pour l’étape 7. Ne traiter ni les réserves 4A, 4B, 5A ni les comportements situationnels de 7A, reportés après la refonte. Ne pas engager l’étape 8.
