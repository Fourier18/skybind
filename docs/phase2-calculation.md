# Skybind phase 2: how the battle system has to grow for the zodiac bosses and Archons

Calculated 2 January 2027 on v0.4.4 with the mid-skill bot (tools/p2-calc.js and tools/p2-calc2.js; full tables below). Reading used: phase 2 is the Archon tier planned on 27 Dec 2026 (twelve sign Archons in four elemental courts, then a final). "Zodiac boss" here means each sign's great creature, the Zodiac beast, which guards its Archon as the first part of the fight. Every number is from simulated fights; a human will play better or worse than the bot.

## What the numbers say

1. **Players arrive much stronger than any boss so far.** When Stage 4 is cleared (run 8 with Star merges, run 12 without), decks are about Deck Power 80 (67 without Star forms, 92 with), and they grow to about 78 without Star forms and 127 with them. Stage 4's boss deck is 48. The deck builder can make boss decks up to about 166 (all tier 3), so deck size is not the limit; health and rules are.
2. **A heroine-style boss with a 140 deck needs about 45 to 51 health** to be a 50% fight for these decks, about twice Stage 4's 26. Fights last 5.7 to 6.4 turns and almost never reach dawn, so the 8-turn limit is not what decides them.
3. **One point of Archon health is worth about 1.8 win points.** A rule that costs the player 10 points is paid back by about 6 less health.
4. **The Finisher is the biggest lever.** Taking Tomoe's Last Light away lifts the bot from 54% to 88%. So each Archon needs its own Finisher (a Decree), and the AI's rule for when to fire one has to learn Decrees: a heal Decree it never fired in the first test, and a heal Decree that does fire dragged 39% of fights to dawn.
5. **Extra Starlight is far too strong as a standing rule.** +1 Starlight for the Archon every turn drops the bot from 51% to 5%; +2 to 0%. It only works as a last-phase Ascension.
6. **Phase shields cost a lot.** Three health phases where damage past each break is lost cost the player about 9 damage per fight and 35 win points. One break at half is the affordable version.
7. **A Zodiac beast that can hit your leader from turn 1 makes the fight unwinnable** (0% even at 4 power / 14 guard, with the Archon at minimum health), because it is free damage before your deck gets going. A beast that only fights a creature facing it works: 5 / 16 costs about 25 points, and with it the Archon needs about 39 health for a 50% fight.
8. **The live sky should move an Archon by about 10%, not more.** Health x0.85 / x1 / x1.15 / x1.3 gives 72% / 51% / 39% / 23%.
9. **Recommended kit:** a guardian Zodiac beast (5 / 16) in the middle lane, one phase break at half health with a shield, a court Decree, Ascension (+1 Starlight) in the last phase, and 10 turns. That is a 50% fight at about 24 to 32 health across entry and late decks, before the sign's own power.

## The twelve sign powers (each measured alone against the baseline)

| Archon | Power as first drafted | Change for the player | Verdict | Version to build |
| --- | --- | --- | --- | --- |
| Aries, the Ram Sovereign | its creatures have First Strike | -5 pts | too weak | First Strike and +2 power on landing: -23 pts |
| Taurus, the Iron Bull | ignores the first 3 damage to it each turn | -23 pts | good | as drafted |
| Gemini, the Twin Voice | two bodies, both must fall | -7 pts | mild | as drafted, with more health |
| Cancer, the Shell Regent | heals 3 after every clash | -21 pts | good | as drafted |
| Leo, the Solar Throne | its creatures +1 power while the Sun shows | -5 pts | too weak | +2 power while the Sun is up (guess: about -10, not measured) |
| Virgo, the Exact | copies your strongest creature | +4 pts | does nothing | the copy costs it no Starlight: -13 pts |
| Libra, the Scale-Keeper | rebalances facing creatures each turn | +7 pts | does nothing | the side with more guard on the board loses half the difference; full version -34 pts is too strong, so a milder split is needed (not measured) |
| Scorpio, the Venom Oracle | your creatures lose 1 guard every clash | -1 pts | does nothing | 2 guard, or venom that also stops Tide healing (not measured) |
| Sagittarius, the Far Archer | 2 damage to your strongest creature every clash | -14 pts | good | as drafted |
| Capricorn, the Mountain Crown | lanes it holds cannot be bound | no effect | binding only exists in wild fights | one of your lanes is sealed each turn: -13 pts |
| Aquarius, the Storm Bearer | scrambles the weather each turn | +10 pts | helps you | the weather always favours its element: -7 pts |
| Pisces, the Dreaming Tide | hides its cards until revealed | +3 pts | the bot can't read cards, so it can't be measured; a human would feel it | hidden plays plus one hand card swept back to your deck each turn is -33 pts, too strong; every other turn is the likely fit (not measured) |

