# Skybind phase 2: calculation, second pass

Generated 2027-01-02T12:32:23.964Z by `node tools/p2-calc2.js` on v0.4.4. Baseline as in part C of p2-calc-report.md: the late career decks with Star forms, boss deck 140, health 50, Tomoe’s Finisher, 8 turns, 300 fights per cell.

## E. What one point of Archon health is worth

Health 44 / 50 / 56: bot wins 63% / 49% / 41%. So one point of health is worth about 1.8 win points here, and a power that costs the player 10 points is paid back by about 6 less health.

## F. Stronger versions of the powers that did almost nothing in the first pass

| Power | Version | Bot win | Change |
| --- | --- | --- | --- |
| Aries | First Strike and +2 power on the turn they land (Charge) | 26% | -23 pts |
| Virgo | each turn a free copy (0 Starlight) of your strongest creature in play | 36% | -13 pts |
| Libra | after each clash, the side with more health in total on the board loses the difference from its creatures evenly | 15% | -34 pts |
| Aquarius | the weather changes each turn and always favours the Archon’s element (air, +1 power to it only) | 42% | -7 pts |
| Pisces | hidden plays, and each turn one of your hand cards is swept back into your deck | 16% | -33 pts |

## G. Zodiac beast phase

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

## H. The live sky: Archon health scaled by where its sign stands today

| Archon health multiplier | Bot win |
| --- | --- |
| x0.85 (43) | 72% |
| x1 (50) | 51% |
| x1.15 (57) | 39% |
| x1.3 (65) | 23% |

## I. Recommended kit, health for a 50% fight

Kit: the Zodiac beast (5 / 16, fights only a creature facing it) stands in the middle lane in front of the Archon; the Archon’s health has one phase break at half with a shield; its court Decree replaces a heroine Finisher (fire here: 2 to every creature and 4 to the leader); in the last phase the Archon gets +1 Starlight (its Ascension); 10 turns.

| Player deck | Health for 50% | Avg turns | Reach dawn | Without Ascension: health for 50% | Avg turns |
| --- | --- | --- | --- | --- | --- |
| entry decks | 27 | 5.4 | 0% | 32 | 5.7 |
| late plain | 24 | 5.9 | 0% | 23 | 5.8 |
| late with Star forms | 29 | 6.1 | 0% | 27 | 6.1 |

Whole run 69 s.
