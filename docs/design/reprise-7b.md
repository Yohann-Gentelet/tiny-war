# Tiny War — Reprise de l’expérience 7B

**Point de reprise pour le prochain agent.** Bryan a validé 7A et autorisé l’expérience 7B. Le prototype, la comparaison et la revue technique sont terminés. **La décision de retenir ou de retirer le recul reste à prendre avec Bryan.** Commencer par vérifier son dernier message. En l’absence de décision, lui présenter les deux versions et recueillir son avis sur la lisibilité et la maîtrise des ordres. Ne pas commencer l’étape 8.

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

## Ce qui reste à décider

1. Recueillir l’avis de Bryan sur la décision tactique, la prévisibilité du recul et la maîtrise des ordres. Un ralliement pendant le recul interrompt le pas, mais un soldat encerclé peut mourir avant de se dégager.
2. Si Bryan écarte 7B, garder la référence 7A et retirer l’expérience de la version retenue avant validation finale. Si Bryan souhaite la retenir, convenir avec lui du périmètre d’intégration et des vérifications supplémentaires en production et en duel. La sauvegarde `test7b` est une expérimentation locale au solo.
3. Attendre la validation explicite de Bryan pour l’étape 7. Ne traiter ni les réserves 4A, 4B, 5A ni les comportements situationnels de 7A, reportés après la refonte. Ne pas engager l’étape 8.
