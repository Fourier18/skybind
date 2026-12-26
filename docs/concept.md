# Skybind: design concept

Skybind (working title) is a card battler where you catch every card yourself, evolve cards by merging them, and the real sky and your local weather change which creatures appear, which merges are possible and how cards fight that day.

It joins three earlier concepts into one game:

- **Wild Deck:** a card battler with no booster packs, where every card is a creature you caught on an expedition.
- **Spark Hatch:** creatures evolve by merging, and what you merge with decides the branch.
- **Weatherkin:** the real weather, Moon and sky decide what appears today.

## The twist: the game runs on the real sky

The Moon's sign decides which lineage roams this week's expeditions. A full moon brings rares. Mercury retrograde bends the rules of every match. An eclipse opens evolutions that exist only for that day. A thunderstorm over your town brings storm creatures to your expeditions.

Example: on 26 Dec 2026 the Sun is in Capricorn by season but stands among the stars of Sagittarius, and the waning gibbous Moon is in Leo by season but among the stars of Cancer.

## Two zodiacs: Season Signs and Star Signs

The game uses both zodiacs, each for what it really measures.

| Zodiac | What it is | What it runs in the game |
| --- | --- | --- |
| **Season Signs** (tropical) | 12 equal signs measured from the March equinox, so they track the seasons | The 12 sign seasons, the season pass, each season's theme song, element festivals at the equinoxes and solstices, planet strengths from astrological tradition |
| **Star Signs** (constellations) | The real constellations the Sun, Moon and planets stand in front of, using the official constellation borders: 13 along the Sun's path, of very unequal length | Which lineage roams expeditions, which creatures can be caught while stargazing, rarity |

Both are the same for every player at a given moment, so both are safe for ranked play.

### The Drift (lore)

The constellations stay where they are; the starting point moves. Precession of the equinoxes slides the March equinox west along the stars by about 1 degree every 72 years. The tropical signs are measured from that point, so the signs have drifted off the constellations they were named for. Signs and constellations lined up about 2,000 years ago and now sit about 24 degrees apart, nearly a whole sign.