Each Archon's health is then set so the whole fight is about a 50% first try at its court's gate: roughly kit health minus (its power's cost / 1.8). Exact values come from the bot once the rules live in battle.js, where the boss AI also plans around them (in these tests it could not).

## What has to be added to the battle system

- **An Archon fight mode** with a rules table per Archon, hooked into battle.js at turn start, landing, each hit, after the clash and at each phase, so the AI's lookahead sees the rules.
- **Phases:** health bands, a shield at each break, and phase-change effects (Ascension +1 Starlight, rule changes), with events the fight screen can show.
- **Decrees:** one Finisher per Archon or court, charged like a heroine Finisher, and an AI rule for heal and utility Decrees.
- **Zodiac beasts:** a new kind of unit that starts on the board, has no card cost, fights only a creature facing it, and guards the Archon while it stands; its fall is a phase change.
- **Lane states:** a sealed lane (Capricorn), and hidden enemy plays (Pisces) on the fight screen.
- **Starlight above 6** for the Archon side in its last phase.
- **Sky link:** each Archon's health moves up to about 10% with its sign in the live sky, and its Decree can start part-charged when the Moon is in its sign.
- **Fight screen:** Archon health bar with phase marks, the sign power in plain words, the beast's panel, sealed-lane marks, the Decree meter, and phase-change flashes.
- **Progress:** an Archon ladder in the save (courts, which Archons are beaten), unlocked after Stage 4, with a Deck Power gate per court.
- **Rewards (largest content job):** freeing a sign adds its creatures. Eight signs have no creatures yet (Leo, Virgo, Libra, Scorpio, Sagittarius, Capricorn, Aquarius, Pisces), so a full release means about 48 new creature cards with 16 new traits, their catch odds and their art.
- **Art and music:** twelve Archons and twelve Zodiac beasts need villain art, and the courts need boss tracks (Suno prompts from me, tracks made by you).


---

## Raw report: Skybind phase 2: battle-system calculation

Generated 2027-01-02T12:29:07.926Z by `node tools/p2-calc.js` on v0.4.4. All numbers come from the mid-skill bot (tools/ai.js player level) against the boss AI, 300 fights per cell unless noted. Archon powers in part C are prototyped outside battle.js, so the boss AI does not plan around them (a real build lets it).

### A. Player decks when phase 2 opens (12 careers x 100 runs from the starter deck, Vivi)

| Star merges | Run Stage 4 cleared (median) | Deck Power then (median, 10th-90th) | Deck Power run 30 | Run 60 | Run 100 | Deck at Stage 4 clear (t1/t2/t3/Drift/Star) | Deck at run 100 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| off | 12 | 67 (58-73) | 75 | 78 | 78 | 6.4/1.6/3.5/0.5/0 | 6.1/1.9/0/4/0 |
| on | 8 | 92 (82-109) | 123 | 127 | 127 | 5.9/2.2/1.1/0.2/2.7 | 2/6/0/0/4 |

Real career decks kept for parts B to D: 24 entry decks (Deck Power about 81), 12 late plain (78), 12 late with Star forms (127).
Phase 2 entry Deck Power (both career kinds): about 80. Late game: about 78 without Star forms, 127 with them.

### B. Today’s boss system against phase 2 decks

- Boss deck ceiling: asking the deck builder for 60 / 90 / 120 / 160 / 200 gives 59 / 89.5 / 122.5 / 159 / 166. Boss decks stop at tier 3 (no Drift or Star), so about 166 is the most a boss deck can be.

Tomoe boss with an 8-turn limit, player at 20 health with Finisher 5. "Health for 50%" is the foe health at which the bot wins half its fights.

| Player deck | Boss deck | Health for 50% | Avg turns | Reach dawn | Player damage per turn | Damage taken per turn |
| --- | --- | --- | --- | --- | --- | --- |
| entry decks, Deck Power about 81 | 60 | 30 | 5.3 | 0% | 5.1 | 3.4 |
| entry decks, Deck Power about 81 | 140 | 48 | 5.7 | 0% | 8.0 | 3.3 |
| late plain, about 78 | 60 | 27 | 5.2 | 0% | 4.5 | 3.6 |
| late plain, about 78 | 140 | 45 | 6.2 | 0% | 6.7 | 3.0 |
| late with Star forms, about 127 | 60 | 23 | 4.8 | 0% | 4.0 | 3.9 |
| late with Star forms, about 127 | 140 | 51 | 6.4 | 1% | 7.2 | 3.0 |

### C. What each Archon power is worth

Baseline: the late career decks with Star forms (Deck Power about 127), boss deck 140, Tomoe Finisher, health 50 (the bot wins 46% in 6.3 turns). Each row adds one power and keeps everything else the same.

| Power (sign) | Prototype rule | Bot win | Change | Avg turns |
| --- | --- | --- | --- | --- |
| Aries: first strike | every Archon creature has First Strike | 41% | -5 pts | 6.3 |
| Taurus: iron hide | the Archon ignores the first 3 damage to it each turn | 23% | -23 pts | 6.7 |
| Gemini: twin bodies | two bodies of half health each; damage past a fallen body is lost | 39% | -7 pts | 6.7 |
| Cancer: shell regent | heals 3 after every clash | 25% | -21 pts | 6.7 |
| Leo: solar throne | Archon creatures +1 power (Sun shows in the readout) | 41% | -5 pts | 6.3 |
| Virgo: the exact | each turn gets a copy of your strongest creature in play, in its hand | 50% | +4 pts | 6.5 |
| Libra: scale-keeper | after each clash, facing creatures share their guard evenly | 53% | +7 pts | 6.4 |
| Scorpio: venom | each of your creatures loses 1 guard after every clash | 45% | -1 pts | 6.4 |
| Sagittarius: far archer | after every clash, 2 damage to your strongest creature | 32% | -14 pts | 6.3 |
| Capricorn: mountain crown | one of your lanes is sealed each turn (no creature can land there) | 33% | -13 pts | 6.2 |
| Aquarius: storm bearer | the weather changes at random every turn | 56% | +10 pts | 6.4 |
| Pisces: dreaming tide | hides its plays until they land (a human reads the board; the bot already ignores it) | 49% | +3 pts | 6.5 |

### D. Phases, Decrees, Starlight tithe and the turn limit

| Variant | Health | Turn limit | Bot win | Avg turns | Reach dawn | Damage lost to phase shields per fight |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline (one health bar) | 50 | 8 | 54% | 6.5 | 0% | 0.0 |
| 3 phases, no shield | 50 | 8 | 55% | 6.5 | 1% | 0.0 |
| 3 phases with shield (overflow lost) | 50 | 8 | 19% | 6.6 | 3% | 8.8 |
| 3 phases with shield, 10 turns | 50 | 10 | 21% | 6.7 | 0% | 8.8 |
| 3 phases, shield, each phase clears the Archon board and it draws 2 | 50 | 10 | 18% | 6.4 | 0% | 9.1 |
| Starlight tithe +1 (Archon gets 1 more Starlight each turn) | 50 | 8 | 5% | 5.3 | 0% | 0.0 |
| Starlight tithe +2 | 50 | 8 | 0% | 4.1 | 0% | 0.0 |
| No Finisher at all (shows what Tomoe’s Last Light is worth) | 50 | 8 | 88% | 6.7 | 4% | 0.0 |
| Decree: fire court (2 to every creature, 4 to leader) | 50 | 8 | 36% | 6.2 | 0% | 0.0 |
| Decree: water court (heal 6, draw 1) | 50 | 8 | 63% | 7.6 | 39% | 0.0 |
| Decree: air court (3 to every creature, 2 to leader) | 50 | 8 | 85% | 6.9 | 5% | 0.0 |
| Dawn counts as a loss (no health race at dawn) | 50 | 8 | 51% | 6.4 | 2% | 0.0 |
| Dawn loss, 12 turns | 50 | 12 | 47% | 6.3 | 0% | 0.0 |

Health for a 50% fight with the full Archon kit (3 phases with shields, +1 Starlight tithe, 10 turns, fire Decree), by player deck:

| Player deck | Health for 50% | Avg turns | Reach dawn |
| --- | --- | --- | --- |
| entry decks | 20 | 4.7 | 0% |
| late plain | 15 | 5.0 | 0% |
| late with Star forms | 14 | 5.0 | 0% |

Whole run 70 s.

## Raw report: Skybind phase 2: calculation, second pass

Generated 2027-01-02T12:32:23.964Z by `node tools/p2-calc2.js` on v0.4.4. Baseline as in part C of p2-calc-report.md: the late career decks with Star forms, boss deck 140, health 50, Tomoe’s Finisher, 8 turns, 300 fights per cell.

### E. What one point of Archon health is worth

Health 44 / 50 / 56: bot wins 63% / 49% / 41%. So one point of health is worth about 1.8 win points here, and a power that costs the player 10 points is paid back by about 6 less health.

### F. Stronger versions of the powers that did almost nothing in the first pass

| Power | Version | Bot win | Change |
| --- | --- | --- | --- |
| Aries | First Strike and +2 power on the turn they land (Charge) | 26% | -23 pts |
| Virgo | each turn a free copy (0 Starlight) of your strongest creature in play | 36% | -13 pts |
| Libra | after each clash, the side with more health in total on the board loses the difference from its creatures evenly | 15% | -34 pts |
| Aquarius | the weather changes each turn and always favours the Archon’s element (air, +1 power to it only) | 42% | -7 pts |
| Pisces | hidden plays, and each turn one of your hand cards is swept back into your deck | 16% | -33 pts |

### G. Zodiac beast phase

The sign’s Zodiac beast starts in the middle lane in front of the Archon. Shield = the Archon takes half damage while it stands; Sweep = after every clash it hits each of your side-lane creatures. Column "health for 50%" finds the Archon health at which the bot wins half (8 means the beast alone is already too much).

| Beast (power / guard, traits) | Shield | Sweep | Win at health 50 | Avg turns | Beast falls (median turn, share of fights) | Health for 50% |
| --- | --- | --- | --- | --- | --- | --- |
| 6 / 20, bulwark | half damage | 2 | 0% | 3.7 | 5 (20%) | 9 |
| 6 / 20, bulwark | none | 0 | 0% | 3.7 | 5 (16%) | 9 |
| 5 / 16, bulwark | none | 0 | 0% | 4.0 | 5 (31%) | 11 |
| 5 / 16 | none | 1 | 0% | 4.0 | 5 (39%) | 9 |
| 4 / 14 | half damage | 0 | 0% | 4.3 | 4 (47%) | 9 |
| 6 / 18 | none | 0 | 0% | 3.8 | 4 (26%) | 9 |

Variants that keep the beast from hitting your leader from turn 1:

| Beast | Rule | Your health | Win at health 50 | Avg turns | Health for 50% |
| --- | --- | --- | --- | --- | --- |
| 0 / 20 | wall: no power, Archon takes half damage while it stands | 20 | 19% | 6.7 | 24 |
| 5 / 16 | fights only a creature facing it (never your leader) | 20 | 25% | 6.5 | 39 |
| 5 / 16 | as above, plus the Archon takes half damage while it stands | 20 | 10% | 6.7 | 24 |
| 5 / 16 | hits anything, but your troupe has 30 health in Archon fights | 30 | 4% | 5.1 | 23 |

### H. The live sky: Archon health scaled by where its sign stands today

| Archon health multiplier | Bot win |
| --- | --- |
| x0.85 (43) | 72% |
| x1 (50) | 51% |
| x1.15 (57) | 39% |
| x1.3 (65) | 23% |

### I. Recommended kit, health for a 50% fight

Kit: the Zodiac beast (5 / 16, fights only a creature facing it) stands in the middle lane in front of the Archon; the Archon’s health has one phase break at half with a shield; its court Decree replaces a heroine Finisher (fire here: 2 to every creature and 4 to the leader); in the last phase the Archon gets +1 Starlight (its Ascension); 10 turns.

| Player deck | Health for 50% | Avg turns | Reach dawn | Without Ascension: health for 50% | Avg turns |
| --- | --- | --- | --- | --- | --- |
| entry decks | 27 | 5.4 | 0% | 32 | 5.7 |
| late plain | 24 | 5.9 | 0% | 23 | 5.8 |
| late with Star forms | 29 | 6.1 | 0% | 27 | 6.1 |

Whole run 69 s.
