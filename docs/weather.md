# Tiny War weather

## Seasons and vegetation

The host rolls a season for each match. Each whole-degree starting temperature in its range is equally likely. The host also rolls the lower limit within 5 °C of the cold end and the upper limit within 7 °C of the warm end. If the starting temperature extends past either roll, it becomes that limit. The limits stay fixed until a new match starts or the host switches seasons in the development console.

| Season | Opening temperature | Approximate daylight | Battlefield vegetation |
| --- | --- | --- | --- |
| Spring | 0 to 24 °C | 12 h 55 min | Dense wildflowers and fresh green grass |
| Summer | 13 to 36 °C | 16 h (06:00–22:00) | Olive meadows, dry grass tips, deep green shrubs and scattered wildflowers |
| Fall | −5 to 19 °C | 11 h 12 min | Russet deciduous crowns, fallen leaves beneath them, straw grass and amber shrubs |
| Winter | −16 to 7 °C | 9 h 39 min | Brown-gray soil, dormant grass and shrubs, bare forked deciduous trees and tapered gray-green pines |

The host derives the default season, opening time and initial weather from the map seed. Daylight and the height of the sun change with the season. A full day–night cycle takes **20 match minutes**.

The [home village](../dist/village-map.js) keeps the saved terrain and season. Each reload rolls a new time and seasonal forecast. When session storage is available, the tab remembers the last opening so the weather changes and the clock starts at least three in-game hours away.

[Torches and windows](../dist/village-lights.js) brighten at dusk and fade at dawn. The camp and hamlet keep their central fire burning through the day. Each flame casts warm light on nearby villagers and buildings. The light flickers with the flame. Reduced motion keeps the light and flames steady and hides rising embers.

In spring, summer and fall, the map seed selects **two or three flower types** and **one or two colors per type** from the seasonal pool. Spring draws from daisies, poppies, bellflowers and clover. Summer adds yarrow to that pool. Fall draws from daisies, bellflowers, clover and yarrow in late-season colors such as mauve, ivory, ochre and raspberry red. Red blooms are a possible draw in all three flowering seasons. Winter is flower-free.

Loading the same seed and season reproduces the flower mix and placement for both players. For example, seed `184937` in spring has cream clover and violet bellflowers. Seed `0` has daisies and pink clover. Snow can hide blooms and covers fallen leaves where it settles on the terrain.

## Automatic forecast

Clear skies warm fastest in full daylight and slow as they approach the round's upper limit. Clouds can bring smaller warming or cooling spells, and rain cools the air. Snowfall cools toward **−5 °C** during daylight and can cool to the round's lower limit in the middle of the night. The air cools at night until it reaches its limit.

The game updates the temperature trend every **30 match seconds** and at weather changes. Temperature moves continuously between those updates.

Automatic precipitation uses the current temperature. At **0 °C or colder** it falls as snow. Above **0 °C**, one in five precipitation rolls at match start or from cloudy skies produces a thunderstorm. Rain can also intensify directly into a thunderstorm. Rain and thunderstorms turn to snow at freezing and keep their forecast deadline.

The host starts with a **50%** clear, **25%** cloudy, and **25%** precipitation roll. A cold precipitation roll puts **20–70%** snow on the ground. Other cold rolls and precipitation rolls between **1 °C and 3 °C** have a **35%** chance of **10–35%** snow cover. If the battlefield has snow, a round at **0 °C or colder** opens with **75%** odds of snowfall and **25%** odds of clouds. A warmer snowy battlefield always opens cloudy. Bare battlefields use the original weather roll.

The host rolls a new duration in whole match seconds at each forecast check, even when the current weather holds. Snow buildup or melting continues through a hold.

| Current weather | Time until the next check | Outcomes at the check |
| --- | --- | --- |
| Clear | 14:00–22:00 | 50% clear, 50% cloudy |
| Cloudy | 4:00–7:00 | One third each for cloudy, clear, and precipitation |
| Rain | 8:00–14:00 | 10% thunderstorm, 15% rain, 75% cloudy |
| Thunderstorm or snow | 8:00–14:00 | 25% continued precipitation, 75% cloudy |

For example, a match can follow **Clear → Cloudy → Rain → Thunderstorm → Snow → Cloudy** as the air cools. Once it is cloudy, the odds are the same whether skies were clear or precipitation had been falling. Longer clear spells make up most of the time on average. From a clear opening, precipitation can start as early as 18:00. From a cloudy opening, it can start as early as 4:00.

## Snow cover and rendering

