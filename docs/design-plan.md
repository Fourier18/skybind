# Skybind: design plan

Updated 27 Dec 2026. The living version is the Claude Doc "Skybind: design plan".

## Summary

Skybind is a fast anime creature card battler that runs on the real sky. You catch every card yourself on short expeditions, merge copies on the Observatory board to evolve them, and fight with a 20-card deck led by one of the game’s four adult heroines. The real Sun, Moon and planets, computed on the phone, change what roams, what costs less and how fights play each day. Your local weather changes catching and expeditions, never ranked fights.

The first playable build is one HTML page that runs in an Android phone’s browser, built from plain JavaScript modules with no engine and no server. It covers the sky engine and sky events, live weather, 4 lineages with 3 tiers each plus their Drift forms, the merge board, expeditions against computer opponents, and the daily sky card. Ranked play, the pass and the shop come later. One critic reviewed the first draft; what changed is listed near the end, followed by Joshua’s decisions and additions after the review and the items planned for later builds. Build 1 (v0.1.0) is playable and pushed to the main branch of Fourier18/skybind. v0.2.0 is the rebuild after Joshua’s play notes: four illustrated heroines, a bright anime restyle, four music clips, the sky and weather on from the first expedition, and every sky effect explained where it acts; its changes are listed near the end.

What carries over from the earlier research and from Jarlight:

- **Money model:** one currency (Skyglass), a near-loss continue offered only when the fight can still be won, a monthly pass later, no paid randomness. Royal Match’s fail-and-continue model, Monopoly GO’s event calendar, except here the real sky supplies the calendar for free.
- **Fairness:** catches are earned in play and never bought; merges are fixed and shown before you confirm; ranked uses only the sky values every player shares.
- **Jarlight play notes:** nothing overlays the play area during play, not even the Finisher cut-in; every label sits inside its button in the game’s own font, checked automatically at 360 px; the look is bright, saturated and ornate, never muted or toddler-like; wins give instant feedback; there is felt pressure (a 20-second turn clock, a Dawn limit you can see, and music that tightens); no theme picker, because the game has its own colour scheme.
- **Tech:** plain web code built into one file, so it loads fast on portals and phones; a deterministic rules module shared by the game and a Node bot that tunes the numbers.

## The sky engine

Every sky value is computed on the device with Astronomy Engine (MIT licence, no dependencies, works offline, accurate to about 1 arcminute). The library is inlined into the page, so the game needs no network for the sky.

### What is computed

| Value | How | Changes |
| --- | --- | --- |
| Season Sign of each body | Tropical ecliptic longitude of date, divided into 12 signs of 30 degrees from the March equinox | Sun about every 30 days, Moon about every 2.5 days |
| Star Sign of each body | The IAU constellation of the point on the ecliptic at the body’s longitude, converted to J2000 coordinates before the lookup (so a planet just off the ecliptic, such as Saturn now standing in Cetus, still gets one of the 13) | Moon about every 2.5 days, Sun at uneven dates computed live, never hard-coded |
| Moon phase | Phase angle and lit fraction: new, waxing crescent, first quarter, waxing gibbous, full, waning gibbous, last quarter, waning crescent | About every 3.7 days |
| Retrogrades | A body’s geocentric longitude falling from one day to the next | Mercury 3 times a year, Mars, others |
| Eclipses | Library eclipse searches for the next solar and lunar eclipse | 5 in 2027; the 6 Feb annular and 2 Aug total solar eclipses lead, since all three lunar ones are faint penumbral eclipses |
| Equinoxes and solstices | Library season search | 4 a year |
| The Drift | Precession offset between the two zodiacs (about 24 degrees now); each constellation’s own offset from its sign is shown as it really is, since the star borders are unequal | Shown as lore |

**One sky per day.** The game computes the day’s sky once, at 12:00 UTC on the player’s local date, and uses that snapshot for everything: battle effects, roaming, catch sigils and the sky card. The sky card always says exactly what today’s catches carry, and nothing changes in the middle of an expedition.

Example, 26 Dec 2026 at noon UTC: the Sun is in Capricorn by season and among the stars of Sagittarius; the waning gibbous Moon (91% lit) is in Leo by season and among the stars of Cancer; Mars is in Virgo by season among the stars of Leo.

### Location

The sky needs only the local date, taken from the phone’s time zone. The weather needs a place: the player taps Use my location (the browser asks first; nothing is read before the tap), searches for a city, or types a latitude and longitude. Only the place name and its coordinates rounded to 0.1 degree are stored.

### Weather (live)