In the game's world, the Drift is the signs sliding away from their stars, and it split each creature's nature in two: every creature has a Season Sign and a Star Sign. Both halves come from the Moon at the moment of the catch (Joshua's choice, 26 Dec 2026): a creature caught while the Moon is in Leo by season and among the stars of Cancer carries both. Merging copies whose halves include the lineage's own sign and its own constellation makes a **Drift form**, the rarest branch in each lineage. Each lineage's window comes back about every 27 days.

### The thirteenth lineage

The Sun crosses Ophiuchus, the Serpent Bearer, which no Season Sign covers. Its lineage can be caught only while the Sun is really there (1 to 18 Dec in 2027), and its story is the game's secret.

### The Sun's real constellations in 2027

| Star Sign | Sun enters | Days |
| --- | --- | --- |
| Capricornus | 21 Jan | 27 |
| Aquarius | 17 Feb | 24 |
| Pisces | 13 Mar | 38 |
| Aries | 20 Apr | 25 |
| Taurus | 15 May | 39 |
| Gemini | 23 Jun | 29 |
| Cancer | 22 Jul | 21 |
| Leo | 12 Aug | 37 |
| Virgo | 18 Sep | 44 |
| Libra | 1 Nov | 23 |
| Scorpius | 24 Nov | 7 |
| Ophiuchus | 1 Dec | 18 |
| Sagittarius | 19 Dec | about 33, to 21 Jan 2028 |

Scorpius's 7 days make its lineage the hardest of the thirteen to catch at its peak, and Virgo's 44 days the easiest. That unevenness is a free rarity system the real sky provides.

## What the real sky and weather change

| Real signal | How often it changes | What it does in the game |
| --- | --- | --- |
| Moon phase | About every 7 days | Full moon raises rare odds in free expeditions; new moon brings Darkmoon forms; Moon cards gain power as it fills |
| Moon's Star Sign | About every 2.5 days | Sets which of the 13 lineages roams expeditions |
| Sun's Season Sign | About every 30 days | The season: one featured lineage, one pass and one theme song per season, 12 a year |
| Planets' Season Signs | Weeks to years | Planet cards are stronger in their home signs, such as Mars in Aries or Scorpio |
| Retrogrades | Mercury 3 times in 2027 (10 Feb to 4 Mar, 11 Jun to 5 Jul, 8 to 29 Oct); Mars 11 Jan to 2 Apr 2027 | Mercury retrograde makes each player draw one card from the bottom of the deck per match; Mars retrograde turns attack cards defensive |
| Eclipses | 2027: annular solar 6 Feb, total solar 2 Aug, lunar 20 Feb, 18 Jul, 17 Aug | Eclipse-only evolution branches and a worldwide co-op boss |
| Equinoxes and solstices | 20 Mar, 21 Jun, 23 Sep, 22 Dec 2027 | Element festivals that shift which element leads |
| Planets above your horizon tonight | Nightly, by city | Stargazing bonus: catch a planet creature only while that planet is really up |
| Local weather now | Hourly, by city | Rain and snow favour water, wind and storms air, heat and clear sun fire, fog and still cold earth; storms bring the thunder lineage |

The 2027 dates were computed with Astronomy Engine. Check them against a published almanac before they go into a calendar.

## Core loop

### Catch

Today's sky and your weather set a roaming list. You run a 15 to 20 minute expedition on a branching map, weaken creatures, play a Bind card to catch them, and keep up to three cards at the end.

### Merge and evolve

On the Observatory board, two copies of a card merge into the next tier. Crossing two lineages makes a branch form, and some branches open only under the right sky: an eclipse form on eclipse day, a storm form during a real local thunderstorm, a Leo and Aquarius form only at a full moon on that axis. Every merge shows its result before you confirm it.

### Battle

A 20-card deck plus one heroine as leader. Three-minute ranked matches against other players' saved decks, and the expedition fights themselves.

### Fair ranked play

The zodiac positions, Moon phase and retrogrades are the same for everyone at a given moment, so ranked matches use them. Local weather changes only catching and expeditions, never ranked, so nobody wins on their town's climate.

## Cards and creatures

- **Elements:** fire, earth, air and water, taken from astrology itself.
- **Lineages:** thirteen, one for each constellation the Sun crosses. Each starts with two creatures (26 base cards), each with three tiers, plus branch forms.
- **Planet wanderers:** ten rare cards: Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune, Pluto.

Creatures to start:

| Creature | Lineage | Idea |
| --- | --- | --- |
| Ramspark | Aries | Fire ram |
| Bullmoss | Taurus | Earth bull |
| Shellmoon | Cancer | Water crab spirit |
| Solmane | Leo | Sun lion |
| Voltjay | Thunder | Comes from real local storms |
| Lunahare | Moon wanderer | Moon hare |

## Money, events and growth

- **One currency, Skyglass:** earned from wins and merges, and sold in packs of fixed size. It buys merges, Second Wind continues and boosters.
- **The near-loss offer:** Second Wind keeps an expedition alive with 3 health and a redraw, at 900, then 1,900 and 2,900 Skyglass, offered only when the fight model says the player can still win.
- **No paid randomness:** expedition finds are random but free; merges are fixed and shown in advance; no packs or banners are sold.
- **Pass:** $9.99 per sign season, a monthly cadence. Heroine outfits and card art sell at fixed prices. A $4.99 starter pack shows in sessions 3 to 5.
- **Events from the real sky:** about 48 Moon phase changes, 12 sign seasons, 3 Mercury retrogrades and 5 eclipses in 2027 give a free event calendar that people already talk about. On top of it: a weekly league against labelled computer decks, a daily seeded expedition, and weekend co-op bosses on eclipses and storm fronts.
- **Growth:** a daily sky card for group chats, such as "Skybind · 26 Dec · Moon in Leo · waning gibbous · rain · 3 of 3 bound", and Mercury retrograde as a recurring moment to post about. Then web portals, clips of real play, and a publisher once day-1 retention beats 35 to 40% and day-7 beats 12 to 15%.

## Art direction

Intense and fast. Saturated neon over deep navy, violet and gold, constellation lines through every card frame, hard cel shading and thick outlines. Every play is quick and loud: cards slam onto the field in under half a second, hits bring speed lines and screen shake, and each finisher triggers a full-screen heroine cut-in with a voiced shout. A 2x speed switch and skippable animations keep matches near three minutes.

Heroines are adult women drawn in full anime style: large eyes, voluminous hair, long legs and exaggerated hourglass figures, in stage-ready outfits that change with each season. Each element tints its frame (ember red, moss green, sky white, tide blue), and the interface takes on today's weather: rain streaks, storm flashes, frost edges. Creatures start small and round at tier 1 and grow sleek and sharp by tier 3.

Designs with no nudity or explicit framing keep the game at a T or PEGI 12 rating. More revealing outfits move it toward M or PEGI 16, which can close family-focused web portals.

## Music direction

One theme song per sign, each in a different Japanese genre:

| Sign | Genre |
| --- | --- |
| Aries | J-metal |
| Taurus | City pop |
| Gemini | Denpa pop |
| Cancer | Ballad rock |
| Leo | Idol anthem |
| Virgo | Math rock |
| Libra | Jazz-funk |
| Scorpio | Dark synth metal |
| Sagittarius | Eurobeat |
| Capricorn | Symphonic metal |
| Aquarius | Future bass |
| Pisces | Dream pop |

The current season's theme leads the soundtrack. Local weather adds a layer, such as rain or thunder stems, and eclipse day gets its own battle track. All music is composed new.

## Cast

Every character is an adult with a stated age.

| Character | Age | Role | Look |
| --- | --- | --- | --- |
| Dr. Aoi Fujisaki | 33 | Observatory director and astronomer, the science side | Storm-chaser jacket over a lab coat, star-chart tablet |
| Vivi Arclight | 25 | Astrologer-showwoman who reads each day's chart | Top hat with zodiac charms, tailcoat, card-suit tattoos |
| Hana Kirishima | 29 | Keeper of the Observatory merge forge | Work robes, tool belt, goggles pushed up |
| Mizore Kanda | 26 | Night radio DJ who broadcasts the sky and weather | Oversized cardigan, headset, soft voice |
| Tomoe Saeki | 34 | Champion who runs the ranked circuit | Tall, scar over one eye, haori over armour |
| Nyx Calder | 30 | Rival who hunts eclipse creatures | Black bodysuit, white hair, crescent blade |

## Running it on a zero budget

- **Sky data:** Astronomy Engine is MIT-licensed, has no dependencies, works offline, comes in JavaScript, Python and C#, and is accurate to about 1 arcminute. Every sky value is computed on the device for free.
- **Weather data:** MET Norway's forecast API is free with a CC BY 4.0 credit. Its terms say apps with many users must go through a caching server and keep total traffic under 20 requests a second, so locations are rounded to a city grid and each cell is fetched once per forecast period. Open-Meteo's free tier is for non-commercial use only.
- **Location:** the player types or picks a city; no precise GPS. That keeps data collection small.

## Astrology as lore

The game uses both zodiacs as its world's lore and makes no claims about players' lives: daily readings describe the game's day, never advice. The astronomy layer (Moon, planets, eclipses, weather) stands on its own for players who don't care for astrology.

## Originality and IP cautions

- **Zodiac and planet names** are public domain, but two anime own famous looks: zodiac-armoured warriors (Saint Seiya) and heroines named and uniformed after planets (Sailor Moon). Keep heroines' names and outfits away from both.
- **Merging:** merging two cards into a stronger card exists in Yu-Gi-Oh as Fusion Summon, with a Polymerization card and a separate extra deck. Skybind uses its own terms and keeps merges on the Observatory board, outside the deck.
- **Capture:** always a Bind card played in a fight, never a thrown object.
- **Names:** Skybind and every character and creature name are working titles and need a trademark and store search before any public build.

## First iteration and gates

The first web build stays small:

- the sky engine and weather feed
- 4 lineages (one per element) with 3 tiers each
- the merge board
- expeditions against computer opponents
- the daily sky card

Ranked play, the pass and the shop come later.

Gates before going further:

- testers come back the next day to check their sky without being asked
- day-1 retention of at least 30% on portal traffic
- the daily card shared by at least 3% of daily players
