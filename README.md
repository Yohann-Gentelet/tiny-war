# Tiny War

Tiny War begins with four tents around a campfire. Each completed solo battle earns a service mark, including draws and defeats. The camp grows into a hamlet, a village, a citadel and finally a fortified city. Select the command tent or its successor to see how many battles remain until the next level. Practice with your troops from the start. In the hamlet you can spend marks on archery research and a lodge upgrade without losing village progress.

Drag the village to explore the outer streets, even at the starting zoom. Select a round pin to see what the neighbors do there. **Reset village view** restores the starting angle, center, zoom and perspective. The village and battlefield remember their **Perspective** settings separately.

At your command tent, longhouse, village hall or castle, choose **Solo battle** to command blue against a computer-controlled red castle. For multiplayer, choose **Create duel**, send the invite to a friend and keep the host tab open during the match. In development, open **Console du village** in the village to edit the local profile or copy the camera settings.

Matches alternate between preparation and battle until a castle falls. During preparation, recruit squads and drag newly placed troops within their deployment area. Shift-click or box-select several squads to move, link, or merge them. Right-click a newly placed squad to change its formation. House upgrades apply to troops of that type placed during the current preparation phase. Both sides can choose Ready to start battle early. In solo play, the opponent signals readiness when it finishes recruiting. New placements stay private until battle begins, when ordinary battlefield visibility applies. Battle earns recruit points through kills, tower captures, and time holding towers. Surviving troops and unspent points carry into the next phase.

## Development resources

- [Contribution and agent guide](AGENTS.md)
- [Movement engine contracts](docs/design/movement-engine-architecture.md)
- [Tactical research and decisions](docs/tactical-system/README.md)
- [Catapult design](docs/design/catapult.md)
- [Weather and seasons](docs/weather.md)
- [Development console](dev/admin/README.md)
- [Testing and benchmarks](tests/README.md)

Record lasting architectural decisions in the relevant guide. Include the status, problem, chosen approach, rationale, tradeoffs, validation evidence and any decision it replaces.

### Home village layout

Each saved map has its own village. [village-wards.js](dist/village-wards.js) samples hills and woodland around the blue castle before the renderer levels the site. The home scene shifts the castle inland to leave room for the outer wards and surrounding slopes. Battle positions are unchanged. The wall follows this terrain. A lane circles the citadel and connects shorter streets, loops and dead ends. The keep and gates anchor the layout. The two sides of the citadel can trade places.

[`villageProgress`](dist/village-profile.js) counts unspent marks plus the cost of permanent upgrades, including on older saves. Account for new purchases here if they use service marks. [`createVillageLayout(map,level)`](dist/village-map.js) plans the full street graph and selects plots, pins and chimneys for the current level. The renderer and village routines use the same level. Growth keeps the home map, time and weather and leaves battlefield castles unchanged.

Use `view.layout.stops` and `view.layout.villageRoute(fromId,toId)` for errands in local `[x, depth]` coordinates. Keep destination IDs stable across seeds. The generator checks walking distances for nearby errands and makes room for every household. Reloading can change the time and weather without changing the layout.

Attach new destinations to streets with `frontage` in [village-wards.js](dist/village-wards.js). Reserve the whole lot, including a clear approach to the counter. [village-architecture.js](dist/village-architecture.js) uses those reservations when placing homes, gardens and trees. Map pins, lights and chimney smoke follow the same plan. The [layout tests](test/village-wards.test.js) check variation, repeatability, connectivity and clearance against rendered geometry.

Select a villager on the street or choose a name at a destination to see their job and current activity. [Village routines](dist/village-routines.js) selects residents as their workplaces appear. The full city has 42 individual schedules and 456 household residents on staggered shifts. The [village simulation](dist/village-life.js) reserves places along the streets, routes deliveries and breaks, and pairs nearby visitors for conversations and handoffs. These residents only appear in the home scene. The [village life tests](test/village-life.test.js) cover staffing, exchanges and the change to the night shift.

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