The game is served from GitHub Pages (https://fourier18.github.io/skybind/), where the browser can fetch live weather directly, with no server:

- **Forecast:** MET Norway’s Locationforecast (CC BY 4.0). Its terms allow simple browser requests at low volume, identified by the page’s address; once traffic grows, the game must route through a caching proxy, such as a free Cloudflare Worker that rounds locations to a city grid.
- **Fallback and city search:** Open-Meteo (CC BY 4.0). Its free API is for non-commercial use only, so before the game earns money it switches to MET Norway alone and its own city search.
- **Mapping:** thunder to Storm, rain and showers to Rain, snow to Snow, fog to Fog, wind of 10 m/s or more to Wind, clear skies at 28 C or more to Heat, clear to Clear, cloud to Clouds, anything else Mild.
- **Refresh:** cached, refreshed when older than 3 hours, on opening the game and on returning home. The source and credit show on the sky card.
- **Where it can’t load:** the Claude page blocks outside requests, so there (and offline) the game uses today’s cached live weather, or else the one-tap picker, labelled, which starts at Mild and locks for the day.

## Two zodiacs and the Drift

| Zodiac | What it is | What it runs |
| --- | --- | --- |
| Season Signs (tropical) | 12 equal signs from the March equinox | The sign season (featured lineage, season theme song), festivals at equinoxes and solstices, later the season pass |
| Star Signs (the real constellations) | 13 along the Sun’s path, of very unequal length, Ophiuchus included | Which lineage roams, which element costs less today, rarity |

**The Drift (lore):** the constellations stay where they are. Precession slides the March equinox west along the stars, about 1 degree every 72 years, and the tropical signs are measured from that point, so the signs have slid about 24 degrees off the stars they were named for. In the game’s world this split every creature’s nature in two.

**How it plays:** every caught card records two halves from the day’s sky: its Season Sign and its Star Sign. A card is Season-true when its Season Sign matches its lineage’s sign, and Star-true when its Star Sign matches its lineage’s constellation. A card caught when both match counts as both.

- **Inheritance:** a merged card is Season-true if either parent was, and Star-true if either parent was.
- **The Drift merge:** two tier 2s of one lineage whose halves together are Season-true and Star-true make that lineage’s Drift form in place of the normal tier 3.
- **Which body sets the halves:** the Moon (Joshua’s choice, 26 Dec). Each lineage’s two halves come back to back in a window of about 4 days every 27.3 days, so a Drift form is a plan across one week of real nights. A setting can switch to the Sun, which gives each lineage one window a year.

**The thirteenth lineage:** Ophiuchus appears in the sky engine and on the sky card as a locked silhouette, “the Serpent Bearer’s lineage wakes when the Sun stands among its stars”, with the dates computed live (about 30 Nov to 18 Dec in 2027). Ophiuchus has no element: while the Moon stands among its stars, about 41 hours a month, nothing is discounted and roaming is split evenly. No Ophiuchus creatures in the first build.

## Core loop

A daily expedition takes about 15 minutes, as the concept sets, and the game saves after every step, so it can be split across sittings:

1. **Open the sky card** on the home screen: today’s sky and sky events, the roaming lineage, today’s weather, a countdown to the next sky change, and the daily Sky Bounty.
2. **Run the daily expedition:** seven steps on a branching map, fights against wild creatures and computer rivals, Bind to catch.
3. **Keep up to three catches**, earn Skyglass.
4. **Merge** on the Observatory board, aim for a Drift form, rebuild the deck.
5. **Share** the day’s sky card line.

**Daily reasons to return:**

- **Sky events:** see the next section; today’s events show on the sky card, and the next five are listed ahead.
- **The daily expedition:** one attempt per local date, on a map seeded by the date so every player gets the same map. A streak count sits on the sky card.
- **The countdown:** “Moon leaves Leo’s season in 14 h” shows the next real sky change, a real deadline at no cost. When nothing changed since yesterday, the card names the next event instead.
- **The Sky Bounty:** one named catch worth +100 Skyglass each day, such as “Bind a water creature under Cancer’s stars”.
- **Free expeditions:** after the daily one, shorter 4-step runs with 3 Binds and half Skyglass.

## Sky events

Every major event in the real sky is computed on the phone and changes play. Effects that come from the sky are the same for every player; weather stays separate.

| Event | Effect | Sky mark |
| --- | --- | --- |
| Full Moon | Moon cards +2, wild tier 2 twice as likely, Lunahare 5% | none |
| Supermoon (full Moon under 360,000 km) | full-moon effects doubled, one map node holds a Lunahare | supermoon |
| Blue Moon | Lunahare +5%, rares x1.5 | blue moon |
| New Moon | Darkmoon wild creatures +1 power, wild wins pay double Skyglass | none |
| Super new Moon | Darkmoon also +1 guard, wild wins pay x4, a tier 2 Darkmoon elder on one node | supermoon |
| Eclipse day | Drift merges cost half, wild Skyglass x1.5, rares x1.5 | eclipse |
| Equinox or solstice festival (3 days) | the element of the sign the Sun enters gets +1 power in every fight, both sides open with 5 cards, that lineage roams more | equinox or solstice |
| Meteor shower peak (7 major showers) | Skyfall Shard +1, a shooting-star node pays extra Skyglass, more when the Moon is dim | meteor |
| Planet station (retrograde start or end) | that planet’s effect doubled for the day | none |
| Planet conjunction (under 2 degrees) | both planets’ elements +1 power | conjunction |
| Moon meets a bright planet (under 3 degrees) | a tier 2 of that planet’s element on one map node | none |
| Ophiuchus season (about 30 Nov to 18 Dec) | every expedition win heals 2, shrines heal 12 | ophiuchus |

**Sky marks:** a creature caught during an event with a mark carries it for good (for example “Perseids meteor shower 2027”), keeps it through merges, and gets +1 guard in battle. Each event window is a limited collection, tracked in the Sky Album.

## Battle

Fights are fast, readable on a 360 px wide phone, and decided in about 3 minutes.

### Board and turns

- **Sides:** each side has 3 lanes. The player’s lanes sit at the bottom half, the opponent’s at the top, the hand in a bar below the board. The board itself is never covered: banners and the turn counter live in the top and bottom bars.
- **Leaders:** in rival fights each side has a heroine leader with 20 health. Wild fights have no enemy leader: only wild creatures in the lanes.
- **Starlight:** the energy for playing cards. Turn 1 gives 1, rising by 1 each turn to a maximum of 6. Unused Starlight is lost.
- **Hand and deck:** 20-card deck, start with 4 cards, draw 1 each turn, hand of at most 6.
- **Lanes:** one creature per lane per side. Playing a creature onto your own occupied lane replaces the one there, which is discarded.
- **Planning:** both sides plan against the board as it stood at the start of the turn; a creature that lands this turn can’t be targeted until next turn. At the start of the turn the opponent picks its plays: its face-down card backs appear in the lanes it chose, and the Starlight it spent shows as pips in the top bar. The player sees where, but not what. The player taps a card, then a lane or a target, as Starlight allows, then taps **Clash**.
- **Clash, in this order:**
  1. The opponent’s cards flip.
  2. Finishers fire, then tactics, the player’s first in tap order, then the opponent’s. A tactic aimed at a creature that has gone fizzles.
  3. New creatures slam down, and landing traits fire.
  4. All three lanes deal damage at the same time: the two creatures in a lane hit each other; a creature with an empty lane opposite hits the enemy leader.
  5. End-of-clash traits fire.
  6. Creatures at 0 guard shatter, then leader damage applies.
  7. The Dawn check runs.
- **Pressure, the turn clock:** each turn has a 20-second clock, drawn as a ring draining around the Clash button. At 0 it clashes with whatever is placed. In the last 5 seconds the ring turns magenta and the hi-hats double. The clock is off in the tutorial and the first expedition, 30 seconds in expeditions 2 and 3, then 20 seconds. A setting turns it off, and that goes in the play log.
- **Pressure, the Dawn limit:** a rival fight lasts at most 8 turns, a wild fight 5. A large “Dawn in 3” counter sits in the top bar and the music tightens in the last 3 turns. If both leaders stand after the last turn, the side with more health left wins and a tie goes to the opponent, so the player has to push. If both leaders fall in the same clash, the same rule decides. A rival fight then lasts at most about 3 minutes.

### Elements

Fire, earth, air and water, the four astrological elements. Each element beats one other, for +2 damage:

Water beats Fire, Fire beats Air, Air beats Earth, Earth beats Water.

Tier 3 and Drift forms have **Pierce**: damage beyond the guard of the creature they hit carries on to the enemy leader. That stops a leader who is ahead on health from walling with cheap tier 1s until dawn.

The card frame shows its element’s colour and icon, and an attack with the edge flashes “+2” in that colour.

### The sky in battle (same for every player, so safe for ranked)

| Sky value today | Effect in every fight |
| --- | --- |
| The Moon’s Star Sign | Creatures of that constellation’s element cost 1 less Starlight (minimum 1). Banner: “Moon among the stars of Cancer: water costs 1 less” |
| Full moon (lit 97% or more) | Moon cards gain +2 power (applied once); wild rares appear more often |
| New moon (lit 3% or less) | Wild creatures come as Darkmoon forms: +1 power, double Skyglass |
| Mercury retrograde | Each player draws one card from the bottom of the deck on turn 3; that card shows a Mercury sigil |
| Mars retrograde (12 Jan to 2 Apr 2027) | Strike tactics turn defensive: Skyfall Shard gives +3 guard to one of your creatures, Meteor Lance heals your leader 4, Flare Nova gives +2 guard to each of your creatures. Finishers are not Strikes |
| Eclipse day and other sky events | See Sky events: eclipses halve Drift merge costs, festivals and conjunctions add element power |

Every one of these is on from the first expedition. In the first expedition only, the sky’s and the weather’s power boosts help the player’s side and never the wild creatures or the rival; cost discounts, draws and the other effects apply as usual. The panels and the sky sheet say so (“your side only, first expedition”). The training fight before it still runs with no sky and no weather.

### Making the sky readable (v0.2.0)

- **Today’s sky panels:** on Home and at the start of an expedition, a panel lists every effect active today, grouped as In every fight, On the expedition, What you catch and The other planets, each with its numbers and who it helps, then a line of good picks: which elements gain today and how many cards in the player’s deck gain from it.
- **Sky sheet in fights:** the sky line under the top bar opens a sheet with every effect in the fight and its numbers; the turn clock pauses while it is open.
- **Card sky chips:** a card in the hand shows the power and cost it lands with today, with a small chip naming the sky or weather cause; the card detail lists each reason.
- **Result lines:** after a fight and on the expedition results, one line says what the sky did for the player’s cards on that run (and any extra damage the foes got from it), or that today’s boosts didn’t touch them, with a pointer to Today’s sky effects.

### Local weather (expeditions only, never ranked)

| Weather | Effect in expedition fights and roaming |
| --- | --- |
| Rain, Snow | Water creatures +1 power; water roams more |
| Wind, Storm | Air creatures +1 power; storms bring Voltjay |
| Heat, Clear sun | Fire creatures +1 power; fire roams more |
| Fog, still cold, Clouds | Earth creatures +1 power; earth roams more |
| Mild (the default) | Calm air: both sides open with 1 extra card |

### Heroines and the Finisher

The game has exactly four heroines, Vivi, Mizore, Nyx and Tomoe, and every role in it belongs to one of them (Joshua’s decision, 27 Dec). The player’s leader is a heroine. Every point of damage the player deals, and every point her leader takes, fills her Finisher meter (10 to fill), so the side that is behind charges too. When full, her portrait in the bottom bar glows; tapping it during the player’s plays queues the Finisher, and it fires at the start of the Clash. The cut-in plays in the band that holds the hand and the bottom bar, about 180 px tall across the full width: her portrait slashes across with speed lines and the move’s name. At the same moment the sky canvas behind the board flashes her element’s colour and the board shakes. The board itself is never covered. The rival’s Finisher plays the same way in the top bar. The computer uses its Finisher when the meter is full and it would shatter at least one creature or deal 4 or more to the leader.

| Heroine | Element | Playable | Other roles | Finisher |
| --- | --- | --- | --- | --- |
| Vivi Arclight, 25, astrologer-showwoman | Fire | The player’s leader from the start | Reads the day’s sky on Home in her showwoman voice (a description of the game’s day, never advice) | Grand Reading: 3 damage to every enemy creature and 4 to the enemy leader |
| Mizore Kanda, 26, night radio DJ | Water | Second leader, after the third expedition | The radio voice in the top bar, the tutorial guide, and host of the Observatory merge board from her radio booth in the dome, with the first-merge celebration | Midnight Broadcast: heal 5 and draw 2 |
| Nyx Calder, 30, eclipse hunter | Air | Rival, enemy leader | | Umbra Cut: 6 damage to one creature |
| Tomoe Saeki, 34, ranked champion | Earth | Boss at the end of the daily expedition | | Last Light: 4 damage to the enemy leader |

Home shows the current leader large with the whole troupe of four beside her. The leader buttons on the Deck screen come from the heroine data (who is playable and after how many expeditions), so adding or retuning a leader is one edit.

### Catching: the Bind card

In a wild fight the player always holds the Bind card in its own slot beside the hand (1 Starlight, 5 Binds per daily expedition). Wild creatures play no cards, so Bind resolves the moment it is tapped.

- **Bindable:** at half its maximum guard or lower, rounded up (tier 1 at 2 or less, tier 2 at 3 or less, tier 3 at 5 or less). It pulses with a gold ring and the Bind card lights. Once a clash leaves it bindable, it stays bindable through the player’s next plays, and heals don’t clear it.
- **Shatter:** at 0 guard. A shattered creature can’t be caught.
- **Hold:** in wild fights, the player can tap one of their creatures to Hold it. It takes hits but doesn’t strike that clash. That is the precision tool that makes overkill a skill test, not a trap.
- **Preview:** each wild creature’s guard gem shows what the next clash will do, drawn on the card itself: a gold “−2 BIND” or a red “−4 SHATTER”.
- **Win, flee, loss:** a wild fight is won when every wild creature is bound or shattered. At dawn the rest flee: no Skyglass, but no loss either. It is lost only if the player’s leader falls.

Bind always succeeds on a bindable creature, so there is no luck in a catch; the skill is weakening without overkill. The bot’s target: a mid-skill player catches at least one creature in 80% of wild fights, with overkill in at most 25%.

Capture is always a card played in a fight, never an object thrown at a creature.

## Cards

### Lineages in the first build

Four lineages, one per element, taken from the first four signs of the spring. Ramspark, Bullmoss and Shellmoon are the concept’s starting creatures; Gemini fills the air element, since the concept’s starting list has no air creature. Each has three tiers and a Drift form. Tier 1 is small and round, tier 3 sleek and sharp.

| Lineage | Element | Tier 1 | Tier 2 | Tier 3 | Drift form | Trait |
| --- | --- | --- | --- | --- | --- | --- |
| Aries | Fire | Ramspark | Ramblaze | Ramnova | Driftram | Charge: +2 power on the turn it lands |
| Taurus | Earth | Bullmoss | Bullgrove | Bulltitan | Driftbull | Bulwark: takes 1 less damage |
| Gemini | Air | Twinwisp | Twingale | Twintempest | Driftwin | Resound: when it lands, 2 damage to the enemy leader (in wild fights, 1 to the creature opposite) |
| Cancer | Water | Shellmoon | Tidecrest | Abyssal Carapax | Driftshell | Tide: heals itself 1 after each clash |

Base numbers, as tuned by the bot in build 1: tier 1 costs 1 with 3 power and 3 guard (a loaner projection hits for 2, which takes a wild tier 1 to 1 guard, bindable, not shattered); tier 2 costs 3 with 4 power and 6 guard; tier 3 costs 5 with 7 power and 10 guard and Pierce. Drift forms cost 5 with 8 power and 10 guard, Pierce and a stronger trait.

All card names live in the card data, never in screen code, so a rename is one edit.

### Specials

| Card | Where it comes from | Effect |
| --- | --- | --- |
| Voltjay | Roams only when the weather is Storm, or on the air festival | Air, cost 2, 3 power, 3 guard, strikes first |
| Lunahare | Rare in wild fights at full moon | Moon card, cost 2, 2 power, 4 guard, +2 power at full moon |

### Tactics

Tactics come from the Observatory’s starter set and from Star shrines on expeditions.

| Tactic | Cost | Effect |
| --- | --- | --- |
| Skyfall Shard (Strike) | 2 | 3 damage to one creature |
| Meteor Lance (Strike) | 3 | 4 damage to the enemy leader |
| Tide Guard | 1 | +3 guard to one of your creatures |
| Gust Step | 1 | Move one of your creatures to an empty lane |
| Flare Nova (Strike) | 4 | 2 damage to every enemy creature |
| Star Chart | 1 | Draw 2 |

### Starter deck

The Observatory lends 12 of its projections, 3 tier 1 creatures of each lineage, with a translucent frame and 1 less power. They can’t be merged, released or kept, and every caught creature that goes into the deck replaces one, so the deck becomes the player’s own. The deck’s other 8 cards are tactics, which are star charts from the Observatory and the shrines, not caught creatures. The first daily expedition is seeded to offer two Ramsparks, so the first merge lands in session 1, free, celebrated on air by Mizore from her booth with a burst.

## Expeditions

### The map

A branching map of 7 steps for the daily expedition (4 for free runs), drawn as a constellation: nodes are stars, paths are lines. Each step offers 2 or 3 nodes to choose from; the last is the boss.

| Node | What happens |
| --- | --- |
| Wild | A wild fight against 1 to 3 wild creatures from today’s roaming list (at most 2 in steps 1 to 3) |
| Rival | A fight against a computer deck led by Nyx Calder, built to within 10% of the player’s deck strength |
| Star shrine | Pick one: heal 8, a new tactic card, or 60 Skyglass |
| Storm front | Only when the weather is Storm: a wild fight with Voltjay |
| Boss | Tomoe Saeki’s deck, 20% stronger than the player’s, the end of the expedition |

The leader’s health carries over between fights in one expedition (start at 20). Losing a fight ends the expedition unless the player takes Second Wind.

### Roaming list

Odds of each lineage in wild fights: 40% for the lineage of the Moon’s Star Sign element, 25% for the lineage the weather favours, the rest split evenly. Rarity: a wild tier 2 has a 10% chance (20% at full moon). Every wild creature carries the day’s Season Sign and Star Sign, shown on its card as two small sigils, gold when they match its lineage. The Today’s odds screen shows all of these numbers.

### Ending

At the end, or on a loss, the player sees every creature bound on the run and keeps up to three. The rest are released for 15 Skyglass each. Wins give Skyglass: wild 20, rival 40, boss 120, plus 2 per point of leader health left.

### Second Wind

When the player’s leader falls, the bot replays the fight 40 times from the moment of the loss with the extra health and redraw, within a quarter of a second. Second Wind is offered only if it wins at least 30% of those replays: 3 health and a fresh hand of 4, for 300 Skyglass, then 600, then 900 on the same expedition. If it can’t win, the screen says so and offers none. The numbers are scaled down from the concept’s 900 to 2,900 for the first build’s smaller economy.

## The Observatory: merge board and deck

- **The board:** a 4 by 5 grid of the player’s caught cards, with room to grow. Mizore Kanda hosts it from her radio booth in the dome: her chip above the board explains merging, and the first merge gets her on-air celebration.
- **Merging:** tap one card, and every card it can merge with lights up. Tap a partner, and a preview panel shows the result, its numbers and the Skyglass cost. Confirm, and the two cards spin together into the new one with a burst. Cost: tier 1 to 2, 40 Skyglass; tier 2 to 3, 150; Drift, 250 (half on eclipse days).
- **Drift hint:** a tier 2 card shows its two sigils in gold when Season-true or Star-true, and a line under the board says which half is missing for each lineage’s Drift form and the dates the sky next gives it.
- **Deck:** a 20-card deck screen with the collection below. Tap to swap. Loaners show their stamp. Copy deck code and Battle a friend’s deck sit here too.

## Home screen and the daily sky card

The home screen is the sky card, full width, drawn as a night sky over the Observatory:

- the date
- the Sun’s Season Sign and Star Sign, the Moon’s phase with both signs, and the planets with retrograde marks
- today’s sky events and the next five ahead
- the Drift gauge: the gap drawn as two offset rings of signs and stars
- today’s roaming lineage and the Starlight discount, with a link to Today’s odds
- the countdown to the next sky change, the streak and the Sky Bounty
- today’s live weather with its source and credit, or the one-tap picker where it can’t load
- the current leader large, with the troupe of four heroines beside her
- the Today’s sky effects panel (see Making the sky readable)
- Vivi’s one-line reading of the sky, in her showwoman voice, describing the game’s day, never advice
- buttons: Daily expedition, Free expedition, Observatory, Deck, Sky Album, Settings

**Share line:** a Copy button puts “Skybind · 26 Dec · Moon in Leo, among the stars of Cancer · waning gibbous · rain · 3 kept · 4 bound” on the clipboard (the Claude viewer refuses the share sheet). If the clipboard is refused, the line appears selected in a read-only box with “Press and hold to copy”. The line fills in after the daily expedition.

## The first minute

- First launch skips the home screen: Mizore’s radio voice line in one speech box (“Signal’s live. A wild Ramspark, right outside the dome!”) and straight into a wild fight with one Ramspark.
- A glowing hand shows: tap the Bullmoss card, tap a lane, tap Clash. One clash, earth against fire with no edge, takes the Ramspark to 1 guard. The Bind card lights and the hand points at it.
- The catch lands in under 60 seconds with a gold burst and “Bound!”. This training fight can’t be lost, and weather and sky effects stay off in it; they start with the first expedition.
- Then the home screen opens on the sky card with the Daily expedition button pulsing.

**After the first minute, one new idea per fight**, each brought in by one line from Mizore’s radio in the top bar: fight 2, elements and Hold; fight 3, the Dawn limit; the first fight with the sky, the sky line and its sheet; the first rival, the Finisher; the first merge, the board; expedition 2, the turn clock; the first tier 2, the Drift hint. Sky and weather effects are on from expedition 1, with the first-expedition rule: their power boosts help only the player.

## Economy

One currency, Skyglass.

| Earn | Amount |
| --- | --- |
| Wild win | 20 |
| Rival win | 40 |
| Boss win | 120 |
| Leader health left at a win | 2 each |
| Releasing a catch | 15 |
| Sky Bounty | 100 |
| Star shrine | 60 |
| Daily expedition finished | 100 bonus |
| Friend battle win | 20 |

| Spend | Amount |
| --- | --- |
| First merge ever | Free |
| Merge tier 1 to 2 | 40 |
| Merge tier 2 to 3 | 150 |
| Drift merge | 250 |
| Second Wind | 300, 600, 900 |

Free expeditions pay half Skyglass. No money is spent anywhere in the first build. Later, from a soft launch: Skyglass packs of fixed size, the $9.99 sign-season pass (12 a year), heroine outfits and card art at fixed prices, a $4.99 starter pack shown in sessions 3 to 5. Nothing random is ever sold.

## Art direction

- **Look (v0.2.0):** a bright, saturated anime restyle (Joshua found the first build muted and toddler-like): deeper night fields with hotter accents, glowing frames and light rays.
- **Palette:** deep navy night (#080A2C) and violet (#3A13A0) fields, gold (#FFD23F) ornament and constellation lines, neon magenta (#FF2E9A) and cyan (#19EFFF) for action. Element colours: ember red #FF4A2E, moss green #3FD46B, sky white #EAF6FF with a cyan rim, tide blue #2F8CFF.
- **Cards:** ornate gold frames with constellation lines running through the border, the element colour in the frame, the cost in a star gem at the top left, power and guard in gem badges at the bottom. Original frame design, no resemblance to any existing card game’s frames.
- **Creatures:** drawn in code as layered vector art with hard cel shading and thick outlines, one base rig per lineage with tier changes (size, horns or plates, a sharper outline). Tier 1 round and small, tier 2 rangier, tier 3 sleek, sharp and armoured. Drift forms carry both a sign and a star motif, split down the middle in two colours.
- **Heroines:** the four heroines are illustrated anime portraits made with Canva’s image generator (Joshua called them perfect): adult women in coordinated K-pop idol stage costumes, no school uniforms, nothing sexually explicit, no nudity, to keep a T or PEGI 12 rating. Outfits stay away from zodiac armour and planet-named uniforms. They appear through the game: the leader large on Home with the troupe, Mizore on the radio bar, tutorial and Observatory, Vivi on the sky reading, leader strips and cut-ins in fights. One crop table (face centre and face width as percentages of the image) drives every crop (full, tall, bust, face), so any resolution works and the full-size exports replace the current files under the same names.
- **Hand cards:** at 360 px the hand shows each card’s art, cost gem and power and guard gems. Pressing and holding shows the whole card in the hand band itself, never on the board.
- **Motion:** cards slam onto the field in under half a second with a white flash and screen shake, hits bring speed lines and numbers that pop, the catch brings a gold ring burst. A 2x speed switch in settings. Reduced motion respects the phone’s setting.
- **Weather on the interface:** rain streaks, storm flashes, snow, fog and heat haze drawn on the background behind the board, never over it.
- **Type:** Dela Gothic One for titles and big numbers, M PLUS Rounded 1c (heavy) for all labels and buttons. Every label is fitted inside its own box after the fonts load: it shrinks to at least 12 px within its line limit (usually 1 to 3 lines), then tries its short version, and only then may wrap onto up to 2 more lines, so it never ends cut. Labels refit themselves when their text, width or fonts change. Buttons are filled gem or gold bevels at least 44 px tall, never bare text.
- **Strict text check:** the headless Chrome runs (360 by 640 and 412 by 915) check every screen as the player sees it, with no forced refit, for text cut by its own box or a parent, hidden by ellipsis or line clamp, unreachable in a cut scroll area, under a button’s ornaments, or overlapping other text; any one fails the build’s tests.

## Music and sound

All music is original, composed and synthesized in code with the Web Audio API, so it costs nothing and needs no files. No existing song is copied or imitated, no recordings or other music generators are used, and the music is instrumental only (no vocals, choirs or vocal chops). v0.2.0 uses the four clips Joshua approved from the samples:

| Clip | Style | Where |
| --- | --- | --- |
| Skyline Promise | Modern pop, 120 BPM | Menus: Home, map, shrine, Observatory, deck, settings, odds, album |
| Thunderhead Charge | Heavy metal, 168 BPM | Wild and rival fights (and friend battles) |
| Crimson Eclipse | J-metal, 190 BPM | The boss fight with Tomoe |
| Starlit Overture | J-pop, 150 BPM | The opening, the expedition results and the victory panel after a win |
| Dawn layer | Faster hi-hats and a rising synth, tempo-locked to the battle clip | Last 3 turns |
| Clock warning | 16th hats and a tick | Last 5 seconds of the turn clock |
| Storm stem | Rain and thunder | When the weather is Storm or Rain |

Each clip is rendered once per session the first time it is needed, kept compactly, and looped seamlessly from an intro into a body loop; switches crossfade.

Sound effects: card slam, hit, element edge hit, shatter, Bind lock, catch fanfare, merge burst, cut-in stinger, win and loss stings. Music and effects have separate volume controls. Audio starts on the first tap, as phone browsers require. Loops are rendered once at load, so playback costs little on a phone, and audio pauses when the page is hidden.

## Tech

- **Form:** plain JavaScript modules, concatenated by a small Node build script into one self-contained HTML file. Astronomy Engine and all art and sound are inlined. Fonts come from Google Fonts.
- **Rendering:** the cards, screens and buttons are DOM and CSS (easy to fit text, crisp on any screen); a canvas layer behind the board draws the sky, weather and particle effects, and one in front draws hit sparks only in the instant of a hit. Glows are pre-rendered, the pixel ratio is capped at 2, and the whole page, with the four heroine images embedded, is about 530 KB compressed.
- **Rules:** battle.js is pure and deterministic: a state, the legal plays, and a resolve step that returns an ordered event log (reveal, land, tactic, hit, shatter, bindable, bound, leader hit, Finisher, dawn warning, win, loss). The screens, effects and sound only play that log back, on shared timing (a slam 400 ms, each lane’s hit 300 ms, a whole clash at most 2.5 seconds, halved at 2x). The game, the opponent AI and a Node bot all use the same module.
- **Opponent AI:** picks plays by scoring each legal set of plays one clash ahead, with levels for wild, rival and boss.
- **Bot tuning:** the Node bot plays thousands of fights to check rival fight length (5 to 7 turns), win rates against wild, rival and boss fights, and catch and overkill rates, under four sky states: none, Mars retrograde, Mars and Mercury retrograde, and Mars retrograde at full moon, since Mars is retrograde from 12 Jan to 2 Apr 2027, nearly the whole test window.
- **Save:** the game state in the browser’s local storage, with a version number, saved after every map step and every turn, guarded so the game still runs if storage is missing.
- **Play log:** one record per fight and per expedition (result, turns, health left, cards played, sky and weather) saved to the Claude page’s own private database, so Claude can read how the game is being played and tune it.
- **Test sky date:** a setting that shifts the sky by days, with switches to force full moon, new moon and each retrograde, so merges, Drift forms and sky effects can be tested without waiting.

### Modules

| Module | Holds |
| --- | --- |
| core.js | Event bus, seeded random, helpers, text fitting |
| sky.js | Astronomy Engine wrapper: the day’s sky, sky events, effects and marks |
| weather.js | Live weather (MET Norway, Open-Meteo fallback), place, cache and the picker fallback |
| cards.js | All card data, merge table, Drift rules |
| battle.js | Rules engine and event log |
| ai.js | Opponent AI and the Second Wind check |
| expedition.js | Map generation, roaming list, rewards, daily bounty |
| meta.js | Save, collection, deck, Skyglass, merges |
| art.js | Card frames, creature art, heroine portraits and their crop table |
| fx.js | Canvas sky, weather and particle effects, cut-ins |
| audio.js | Music playback, layers and sound effects |
| music-engine.js | The four music clips, generated from src/music |
| ui.js | Screens and flow |
| log.js | Play log |

## Growth with no ad spend

Joshua has no ad budget now and very little free money; growth comes mostly from his own social posting, with small, concentrated ads later.

- **Built into play:** the daily sky card line for group chats; Mercury retrograde, full moons, meteor showers and eclipses as recurring moments to post about, since people already talk about them.
- **His posting:** short clips of cut-ins and catches on the sky’s big days (a full moon catch, a storm Voltjay, the first Drift form), timed to the real calendar the game already follows.
- **Free channels, in order:** an unlisted test link for friends; the free GitHub Pages build; web game portals; the astrology and astronomy communities on Reddit and Discord on retrograde and eclipse days.
- **Later, small paid tests:** a few dollars a day boosting his best-performing organic clip, only after day-1 retention clears the gate.

## Originality and IP

- Every name, creature, character, card frame and song is original. No names, creatures, art or frames from Pokemon, Magic: The Gathering, Yu-Gi-Oh or any other game are copied or lightly renamed.
- Merging uses its own words (merge, Observatory board, Drift form) and stays outside the deck.
- Capture is a Bind card played in a fight, never a thrown object.
- Heroine names and outfits stay away from Saint Seiya’s zodiac armour and Sailor Moon’s planet-named uniforms.
- Skybind and every character and creature name are working titles that need a trademark and store search before any public build.
- Astrology is the world’s lore: readings describe the game’s day, never make claims about players’ lives.

## KPI gates

| Stage | Gate |
| --- | --- |
| First build (Joshua and a few testers) | Testers come back the next day to check their sky without being asked; the first catch lands in under 60 seconds; no fight runs past 4 minutes |
| Portal test | Day-1 retention 30% or more; the daily card shared by 3% or more of daily players |
| Publisher or paid test | Day-1 retention 35 to 40%, day-7 12 to 15% |

## Risks

| Risk | Plan |
| --- | --- |
| Drawn-in-code creature art looks weaker than the illustrated heroines | Keep a strong ornate frame and effects; illustrated creature art later through the same image route; the art module is one swap |
| Weather can’t be live inside the Claude page | Live on the GitHub Pages version; the Claude page uses today’s cache or a labelled picker |
| Mars retrograde turns off the Strike tactics for most of the test window | Each Strike gets a defensive version; the bot is tuned under four sky states |
| Battles drag or snowball | The turn clock, the Dawn limit, Pierce, and bot tuning for 5 to 7 turn fights |
| Drift forms take too long to reach | Moon halves give a window about every 27 days; the test sky date setting |
| Astrology puts off some players | The astronomy layer stands alone; readings are lore, never advice |
| Names collide with existing marks | Trademark and store search before any public build. Three concept names were renamed for that reason (see Joshua’s decisions) |

## First playable iteration: scope and build sections

### In scope

Sky engine, sky events and sky card; live weather with a picker fallback; 4 lineages with 3 tiers and Drift forms; Voltjay and Lunahare; 6 tactics; battles with Starlight, lanes, elements, Pierce, sky effects, the turn clock, the Dawn limit and Finisher cut-ins; wild fights with Bind, Hold and the damage preview; the daily expedition with streak and Sky Bounty, and free expeditions; Second Wind; Observatory merge board and deck; Skyglass; Today’s odds; the Sky Album; friend battles by deck code; the tutorial and one-idea-per-fight onboarding; original music and effects; play log; test sky date with forced sky states; a setting for which body sets the Drift halves.

### Left for later

Ranked play against saved decks; the planets-above-your-horizon stargazing bonus; the other 9 lineages and Ophiuchus; planet cards; eclipse forms and the co-op boss; the pass, shop and purchases; accounts and cloud saves; store builds. The research items that need a server, accounts or payments are listed at the end.

### Build sections

A shared contract was written before any build agent started. It pins the battle event log and timing, the card data and card instance shapes, the sky, art and audio APIs, the layout at 360 by 640 (top bar 48 px, enemy lanes and player lanes with 112 px cards, hand band 112 px, bottom bar 56 px), the text-fit helper, the save and log schemas, the colour tokens and the layers. Every agent shipped a working stub of its API first, so the others could build against it. Five agents worked in parallel, and two more after Joshua’s additions:

| Agent | Section |
| --- | --- |
| A | sky.js, weather.js, expedition.js (map, roaming, rewards, bounty), the Drift window helper, the sky card data and share line, with Node tests on known dates and constellation borders |
| B | cards.js, battle.js, ai.js, the Second Wind check, the economy numbers, and the Node bot that tunes them |
| C | ui.js, meta.js, log.js: every screen, the flow, the Observatory, the deck, the tutorial, the save |
| D | art.js and fx.js: card frames, creature and heroine art, backgrounds, weather, effects, cut-ins |
| E | audio.js: the season themes, the home and map tracks, the Dawn layer, the storm stem and every sound effect |
| F | the sky events engine, its effects in battle and expeditions, sky marks, and the daily-run balance pass |
| G | live weather, sky events on the home card, Today’s odds, the Sky Album and friend battles by deck code |

One integrator owns the build script and the glue. Integration and testing in headless Chrome at phone sizes (360 by 640 and 412 by 915) included an automated check that no label overflows its button. The build is a private Claude page, and the source and the built game are on the main branch of Fourier18/skybind.

## Critic review: what changed

One critic reviewed the first draft and made 18 suggestions (9 must, 7 should, 2 could). It checked the sky claims by running Astronomy Engine: the 26 Dec example, the 2027 retrogrades and eclipses and the full and new moon windows all hold. What changed:

| Area | Change |
| --- | --- |
| Turn order | Written out step by step; both sides plan against the start-of-turn board; the opponent’s card backs show in its chosen lanes; lane replacement, both leaders falling and Finisher timing are set |
| Catching | Bindable at half guard (not 40%), latched once reached, Hold to keep a creature from striking, a damage preview on the wild card, 5 Binds, wild fights of 5 turns, a flee is not a loss; the tutorial no longer shatters its Ramspark |
| Drift forms | Inheritance rule (either parent’s half counts), one sky snapshot per day at 12:00 UTC, the J2000 step in the constellation lookup, Ophiuchus has no element, the timing claim corrected |
| Pressure | A 20-second turn clock on the Clash button; the daily expedition is 7 steps, about 15 minutes, as the concept sets, saved after every step |
| Cut-in | Plays in the hand and bottom-bar band and the sky behind the board, never over the board |
| Mars retrograde | Runs 12 Jan to 2 Apr 2027; each Strike’s defensive version set; the bot is tuned under four sky states |
| Contract | The battle event log and timing, data shapes, APIs, layout table, stubs first, one integrator; expedition.js moved to agent A |
| Balance | Pierce on tier 3 and Drift forms; the Finisher also charges from damage taken; rival decks matched to the player’s; a 12-creature starter and a hand of 6 |
| Loaners | Observatory projections with 1 less power that can’t be merged; the first run offers two Ramsparks for a free first merge |
| Daily hooks | One daily attempt with a streak, a countdown to the next sky change, a daily Sky Bounty; free runs are shorter and pay half |
| Music | The home track is upbeat J-pop at 148 BPM; an Aquarius theme ships with Capricorn’s (replaced in v0.2.0 by the four clips under Music and sound) |
| Readability | Text fitted after fonts load, filled gem buttons, an automated overflow check, a hand-band card detail |
| Platform | Clipboard fallback, weather Mild by default and locked for the day when manual, performance limits (in v0.2.0 Mild gives both sides 1 extra card) |
| Scope | Planets-above-horizon left for later; shared rigs for heroine and creature art (heroines replaced in v0.2.0 by the four illustrations) |
| Facts | Ophiuchus dates and the Sun’s dates computed live; the solar eclipses lead; the real sign-to-constellation gaps shown; the plan’s own names Starfall and Echo renamed Skyfall Shard and Resound |

## After the review: Joshua’s decisions and additions (26 Dec)

| Decision or addition | What the build does |
| --- | --- |
| Rename three concept names | Stormcrow is now Voltjay, Stardust is Skyglass, shadow forms are Darkmoon forms |
| Drift halves from the Moon | The Moon sets both halves at the catch; a setting can switch to the Sun |
| Live weather, not a manual picker | Live weather on the GitHub Pages version through MET Norway, with Open-Meteo as fallback; the Claude page falls back to today’s cache or the picker |
| Incorporate celestial events | The sky events engine and its effects, above |
| Push every build when it is reported | Each build goes to the main branch of Fourier18/skybind with the README kept current |
| Fold in the December 2026 best-sellers research | Built now where ready; planned below where it needs a server, accounts or payments |
| Version numbers (26 Dec) | v0.1.0 is the first build, v0.2.0 the rebuild after his play notes; the version shows on the title screen and in Settings |
| Samples before the rebuild (26 Dec) | Heroine and music samples on a private page first; he approved the heroines and accepted the music for now |
| Only four heroines (27 Dec) | Vivi, Mizore, Nyx and Tomoe only, no stand-ins; every role in the game is rebuilt around the four (see Heroines and the Finisher) |
| Every weather has an effect (26 Dec) | Mild gives both sides 1 extra card in the opening hand |
| Sky effects from the first expedition (26 Dec) | On from expedition 1; there, power boosts help only the player |

### v0.2.0: the rebuild after the play notes (27 Dec)

| Play note | What v0.2.0 does |
| --- | --- |
| First expedition said “Calm sky: effects off” | Sky and weather effects on in every expedition, the first included, with the first-expedition rule; Mild has its own effect |
| Text cut off by its own boxes | One fitting rule for every label and the strict text check on every screen at both phone sizes; 0 clipped texts is a test gate |
| No anime girls; heroines looked stiff | The four Canva illustrations, adults in K-pop idol stage costumes, visible from the first screen (title spread, Home troupe, radio bar, fights) |
| Music sounded like 1980s MIDI | Four new instrumental clips in code: pop on menus, metal in wild and rival fights, J-metal for the boss, J-pop for the opening, results and wins |
| The look was muted and toddler-like | The bright anime restyle and palette above |
| Unclear what the zodiac and planets do | Today’s sky panels, the sky sheet in fights, card sky chips and result lines |
| Only four heroines exist | The roster and roles above: Vivi reads the sky, Mizore hosts the Observatory and the radio, the Observatory itself lends the projections |

### Build 1 balance changes from the bot

Tier 1 power 3, Charge +2, Resound 2, Grand Reading 4 to the leader; starter tactics Skyfall Shard, Meteor Lance, two Tide Guard, Gust Step and three Star Chart. Daily runs: at most 2 wild creatures in steps 1 to 3, a shrine on steps 2 to 4, one rival (a second on half the dates), wild wins heal 3 and rival wins heal 6, a camp before the boss heals 12, and the boss fight starts with the Finisher meter at 5. With the starter deck, a mid-skill bot now reaches the boss in about 62% of daily runs and wins 39% of boss fights.

### From the research: built in build 1

| Item | In the game |
| --- | --- |
| The real sky as a stacked event engine | Sky events, above, on a calendar that never needs new content |
| Events shown ahead | Upcoming sky list of the next 5 events on the sky card |
| Collections that refresh with the calendar | Sky marks and the Sky Album: halves, marks and the dates of the next windows |
| Odds shown openly | Today’s odds screen: who roams and how often, tier 2 chance, special spawns, and that Bind never misses |
| Relief at the moment of pressure | Second Wind, offered only when the fight can still be won |
| Play with friends, early | Friend battles through a copied deck code, fought against the computer playing that deck |
| Short, loud cut-ins | Finisher cut-ins under one second, skippable, in the band below the board |
| Fair, readable difficulty | Bot-tuned fights, a damage preview on wild cards, visible clock and Dawn counter |

### From the research: planned, with what each needs

| Item | How it would work | Needs |
| --- | --- | --- |
| Live friend battles | Two players matched by a room code, plays exchanged turn by turn | A small real-time server (free tier) |
| Trading Drift halves | Open trade windows on event days, one trade per creature, both sides confirm, no copies made | Accounts and a server that owns the collection |
| Co-op eclipse and storm bosses | Players in a city or worldwide chip at one shared boss | A server with shared state |
| Clip saving | Record the cut-in and the catch as a short video to post | A canvas-based battle scene, since the board is drawn in HTML |
| Season pass and fixed-price outfits | A $9.99 sign-season pass, outfits and card art at fixed prices | Payments, accounts and store builds |
| Web shop | Direct purchases outside the app stores | Payments and accounts |
| Guarantees on anything random that is sold | Published odds and a guarantee after a set number of tries | Only if paid randomness is ever added (the plan sells none) |
| Testing at scale | A/B tests of numbers and offers | Analytics beyond the private play log |
| Optional rewarded ads only | Never forced; a reward for choosing to watch | An ad network, after the retention gates |

## Sources

- [Skybind concept, in the five concepts doc](https://claude.ai/artifact/Pw8GpqRKx8S9yZfAZMnNvi) and docs/concept.md in the Fourier18/skybind repo
- [Candy Crush and top-grossing puzzle games research](https://claude.ai/artifact/5nfw1Fjxa1SQjg65eVm7py)
- [Agent 1: systems and money](https://claude.ai/artifact/54uFDosPDrW7yoxSHrK3of)
- [Agent 2: stress test and build plan](https://claude.ai/artifact/U3R2921NkwGEL6q9vp4NkA)
- [AI expert panel](https://claude.ai/artifact/KAzcd4aGMroXtGBjrmmKso)
- [Jarlight design plan](https://claude.ai/artifact/432PwDfhjJkMJXvnrY1FXm)
- [Best-selling games, December 2026: what they share](https://claude.ai/artifact/DhQSmurq86jWS5F8y2vxCJ)
- [Astronomy Engine](https://github.com/cosinekitty/astronomy)
- [MET Norway API terms of service](https://docs.api.met.no/doc/TermsOfService)
- [Open-Meteo terms](https://open-meteo.com/en/terms)
