# OpenCurator

An engine for games about building a museum: rounds, a draft of works, and a floor plan of rooms where the works' tags combine. Everything is configured, and everything is measured.

## What it is

A game on OpenCurator deals works of art (or fish, or fossils) to its players. Each round every player takes one work from a hand, hangs it on an empty place of their museum's floor plan, and passes the rest on. Works score for what they share with their neighbours, for lines of works with a tag in common, for finished rooms that keep to a theme, for goal cards dealt face up at the start, and for the tags in fashion at the end. Played alone, against a score target; or by two to four players on one device, passing it between turns.

- **Configured.** A game is a folder in the conventions of [Lilienstern](https://github.com/sirmmo/lilienstern/blob/main/docs/SCRIPTING.md) and [OpenColumns](https://ingmmo.com/opencolumns/): `game.toml` (the tags and their weights, the floor plan with its rooms, walls and special places, the draft, the sequences, the room themes, the goal cards, swaps, ties, the solo target, the world's regions), `params.toml` (every number, used as `$name`), [GlassBox](https://crates.io/crates/glassbox) rules in `.gbx` files, and a JSON file of works. Every error names its file and its key. See [Configuring a game](configuring.html).
- **Measured.** The score is broken down to every edge, sequence, room, goal and fashionable tag, and a move's preview is the difference of two scores, so the game can show exactly what a work would bring where. A simulator plays seeded games with strategies (random, greedy, goal-chasing, planning) and summarises them, to balance the numbers. See [Scoring](scoring.html) and [Measuring](measuring.html).
- **Pure and seeded.** The state is plain JSON; every random draw comes from a generator kept in it; each player's actions are a stream of commands (`take` a work to a place, `swap` two places). A save is the seed, the setup and the commands, and replays exactly.
- **Played together.** Online, a [table](multiplayer.html) runs the game from a room's log on the Lilienstern room server: the draft's picks at once, the campaign's turns at once, missing moves made alike in every browser.
- **The long campaign.** The same museum over a century: quality and fashion bring visitors and money, wings cost steeply more each, expeditions cross the world's routes for works (with permission, or as spoils), auctions against rival museums, provenance and reputation, history's events and decisions as scripts. See [The campaign](campaign.html) and the [Roadmap](roadmap.html).
- **The long campaign, with no last turn.** From the eighteenth century to the present and beyond: eras with their own rules (wars, the public museum, the blockbuster, repatriation and open access), starts in later years, provenance on every work that comes back decades later as claims, conservation and crowds, digitisation and open access, a lifetime record when the curators retire the museum. See [The long campaign](long.html).

The flagship game is [Wunderkammer](wunderkammer.html), set in the 1740s, when cabinets of curiosities were becoming museums. Its works are real: [two thousand of them](data.html), all made by 1750, from collections that give their data to everyone.

## Layout

| | |
|---|---|
| `src/` | the engine: `index.js` (`createEngine`, `createCampaign`), `engine.js` (the draft, commands, taste, standings, replay), `rules.js` (scoring: edges, sequences, themes, goals, fashion), `game.js` (loading a game folder), `campaign.js`, `campaign-game.js` and `script.js` (the campaign, its loading, its event and decision blocks), `simulate.js` and `simulate-campaign.js` (strategies and summaries), `glassbox.js` (GlassBox, ported), `toml.js`, `params.js`, `rng.js`, `node.js` and `browser.js` (loaders) |
| `tools/` | `simulate.mjs`, `check.mjs`, `dataset/` (the builder of the artworks dataset), `glassbox-conformance/` (the GlassBox crate itself, for the port's tests) |
| `examples/aquarium/` | a small example game: an aquarium stocked with made-up fish |
| `docs/` | this site (`node build.mjs`), published by `.github/workflows/pages.yml` |

## Use

```js
import { engineFromUrl } from './vendor/opencurator/src/browser.js';   // or engineFromDir, src/node.js
const engine = await engineFromUrl(new URL('game/', location.href));
const st = engine.newGame({ seed: 'cabinet-1748', players: ['Anna', 'Ben'] });
const seat = engine.waiting(st)[0];                       // whose turn: seats that have not taken yet
const p = engine.preview(st, seat, st.hands[seat][0], 7); // what it would bring at place 7
engine.take(st, seat, st.hands[seat][0], 7);              // the command
engine.score(st, seat);                                   // { total, adjacency, sequences, rooms, goals, fashion, edges, runs, ... }
const again = engine.load(engine.save(st));               // the same game, from its seed and commands
```

A game copies the engine in: Wunderkammer keeps it in `vendor/opencurator/`, with `tools/vendor-opencurator.sh`, which notes the version and commit.

## Develop

Node 22, no build step, no dependencies outside the docs and the dataset builder.

```sh
npm test                                         # the engine, the example, GlassBox's port
node tools/check.mjs examples/aquarium           # load a game folder
node tools/simulate.mjs ../wunderkammer/game --games 200 --set culture_weight=3
cd tools/glassbox-conformance && cargo run --release -- ../../tests/glassbox/*.scn > ../../tests/glassbox/expected.json
cd docs && npm ci && node build.mjs              # this site, into _site/
```

## GlassBox

`src/glassbox.js` is the JavaScript port of the `glassbox` crate (0.1.0) written for OpenColumns, copied here unchanged with its conformance tests (`tests/glassbox/`) and the runner that checks it against the crate (`tools/glassbox-conformance/`). GlassBox uses only + − × ÷, min and max on doubles, so the port gives the crate's results bit for bit, which the tests check on every number of every tick. It is a copy rather than a shared package because neither project publishes to npm yet and both vendor their engines into their games; when a third JavaScript engine needs it, it should become one small package (`glassbox-js`) that all of them vendor.

## Licence

GPL-3.0-or-later (see `LICENSE`), like GlassBox, Lilienstern and OpenColumns. The documentation's fonts, IM Fell by Igino Marini, are under the SIL Open Font License (`docs/fonts/`). The artworks dataset's metadata is CC0 from its sources and its images are in the public domain, as their sources mark them (see [The data](data.html)).
