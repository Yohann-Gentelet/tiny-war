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
| `dist/opponent.js` | Solo red player with Easy, Normal, Hard and Brutal profiles. Uses the same deployment, order and upgrade functions as human players |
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
- Effective damage to enemy troops or their castle fills one shared meter per team. The starting charge covers the first 600-damage upgrade. Every purchase adds 50 damage to the team's next upgrade cost across all houses. Damage banks toward several upgrades, and a purchase deducts only its cost. The village shows the number ready and progress toward the next charge. Each team can spend 20 upgrades per duel, including the starting upgrade. The free level 1 in each house does not count toward the limit. Each level above 1 adds units to new squads and raises damage and resistance. Archers also gain range. Exact gains are in `upgrades` and `troopStats()`.
- Towers become capturable at 5:00 of match time. Squads can move to a tower before then. The base capture time is five seconds once the tower unlocks. An owned, uncontested tower can be used to deploy squads when ready.
- Drag from a troop card, or select a troop with **1** to **4** and tap home ground or a ready tower you own. Player squads hold at their spawn positions by default and attack enemies within reach. Drag a friendly troop to rally its squad, or target an enemy squad by dropping on it. Right-click during a drag to add ground or attack waypoints. Unit separation, castle footprints and detours apply to both players.

### Level-one troops

| House and troop | Squad | Recruit points | HP per unit | Damage per hit | Speed (tiles/s) | Range (tiles) | Attack interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Barracks · soldier | 18 | 30 | 60 | 4 | 1.9 | 1.05 | 0.85 s |
| Archery lodge · archer | 10 | 40 | 36 | 3 | 1.7 | 10 advancing, 16 holding | 1.2 s |
| Stables · cavalry | 14 | 38 | 78 | 4, plus 2 vs archers | 3.8 | 1.35 | 0.9 s |
| Siege · catapult | 1 | 65 | 160 | 26 per enemy in the impact radius | 1.15 | 23 | 5.2 s |

See the [catapult design](docs/design/catapult.md) for recruitment, the firing cycle and terrain impacts.

### Scaling from level 1 to level 10

Apply each increment once per level above 1. Each level adds two soldiers, one archer or one and a half riders to new squads, rounded down. Every catapult squad contains one engine. Level 1 has zero resistance. HP, speed, attack interval, collision radius and the cavalry bonus stay constant.

| Troop | Damage per level | Resistance per level | Range per level | Collision radius |
| --- | ---: | ---: | ---: | ---: |
| Soldier | +0.10 | +2.7 percentage points | 0 | 0.52 |
| Archer | +0.28 | +1.8 percentage points | +0.30 tiles in either stance | 0.50 |
| Cavalry | +0.50 | +2.4 percentage points | 0 | 0.74 |
| Catapult | +1.50 | +1.8 percentage points | 0 | 1.75 |

At level 10, a squad contains 36 soldiers, 19 archers, or 27 riders. Heavy riders cost 48 points. Use `troopStats(type, level)` for the effective stats. The raw `size` and `growth` values feed the formula `size + floor((level − 1) × growth)`, where `growth` defaults to 1.

### Combat and placement details

