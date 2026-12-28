# Bélier

La carte **Battering Ram** et le raccourci **5** recrutent un engin de siège. Le bélier suit les règles de la formation libre et peut rejoindre un groupe **Link**. Il utilise un seul corps de collision et une seule réserve de points de vie. Le toit, le rondin et les six servants répartis sur les deux côtés appartiennent au modèle de ce corps. Les servants disparaissent avec l’engin.

Cliquez sur le château ennemi ou une barricade ennemie pour faire avancer le bélier vers la structure. Il peut aussi attaquer une barricade rencontrée en chemin ou à portée. Les tours suivent le système de capture. Les archers des unités de campagne et leurs spécialisations tirent des flèches que le toit arrête. Les projectiles des châteaux, la mêlée et les pierres de catapulte infligent leurs dégâts habituels.

## Cycle d’attaque

À portée, l’hôte oriente et arrête l’engin. Les servants rejoignent le rondin, le tirent vers l’arrière, puis accompagnent sa projection. Les deux suspentes pivotent ensemble et maintiennent le rondin à l’horizontale. Les servants rejoignent leurs positions de poussée pendant le retour du rondin.

Le moteur applique le coup au pas qui atteint le repère d’impact. Avant ce repère, il annule le cycle en cas de nouvel ordre de déplacement, de perte de la cible, de perte de portée ou d’accès, ou de destruction du bélier. Le temps écoulé depuis le début du cycle pilote aussi les poses affichées chez l’invité. Après l’impact, le retour du rondin peut se terminer même si le coup a détruit la barricade.

La catapulte et le bélier partagent la gestion du cycle de siège, l’animation de base des servants, les roues et les mécanismes de déplacement. Le bélier confie le coup à la résolution de mêlée existante. Chaque recrutement fournit un seul engin à tous les niveaux. Le catalogue `batteringRam` définit le prix, les points de vie, les dégâts, la portée, la cadence, la vitesse et le rayon de collision. Les repères du pendule sont définis par `ramCycle`. [Règles](../../dist/game.js) · [Repères](../../dist/siege.js) · [Animations](../../dist/art.js)
