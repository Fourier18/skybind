# Skybind full gameplay test suite

Generated 2026-12-29T01:06:53.057Z by `node tools/z-suite.js` (v0.4.3).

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
| 1 Rooftop Stage | Nyx (deck 22, health 23) | 20 | 20 / - / - | 65% | - | - | 54% | - | 100% / 100% |
| 2 Harbor Lights | Mizore (deck 29, health 15) | 26 | 28 / 40 / - | 49% | 83% | - | 80% | - | 100% / 100% |
| 3 Neon Shrine | Nyx (deck 38, health 29) | 34 | 35 / 40 / 60 | 61% | 95% | 95% | 68% | 95% | 100% / 100% |
| 4 Champion’s Dome | Tomoe (deck 48, health 26) | 44 | 45 / 44 / 60 | 56% | 81% | 91% | 77% | 97% | 99% / 100% |
| 5 Encore 1 | Tomoe (deck 58, health 29) | 54 | 56 / 55 / 60 | 57% | 89% | 93% | 73% | 98% | 94% / 98% |

Boss win at the gate by your leader (plain decks, 200 fights per cell):

| Stage | Vivi | Mizore | Nyx | Tomoe |
| --- | --- | --- | --- | --- |
| 1 | 73% vs Nyx | 21% vs Nyx | 64% vs Mizore | 43% vs Nyx |
| 2 | 51% vs Mizore | 83% vs Vivi | 62% vs Mizore | 44% vs Mizore |
| 3 | 68% vs Nyx | 79% vs Vivi | 59% vs Vivi | 62% vs Vivi |
| 4 | 50% vs Tomoe | 75% vs Tomoe | 65% vs Tomoe | 50% vs Nyx |

## 3. Careers (20 saves x 60 runs each, starter deck, Vivi, a daily and a free run per day, best catches kept, merges whenever Skyglass allows, best 20-card deck)

| Star merges | Median run Stage 1 cleared | Stage 2 | Stage 3 | Stage 4 | Saves reaching Stage 4 cleared | Boss win on first tries (stages 1-4) | Rematch wins | Deck Power at run 60 (median) | Star forms owned (mean) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| off | 2 | 3 | 5 | 9 | 20/20 | 80% of 25 · 67% of 30 · 45% of 44 · 38% of 52 | 65% of 481 | 78 | 0.0 |
| on | 2 | 4 | 6 | 8 | 20/20 | 61% of 33 · 57% of 35 · 51% of 39 · 33% of 60 | 54% of 177 | 127 | 14.7 |

Saves that never cleared Stage 1 in 60 runs: 0.

## 4. Older suites
- a-test: 67 / 67 passed
- b-test: 40 passed, 0 failed
- f-test: 57 / 57 passed
- g-node: 47 / 47 passed
- sx-test: 22 / 22 passed

Star Deck Power weight 4.2, Star merge cost 400. Whole run 43 s.