- Snow on the ground stops melting at **0 °C or colder**. Continuous snowfall in freezing air takes **6 match minutes** to build from 0% to 100%. Above freezing, a full layer melts in **12 match minutes** under clouds, **8** under clear skies, and **4** in rain or thunderstorms. Melting and accumulation follow the current temperature and continue from the amount already on the ground.
- Snow begins as a faint dusting in separate patches with dithered edges. The first spots can fade in while the console still rounds cover to 0%. The patches expand and merge as cover increases. At 100%, snow covers the whole ground, including steep slopes. Tree canopies, roofs and ledges build up and shed their own snowcaps.
- Cloudy weather uses the clear-weather lighting with broad, moving ground shadows. Rain has a cooler, darker haze and snow a paler one. The day–night cycle tints falling particles, impact effects and scene lighting. Dusk has a muted warm tint.
- Rain and snow are depth-tested 3D particles. Each new raindrop fades in over **120 real-time milliseconds**. Rain moves at **1.3×** its base particle speed along the streak direction and splashes at impact. Snowflakes drift and briefly settle. The renderer samples the terrain and the upper surfaces of trees and buildings. Individual particle positions are local visual effects. Ground accumulation is shared match state.
- At full thunderstorm strength, the renderer draws **65% more raindrops** with brighter streaks aligned more closely around the ordinary rain angle. The sky darkens as the storm rolls in.
- Lightning arrives at irregular intervals, and each strike lights the battlefield from a different position and height. The light falls off with distance and casts terrain and object shadows. All pulses in a strike share the same source. Flashes follow the renderer's clock and respect the system's reduced-motion preference.
- The gaps between pulses are sampled from a lognormal distribution centered near 61 milliseconds. The game spaces pulses at least 50 milliseconds apart and shows up to three per strike so each pulse can register on screen. [Saba et al. high-speed video observations](https://doi.org/10.1029/2005JD006415) · [Ballarotti et al. interstroke distributions](https://doi.org/10.1029/2011JD017135)
- Each weather change blends lighting, haze, shadow coverage and precipitation over **6 real-time seconds**. Rain and snow can overlap briefly if the admin switches directly between them, and a second command during a fade continues from the current blend. The elevation view hides weather effects so terrain colors stay readable.

## Development console

Run `node --watch dev/admin/server.mjs` or choose option **2** in the local launcher. Expand **Console de développement** in the host tab. **Carte et saison** controls the map seed and season, **Temps** controls the clock, and **Météo** controls precipitation and snow cover. Before starting a match, close the opponent dialog to reach the console. [Local development game](http://127.0.0.1:4174/) · [Admin guide](../dev/admin/README.md)

- **Saison** changes the current season immediately and keeps the selected mode for subsequent matches in the same tab. **Aléatoire** uses the season associated with the map seed. Switching seasons updates the vegetation, temperature, limits, and lighting while preserving match time and snow cover. **Aube** and **Crépuscule** use the current season's sunrise and sunset.
- **Graine actuelle** shows the map seed. Enter a whole number from `0` through `4294967295` and choose **Relancer sur cette carte** to start a fresh match on that map. A confirmation shows the loaded seed. Clear the input and restart to resume random maps. If the panel reports a stale server, restart the development server and refresh the browser tab.
- **Température** shows the current air temperature in Celsius. Changing the time of day changes the temperature trend from that point onward.
- **Conditions** offers **Automatique**, **Dégagé**, **Nuageux**, **Pluie**, **Orage**, and **Neige**. A manual selection holds that condition at any temperature. Returning to **Automatique** chooses the precipitation type for the current temperature if a shower is active and schedules a fresh full interval.
- **Enneigement** changes the snow cover immediately from 0% to 100%, including while paused. The **Temps** controls change how fast the forecast, temperature, and snow cover advance. Particles and the six-second visual blend continue in real time while those values are paused.
- A local duel guest sees the host's season, conditions and snow cover. Opening weather is reproducible with the same seed and season. The public game has no admin panel.

## Implementation and checks

The match engine sets the season and advances weather with the host's match clock. The season profiles hold the temperature ranges and daylight settings. The day–night module calculates the solar position used by lighting and temperature drift. Snapshots carry the map seed, season, forecast and temperature samples so guests can reproduce scenery and follow snow cover at their playback time. [Match engine](../dist/game.js) · [Season profiles](../dist/seasons.js) · [Day–night clock](../dist/day-night.js) · [Weather simulation](../dist/weather.js)

The battlefield renderer applies seasonal materials and vegetation, lighting, haze, snow and cloud shadows. The wildflower module defines meshes, seasonal color pools and seed-based selection. Weather visuals blend on each client, which also handles its own particles and lightning. [Battlefield renderer](../dist/art.js) · [Wildflowers](../dist/wildflowers.js) · [Weather visuals](../dist/weather-art.js) · [Precipitation](../dist/precipitation.js)

For seasonal visuals, load seed `184937`, pause at noon and switch seasons on the same terrain. In summer, **Crépuscule** should show `22:00`. Compare **Printemps** on seeds `184937` and `0`, then reload either seed to reproduce its flowers. In a two-tab local duel, verify that the guest sees season changes and follows a seed restart.

Run `node --test test/weather.test.js test/precipitation.test.js dev/admin/admin.test.mjs` for the targeted checks and `node --test` for the full suite. In the development console, switch from **Pluie** to **Orage** to check the rain transition and lightning. In a local duel, compare both views while the host pauses, forces snow, sets a snow depth, and returns to automatic weather. Use ×5 simulation speed to watch a forecast sooner.
