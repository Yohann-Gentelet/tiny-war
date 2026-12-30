# Tiny War

Choose a building from **Construction** and move the pointer over the village. The ghost snaps to nearby clear ground. Its outline reserves room for upgrades and the arrow points out of the entrance. Green means you can build. Red means the position is blocked. Click to build, or tap to preview and choose **Build here**.

Use **R** or **Shift+R** to rotate in either direction, the arrow keys to adjust, and **Esc** to cancel. You can also rotate from the panel. **Move buildings** lets you reposition a building for free. Build the **Command tent** to start battles. Construction is instant. Your browser saves each building’s position and facing.

Each completed solo battle earns a service mark, including draws and defeats. The camp grows into a hamlet, a village, a citadel and finally a fortified city. Buildings keep their position and facing as they grow. Select the command tent or its successor to see how many battles remain until the next level. Once you have the craft tent and archery lodge in the hamlet, spend a mark at the craft tent to upgrade the lodge without losing village progress.

Drag the village to explore the outer streets, even at the starting zoom. Select a villager to see their current activity. **Reset village view** restores the starting angle, center, zoom and perspective. The village and battlefield remember their **Perspective** settings separately.

Open **Settings → Graphics** in the village or match menu. The remaining graphics choices apply to both views and are saved in this browser.

- **Render resolution** scales the 3D image relative to the game area. Lower it to improve frame rate without shrinking the interface.
- **Antialiasing** smooths edges. FXAA filters the rendered image, MSAA samples geometry edges up to four times where supported, and the combined mode uses both.
- **Shadow quality** controls shadow map detail. Auto uses the device preset. **Shadow antialiasing** filters shadow edges independently with PCF or Soft PCF.
- **Bloom** adds a glow around highlights. **Tilt-shift** blurs the outer edges at the top and bottom of the view. The elevation overlay disables both effects temporarily.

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

Each saved map has its own village. [village-wards.js](dist/village-wards.js) samples hills and woodland around the blue castle before the renderer levels the site. The home scene shifts the castle inland to leave room for the outer wards and surrounding slopes. Battle positions are unchanged. The wall follows this terrain. A lane circles the citadel and connects shorter streets, loops and dead ends. The gates and the fixed command tent / hall / castle at the back center of the citadel anchor the layout; the main seat is always present and cannot be moved.

[`villageProgress`](dist/village-placement.js) counts unspent marks plus the cost of permanent upgrades. `availableBuildings` lists unlocked placeable models (excluding the fixed castle). The former plot assignments are converted to coordinates near the original buildings when an old profile loads. [`buildVillage`](dist/village-profile.js) stores each placed building’s `{x,depth,yaw}` in village coordinates. Neither the camera nor the level changes those coordinates.

[`snapBuilding`](dist/village-placement.js) samples a staggered grid with a small offset determined by the map seed. It chooses the nearest valid center within reach of the pointer at the selected angle. The preview and save both call `canPlace`, checking the largest future footprint against other buildings, the campfire, gates, walls and outer streets. `buildingPreview` in [art.js](dist/art.js) batches the actual model once per selection and moves the translucent copy without rebuilding the scene.

[`createVillageLayout(map,level,placements)`](dist/village-map.js) applies saved positions to the level’s models. `layout.locations` holds the placed buildings. [Village paths](dist/village-paths.js) connects their entrances to the gate and streets. Omitting the placement argument produces the complete generated plan for geometry checks. Construction and growth refresh the architecture, lights, chimneys and resident schedules together while keeping the map, time and weather. Battlefield castles are unchanged. The [growth tests](test/village-growth.test.js) check rotation, blocked ground, preview geometry, persistence and upgrades.

Use `view.layout.stops` and `view.layout.villageRoute(fromId,toId)` for errands in local `[x, depth]` coordinates. Keep destination IDs stable across seeds. The generator checks walking distances for nearby errands and makes room for every household. Reloading can change the time and weather without changing the layout.

Attach new destinations to streets with `frontage` in [village-wards.js](dist/village-wards.js). Reserve the whole lot, including a clear approach to the counter. [village-architecture.js](dist/village-architecture.js) uses those reservations when placing homes, gardens and trees. Map pins, lights and chimney smoke follow the same plan. The [layout tests](test/village-wards.test.js) check variation, repeatability, connectivity and clearance against rendered geometry.

Select a villager on the street to see their job and current activity. [Village routines](dist/village-routines.js) provides the schedules for each stage. The full city has 42 individual schedules and 456 household residents on staggered shifts. The [village simulation](dist/village-life.js) activates schedules when their destinations exist, reserves places along the streets, routes deliveries and breaks, and pairs nearby visitors for conversations and handoffs. These residents only appear in the home scene. The [village life tests](test/village-life.test.js) cover staffing, exchanges and the change to the night shift.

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