- Advancing troops acquire the nearest enemy within the greater of six tiles and their attack range. Holding archers acquire targets within their hold range. Cavalry prefers an archer within six tiles unless another enemy is already within the rider’s melee range.
- Collision clearance can extend troop-to-troop reach to the sum of both radii plus 0.08 tiles. Castle attacks use the closest point on the castle’s 5.4 × 3.7 footprint. Units route around obstructing castles. Moving units yield to units holding position during separation.
- Archer shots always hit within five tiles. Beyond that, hit chance drops by four percentage points per tile, or six against cavalry. Arrows that miss land to the side and deal no damage.
- On generated maps, archers on higher ground shoot further. The bonus is 0.6 tiles per height unit of the shooter above the target's ground, capped at +6 tiles for a 10-unit drop and −3 tiles for a 5-unit climb. One terrace of relief (about 5 units) is worth about 3 tiles. The rule treats the target as that many tiles closer, so acquisition, advancing and holding range, and the five-tile sure-hit distance all shift by the same amount. The classic field has no relief and no bonus. `archerReach(s, shooter, target)` and `elevationRangeBonus(s, from, to)` in `game.js` expose the rule to the AI and UI. Constants are in `ARCHER_ELEVATION`. The squad tooltip shows the largest downhill gain from the squad's position. Snapshots carry no extra state because guests recompute heights from the map.
- Tower shots and successful archer shots resolve against the original target ID after `max(0.18 s, distance / 14)`. On impact, troop HP loss is capped at remaining HP and reduced by resistance. The team earns upgrade progress for actual HP removed, including by its towers, until it spends its last upgrade.
- The recruitment bar shows each squad's cost and the current recruit point balance. To spend a ready upgrade, use the card's upgrade button or right-click the card. Archers hold position after reaching a rally point.
- On each AI order, red attempts one affordable upgrade, then saves for or deploys its preferred squad. It contests towers once they unlock and prioritizes cavalry on a flank or when it spots a blue archer at z < 3. Red targets the deepest blue incursion on its side, or the detected archer when sending cavalry. AI archers deploy behind the front line in advancing stance.
- The player picks the solo difficulty at the village castle. The choice is stored under `tiny-war-ai-difficulty`. Profiles live in `AI_DIFFICULTIES`:
  - **Easy** acts every six seconds, sometimes hesitates or deploys away from the threat, picks troops and upgrades at random, spends upgrades 30 seconds late, and leaves specialists idle.
  - **Normal** cycles soldiers, archers and cavalry, and switches to a counter only when the enemy army is lopsided.
  - **Hard** acts every two seconds and keeps Normal's troop rotation, counters and specializations. Its riders charge archers within reach, skipping archers guarded by pikes or perched on cliffs. Squads that are not ahead of a raid on the castle turn on the raiders.
  - **Ambush (Hard and Brutal).** When a visible enemy army advances, Hard hides one archer or rider squad, holding, in woods on its home ground. The spot lies 7–15 tiles beside the army's path to the castle and ahead of it, so passing troops do not spot it. Hidden riders charge when enemies come within 10 tiles. Hidden archers fire from cover. After at least 25 seconds in place, they attack the nearest seen enemy within 45 tiles once 12 seconds pass without a target in range, or after a minute if none ever came.
  - **Brutal** plays Hard tactics faster and receives 25% more recruit points. It is the only profile that changes the economy.
- Every AI keeps a ledger, read with `command.report()`: squads bought and recruit points spent per troop type, enemy HP each type removed (credited to the nearest trained ally in reach, never to militia), and the points each type lost. `tests/ai-balance.mjs` uses it to rebalance troops with the AI:
  - `node tests/ai-balance.mjs duel hard normal --seeds 1-8` plays each seed from both sides and reports wins, match length and each AI's ledger.
  - `node tests/ai-balance.mjs duel normal:archer normal` makes half of the first AI's squads archers. A lopsided army that beats a mixed one points to an overpowered troop.
  - `node tests/ai-balance.mjs duel hard+overwatch=true hard` overrides single profile fields to measure one behavior. Two switches are off in every profile because they lost to plain Hard: `overwatch` (archers holding high ground when defending, 1–7) and `towerRush` (riders sent to the nearest tower before 5:00, 4–6). The ambush tied plain Hard 5–5 and is on for Hard and Brutal.
  - `node tests/ai-balance.mjs matchups --level 4` and `mixes SSSAA SSACC` run equal-cost field fights without castles or militia.
  - `--troop cavalry:cost=40,size=12,growth=1.5` tries other costs and squad sizes without editing `dist/game.js`.

### Visibility

Fog of war applies only to generated maps (`create({mapSeed})`, every real match). On the classic field (`create()`), every troop stays visible and the rules behave as before.

