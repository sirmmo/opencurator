# Scoring

A museum's score is a pure function of the game and the works on its plan. Five parts, each broken down to the places that made it, so the game can show every point and the preview of a move is exactly the difference it makes.

## Edges

Every pair of orthogonal neighbours (side by side, not across a corner, not through a wall) scores, for each facet whose value they share, that facet's weight. A spot with a multiplier (Wunderkammer's Rotunda) multiplies every edge that touches it.

```text
a Chinese porcelain vase  |  a Chinese silk robe          culture 2 + place 1 + era 1 = 4
a Dutch portrait          |  an Italian portrait          subject 1 + type 1 + material 1 = 3
```

`score(...).edges` lists `{ a, b, facets, base, multiplier, points }`.

## Sequences

A straight line of `min` or more works (along a row or a column, unbroken by an empty place or a wall) that share a value of a sequence facet scores `points[length]`, and `step` more for every place beyond the list. Each facet counts on its own: a row of four Japanese prints is a sequence of culture, of type, of material and perhaps of age, all at once. Overlapping shorter runs are not counted again.

`score(...).runs` lists `{ cells, facet, value, length, points }`.

## Rooms

A room scores only when every place in it is filled. It is then checked against the game's themes; with `[rooms] score = "best"` it scores the best one it meets, `points + per_work × size`. Themes say what a room is about: one culture, one subject across three ages, all different kinds.

`score(...).roomScores` lists `{ room, theme, value, points }`.

## Goals

The goal cards dealt at the start are public; every player who meets one at the end scores it (the score is live during the game, so a goal met counts at once). Each goal also reports its progress (`have` of `need`) and the places that count, which the game shows.

`score(...).goalScores` lists `{ goal, met, have, need, cells, points }`.

## Fashion

The taste maps at the museum's home (see [Configuring](configuring.html#regions-taste-and-glassbox)) give the `top` tags in vogue; every work carrying one scores `points` per tag. The vogue at the end of the game is the one that counts; it is shown and recomputed after every round, so players can follow it, or make it: the works everyone hangs raise their tags' taste.

## Previews

`engine.preview(st, seat, work, cell)` scores the museum with and without the work there and returns the difference (`delta`) and its parts: the new edges, the sequences through the place, the rooms finished, the goals advanced or met, the fashion. A game can show the preview on every empty place at once; Wunderkammer does.

## Ties

The standings sort by total, then by the parts in `[ties] order`, then by seat. The same game always gives the same order, and the end screen can say why a tie went one way.

## Every number

What the parts are worth in Wunderkammer, and how often each scores, is on [Measuring](measuring.html).
