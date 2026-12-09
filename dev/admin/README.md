# Console de développement Tiny War

Lancer `node dev/admin/server.mjs`, puis ouvrir [le jeu de développement](http://127.0.0.1:4174/). Le serveur écoute sur `127.0.0.1` et accepte la variable `PORT`. Ouvrir **Console de développement** en bas à gauche. Le panneau se trouve dans l’onglet hôte, en solo ou en duel HTTP entre onglets sur la même machine.

## Utilisation

Chaque nouvelle partie commence avec les trois maisons des deux camps au niveau 3, sans spécialisation, et cinq lots en réserve par type. La milice est suspendue dès le départ et le camp rouge est sous contrôle manuel en solo.

Les cases **Unités** et **Escouades** de la section **Hitbox** affichent indépendamment les rayons de collision en cyan et les emprises des escouades au sol en orange. L’affichage est local à l’onglet hôte.

Dans **Temps**, choisir **Pause**, un ralenti (×0,25 ou ×0,5), la vitesse normale ×1 ou une accélération jusqu’à ×5. La pause arrête l’horloge, les déplacements, les combats et les décisions de l’IA ; les commandes restent disponibles. Le réglage s’applique à toute la partie, y compris à l’invité en duel local. Chaque nouvelle manche revient à ×1. Le menu du jeu continue aussi à suspendre la partie solo.

Le curseur **Heure du jour** et les boutons **Aube**, **Midi**, **Crépuscule** et **Minuit** modifient immédiatement l’éclairage, même en pause. L’horloge de la partie conserve sa valeur et le cycle reprend à l’heure choisie lorsque la simulation avance. L’invité voit le même éclairage. Chaque nouvelle manche commence à une heure aléatoire.

Dans **Météo**, choisir **Automatique**, **Dégagé**, **Nuageux**, **Pluie** ou **Neige**. La **Température de la manche** est tirée au sort au début et reste fixe. En mode automatique, les précipitations tombent sous forme de neige à 0 °C ou moins et sous forme de pluie au-dessus. Le temps passe par **Nuageux** avant et après les précipitations. Le ciel dégagé dure 14 à 22 minutes de jeu avant une réévaluation et a 50 % de chances de se prolonger. Par temps nuageux, le ciel peut rester nuageux, se dégager ou passer aux précipitations, chacune avec une chance sur trois, quelles que soient les conditions précédentes.

Les modes manuels restent actifs jusqu’au prochain choix et peuvent forcer la pluie ou la neige à n’importe quelle température. Revenir à **Automatique** conserve le temps actuel et relance un intervalle complet. L’éclairage et les précipitations évoluent progressivement pendant six secondes à chaque changement, même en pause. Le curseur **Enneigement** règle directement la couverture au sol. La neige s’accumule pendant les chutes et fond progressivement dès que le temps change, plus vite sous la pluie. Les conditions et l’enneigement sont partagés avec l’invité. Chaque nouvelle manche commence en mode automatique, avec des conditions et un enneigement initial tirés au sort. [Guide complet de la météo](../../docs/weather.md)

Dans **Plateau**, les tours ouest et est sont déverrouillées dès le début de chaque manche. Leurs cases permettent de les verrouiller ou déverrouiller séparément, sans attendre cinq minutes. Une tour verrouillée ne peut pas être capturée ni servir au déploiement ; son propriétaire, sa recharge et sa progression de capture sont conservés pour la reprise. Ces réglages s’appliquent aussi à l’invité et à l’IA.

La case **Suspendre les vagues de milice** arrête les nouveaux renforts automatiques des deux camps. Les unités déjà déployées et l’entraînement des maisons continuent. Décocher la case relance le compte à rebours là où il s’était arrêté. Une nouvelle manche suspend de nouveau les vagues.

Cocher **Mode passif** neutralise les attaques des deux camps et des châteaux, et retire les projectiles déjà en vol. Les troupes gardent leur camp, leurs ordres de déplacement et les collisions entre ennemis. Décocher la case réactive le combat. Le mode passif se désactive à la manche suivante.

1. Choisir le camp et la maison. Le niveau accepte les valeurs de 0 à 10. Les modifications s’appliquent aux futurs déploiements et conservent la réserve et la fraction de formation déjà acquise. Le niveau 0 verrouille la maison, suspend sa formation et remet sa progression à zéro. Une spécialisation peut être remplacée à partir du niveau 3 ou retirée à tout moment. Un retour sous le niveau 3 retire la spécialisation.
2. Utiliser **Ajouter en réserve** pour créer de 1 à 50 lots entraînés. **Générer et déployer un lot** place immédiatement un lot supplémentaire. **Déployer la réserve** consomme le lot le plus ancien. Le moteur valide la formation entière, les collisions, le tiers du camp ou les conditions de la tour. Pour les coordonnées au sol, le camp bleu a un Z positif et le rouge un Z négatif.
3. Sélectionner une tour ou les deux pour remettre leur recharge à zéro ou rétablir leur neutralité. Les troupes présentes peuvent reprendre la capture normalement. **Nettoyer le plateau** retire les troupes, groupes, projectiles et barricades, et efface les captures en cours. Les propriétaires des tours, leurs recharges, les réserves, les châteaux et les horloges conservent leurs valeurs. La prochaine vague de milice arrive à l’heure prévue.
4. En solo, **Contrôler l’IA manuellement** est activé au départ : l’IA ne donne plus d’ordres, même lorsque le camp bleu est sélectionné. Avec **Camp contrôlé dans le jeu**, basculer entre bleu et rouge à tout moment. La caméra, les cartes, la sélection et toutes les commandes habituelles du jeu suivent le camp choisi, notamment les déplacements, orientations, formations, attaques, Link et Merge. Le camp contrôlé reste indiqué dans le titre de la console, même repliée. Le sélecteur **Camp** de la section Maison reste indépendant et sert aux manipulations de la console. Le panneau inférieur permet aussi de donner des ordres au rouge. Le temps et le combat continuent. Décocher la case rend immédiatement le contrôle du rouge à l’IA et revient au bleu sans réinitialiser la partie. Chaque nouvelle manche réactive le contrôle manuel et revient au bleu. La bascule directe est réservée au solo.

## Architecture et frontières

- [server.mjs](server.mjs) est le point d’entrée de développement. Il sert le jeu depuis `dist/`, ajoute le panneau à la page hôte, interpose des modules et adapte en mémoire l’interface pour distinguer le camp contrôlé du rôle réseau. Les sources de production ne sont pas modifiées. Les parties locales utilisent le gestionnaire HTTP et la signalisation habituels du [serveur de production](../../server.mjs). Le serveur de développement annonce une adresse locale dans l’invitation.
- [session.js](session.js) garde la référence du match créé par le moteur. Il suspend la fonction de décision de l’IA sans suspendre la simulation. Les modules de production utilisent leurs points d’entrée habituels.
- [actions.js](actions.js) contient les manipulations réservées aux essais. Les quantités de lots, les durées, les spécialisations, les déploiements et les ordres passent par le moteur ou le gestionnaire existant. Les ajustements directs de niveau, de réserve et de plateau sont appliqués dans la simulation de l’hôte. L’invité reçoit les instantanés ordinaires du jeu. Le serveur n’expose aucun endpoint d’administration.
- La publication statique utilise exclusivement le contenu de `dist/`. Le lanceur de production `node server.mjs` sert les fichiers de `dist/` et les routes de signalisation. Il ne charge aucun fichier de `dev/admin/`. Ses exports `serveGame` et `serveAsset` servent uniquement à réutiliser les gestionnaires HTTP, sans dépendance au lanceur de développement.

## Suppression complète

Arrêter le lanceur de développement et supprimer le dossier `dev/admin/`, y compris ses tests et ce guide. Il n’existe ni script npm ni import de production à retirer. Continuer à lancer le jeu avec `node server.mjs` ou `npm start` et à publier `dist/`. Les exports génériques du serveur peuvent rester en place.

Lancer `node --test` pour la suite complète, ou `node --test dev/admin/admin.test.mjs` pour cette console. Les tests comparent notamment le HTML servi en production et vérifient que le serveur fonctionne dans un dossier sans copie de la console.
