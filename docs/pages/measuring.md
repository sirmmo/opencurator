# Measuring

A game on OpenCurator is balanced with numbers, not guesses: every point is broken down, and a simulator plays thousands of seeded games with strategies of different skill and reports where the points come from.

## The score, broken down

`engine.score(st, seat)` returns the total and its parts (`adjacency`, `sequences`, `rooms`, `goals`, `fashion`), and the lists that make them up: every edge with the facets its two works share, every sequence with its facet, value and length, every room's theme, every goal's progress and the places that count, every work in vogue. `engine.preview` is the same for a move not yet made, and `engine.standings` adds the tie-breaks. The game shows all of it; the simulator counts it.

## The simulator

```sh
node tools/simulate.mjs <game folder> --games 200 --tables planner,greedy+greedy+goals --set rotunda=3 --json out.json
```

A table is the seats' strategies joined by `+`; one strategy alone is a solo game. Every game's draws (the deck, the goals, the Salon's taste) come from its seed, and every strategy has its own generator, so two strategies at the same seed face the same deal.

| Strategy | Plays |
|---|---|
| `random` | any work of the hand, on any empty place |
| `greedy` | the move that scores most now, the preview's `delta` |
| `goals` | greedy, plus credit for progress on the goal cards in play (a goal's points times the share done, at 60% until it is met) |
| `planner` | goals, plus credit for unfinished rooms whose best theme is still possible (its points times how full the room is, at 50%) |

For each table it reports, per seat: the mean total and its spread (sd, 10th, 50th and 90th percentiles), the mean of each part and its share, the win rate (or, alone, how often the target is beaten); then how often each goal dealt is met, how many rooms finish on a theme and which, the sequences by length and facet, and the tags shared on edges.

## Wunderkammer

<!-- file:sim-wunderkammer -->

## How it was balanced

<!-- file:balance-notes -->
