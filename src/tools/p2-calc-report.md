# Skybind phase 2: battle-system calculation

Generated 2027-01-02T12:29:07.926Z by `node tools/p2-calc.js` on v0.4.4. All numbers come from the mid-skill bot (tools/ai.js player level) against the boss AI, 300 fights per cell unless noted. Archon powers in part C are prototyped outside battle.js, so the boss AI does not plan around them (a real build lets it).

## A. Player decks when phase 2 opens (12 careers x 100 runs from the starter deck, Vivi)

| Star merges | Run Stage 4 cleared (median) | Deck Power then (median, 10th-90th) | Deck Power run 30 | Run 60 | Run 100 | Deck at Stage 4 clear (t1/t2/t3/Drift/Star) | Deck at run 100 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| off | 12 | 67 (58-73) | 75 | 78 | 78 | 6.4/1.6/3.5/0.5/0 | 6.1/1.9/0/4/0 |
| on | 8 | 92 (82-109) | 123 | 127 | 127 | 5.9/2.2/1.1/0.2/2.7 | 2/6/0/0/4 |

Real career decks kept for parts B to D: 24 entry decks (Deck Power about 81), 12 late plain (78), 12 late with Star forms (127).
Phase 2 entry Deck Power (both career kinds): about 80. Late game: about 78 without Star forms, 127 with them.

## B. Today’s boss system against phase 2 decks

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

## C. What each Archon power is worth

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

## D. Phases, Decrees, Starlight tithe and the turn limit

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
