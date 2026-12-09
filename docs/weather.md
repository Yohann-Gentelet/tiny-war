# Tiny War weather

## Automatic forecast

The host rolls a whole-number air temperature from **−10 °C to 15 °C** using the new round's random map seed. That temperature stays fixed through the round. At **0 °C or colder**, automatic precipitation falls as snow. Above **0 °C**, it falls as rain. A full day–night lighting cycle takes 20 minutes of match time.

At the start of a round, there is a **50%** chance of clear weather, a **25%** chance of clouds, and a **25%** chance that rain or snow is already falling. A snowy opening starts with **20–70%** ground cover. A cold clear or cloudy opening, or a rainy opening between **1 °C and 3 °C**, has a **35%** chance of **10–35%** leftover snow. Other openings start with bare ground. These rolls are made once per round.

The host rolls a new duration in whole match seconds at each forecast check, even when the current weather holds. Snow buildup or melting continues through a hold.

| Current weather | Time until the next check | Outcomes at the check |
| --- | --- | --- |
| Clear | 14:00–22:00 | 50% clear, 50% cloudy |
| Cloudy | 4:00–7:00 | One third each for cloudy, clear, and precipitation |
| Rain or snow | 8:00–14:00 | 25% same precipitation, 75% cloudy |

For example, a match at −4 °C can follow **Clear → Cloudy → Snow → Cloudy → Clear**. Once it is cloudy, the odds are the same whether skies were clear or precipitation had been falling. Longer clear spells make up most of the time on average. From a clear opening, precipitation can start as early as 18:00. From a cloudy opening, it can start as early as 4:00.

## Snow cover and rendering

- Continuous snowfall takes **3 minutes of match time** to build from 0% to 100%. A full layer melts in **4 minutes** under clear or cloudy skies and **2 minutes** under rain. When conditions change, buildup or melting continues from the amount already on the ground. These are fixed visual rates. Temperature selects the type of automatic precipitation.
- Snow begins in separate patches with dithered edges. The patches expand and merge as cover increases. At 100%, snow covers the whole ground, including steep slopes. Tree canopies, roofs and ledges build up and shed their own snowcaps. While the console shows 0%, the ground appears bare, even if the first flakes have started falling.
- Cloudy weather uses the clear-weather lighting with broad, moving ground shadows. Rain has a cooler, darker haze and snow a paler one. The day–night cycle tints falling particles, impact effects and scene lighting. Dusk has a muted warm tint.
- Rain and snow are depth-tested 3D particles. Rain streaks splash at impacts, and flakes drift and briefly settle. The renderer samples the terrain and the upper surfaces of trees and buildings. Individual particle positions are local visual effects. Ground accumulation is shared match state.
- Each weather change blends lighting, haze, shadow coverage and precipitation over **6 real-time seconds**. Rain and snow can overlap briefly if the admin switches directly between them, and a second command during a fade continues from the current blend. The elevation view hides weather effects so terrain colors stay readable.

## Development console

Run `node dev/admin/server.mjs`, open [the local development game](http://127.0.0.1:4174/), start a match and expand **Console de développement → Météo** in the host tab.

- **Température de la manche** shows the round's temperature in Celsius.
- **Conditions** offers **Automatique**, **Dégagé**, **Nuageux**, **Pluie**, and **Neige**. A manual selection holds that condition, and explicit rain or snow works at any temperature for testing. Returning to **Automatique** keeps the current condition and schedules a fresh full interval. The next wet phase uses the round temperature.
- **Enneigement** changes the snow cover immediately from 0% to 100%, including while paused. The **Temps** controls change how fast the forecast and snow cover advance. Particles and the six-second visual blend continue in real time while the forecast and accumulation are paused.
- A local duel guest sees the host's conditions and snow cover. A rematch rolls a new temperature, opening condition and snow cover. The public game has no admin panel.

## Implementation and checks

[`dist/weather.js`](../dist/weather.js) owns the rules, phase durations, temperature roll, and snow rates. Its seeded random sequence is independent of combat randomness. [`dist/game.js`](../dist/game.js) creates weather with the match and advances it with the host's match clock. Each weather snapshot carries the current and previous kinds, temperature, forecast seed and deadline, automatic mode, and a snow amount anchored to a match timestamp. Guests sample that amount at their playback time. The weather affects the battlefield's presentation.

[`dist/art.js`](../dist/art.js) applies lighting, haze, snow and the cloud-shadow shader. [`dist/weather-art.js`](../dist/weather-art.js) blends visual settings locally as clients receive changes. [`dist/precipitation.js`](../dist/precipitation.js) moves particles, checks their contacts, and draws both showers during a visual fade. [`dev/admin/panel.js`](../dev/admin/panel.js) provides the host controls and readouts.

Run `node --test test/weather.test.js test/precipitation.test.js` for the targeted checks and `node --test` for the full suite. In a local duel, compare the host and guest when the host pauses, forces snow, sets a snow depth, and returns to automatic weather. Use ×5 simulation speed to watch a forecast sooner.
