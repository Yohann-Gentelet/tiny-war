---
name: create-game-assets
description: Explore Tiny War village art, modular building families and gameplay-scale visual concepts using native imagegen. Use for visual direction or asset briefs, not gameplay code.
---

# Tiny War concept art

Adapted and shortened for Codex from Skyrant/gamedev-agent-skills, skills/disciplines/create-game-assets at 7eb1b53305fab881f4758e2eff2e371cd7869221. Apache-2.0, see LICENSE. Project changes replace general import, tool and QA recipes.

1. Inspect before inventing. Compare the latest real viewport with dist/art.js (camera, batches), village-map.js (dimensions, anchors), village-architecture.js (geometry) and home-village.js (pins). Separate current features from proposals.
2. Lock the technical frame. Note view, footprint, actor-to-door scale, gate access, screen margins and background. Check the current elevation and framing in code. Keep the whole silhouette readable with the desktop panel and at narrow widths.
3. For each requested alternative specify building profiles, repeated forms, palette roles, value contrast and light direction. Vary more than hue. Rank keep, gate, specialist buildings and homes by silhouette. Preserve functional landmarks and available space between variants. If exploring upgrades, show only unlocked plots and keep earlier structures anchored.
4. Use native imagegen for requested bitmap concepts with a viewed screenshot as reference. State the camera, game-scale read, geometry limits, changes and locks. Keep interface text and markers separate. Avoid paid services, extra packages and automatic imports. Keep exploration outside dist.
5. Check the actual results at overview size. Flag camera drift, missing landmarks, ambiguous plots, excess surface detail and shapes that would need new geometry. Record prompt, inputs, paths, limitations and a recommendation. Treat concept images as references. Production approval requires separate in-engine validation.
