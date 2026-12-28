# Skybind full gameplay test suite

Generated 2026-12-28T23:13:36.012Z by `node tools/z-suite.js` (v0.4.0).

## 1. Rule checks: 34 / 34 passed
- PASS merge tier 1 -> tier 2
- PASS merge tier 2 -> tier 3
- PASS merge tier 2 with both halves -> Drift
- PASS merge two ramnova -> Star form
- PASS merge two bulltitan -> Star form
- PASS merge two twintempest -> Star form
- PASS merge two abyssalcarapax -> Star form
- PASS Star forms are final
- PASS Drift forms are final
- PASS different tier 3s do not merge
- PASS loaners do not merge
- PASS Star merge keeps both halves and sky marks
- PASS Deck Power weights rise with tier
- PASS no merge lowers Deck Power (two copies weigh less than the result)
- PASS every card has sane data and valid merge targets
- PASS no rival or boss deck can hold a Star form
- PASS ladder: gates and boss strength climb, each boss about 10% above its gate
- PASS pickBoss: new save faces Stage 1 (Nyx)
- PASS pickBoss: below the Stage 2 gate means a rematch
- PASS pickBoss: at the gate, Stage 2 (Mizore)
- PASS a rematch boss has less health than the first fight
- PASS every friend gets a boss health, Mizore least (her Finisher heals)
- PASS pickBoss: a boss never mirrors your own leader
- PASS pickBoss: Stage 3 Vivi swaps out when Vivi leads
- PASS pickBoss: Encore after Stage 4
- PASS boss config uses the stage boss and its fixed strength
- PASS rival is another friend and weaker than the boss
- PASS fresh save has the Sky Circuit
- PASS an old save without the ladder loads and gets one
- PASS catches replace loaners in the deck
- PASS Star merge needs 400 Skyglass
- PASS Star merge through the save: pays, makes the Star form, keeps it in the deck
- PASS deck code round-trips with a Star form
- PASS a fight with Star forms on both sides plays to the end

## 2. Stage balance (400 fights per cell, mid-skill bot, Vivi, weather mixed, boss fights start at 20 health with Finisher 5 as after the gate camp)
Targets: boss about 45 to 60% at the gate, rival about 60 to 75%, wild about 85%+. Star columns use decks with the same Deck Power that hold Star forms.

| Stage | Boss | Gate | Deck Power (plain / 1 Star / 2 Stars) | Boss win plain | Boss win 1 Star | Boss win 2 Stars | Rival win plain | Rival win 2 Stars | Wild win / catch plain |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Rooftop Stage | Nyx (deck 22, health 17) | 20 | 20 / - / - | 65% | - | - | 54% | - | 100% / 100% |
| 2 Harbor Lights | Mizore (deck 29, health 15) | 26 | 28 / 40 / - | 49% | 83% | - | 82% | - | 100% / 100% |
| 3 Neon Shrine | Nyx (deck 38, health 21) | 34 | 35 / 40 / 60 | 64% | 86% | 88% | 68% | 95% | 100% / 100% |
| 4 Champion’s Dome | Tomoe (deck 48, health 24) | 44 | 45 / 44 / 60 | 53% | 81% | 87% | 71% | 95% | 99% / 100% |
| 5 Encore 1 | Tomoe (deck 58, health 27) | 54 | 56 / 55 / 60 | 56% | 85% | 93% | 65% | 98% | 94% / 98% |

Boss win at the gate by your leader (plain decks, 200 fights per cell):

| Stage | Vivi | Mizore | Nyx | Tomoe |
| --- | --- | --- | --- | --- |
| 1 | 63% vs Nyx | 30% vs Nyx | 64% vs Mizore | 60% vs Nyx |
| 2 | 51% vs Mizore | 83% vs Vivi | 62% vs Mizore | 44% vs Mizore |
| 3 | 64% vs Nyx | 79% vs Vivi | 59% vs Vivi | 62% vs Vivi |
| 4 | 47% vs Tomoe | 68% vs Tomoe | 60% vs Tomoe | 46% vs Nyx |

## 3. Careers (20 saves x 60 runs each, starter deck, Vivi, a daily and a free run per day, best catches kept, merges whenever Skyglass allows, best 20-card deck)

| Star merges | Median run Stage 1 cleared | Stage 2 | Stage 3 | Stage 4 | Saves reaching Stage 4 cleared | Boss win on first tries (stages 1-4) | Rematch wins | Deck Power at run 60 (median) | Star forms owned (mean) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| off | 2 | 4 | 7 | 10 | 20/20 | 63% of 32 · 56% of 36 · 35% of 57 · 34% of 59 | 59% of 445 | 76 | 0.0 |
| on | 2 | 4 | 6 | 11 | 20/20 | 57% of 35 · 59% of 34 · 49% of 41 · 31% of 64 | 52% of 110 | 127 | 13.7 |

Saves that never cleared Stage 1 in 60 runs: 0.

## 4. Older suites
- a-test: 67 / 67 passed
- b-test: 40 passed, 0 failed
- f-test: 57 / 57 passed
- g-node: 47 / 47 passed
- sx-test: 22 / 22 passed

Star Deck Power weight 4.2, Star merge cost 400. Whole run 33 s.