- **Forests.** `forestTrees(map, radius)` in `terrain.js` plants the trees deterministically from the map. The renderer draws that layout, and `forestCanopy(map)` turns it into woods: 2-tile cells with at least three trunks within 3.5 tiles.
- **Concealment.** A troop standing in woods is hidden from the other team. It shows when an enemy troop or building comes within 6 tiles (`FOREST_SPOT_RANGE`), or for 4 s after it attacks an enemy troop (`ATTACK_REVEAL_TIME`, stored as `unit.revealedUntil`).
- **Lines of sight.** Sight is physical: a team sees any enemy that one of its troops, its castle or an owned tower has a clear line to. On open, flat ground or from high ground, that is effectively the whole field. A ridge blocks the view when the terrain rises above the straight line from the observer's eye to the target. The eye is 1.6 tiles above the ground for troops, 3.3 × castle scale for castles and 2.4 × tower scale for towers. The target point is 1.1 tiles above the ground. High ground therefore sees over a crest into the valley behind it. Woods block the view, except for the observer's first 2 tiles and the last 3 tiles before a target that is not concealed. Troops at the edge of the woods therefore see out and can be seen once revealed.
- **Far limit.** Only the air limits range (`sightRange(s)`): 300 tiles (`SIGHT_RANGE`) in clear or cloudy daylight. Rain multiplies it by 0.6, snow by 0.5 and a thunderstorm by 0.45 (`SIGHT_WEATHER`). Night halves it (`NIGHT_SIGHT`), with a gradual change through twilight that follows the sun's height in `day-night.js`.
- **Pass.** The host recomputes both teams' sets every 0.2 s of match time. Troops are grouped into 2-tile cells, and terrain sight lines between cells are cached per map. For each enemy cell, the pass tries the lookout that saw it last, then the buildings, the 6 nearest lookout cells and the 4 highest ones. It stops at the first clear line, and an enemy seen by none of them stays hidden. `visibleEnemies(s, team)`, `canSee(s, team, unit)`, `concealed(s, unit)`, `lineOfSight(map, from, to)`, `sightRange(s)` and `teamView(s, team)` are exported from `game.js`. With 170–360 troops on the field, a pass takes 0.4–0.75 ms at the median and 3–6 ms at the 99th percentile for both teams, about 0.15–0.3 ms per 50 ms tick on average.
- **Combat.** Troops acquire only enemies that their team sees. Melee contact (radii + 0.15 tiles) always counts. Castle bows also need the team to see their target. Attack and charge orders still steer toward the target squad, but they can strike its hidden members only in melee contact.
- **Views and network.** The host draws `teamView(game, team)`: its own troops plus the enemies that blue sees. The squad list, hover tooltips and attack drops read the same view. The guest receives `snapshot(game, 1)`, which omits blue troops that red cannot see, blue squads with no visible member, and blue routes and detours. Arrows are still sent. Deltas drop a troop that becomes hidden and resend it in full when it reappears, in its id order. Guest playback interpolates only between snapshots that both contain a troop.
- **AI.** `opponent.js` reads `teamView(game, team)`, so the solo AI sees only what its team sees.

## Run and check a change

Run `npm start` and open [the local game](http://localhost:4173/). The Node server binds to port 4173 by default and accepts a `PORT` override. The browser libraries are vendored in `dist/`. No dependency install is needed for the current game.

In solo play the browser runs blue and the red AI. The AI's first order and order interval depend on its profile. The first order comes up to 20% early and each interval varies by ±15%. The AI must wait for enough recruit points. In multiplayer the host runs `step(game, .05)` every 50 ms and sends a state snapshot every second tick. The guest sends deployment and upgrade requests. Apply validation in `game.js` on the host so guest requests follow the same rules. Opening the match menu pauses solo simulation. A multiplayer rematch requires both votes and creates fresh state.

For balance changes, exercise `create`, `step`, `deploy` and `upgrade` directly with Node. This PowerShell smoke test checks both teams’ starting economy against the current source constants:

```powershell
node --input-type=module -e "import assert from 'node:assert/strict'; import {create,step,deploy} from './dist/game.js'; const s=create(); assert.deepEqual(s.recruitPoints,[150,150]); assert.ok(deploy(s,0,0,30,'archer')); assert.ok(deploy(s,1,0,-30,'cavalry')); step(s,23); assert.deepEqual(s.recruitPoints,[133,135]);"
```

For controls or networking, play a solo match and a two-browser room. Test the action as the guest and confirm the host reflects it. Local HTTP and public HTTPS use different signaling paths. When releasing browser changes, update the cache version in the HTML entry point and affected module imports so returning players load a consistent set of files.

## Push source and publish the game

Check your current development branch, stage the intended paths by name, and review `git diff --cached` before committing. Push your development branch to `origin`.

Use [the publishing commands in README.md](README.md#publish-a-branch-to-github-pages) to publish from the checkout containing the script. The command reads the selected branch from GitHub and updates the generated `gh-pages` branch. Use an authenticated Git account with permission to push to the repository.

After publishing, check the Pages deployment in [GitHub Actions](https://github.com/Yohann-Gentelet/tiny-war/actions). Open the branch's URL and verify the entry module and an affected asset load, then exercise the changed feature.
