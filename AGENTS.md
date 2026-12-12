# Tiny War agent guide

## Find the right checkout

Run commands from the game repository. In the shared Windows workspace, run `cd tiny-war-gameplay` first. In a fresh clone of Tiny War, start at the clone root. The workspace parent has its own Git metadata. Confirm the target with `git rev-parse --show-toplevel`, `git remote -v`, and `git status --short --branch`.

The production source branch is `main`. GitHub Pages serves `main` at the site root and serves `yoy` and `jib` under their respective preview URLs. The files in `dist/` are the editable browser source and the complete static site. There is no bundling step. [Repository](https://github.com/Yohann-Gentelet/tiny-war) · [Live game](https://yohann-gentelet.github.io/tiny-war/)

## Know which rules you are changing

These rules describe the source checkout. Use `git diff HEAD -- dist` for pending changes and `git show <commit>:dist/game.js` for the balance of a particular release.

| File | Responsibility |
| --- | --- |
| `dist/game.js` | Authoritative rules, stats, recruitment, placement, movement, damage, upgrades and victory |
| `dist/app.js` | UI actions, fixed simulation tick, host/guest commands, snapshots and rematches |
| `dist/art.js` | Three.js models, pixelated battlefield, arrow rendering and pointer-to-world coordinates |
| `dist/terrain.js` | Generated map outline, elevation, cliff paths and the forest layout shared by scenery and rules |
| `dist/visibility.js` | Lines of sight, forest concealment and per-team views, re-exported by `game.js` |
| `dist/weather.js`, `dist/weather-art.js`, `dist/precipitation.js` | Forecasts, round temperature, snow accumulation, visual transitions and precipitation particles |
| `dist/village.js` | Troop cards, point balance, drag/drop and upgrade controls |
| `dist/opponent.js` | Solo red player. Uses the same deployment and upgrade functions as human players |
| `dist/peer.js`, `server.mjs` | Local HTTP room signaling and static serving |
| `dist/public-room.js` | Public HTTPS signaling through PeerJS Cloud and peer-to-peer gameplay |
| `dist/index.html`, `dist/style.css` | Browser entry point, asset versions and responsive layout |

See the [weather system guide](docs/weather.md) for forecast rules, rendering and verification.

## Moteur de déplacement

Toute création ou modification d'une unité, d'une formation ou d'un comportement de déplacement doit respecter l'architecture et les contrats définis dans [docs/design/movement-engine-architecture.md](docs/design/movement-engine-architecture.md).

Avant toute modification concernée, consulter cette documentation.

Privilégier les mécanismes communs existants et leurs points d'extension. Ne pas introduire de moteur parallèle ni dupliquer les responsabilités existantes.

Toute nouvelle unité doit satisfaire les tests de conformité applicables au moteur commun.

Toute évolution des contrats architecturaux doit être justifiée, testée et documentée.

## Match and economy

- Blue is team 0 at positive z. Red is team 1 at negative z. Both see their own castle at the bottom. The 180 × 120 field has castles centered at z = ±56 and towers at x = ±60. Deploy on open ground in your home third, from z = 20 to 60 for blue or −60 to −20 for red. Troops cross the neutral middle in combat.
- Each castle starts at 1,000 HP. Its bow targets the nearest enemy troop within 7 tiles of its center and fires a 4-damage arrow every 1.5 seconds. Castle HP reaching zero ends the match. Both castles falling in the same tick is a draw.
- Each castle also sends six militia at the start of the match and every 20 seconds. Militia share level-one soldier stats.
- All houses start unlocked at level 1. Each team starts with 150 recruit points and one ready upgrade, then banks one point per second of match time. All troops draw from that team's balance. A deployment spends the squad's cost only when the entire squad fits. Deployed troops take their house level and specialization at deployment and retain them in battle.
- Effective damage to enemy troops or their castle fills one shared meter per team. The starting charge covers the first 600-damage upgrade. Every purchase adds 50 damage to the team's next upgrade cost across all houses. Damage banks toward several upgrades, and a purchase deducts only its cost. The village shows the number ready and progress toward the next charge. Each team can spend 20 upgrades per duel, including the starting upgrade. The free level 1 in each house does not count toward the limit. Each level above 1 adds one unit to new squads and raises damage and resistance. Archers also gain range. Exact gains are in `upgrades` and `troopStats()`.
- Towers become capturable at 5:00 of match time. Squads can move to a tower before then. The base capture time is five seconds once the tower unlocks. An owned, uncontested tower can be used to deploy squads when ready.
- Drag from a troop card, or select a troop with **1**, **2**, or **3** and tap home ground or a ready tower you own. Player squads hold at their spawn positions by default and attack enemies within reach. Drag a friendly troop to rally its squad, or target an enemy squad by dropping on it. Right-click during a drag to add ground or attack waypoints. Unit separation, castle footprints and detours apply to both players.

### Level-one troops

| House and troop | Squad | Recruit points | HP per unit | Damage per hit | Speed (tiles/s) | Range (tiles) | Attack interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Barracks · soldier | 20 | 30 | 60 | 4 | 1.9 | 1.05 | 0.85 s |
| Archery lodge · archer | 10 | 36 | 36 | 3 | 1.7 | 10 advancing, 16 holding | 1.2 s |
| Stables · cavalry | 5 | 46 | 78 | 4, plus 2 vs archers | 3.8 | 1.35 | 0.9 s |

### Scaling from level 1 to level 10

Apply each increment once per level above 1. Squad size increases by one for every house level. Level 1 has zero resistance. HP, speed, attack interval, collision radius and the cavalry bonus stay constant.

| Troop | Damage per level | Resistance per level | Range per level | Collision radius |
| --- | ---: | ---: | ---: | ---: |
| Soldier | +0.10 | +2.7 percentage points | 0 | 0.52 |
| Archer | +0.28 | +1.8 percentage points | +0.30 tiles in either stance | 0.50 |
| Cavalry | +0.50 | +2.4 percentage points | 0 | 0.74 |

At level 10, a squad contains 29 soldiers, 19 archers, or 14 riders. Heavy riders cost 58 points. Use `troopStats(type, level)` for the effective stats. The raw `batch` value feeds the formula `size = 5 × batch + level − 1`.

### Combat and placement details

- Advancing troops acquire the nearest enemy within the greater of six tiles and their attack range. Holding archers acquire targets within their hold range. Cavalry prefers an archer within six tiles unless another enemy is already within the rider’s melee range.
- Collision clearance can extend troop-to-troop reach to the sum of both radii plus 0.08 tiles. Castle attacks use the closest point on the castle’s 5.4 × 3.7 footprint. Units route around obstructing castles. Moving units yield to units holding position during separation.
- Archer shots always hit within five tiles. Beyond that, hit chance drops by four percentage points per tile, or six against cavalry. Arrows that miss land to the side and deal no damage.
- Tower shots and successful archer shots resolve against the original target ID after `max(0.18 s, distance / 14)`. On impact, troop HP loss is capped at remaining HP and reduced by resistance. The team earns upgrade progress for actual HP removed, including by its towers, until it spends its last upgrade.
- The recruitment bar shows each squad's cost and the current recruit point balance. To spend a ready upgrade, use the card's upgrade button or right-click the card. Archers hold position after reaching a rally point.
- On each AI order, red attempts one affordable upgrade, then saves for or deploys its preferred squad. For central deployments it cycles through soldiers, archers and cavalry. It contests towers once they unlock and prioritizes cavalry on a flank or when it spots a blue archer at z < 3. Red targets the deepest blue incursion on its side, or the detected archer when sending cavalry. AI archers deploy behind the front line in advancing stance.

### Visibility

Fog of war applies only to generated maps (`create({mapSeed})`, every real match). On the classic field (`create()`), every troop stays visible and the rules behave as before.

- **Forests.** `forestTrees(map, radius)` in `terrain.js` plants the trees deterministically from the map. The renderer draws that layout, and `forestCanopy(map)` turns it into woods: 2-tile cells with at least three trunks within 3.5 tiles.
- **Concealment.** A troop standing in woods is hidden from the other team. It shows when an enemy troop or building comes within 6 tiles (`FOREST_SPOT_RANGE`), or for 4 s after it attacks an enemy troop (`ATTACK_REVEAL_TIME`, stored as `unit.revealedUntil`).
- **Lines of sight.** Any other enemy is seen when one of the team's troops or buildings is within sight range and the line between them is clear. Sight ranges (`SIGHT_RADIUS`) are 26 tiles for soldiers, 32 for archers and 30 for cavalry, 44 for the castle and 38 for an owned tower. A ridge blocks the view when the terrain rises above the straight line from the observer's eye (1.6 tiles above ground, 3.3 × castle scale for castles, 2.4 × tower scale for towers) to the target (1.1 tiles). Woods block the view, except for the observer's first 2 tiles and the last 3 tiles before a target that is not concealed. Troops at the edge of the woods therefore see out and can be seen once revealed.
- **Pass.** The host recomputes both teams' sets every 0.2 s of match time. Troops are grouped into 2-tile cells, and terrain sight lines between cells are cached per map. `visibleEnemies(s, team)`, `canSee(s, team, unit)`, `concealed(s, unit)`, `lineOfSight(map, from, to)` and `teamView(s, team)` are exported from `game.js`. With about 340 troops, a pass costs about 0.5 ms (p99 1.7 ms) for both teams.
- **Combat.** Troops acquire only enemies that their team sees. Melee contact (radii + 0.15 tiles) always counts. Castle bows also need the team to see their target. Attack and charge orders still steer toward the target squad, but they can strike its hidden members only in melee contact.
- **Views and network.** The host draws `teamView(game, team)`: its own troops plus the enemies that blue sees. The squad list, hover tooltips and attack drops read the same view. The guest receives `snapshot(game, 1)`, which omits blue troops that red cannot see, blue squads with no visible member, and blue routes and detours. Arrows are still sent. Deltas drop a troop that becomes hidden and resend it in full when it reappears, in its id order. Guest playback interpolates only between snapshots that both contain a troop.
- **AI.** `opponent.js` must read `visibleEnemies(game, 1)` or `teamView(game, 1)` rather than `game.units` so that it does not see hidden troops.

## Run and check a change

Run `npm start` and open [the local game](http://localhost:4173/). The Node server binds to port 4173 by default and accepts a `PORT` override. The browser libraries are vendored in `dist/`. No dependency install is needed for the current game.

In solo play the browser runs blue and the red AI. The AI checks for orders starting at five seconds, then every three seconds, and must wait for enough recruit points. In multiplayer the host runs `step(game, .05)` every 50 ms and sends a state snapshot every second tick. The guest sends deployment and upgrade requests. Apply validation in `game.js` on the host so guest requests follow the same rules. Opening the match menu pauses solo simulation. A multiplayer rematch requires both votes and creates fresh state.

For balance changes, exercise `create`, `step`, `deploy` and `upgrade` directly with Node. This PowerShell smoke test checks both teams’ starting economy against the current source constants:

```powershell
node --input-type=module -e "import assert from 'node:assert/strict'; import {create,step,deploy} from './dist/game.js'; const s=create(); assert.deepEqual(s.recruitPoints,[150,150]); assert.ok(deploy(s,0,0,30,'archer')); assert.ok(deploy(s,1,0,-30,'cavalry')); step(s,23); assert.deepEqual(s.recruitPoints,[137,127]);"
```

For controls or networking, play a solo match and a two-browser room. Test the action as the guest and confirm the host reflects it. Local HTTP and public HTTPS use different signaling paths. When releasing browser changes, update the cache version in the HTML entry point and affected module imports so returning players load a consistent set of files.

## Push source and publish the game

Check your current development branch, stage the intended paths by name, and review `git diff --cached` before committing. Push your development branch to `origin`.

Use [the publishing commands in README.md](README.md#publish-a-branch-to-github-pages) to publish from the checkout containing the script. The command reads the selected branch from GitHub and updates the generated `gh-pages` branch. Use an authenticated Git account with permission to push to the repository.

After publishing, check the Pages deployment in [GitHub Actions](https://github.com/Yohann-Gentelet/tiny-war/actions). Open the branch's URL and verify the entry module and an affected asset load, then exercise the changed feature.
