# Modèle d’équilibrage initial

L’hypothèse du MVP repose sur trois décisions observables. Libre occupe l’espace disponible, Ligne élargit la couverture et Bloc échange une partie de sa mobilité contre la capacité de tenir en mêlée. Les proportions idéales se calculent avant développement. Les résultats d’un combat avec ces formations restent à mesurer.

## Largeur de la ligne

À effectif complet, terrain dégagé et rang le plus large rempli, la distance entre centres extrêmes vaut `(colonnes − 1) × (2 × rayon + 0,12)`. Les largeurs Libre ont été vérifiées sur le moteur de référence. Les largeurs Ligne sont calculées pour le patron proposé.

| Troupe niv. 1 | Lot | Pas | Colonnes Libre → Ligne | Largeur Libre → Ligne |
|---|---:|---:|---:|---:|
| Soldats | 20 | 1,16 | 5 → 9 | 4,64 → 9,28 tuiles |
| Archers | 10 | 1,12 | 4 → 7 | 3,36 → 6,72 tuiles |
| Cavaliers | 5 | 1,60 | 3 → 5 | 3,20 → 6,40 tuiles |

**Cas des archers tenus.** Placer deux cibles à la même profondeur que l’ancre et à ±18,5 tuiles sur les côtés. L’extrémité de Ligne correspondante est à 3,36 tuiles de l’axe, soit environ 15,14 tuiles d’écart horizontal avec la cible. Elle peut tirer à portée 16. L’extrémité Libre à 1,68 tuile de l’axe reste à au moins 16,82 tuiles. Avec une cible unique à 13,5 tuiles de l’ancre, l’effet s’inverse pour la première salve. Les dix archers Libre sont à portée tandis que l’extrémité opposée de Ligne est trop loin. Les profondeurs des rangs sont prises en compte par la distance euclidienne du moteur.

Pour les soldats et les cavaliers, mesurer le temps pour engager deux contacts écartés, puis compter les membres participant aux deux premières secondes du combat contre une seule cible décalée. Pour toutes les maisons, mesurer les refus de dépôt près d’un allié ou d’un château. Une empreinte large porte un coût même pour les archers immobiles.

## Protection et économie du bloc

Vitesse initiale proposée ×0,88, soit 1,848 tuile/s pour un soldat au niveau 1. Pour un membre à sa place dans un groupe cohérent d’au moins trois survivants, la perte prévue est `min(PV, (0,90 × mêlée + projectiles) × (1 − résistanceDuNiveau))`. La protection reste suspendue pendant le désordre ou la reformation.

Un soldat de 20 PV reçoit cinq coups de 4 avant de tomber. Si toutes les frappes sont protégées et qu’il reste à son poste, il en faut six à 3,6. Ce palier peut lui donner un coup supplémentaire. Un impact de flèche dans la même séquence peut modifier le résultat. La jauge de l’adversaire reçoit uniquement les PV effectivement retirés, ce qui décale également les améliorations. Tester ces interactions sur des duels entiers. [Règles de dégâts actuelles](../../dist/game.js#L337)

## Comparaisons à réaliser

Comparer chaque ordre spécialisé à Libre, aux niveaux 1, 5 et 10 et à ressources comparables. Respecter le budget d’améliorations pour les compositions mixtes. Tester les deux postures des archers. Conserver les mêmes compositions et points de départ pour les comparaisons appariées.

| Situation | Mesure principale | Autre effet à surveiller |
|---|---|---|
| Deux groupes latéralement séparés | Délai avant engagement des deux côtés | Contribution ultérieure contre une cible unique |
| Cible centrée ou excentrée | Participants au contact ou à la première salve | Pertes et temps avant désorganisation |
| Dépôt encombré | Refus à ancre identique, conservation du lot | Temps nécessaire aux renforts pour intervenir |
| Course au château, puis défense sous tirs | Délai d’arrivée et PV du château | Temps avant amélioration et durée du duel |

Pour les scénarios avec tirs, commencer par 100 paires avec tirages appariés, inversions de camp et alternance de l’ordre de création. Le moteur déplace les unités successivement pendant son pas. Comparer les différences au sein des paires et leur intervalle à 95 %. Isoler les scénarios à ordres fixes des essais de l’IA pour distinguer l’effet d’une formation de sa fréquence de sélection.

**Critère de passage proposé.** Montrer un cas favorable reproductible et un coût mesurable dans un autre scénario. Viser initialement un écart d’au moins 10 % sur une mesure pertinente de combat, avec un intervalle apparié à 95 % excluant zéro. En cas de domination ou d’effet trop faible, ajuster la géométrie en premier, puis un seul coefficient à la fois. La compréhension du compromis fait l’objet d’un [test de lisibilité distinct](08-tests-et-validation.md).
