# The shelf mode

The other kind of game OpenCurator plays: putting things in order. Boxes of items arrive a day at a time; the player unpacks them onto shelves in whatever order and groups they like, with decorations between them; and the **arrangement scorer** recognises what they made. There is no draft, no floor plan, no failing and no clock. A game says `mode = "shelf"` in its `[game]` table and the same folder conventions hold: `game.toml`, `params.toml` (every number, as `$name`), a JSON file of items, every error naming its file and its key.

Its first game is a bookshop corner with two and a half thousand real public-domain books (Project Gutenberg's catalog and Wikidata, spines drawn from the data); the example in `examples/pantry/` is a pantry of made-up spice jars, to show that nothing in the mode is about books.

```js
import { engineFromUrl } from './vendor/opencurator/src/browser.js';
const sh = await engineFromUrl(new URL('game/', location.href));   // a shelf game's folder
const st = sh.newGame({ seed: 'nook-1', collection: null, visitors: true, rewards: true });
sh.apply(st, { type: 'open' });                                     // the first box
sh.apply(st, { type: 'put', item: st.box[0], row: 0, at: 0 });
sh.score(st);              // { total, rows: [...], harmonies: [{ criterion, kind, row, start, end, items, points, ... }] }
sh.preview(st, st.box[0], 0, 1);   // what putting it there would make: { delta, total, made }
sh.load(sh.save(st));      // the same shelves, replayed from seed, setup and moves
```

## The items

A JSON file, `{ vocabulary, sources, works: [...] }` like the museum mode's, where each item has:

| Field | Is |
|---|---|
| `id` | unique; cannot start with `~` (decorations' slots do) |
| `tags` | `{ facet: value }`, or a list of values where the facet is `multi = true` (a book's authors, its kinds); a facet an item lacks is fine |
| `keys` | `{ key: number or text }`: what can go in order (a year, a title folded to lower case without its article, a height) |
| a colour | `{ h, s, l }` (hue in degrees, saturation 0–1, lightness 0–100), in the field `[shelf] colour` names |

Labels may be a string or `{ en, it, ... }` in every language the game speaks; a vocabulary entry may carry other fields (a `phrase` for names, say).

## game.toml

| Table | Says |
|---|---|
| `[[facet]]` | `id`, `label`, `multi`; values from the items file's vocabulary (or `values`) |
| `[[key]]` | `id`, `label`, `kind` (`number` or `text`) |
| `[shelf]` | `rows`, `start` (open at the start), `width` (each shelf's, in the items' size unit), `size` (the key holding an item's width), `unlock` (how full the open shelves must be for another to open with a new box), `colour` |
| `[box]` | `size`, `first` (the first box's size), `clusters`, `cluster` (facets), `cluster_size` (`[least, most]`), `limit` (how many items may wait before another box comes) |
| `[[decoration]]` | `id`, `name`, `width`, `start` (how many at the start). Decorations separate runs |
| `[[reward]]` | `at` (a harmony total), `give` (a decoration), `n`: given once, the first time the total reaches it |
| `[visitors]`, `[[visitor]]` | `first` and `every` (days); a visitor's `facet`, `value`, `n` (that many side by side), `text`, `thanks`, `gift` |
| `[[collection]]` | `id`, `name`, `where = { facet = [values] }`: a game dealt only from those items |
| `[[harmony]]` | the criteria, below |
| `[[colour_name]]` | `from`, `to` (hues), `name`: for naming gradients |

A box deals `clusters` small groups sharing a tag of one of the `cluster` facets (two to four books by one author, say), so every box holds something to put together, and fills the rest as the shuffled deck comes. All of it reads only the deck and the generator kept in the state.

<!-- shelf-defaults -->

## The arrangement scorer

`src/arrange.js` is a pure function of the shelves and the criteria. In every **segment** (the items between two separators, or a separator and a shelf's end) it finds, for each `[[harmony]]`, every maximal run of its kind:

<!-- harmonies -->

Each criterion has a `min` length (defaults: group 2, order 4, gradient 4, mirror 5, alternate 4) and a `weight`. A run's points are its length's triangle past the minimum (1, 3, 6, 10, 15…: each item more adds one more than the last), times the weight, times its **quality** and, for groups, its **rarity**, plus a quarter when it is **framed**:

- **quality**: 1 for a clean run; an order with ties (allowed with `ties = true`) loses half its share of ties; a gradient whose steps are uneven, or flat, loses up to half;
- **rarity**: `1 − share` of the collection carrying the tag, at least 0.15, so a run of the commonest language counts for little and a run of one author fully (`rarity = false` turns it off); and with `common = 0.45` a group on a tag that share of the collection carries or more does not count at all;
- **framed** (`frame`, default 0.25): the run fills its segment exactly and a separator closes at least one side.

Gradients read `channel = "hue"` round the colour wheel (each step at most `step` degrees, `span` in all, greys below `saturation` breaking the run) or `"light"`. Mirrors read a facet, or a key within a `tolerance`; only the widest mirror counts. Several criteria can hold on the same items (a run of one author that is also in order of years) and different shelves can follow different ideas: every harmony adds up.

Names are templates: `{value}` (a group's tag, labelled; `{value.phrase}` for another field of its vocabulary entry), `{a}` and `{b}` (an alternation's two), `{from}` and `{to}` (an order's or a gradient's ends, as the game shows them), `{n}`; `name_up` and `name_down` for a run going up or down. Each harmony also has a **key** that says what it is regardless of where it stands (`author:Q5686`, `hue:up`), for a notebook listing each kind once.

## Commands

| Command | Does |
|---|---|
| `open` | the next box (a new day); maybe a new shelf, maybe a visitor |
| `put { item, row, at }` | an item, from the box or a shelf, to slot `at` of an open shelf, if it fits |
| `back { item }` | an item from a shelf back to the box |
| `deco { kind, row, at }` | a decoration from the stock onto a shelf |
| `shift { row, at, to, toAt }` | whatever is in a slot to another slot |
| `undeco { row, at }` | a decoration back to the stock |
| `store { item }`, `unstore { item }` | to the reserve (out of play), and back to the box |

After each, `st.news` says what it brought: harmonies new on the shelves (and whether each is the first of its key: the notebook in `st.found`), a visitor pleased and their gift, a reward, a shelf opened, a box. A save is `{ setup, log }`; `replay` gives the same state and the same harmony.
