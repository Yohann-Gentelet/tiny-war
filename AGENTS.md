# Tiny War agent guide

## Find the right checkout

Run commands from the game repository. In the shared Windows workspace, run `cd castle-duel` first. In a fresh clone of Tiny War, start at the clone root. The workspace parent has its own Git metadata. Confirm the target with `git rev-parse --show-toplevel`, `git remote -v`, and `git status --short --branch`.

The source branch is `main`. GitHub Pages serves the root of `gh-pages`. The files in `dist/` are the editable browser source and the complete static site. There is no bundling step. [Repository](https://github.com/Yohann-Gentelet/tiny-war) · [Live game](https://yohann-gentelet.github.io/tiny-war/)

## Know which rules you are changing

At the time of writing, the published source was `15fd540` (`army2`). The working tree also contained the `collisions1` revision. The mechanics below describe **that working tree**. The published revision had a 48 × 70 field, level-one training times of 10/12/15 seconds, and three house levels. Use `git diff HEAD -- dist` for pending changes and `git show <commit>:dist/game.js` for the balance of a particular release.

| File | Responsibility |
| --- | --- |
| `dist/game.js` | Authoritative rules, stats, training, placement, movement, damage, upgrades and victory |
| `dist/app.js` | UI actions, fixed simulation tick, host/guest commands, snapshots and rematches |
| `dist/art.js` | Three.js models, pixelated battlefield, arrow rendering and pointer-to-world coordinates |
| `dist/village.js` | House panels, ready squads, yard animation, drag/drop and upgrade controls |
| `dist/opponent.js` | Solo red player. Uses the same deployment and upgrade functions as human players |
| `dist/peer.js`, `server.mjs` | Local HTTP room signaling and static serving |
| `dist/public-room.js` | Public HTTPS signaling through PeerJS Cloud and peer-to-peer gameplay |
| `dist/index.html`, `dist/style.css` | Browser entry point, asset versions and responsive layout |

## Match and economy

- Blue is team 0 at positive z. Red is team 1 at negative z. Both see their own castle at the bottom. The 64 × 120 field has castles centered at z = ±56. Deploy on open ground in your home third, from z = 20 to 60 for blue or −60 to −20 for red. Troops cross the neutral middle in combat.
- Each castle starts at 1,000 HP. Its bow targets the nearest enemy troop within 7 tiles of its center and fires a 4-damage arrow every 1.5 seconds. Castle HP reaching zero ends the match. Both castles falling in the same tick is a draw.
- All houses start at level 1 with empty yards and zero training progress. Training runs continuously in match time and can accumulate unlimited squads. A deployment consumes the oldest squad only when its whole formation fits. Queued squads retain their trained headcount. Deployed troops take their house level at deployment and retain it in battle.
- Effective damage to enemy troops or their castle fills one shared meter per team. At 200 damage, the player can spend the meter on **one** house. The meter caps at one charge and resets on purchase. A house can reach level 10. Each level adds one unit to newly trained squads, shortens training time, and raises damage and resistance. Archers also gain range. In-progress training preserves its completion percentage. Exact gains are in `upgrades` and `troopStats()`.
- Drag from the yard, or select a squad and click/tap the field. Keys **1**, **2**, **3** select soldiers, archers and cavalry. Right-click with archers selected to deploy them holding position. Unit separation, castle footprints and detours are simulation rules and apply to both players.

### Level-one troops

| House and troop | Squad | Training | HP per unit | Damage per hit | Speed (tiles/s) | Range (tiles) | Attack interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Barracks · soldier | 20 | 15 s | 20 | 4 | 2.1 | 1.05 | 0.85 s |
| Archery lodge · archer | 10 | 18 s | 12 | 3 | 1.9 | 5 advancing, 8 holding | 1.2 s |
| Stables · cavalry | 5 | 23 s | 26 | 4, plus 2 vs archers | 4.2 | 1.35 | 0.9 s |

Each unit chooses its own target. Advancing units generally engage the nearest enemy within six tiles and otherwise approach the opposing castle. Archers deal damage on arrow impact. Holding archers stay in place and use their extended range. Cavalry prefers nearby archers until an enemy engages it in melee. Use `troopStats(type, level).size` for squad headcount. The raw `batch` field is an input to the size formula.

## Run and check a change

Run `npm start` and open [the local game](http://localhost:4173/). The Node server binds to port 4173 by default and accepts a `PORT` override. The browser libraries are vendored in `dist/`. No dependency install is needed for the current game.

In solo play the browser runs blue and the red AI. The AI checks for orders starting at five seconds, then every three seconds, and must wait for actual stock. In multiplayer the host runs `step(game, .05)` every 50 ms and sends a state snapshot every second tick. The guest sends deployment and upgrade requests. Apply validation in `game.js` on the host so guest requests follow the same rules. Opening the match menu pauses solo simulation. A multiplayer rematch requires both votes and creates fresh state.

For balance changes, exercise `create`, `step`, `deploy` and `upgrade` directly with Node. This PowerShell smoke test checks both teams’ starting economy against the current source constants:

```powershell
node --input-type=module -e "import assert from 'node:assert/strict'; import {create,step,troops,troopStats,squadCount} from './dist/game.js'; const s=create(); for(const v of s.villages) for(const h of Object.values(v)) assert.equal(h.stock.length,0); step(s,23); for(const v of s.villages) for(const t of Object.keys(troops)) assert.equal(squadCount(v[t].stock[0]),troopStats(t).size);"
```

For controls or networking, play a solo match and a two-browser room. Test the action as the guest and confirm the host reflects it. Local HTTP and public HTTPS use different signaling paths. When releasing browser changes, update the cache version in the HTML entry point and affected module imports so returning players load a consistent set of files.

## Push source and publish the game

For a **source-only push**, stage the intended paths by name, review `git diff --cached`, commit on `main`, and run `git push origin main`. For a **game release**, commit the intended source changes and use the procedure below to publish both branches together. Existing uncommitted edits stay outside the release. Review `git status --short` so you know exactly which changes that excludes.

From the game root in PowerShell, verify that `origin` points to `Yohann-Gentelet/tiny-war`. Use an authenticated Git account with push access. If using GitHub CLI, check `gh auth status`, then use `gh auth login` and `gh auth setup-git` when needed. Use the credential helper and keep tokens out of commands, logs and files.

```powershell
git fetch origin main gh-pages
if ($LASTEXITCODE) { throw 'Fetch failed' }

$source = git rev-parse main
git merge-base --is-ancestor origin/main $source
if ($LASTEXITCODE) { throw 'Review upstream main before publishing' }

# The Pages root is the exact dist tree of the selected source commit.
$tree = git rev-parse "${source}:dist"
if ($LASTEXITCODE) { throw 'Source commit has no dist tree' }
$parent = git rev-parse origin/gh-pages
$pages = git commit-tree $tree -p $parent -m "Publish Tiny War $source"
if ($LASTEXITCODE) { throw 'Pages commit failed; check your Git author identity' }

git push --atomic origin "${source}:refs/heads/main" "${pages}:refs/heads/gh-pages"
if ($LASTEXITCODE) { throw 'Review the push error before retrying' }
```

This keeps source history on `main` and appends a Pages commit with `index.html` at its root. An atomic, fast-forward push rejects conflicting remote changes. Refresh the remote refs and review them before retrying. A local `gh-pages` branch can lag the published one. Use `origin/gh-pages` after a fetch as the release parent.

**Windows ownership mismatch.** If authenticated Git runs under a different Windows user and refuses the checkout, perform the transfer through a temporary bundle. In the checkout, create a temporary branch pointing at the prepared `$pages` commit and bundle it together with `main`. In the authenticated shell, clone the bundle with `git clone --bare` into a fresh temporary directory owned by that user. Push the cloned refs atomically to the GitHub HTTPS URL, mapping the temporary branch to `refs/heads/gh-pages`. Verify both SHAs before removing the temporary branch and bundle. This is the transfer method used for previous releases.

The equivalent transfer commands are below. Run the first block as the checkout owner after preparing `$pages`. Keep the printed branch name and bundle path for the authenticated shell.

```powershell
$transfer = 'codex/pages-' + [guid]::NewGuid().ToString('N')
$bundle = Join-Path (Split-Path (Get-Location).Path -Parent) ('tiny-war-' + [guid]::NewGuid() + '.bundle')
git branch $transfer $pages
if ($LASTEXITCODE) { throw 'Could not create release ref' }
git bundle create $bundle main $transfer
if ($LASTEXITCODE) { throw 'Bundle creation failed' }
git bundle list-heads $bundle
Write-Output $bundle
```

In the authenticated shell, set `$bundle` and `$transfer` to those exact values. The bare clone's default remote points to the bundle, so supply the GitHub URL explicitly.

```powershell
$publish = Join-Path $env:TEMP ('tiny-war-publish-' + [guid]::NewGuid())
git clone --bare $bundle $publish
if ($LASTEXITCODE) { throw 'Release clone failed' }
git -C $publish push --atomic https://github.com/Yohann-Gentelet/tiny-war.git main "${transfer}:refs/heads/gh-pages"
if ($LASTEXITCODE) { throw 'Release push failed' }
```

### Verify publication

1. Run `git ls-remote origin refs/heads/main refs/heads/gh-pages` and compare both SHAs with the intended source and Pages commits.
2. Check the Pages deployment under [GitHub Actions](https://github.com/Yohann-Gentelet/tiny-war/actions). The deployment may still be building after the push succeeds.
3. Open the [public game](https://yohann-gentelet.github.io/tiny-war/) with a fresh query such as `?release=<short-sha>`. Confirm the HTML references the expected versioned entry module and that a changed asset loads. Exercise the changed feature before reporting what was verified.
