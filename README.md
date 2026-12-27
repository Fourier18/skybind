# Skybind

Skybind (working title) is a fast anime creature card battler that runs on the real sky.

Current version: **v0.2.5** (shown in Settings). v0.1.0 was the first build.

**Play it in your phone's browser:** https://fourier18.github.io/skybind/

**Install it on your phone:** https://fourier18.github.io/skybind/install.html (steps for Android and iPhone, then it opens from your home screen like an app and plays offline)

You catch every card yourself on short expeditions, evolve creatures by merging copies, and fight three-lane card battles led by one of four anime heroines: Vivi, Mizore, Nyx and Tomoe. The real Sun, Moon and planets, computed on your phone, change what roams, what costs less and how fights play each day, and the weather where you are changes what you meet on expeditions.

## How to play

1. **Start:** tap Start. Your first fight is a guided catch: play Bullmoss into a lane, tap **Clash!**, then tap **Bind** when the wild Ramspark glows gold.
2. **Read today's sky:** Home shows your leader, Vivi's reading of the day's sky, the Sun's and the Moon's signs, the Moon's phase, the planets, today's sky events and the live weather. The **Today's sky effects** panel lists every effect in plain words with its number, such as "water creatures +1 power", and names the good picks in your deck.
3. **Live weather:** tap **Use my location** or search for your city. Clear skies, heat, clouds, fog, rain, snow, wind and storms give an element +1 power and change which creatures roam; calm (mild) weather lets both sides open with an extra card. Weather never touches the sky-only rules that every player shares.
4. **Expeditions:** each one opens with a **Today's sky** screen, and the map's **Sky effects** button shows it again. The sky and the weather act from your very first expedition; in the first one their boosts help only you. Pick a path across a constellation map. Wild fights let you catch creatures, rival and boss fights test your deck, and shrines heal you or give tactics or Skyglass. The daily expedition is 7 steps, one try a day, with a streak and a daily Sky Bounty.
5. **Battles:** each side has 3 lanes. Tap a card, then a lane or a target, then **Clash!**. The two creatures in a lane hit each other at the same time, and a creature facing an empty lane hits the leader. From your second expedition a turn clock runs (30 seconds, then 20), and every fight ends at dawn.
   - **Elements:** water beats fire, fire beats air, air beats earth, earth beats water, for +2 damage.
   - **Catching:** weaken a wild creature to half its guard or less, then tap **Bind**. Bind never misses on a glowing creature, but a creature at 0 shatters, so tap your own creature to **Hold** it when one more hit would be too much.
   - **Finisher:** your heroine's meter fills as you deal and take damage. Tap her portrait when it glows.
   - **Sky in a fight:** cards show a small chip when the sky changes their power or cost; hold a card to read why. Tap **Sky ›** on the line between the lanes for the full list. After a fight, a line tells you how much the sky helped.
6. **Merge:** in the Observatory, hosted by Mizore from her radio booth, tap a card and then a lit partner to merge two copies into the next tier. Merge two tier 2s whose halves include one caught while the Moon was in the lineage's sign and one caught while the Moon stood among its stars, and you get the rare **Drift form**.
7. **Sky Album and odds:** the Sky Album shows which halves and sky marks you have and when the next windows open. **Today's odds** shows exactly what can roam and how often.
8. **Friend battles:** on the Deck screen, copy your deck code and send it to a friend, who pastes it to fight your deck.

## The real sky in the game

- **Season Signs** are the tropical zodiac, measured from the March equinox. **Star Signs** are the 13 real constellations along the Sun's path, Ophiuchus included. Precession has slid the signs about 24 degrees off their stars, and in the game that gap is the Drift.
- **Sky events** come from the real calendar and change play: full Moons and supermoons, new Moons, eclipses, equinox and solstice festivals, meteor showers, planet stations and retrogrades, and close conjunctions. A creature caught during an event carries that event's sky mark.

All sky values are computed on the device with [Astronomy Engine](https://github.com/cosinekitty/astronomy) (MIT licence).

## Credits

- Weather data: [MET Norway](https://api.met.no/) (CC BY 4.0), with [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) as the fallback forecast and the city search.
- Fonts: Dela Gothic One and M PLUS Rounded 1c from Google Fonts.
- Heroine illustrations: original characters made with Canva's AI image generator; their poses, expressions and battle shots (Finisher and Bind flashes, versus, win and hurt poses, faces) were made from those with Google Gemini.
- Creature art and sound: original, made in code.
- Music: four tracks composed for Skybind (heavy metal, J-metal and J-pop), rendered ahead of time so they start on your first tap. Drums: Naked Drums by Wilkinson Audio. The music mix uses [audiorective](https://www.npmjs.com/package/@audiorective/core) (MIT licence).

Skybind and every character and creature name are working titles.
