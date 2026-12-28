# Tiny War agent guide

## Start in the game repository

Tiny War is a browser strategy game with solo and peer-to-peer duels.

Run `git rev-parse --show-toplevel` and `git status --short --branch`.
Check for local instructions, including `AGENTS.override.md` when present.
Local branch and integration rules take precedence. Preserve unrelated work.

`dist/` is both the editable browser source and the complete static site.
There is no build or dependency installation step. Run `npm start` at
the repository root and open http://localhost:4173/ by default.
Node 24 is the test reference.

## Contracts to preserve

- The host runs the simulation in `dist/app.js`. Validate player actions
  against current state in the engine, including guest requests. Reuse
  engine rules in previews, execution and AI decisions. A rejected
  deployment must create no units, spend no points and leave tower
  cooldown unchanged.

- Route duel orders through `duel-orders.js`. Preserve round checks and
  per-round deduplication by order ID. Replaying a request must return
  the original result without applying it twice. A rematch needs both
  votes and fresh match and synchronization state.

- Player deployment places a stationary squad for every troop type.
  Use `previewPlayerDeployment` and the `deploy` order in `duel-orders.js`
  for player controls. Keep the AI's automatic routes separate. Verify
  placement through the start of battle and targeting with a field order.

- Use `teamView` for local display, targeting controls and AI perception.
  Filter guest state with `snapshot(game, 1)` before computing deltas.
  Preserve fog filtering of troops, squads and routes through
  `state-sync.js` and `guest-playback.js`. Never interpolate across a
  troop's absence. Delta tracking assumes scalar unit fields. Test
  removal and reappearance when changing serialized state.

- `create()` gives the classic field without fog. The development console
  and isolated scenarios use continuous simulation. Browser matches use
  `create({mapSeed,phased:true})`. Use the terrain and game helpers for
  map-dependent bounds, deployment, structures and visibility. Keep
  world coordinates independent of camera orientation.

- In phased matches, `step` advances the match clock through both phases
  and the simulation clock during battle. This preserves projectiles and
  in-progress orders at a phase boundary. Deployment is validated against
  the host phase. Staged troops cannot spot enemies or appear in an
  opposing view. The battle economy applies to both teams, including AI.
  The host tracks readiness for the current preparation phase. Readiness
  and timeout use the same battle transition. Starting early keeps the
  current match time and schedules a full battle from that point.

- Keep production independent of `dev/admin/`. The console and movement
  probes transform source text in memory. When changing matched code,
  check the transformations and verify equivalent gameplay with and
  without observation.

## Movement engine

Before creating or changing a unit, formation or movement behavior,
read the [movement contract](docs/design/movement-engine-architecture.md).

Use its extension points and common pipeline from orders through
accepted motion to published pose. Do not duplicate these
responsibilities in a unit, renderer or parallel engine.

Follow the contract's mandatory test matrix. Every movement extension
requires `node --test` and `node tests/movement-characterization.mjs`,
plus a test exercising the affected type through deployment, a public
order, arrival and a new order.

The comparison needs Git history for `dfb8f36`. Inspect reported
historical criteria even when the process succeeds.

## Maintain architectural knowledge

When changing architecture, responsibilities, contracts, invariants
or supported workflows, update the affected documentation in the
same change. Justify and test changes to architectural contracts.

- Reuse the existing authoritative document. Create a specialized
  guide only when it provides lasting value.
- Document responsibilities, constraints, extension points and
  the reasoning behind significant decisions.
- Reference files and named symbols. Reserve line-specific links
  for historical evidence tied to an immutable Git revision.
- Keep changing values in code and executable expectations in tests.
  Avoid duplicating them in documentation.
- Preserve historical decisions and identify superseded ones.
- Verify affected references and remove obsolete guidance.
- When a feature is declared obsolete, remove its implementation, controls,
  shortcuts and unused callers in the same change. Check development tools
  and tests too. Preserve shared behavior still in use, and add regression
  coverage at the public entry point.

Implementation changes that preserve documented contracts, behavior
and workflows need no documentation update.

## Find the relevant evidence

Open only the relevant entry points below. Bare browser module names
refer to `dist/`. Other paths start at the repository root.

Use current code for values and tests for demonstrated behavior.
Check the status and revision of design notes. If a documented decision
conflicts with behavior, trace the change in Git and flag unresolved
intent before changing that rule.

| Task | Start with |
| --- | --- |
| Economy, combat, recruitment | `game.js` (`troops`, `troopStats`, `squadCost`, `deploy`, `step`), `specializations.js`, [catapult design](docs/design/catapult.md), [battering ram design](docs/design/battering-ram.md) |
| Formations and orders | `formations.js`, `game.js`, [tactical decisions](docs/tactical-system/09-risques-et-decisions.md) for historical intent |
| Map, sight, seasons | `terrain.js`, `visibility.js`, `test/visibility.test.js`, [weather guide](docs/weather.md) |
| Solo opponent and balance | `opponent.js`, examples in `tests/ai-balance.mjs` |
| UI and rendering | `app.js`, `art.js`, `map-camera.js`, `village.js` for battle controls, `home-village.js` and `village-profile.js` for persistent progress |
| Connections | HTTP via `peer.js` and root `server.mjs`, HTTPS via `public-room.js` and PeerJS |
| Development tools | [Admin guide](dev/admin/README.md), `dev/admin/admin.test.mjs` |

## Verify the affected behavior

- For documentation, check paths, anchors and commands. For code, start
  with the relevant test file, such as `node --test test/strategy.test.js`.
  Use `npm test` for shared rules, cross-module changes or broader
  regression risk. It discovers tests in `test/`, `tests/` and `dev/admin/`.

- For a bug fix, reproduce the failure and add or extend a regression
  test where practical. For balance or performance claims, compare the
  same scenarios and seeds, control combat randomness and report the
  baseline. See [test recipes](tests/README.md) for benchmarks.

- Exercise changed controls in the browser with the affected inputs.
  For duel changes, use host and guest tabs, issue the changed action
  as guest and check both views. Cover rejection, replay, loss of
  visibility or rematch as relevant. Local HTTP does not exercise
  public HTTPS signaling.

Report checks run, gaps and remaining risks.

## Commit and release

For an authorized commit, verify the branch and `origin`, stage intended
paths by name and review `git diff --cached`. After committing, push
the development branch to `origin` unless an explicit instruction or
applicable local integration procedure prevents it.

When changing peer compatibility, update `RULES_VERSION` in
`duel-orders.js` and verify mismatched peers are rejected.

For browser releases, update `?v=` references through all affected
importers up to `dist/index.html`, including changed stylesheets.

Pages publication is separate. Only publish when requested. Follow the
[publishing instructions](README.md#publish-a-branch-to-github-pages).
The script publishes committed `dist/` from the selected remote branch.

Check deployment and exercise the changed feature at the target URL.
