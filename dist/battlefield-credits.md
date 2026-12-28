# Tiny War battlefield recordings

The sources below were offered under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). For works with several licensing options, this mix uses the CC0 option. The game ships edited excerpts and original synthesized layers in `battlefield.pcm`. The recordings were cut, layered, adjusted in pitch and level, faded and converted to mono. No remote sound service is required during play.

## Close combat and voices

The melee beds combine sword clashes, wooden impacts and equipment sounds from the sources below. Keep voices on the separate cry and effort tracks. The previous reenactment recording contained spoken calls and was removed.
- freefire66, [SwordBattle2](https://freesound.org/people/freefire66/sounds/175951/) and StarNinjas, [20 Sword Sound Effects](https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes) supply individual clashes.
- HaelDB, [Male Grunt/Yelling sounds](https://opengameart.org/content/male-gruntyelling-sounds) supplies short efforts and longer cries.
- WelvynZPorterSamples, [War Cry 4](https://freesound.org/people/WelvynZPorterSamples/sounds/621335/) and [War Cry 9](https://freesound.org/people/WelvynZPorterSamples/sounds/621341/) supply the other two cries.

## Movement

- HaelDB, [Footsteps Leather, Cloth, Armor](https://opengameart.org/content/footsteps-leather-cloth-armor) supplies boots and equipment. Village walkers use only the four cloth takes, with softer attacks and reduced high frequencies.
- TinyWorlds, [Different steps](https://opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud) supplies dirt, leaves and gravel textures.
- aglinder, [Footsteps Water 01](https://freesound.org/people/aglinder/sounds/265582/) and xkeril, [Footsteps on snow](https://freesound.org/people/xkeril/sounds/611277/) supply water and snow.
- gbnelso, [HorseGallop1](https://freesound.org/people/gbnelso/sounds/684446/) supplies individual hoofbeats. bruno.auzet, [6 horses gallop](https://freesound.org/people/bruno.auzet/sounds/527430/) supplies the group pass.

## Soldier signals

The calls use modern [Versilian Studios VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/) recordings under CC0. The [sample archive](https://github.com/sgossner/VSCO-2-CE) supplies the F horn (sustained and staccato), low tenor drum and OldSnare. Each call has three pitch variations. The accented stroke combines two tenor strikes with a snare attack.

[Christine de Pizan, Livre des fais d’armes et de chevalerie, I.22](https://compendium-sonicum.de/?demo_reference=le-livre-des-fais-darmes-et-de-chevallerie-s-85f-lib-i-22) describes distinct, changeable signals. The ascending march call and the two short attacks before a sustained note are original game cues. The drum pattern follows [Thoinot Arbeau, Orchésographie (1589)](https://fr.wikisource.org/wiki/Page:Arbeau_-_Orchesographie,_1589.djvu/23). Two steps span eight subdivisions, with four single strokes, a two-stick accent and three rests. Tempo follows movement in the game.

`soldier-signals.js` identifies orders involving regular soldier squads, including linked groups. A route sounds its first leg. `app.js` plays the local player's call only on acceptance, using the existing pending order for guests. No signal is added to network state.

The march horn requires at least one stationary soldier squad when the order is issued. Attack calls remain available during movement. `troop-audio.js` measures net travel even beyond footstep range and plays a single cadence for the nearest marching formation. Free formations and militia waves have no drummer. March calls and drums use Movement. Attack calls use Combat.

## Archery and siege

- Ali_6868, [Bow Release](https://freesound.org/people/Ali_6868/sounds/384915/), [2](https://freesound.org/people/Ali_6868/sounds/384916/), [4](https://freesound.org/people/Ali_6868/sounds/384917/) and [Arrow Flying 2](https://freesound.org/people/Ali_6868/sounds/384910/) supply releases and air movement.
- saturdaysoundguy, [arrow whoosh](https://freesound.org/people/saturdaysoundguy/sounds/388036/) and Mythmazter, [Arrow Hit 1](https://freesound.org/people/Mythmazter/sounds/708223/) supply flybys and impacts.
- rubberduck, [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) supplies shield hits and a single rock contact. [100 CC0 metal and wood SFX](https://opengameart.org/content/100-cc0-metal-and-wood-sfx) supplies wooden rattles, squeaks and knocks for the wheels, frame and bow.
- Original pitched string and whistle layers accent the bow and arrow. Filtered noise and bass transients add wheel rumble, rushing air and a heavy ground impact.

## Playback

`weather-audio.js` routes Combat and Movement through separate gain nodes under Master. Movement includes individual steps, group gallops and catapult wheels. Combat includes voices, melee, projectiles and the catapult firing cycle. Each control adjusts sounds already playing as well as future sounds. The environmental layers keep their own controls.

The bank contains consecutive signed 16-bit little-endian mono samples at 24 kHz with no header. Keep the order and lengths in `combat-sounds.js` aligned with the file and update its cache key when replacing the bank. `troop-audio.js` loads it on audio unlock and caches Web Audio buffers on first use. While it loads, battle events are skipped to avoid late playback. Weather and game updates remain independent.

`game.js` records contacts for both solo and guest playback. `troop-audio.js` selects short scenes from nearby contacts and movement, follows the listener while they play, and clears sources and cooldowns on reset. Run `node --test test/weather-audio.test.js test/catapult.test.js` to check the bank and scheduling.

Catapult wheels loop only during travel. The audio scheduler renews a stop deadline while positions advance. A stalled stream therefore falls silent. Frame tension starts at `siegeAt`. The airborne sound follows `stonePosition` and uses the stone's actual contact time, including early landings on elevated terrain. Launch and contact events share a separate voice budget with the airborne sound so a dense arrow volley cannot exhaust it.
