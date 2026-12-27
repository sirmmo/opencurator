# OpenCurator

An engine for games about building a museum: rounds, a draft of works, and a floor plan of rooms
where the works' tags combine. Everything in it is configured, and everything is measured.

Documentation: https://ingmmo.com/opencurator/ · The flagship game: [Wunderkammer](https://ingmmo.com/wunderkammer/)
([sirmmo/wunderkammer](https://github.com/sirmmo/wunderkammer)), a cabinet of curiosities in the 1740s, with
two thousand real works made by 1750.

## What it is

- **A draft into a floor plan.** Each round every player takes a work from a hand, hangs it on
  an empty place of their museum and passes the rest on. Works score for the tags they share with
  their neighbours, for straight lines sharing a tag, for finished rooms that keep to a theme, for
  goal cards dealt face up, and for the tags in fashion at the end. Solo against a target, or two
  to four players on one device.
- **Configured.** A game is a folder in the conventions of
  [Lilienstern](https://github.com/sirmmo/lilienstern/blob/main/docs/SCRIPTING.md) and
  [OpenColumns](https://github.com/sirmmo/opencolumns): `game.toml` (the tags and their weights, the
  floor plan with rooms, walls and special places, the draft, sequences, room themes, goal cards,
  swaps, ties, the solo target, the world's regions as GlassBox places), `params.toml` (every number,
  used as `$name`), [GlassBox](https://crates.io/crates/glassbox) rules (`.gbx`) and a JSON file of
  works. Every error names its file and its key.
- **Measured.** The score is broken down to every edge, sequence, room, goal and fashionable tag;
  a move's preview is the difference of two scores; a simulator plays seeded games with strategies
  (random, greedy, goal-chasing, planning) and summarises them, to balance the numbers.
- **Pure and seeded.** The state is JSON, all randomness comes from a generator kept in it, each
  player's actions are a command stream, and a save (seed, setup, commands) replays exactly.
- **Played together online.** A table (`src/table.js`) plays a multi-seat game from a room's log on
  the [Lilienstern room server](https://github.com/sirmmo/lilienstern/tree/main/crates/lilienstern-server):
  the quick game's simultaneous draft (one pick a day), the campaign's turns taken at once by
  several museums (and its fair's picks, a day each), missing moves made alike in every browser,
  computer seats, fingerprints; the same table plays the campaign on one device. See
  [Playing together](https://ingmmo.com/opencurator/multiplayer.html).
- **The long campaign.** A museum over decades, turn by turn: quality (the same score, plus the
  works' fame from the data) and the public's taste bring visitors and money; wings cost steeply
  more each; works are hung, stored, lent, sold or returned; expeditions are GlassBox-style agents
  crossing the graph of regions with a risk per route, with permission or for spoils; sealed-bid
  auctions against rival museums; provenance and reputation; history's events and decisions as
  scripts (`.cur`), real or a randomised timeline; and, if a campaign is founded with it, the
  dealers' fair, the quick game's draft at the start of every turn. See [the campaign](https://ingmmo.com/opencurator/campaign.html).

- **The shelf mode.** The other kind of game: putting things in order. Boxes of items arrive a day
  at a time and the player shelves them in any order and groups; the arrangement scorer
  (`src/arrange.js`) recognises runs sharing a tag (multi-valued tags too), keys in order, colour
  gradients, mirrors and stripes, generic over the game's facets and keys, rarer tags worth more,
  separators framing groups. Decorations, rewards, visitors with wishes, collections; seeded and
  replayable like the rest. See [the shelf mode](https://ingmmo.com/opencurator/shelf.html) and
  `examples/pantry/`.

## Layout

| | |
|---|---|
| `src/` | the engine: `index.js` (`createEngine`, `createCampaign`), `engine.js` (draft, commands, taste, standings, replay), `rules.js` (scoring), `game.js` (loading a game folder), `campaign.js`, `campaign-game.js`, `script.js` (the campaign, its loading, its event and decision blocks), `simulate.js`, `simulate-campaign.js`, `table.js` (playing together from a room's log), `arrange.js` (the arrangement scorer), `shelf.js` and `shelf-game.js` (the shelf mode), `glassbox.js` (GlassBox, ported), `toml.js`, `params.js`, `rng.js`, `node.js` and `browser.js` (loaders) |
| `tools/` | `simulate.mjs`, `check.mjs`, `dataset/` (the builder of Wunderkammer's artworks dataset), `glassbox-conformance/` (the crate itself, for the port's tests) |
| `examples/aquarium/` | an example game with made-up fish, to show the engine is not only about paintings |
| `examples/pantry/` | an example of the shelf mode: made-up spice jars to put in order |
| `docs/` | the documentation site (`node build.mjs`), published by `.github/workflows/pages.yml` |

## Use

```js
import { engineFromUrl } from './vendor/opencurator/src/browser.js';   // or engineFromDir, src/node.js
const engine = await engineFromUrl(new URL('game/', location.href));
const st = engine.newGame({ seed: 'cabinet-1748', players: ['Anna', 'Ben'] });
engine.take(st, 0, st.hands[0][0], 7);       // seat 0 hangs a work at place 7
engine.score(st, 0);                         // the total and every part of it
const again = engine.load(engine.save(st));  // the same game, replayed from its seed and commands
```

A game copies the engine in: Wunderkammer keeps it in `vendor/opencurator/`, with
`tools/vendor-opencurator.sh`, which notes the version and commit.

## The artworks dataset

`tools/dataset/` builds Wunderkammer's dataset: two thousand works made by 1750 (and can grow it incrementally), from
sources whose data is CC0 and whose images are in the public domain (The Met's Open Access API,
the Art Institute of Chicago's API, Wikidata with Wikimedia Commons, and the Rijksmuseum's keyless
data services), normalised into a small fixed vocabulary of six facets, balanced across kinds,
cultures, regions and ages, with each image stored as a small WebP. The tool lives here, with the
engine, because it is how any OpenCurator game can get its works; its output lives with the game
that plays it, in Wunderkammer's `data/`. See its [README](tools/dataset/README.md) and
[the data](https://ingmmo.com/opencurator/data.html).

## Develop

Node 22, no build step, no dependencies outside the docs and the dataset builder.

```sh
npm test                                       # the engine, the example, GlassBox's port
node tools/check.mjs examples/aquarium         # load a game folder
node tools/check.mjs examples/pantry           # a shelf game
node tools/simulate.mjs ../wunderkammer/game --games 200 --set culture_weight=3
node tools/simulate.mjs ../wunderkammer/game --campaign --games 20      # the campaign's strategies
node tools/simulate.mjs ../wunderkammer/game --campaign --games 20 --fair   # the same, with the dealers' fair
cd tools/glassbox-conformance && cargo run --release -- ../../tests/glassbox/*.scn > ../../tests/glassbox/expected.json
cd docs && npm ci && node build.mjs            # the site, into _site/
```

`src/glassbox.js` is the JavaScript port of the `glassbox` crate (0.1.0) written for OpenColumns
(https://github.com/sirmmo/opencolumns), copied unchanged with its conformance tests
(`tests/glassbox/`) and the runner that checks it bit for bit against the crate
(`tools/glassbox-conformance/`). `src/toml.js`, `src/params.js` and `src/rng.js` come from
OpenColumns too. They are copies, not a shared package, because neither engine publishes to npm
and both are vendored into their games; a third user should turn them into one small package.

## Licence

GPL-3.0-or-later (see `LICENSE`), like GlassBox, Lilienstern and OpenColumns. The documentation's
fonts (IM Fell, by Igino Marini) are under the SIL Open Font License (`docs/fonts/`). The aquarium's
fish are made up.
