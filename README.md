# Tiny War

Tiny War opens in your fortified village. The village uses the battlefield's map renderer and frames the blue castle on the seed saved in your browser. Click a building to practice with its troops, research an archery drill, or upgrade the lodge. Completed solo battles earn service marks.

At the castle, choose **Solo battle** to command blue against a computer-controlled red castle. For multiplayer, choose **Create duel**, send the invite to a friend and keep the host tab open during the match. The dev console’s **Village** tab edits the profile saved at the development address.

Matches alternate between preparation and battle until a castle falls. During preparation, recruit squads and drag newly placed troops within their deployment area. Shift-click or box-select several squads to move, link, or merge them. Right-click a newly placed squad to change its formation. House upgrades apply to troops of that type placed during the current preparation phase. Both sides can choose Ready to start battle early. In solo play, the opponent signals readiness when it finishes recruiting. New placements stay private until battle begins, when ordinary battlefield visibility applies. Battle earns recruit points through kills, tower captures, and time holding towers. Surviving troops and unspent points carry into the next phase.

In battle, close infantry ranks support the soldiers ahead of them. A deep formation can push back a thin line. Soldiers in **Assault** can exploit a gap once it is wide enough.

To charge, right-click a rider in an independent cavalry squad or press and hold on touch. Choose the lightning bolt **Charge an enemy squad**, then click a visible enemy. Give the riders room to accelerate. They can break through a thin line, briefly scatter the guards, then turn back to attack. A second rank or planted pikes can stop them. A new charge requires a fresh order after recovery.

## Development resources

- [Contribution and agent guide](AGENTS.md)
- [Movement engine contracts](docs/design/movement-engine-architecture.md)
- [Tactical research and decisions](docs/tactical-system/README.md)
- [Catapult design](docs/design/catapult.md)
- [Weather and seasons](docs/weather.md)
- [Development console](dev/admin/README.md)
- [Testing and benchmarks](tests/README.md)

Record lasting architectural decisions in the relevant guide. Include the status, problem, chosen approach, rationale, tradeoffs, validation evidence and any decision it replaces.

## Hosting

Serve the contents of `dist/` over HTTPS for the public game. The public client uses PeerJS Cloud for signaling and WebRTC for gameplay. Both players need a network that allows a WebRTC connection. GitHub Pages can serve the contents of `dist/` from the root of a publishing branch.

### Publish a branch to GitHub Pages

Commit and push your work to GitHub first. From a checkout that contains the publishing script, run the command for the branch you want to publish. The script uses the committed `dist/` from that branch in `Yohann-Gentelet/tiny-war`. It uses your Git identity and needs Git push access to `gh-pages`.

| Branch | Command | Page |
| --- | --- | --- |
| `main` | `npm run pages -- main` | [Live game](https://yohann-gentelet.github.io/tiny-war/) |
| `yoy` | `npm run pages -- yoy` | [Yoy preview](https://yohann-gentelet.github.io/tiny-war/yoy/) |
| `jib` | `npm run pages -- jib` | [Jib preview](https://yohann-gentelet.github.io/tiny-war/jib/) |
| All three | `npm run pages -- all` | All three URLs above |

You can run every command from `yoy` without switching branches. Each command refreshes only the requested page or pages. Check [GitHub Actions](https://github.com/Yohann-Gentelet/tiny-war/actions) for the deployment. If another developer publishes during your run and Git rejects your push as non-fast-forward, rerun the command to build on the latest `gh-pages` commit.

## Local play

Run `npm start` (or `node server.mjs` if npm is unavailable) and open `http://localhost:4173/`. The included server handles LAN signaling for HTTP sessions.
