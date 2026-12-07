# Conception du gameplay

Le joueur engage un lot entraîné en choisissant la place qu’il occupera et la façon dont ses membres avanceront. Une même maison peut ainsi contribuer différemment à deux situations successives. Les maisons, leur rythme de recrutement et la jauge d’amélioration donnent le coût d’opportunité de ce choix. [Caractéristiques des quatre ordres étudiés](04-catalogue-formations.md)

## Choisir au déploiement

La maison détermine les dispositions disponibles. Le jeu prend l’effectif du lot le plus ancien, affiche son empreinte et contrôle toutes ses places. En ordre libre, il cherche autour de l’ancre les places manquantes comme aujourd’hui. Pour Ligne et Bloc, la silhouette doit tenir entière après le recentrage permis aux limites du tiers. Un refus conserve le lot. Cette différence donne à Libre un intérêt près des bâtiments et des alliés.

Les archers disposent de deux choix indépendants. La disposition règle la largeur du groupe. La posture détermine s’ils avancent ou tiennent, avec les portées existantes. Un archer tenu reste sur place pendant un engagement. Un cavalier en Ligne garde sa préférence individuelle pour les archers proches. Ces interactions donnent à chaque maison un usage de la ligne dès son premier niveau.

## Garder des rangs souples

En marche, un membre de Ligne ou Bloc rejoint une place autour de l’ancre commune à sa vitesse autorisée. Dans une ligne de soldats, repérer un ennemi à six tuiles laisse le rang en place. Si une cible arrive à gauche, seuls les soldats assez proches pour l’engager localement quittent leur place. Le centre et la droite continuent d’avancer en formation. La règle est symétrique pour un contact à droite. Après un contact bref, les soldats détachés regagnent leur place. Les collisions restent prioritaires et la mort d’une figurine laisse un trou dans le rang.

La cohésion mesure une proportion de **survivants**. Un membre est en place si sa distance à sa place théorique ne dépasse pas un pas de rang, mesuré après séparation physique. Tester une entrée en ordre à 75 % et une sortie sous 50 %, avec 0,5 s de stabilité. Entre les deux seuils, conserver l’état précédent. Cette marge évite un passage incessant entre les états lorsque deux voisins se repoussent légèrement.

La désorganisation est lisible dans les positions. Un bloc désorganisé perd sa protection de mêlée. Un soldat isolé garde le coût de vitesse du Bloc et retrouve la protection quand il rejoint sa place dans un groupe cohérent d’au moins trois survivants. Les rangs souples donnent au joueur une raison de surveiller comment arrive son escouade au contact.

## Scission et fusion des groupes

**Scission.** Si l’aile reste occupée longtemps pendant que le reste de la ligne progresse, les deux parties deviennent deux escouades indépendantes. L’aile peut poursuivre son combat et le reste de la ligne sa marche. Une fois le combat terminé, chaque groupe reste autonome. Le retour des deux groupes dans une même escouade relève alors de la règle de fusion.

**Fusion sur ordre du joueur.** Deux escouades du même camp, de même type de troupe et dans la même formation peuvent fusionner lorsqu’elles restent côte à côte et sont toutes deux hors combat. Si l’une est engagée, les escouades restent indépendantes. Elles continuent d’agir séparément jusqu’à ce que le joueur donne l’ordre de les fusionner. Cette règle vaut pour deux lignes de soldats déployées séparément comme pour deux groupes issus d’une scission. Une ligne de soldats et un bloc de soldats, ou une ligne de soldats et une ligne d’archers, restent distincts.

Les archers doivent également partager la même posture. Deux groupes en marche peuvent fusionner et continuer d’avancer. Deux groupes en tenue peuvent fusionner et tenir leur position. Une ligne en marche et une ligne en tenue restent distinctes.

**Seuils de départ validés par Bryan.** La scission demande à la fois 3 secondes d’engagement et au moins 3 tuiles entre les membres les plus proches des deux parties. Un soldat isolé peut devenir une escouade autonome, combattre puis fusionner selon la règle commune.

Pour devenir éligibles à la fusion, les deux escouades compatibles doivent rester côte à côte et hors combat pendant 2 secondes, avec au plus un pas de rang entre leurs bords. Des niveaux différents sont compatibles. Chaque figurine conserve son niveau, ses PV et ses caractéristiques. L’effectif résultant est plafonné à deux fois la taille d’un lot du type concerné au niveau du membre le plus élevé des deux groupes. Ainsi, au niveau 1, deux lignes de 20 soldats peuvent fusionner en une ligne de 40. Une troisième ligne de 20 dépasserait le plafond. Ces valeurs serviront de référence aux premiers essais.

## Changer d’ordre en V1

Autoriser la reformation de sa propre escouade après deux secondes de jeu sans cible hostile acquise, attaque ni perte de PV. Vérifier la place disponible autour de l’ancre courante sur le terrain entier. Ignorer les anciennes places de l’escouade lors du contrôle de sa nouvelle empreinte. Un seul changement peut être actif.

Les survivants rejoignent leurs nouvelles positions. La protection de Bloc est suspendue pendant le déplacement. Une reprise du combat interrompt le regroupement, qui reprend au calme. Le passage en Libre libère les places. Pour des archers tenus, le repositionnement est local à l’ancre et respecte le délai de tir déjà engagé. Les flèches en vol poursuivent leur résolution.

## Mécaniques différées

| Mécanique | Arbitrage |
|---|---|
| Moral | Une déroute accélérerait les pertes alors que les dégâts financent déjà la progression adverse. Reconsidérer si le joueur dispose d’une réponse distincte au décrochage d’un groupe. |
| Fatigue | Le joueur ne règle actuellement ni l’itinéraire ni les pauses. La vitesse et le temps de reformation rendent le coût de mobilité visible dès le MVP et la V1. |
| Zones de terrain | Exploiter d’abord les limites, châteaux et encombrements simulés. Après la V1, tester une zone symétrique dont la règle et le dessin coïncident. |

Le [rapport historique](02-recherche-historique.md) expose les inspirations. Les seuils de cette fiche et les avantages comparés doivent être éprouvés selon le [modèle d’équilibrage](07-equilibrage.md).
