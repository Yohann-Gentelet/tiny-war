# Tiny War — Dossier de recherche tactique

Le [plan de développement intégral](10-plan-de-developpement.md) réunit les résultats de l’étude et la feuille de route du MVP à la V1. Il reproduit la proposition soumise à Bryan, avec des liens vers le code relatifs au dépôt.

Les [décisions prises depuis cette proposition](09-risques-et-decisions.md) précisent l’engagement local d’une ligne de soldats, la scission d’une aile durablement engagée et la fusion de groupes compatibles.

Le [guidage de foule et la traversée Bloc–Libre](06-architecture-technique.md#guidage-de-foule-et-traversée-bloclibre) décrivent le choix technique, le code en service et les vérifications de cette interaction sur `jib`.

**Portée de l’étude.** L’existant et les mesures de référence correspondent à la branche `jib`, commit `e55c94ba870a51463147ab777b2d08a3fe316179`. Bryan a retenu le choix au déploiement, la reformation hors combat en V1, les rangs souples et la carte de l’époque jusqu’en V1. Le catalogue et les valeurs d’équilibrage du dossier sont des propositions.

**Implémentation actuelle.** Pour modifier une formation, consulter le [contrat du moteur de déplacement](../design/movement-engine-architecture.md), les [patrons disponibles](../../dist/formations.js) et les [tests tactiques](../../tests/tactical.test.mjs). Les [commandes courantes](../../tests/README.md#commandes-courantes) permettent de rejouer les contrôles.

| Document | Question traitée |
|---|---|
| [1. Analyse de l’existant](01-analyse-existant.md) | Comment les troupes sont-elles recrutées, placées, simulées et affichées aujourd’hui ? |
| [2. Recherche historique](02-recherche-historique.md) | Qu’attestent les sources et quelles formes peut-on transposer à l’échelle de l’escouade ? |
| [3. Conception du gameplay](03-conception-gameplay.md) | Quand le joueur commande-t-il et que font les figurines au contact ? |
| [4. Catalogue des formations](04-catalogue-formations.md) | Quelles unités peuvent prendre chaque disposition et quel compromis offrent-elles ? |
| [5. Interface et rendu](05-interface-et-rendu.md) | Comment choisir, prévisualiser et reconnaître une formation sur ordinateur et téléphone ? |
| [6. Architecture technique](06-architecture-technique.md) | Comment relier placement, déplacement, dégâts, IA et état multijoueur ? |
| [7. Équilibrage](07-equilibrage.md) | Quels effets peut-on calculer et lesquels faut-il éprouver en duel ? |
| [8. Tests et validation](08-tests-et-validation.md) | Qu’a-t-on déjà mesuré et comment décider qu’un jalon est prêt ? |
| [9. Risques et décisions](09-risques-et-decisions.md) | Quels choix sont actés, proposés ou conditionnés aux essais ? |
| [10. Plan de développement](10-plan-de-developpement.md) | Dans quel ordre réaliser et valider les travaux ? |
