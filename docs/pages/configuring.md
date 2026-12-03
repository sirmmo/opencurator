# Configuring a game

A game is a folder: `game.toml`, `params.toml`, GlassBox scripts, and a file of works. Every key below has a default, so a game says only what it changes.

## The folder

```text
game/
  game.toml      the museum: tags, floor plan, draft, scoring, goals, regions
  params.toml    its numbers, used as $name in game.toml and the scripts
  taste.gbx      GlassBox rules, run on the regions between rounds
../data/artworks.json   the works (game.toml's [works] file, a path from the folder)
```

`node tools/check.mjs <folder>` loads it and says what it holds, or what is wrong, naming the file and the key. The example in [`examples/aquarium`](examples/aquarium/game.toml) is a whole game in under two hundred lines.

## Variants of a game

A folder may hold more than one game: `game.toml`, and variants that extend it (`extends = "game.toml"`), loaded with `loadGame(read, { entry: 'long.toml' })`. A variant takes its base's tables (not its includes), merging its own: a table key by key, an array of tables item by item by `id` (others appended). Wunderkammer's long campaign is such a variant: its works, two more regions, a continent more, a few goal cards, and its own campaign. See [The long campaign](long.html#a-game-s-variant-extends).

## Parameters

`params.toml` holds the game's numbers, flat:

```toml
culture_weight = 2
rotunda = 2
target = 100
```

They are used as `$name` anywhere in `game.toml` and the scripts (`weight = $culture_weight`); `$$` is a dollar sign. A run overrides them (`engineFromDir(dir, { params: { rotunda: 3 } })`, or the simulator's `--set rotunda=3`); a name the game does not declare is an error, to catch typos.

## The works

```toml
[works]
file = "../data/artworks.json"
max_year = 1750          # works made later are left out of the deck
```

The file is `{ "vocabulary": { facet: [[id, label], ...] }, "works": [...] }`. A work has an `id`, a `title`, a `year` and one value per facet in `tags`; anything else (maker, image, credit, source) is for the game's page. Works whose tags are not in the vocabulary are errors.

## Tags: facets

```toml
[[facet]]
id = "culture"
label = "Culture"
weight = 2               # points for two neighbours sharing it
sequence = true          # whether lines of it score (default true)

[[facet]]
id = "continent"
from = "place"           # derived: for goals only, unless scoring = true
values = [["europe", "Europe"], ["asia", "Asia"], ["africa", "Africa"], ["americas", "The Americas"]]
map = { "western-europe" = "europe", "east-asia" = "asia" }   # every value of place, mapped
```

A facet's values come from `values`, else from the works file's vocabulary. The order of values matters to one goal kind, `timeline` (an ordered facet such as the age).

## The floor plan

```toml
[grid]
rooms = [
  "A A G B B",
  "A A G B B",
  "C C G D D",
  "C C G D D",
]
walls = ["1,0|2,0"]      # a wall between two neighbouring places ("x,y", from 0,0 top left)
room_walls = false       # true: a wall on every room boundary...
doors = []               # ...but for these

[[grid.spot]]
kind = "rotunda"
name = "The Rotunda"
cells = ["2,1", "2,2"]
multiplier = 2           # the edges touching it score double

[[room]]
id = "A"
name = "The Cabinet of Naturalia"
```

One token per place: a room's letter, `.` for a place in no room, `#` for no place at all, so museums and rooms can have any shape. Walls stop both edges and sequences. Without `rooms`, `width` and `height` make one open room.

## The draft

```toml
[draft]
rounds = 4
hand = 7                 # each seat's hand, at a table
picks = 5                # picks per round; what is left is discarded
pass = ["left", "right"] # the direction each round, cycling ("none" keeps hands)
solo_hand = 4            # alone: a fresh hand for every pick, the rest discarded

[players]
min = 1
max = 4
```

`rounds × picks` must fit the plan. At a table, every seat takes one work per pick; when all have, the hands pass. Alone, a seat gets a fresh hand each pick.

## Scoring

```toml
[sequence]
min = 3
points = [0, 0, 0, 3, 6, 10]   # by length
step = 5                        # each place longer than the list
facets = ["type", "culture"]    # default: every scoring facet with sequence = true

[rooms]
score = "best"                  # a finished room scores its best theme ("all": every theme)

[[theme]]
id = "school"
name = "A national school"
kind = "same"
facet = "culture"
points = 0
per_work = 4                    # points + per_work × the room's size
min = 2                         # the smallest room it applies to

[goals]
deal = 3

[[goal]]
id = "east-asian-gallery"
name = "An East Asian gallery"
text = "A room holding three works from East Asia."
kind = "room"
n = 3
where = { place = "east-asia" }   # facet = value or [values]; every key must hold
points = 9
```

The room themes:

<!-- themes -->

The goal kinds:

<!-- goals -->

## Swaps, ties, the solo game

```toml
[swap]
per_game = 1             # a hung work stays put; this many exchanges of two, per game

[ties]
order = ["goals", "rooms", "sequences", "adjacency", "swaps", "seat"]

[solo]
target = 100
ranks = [[0, "A heap of curiosities"], [100, "A princely collection"]]
```

Ties on points are broken by the parts in `order` (more is better; `swaps` means more left), then by seat: `seat` favours the earlier, `last-seat` the later. The same game always ends the same way.

## Regions, taste and GlassBox

```toml
[museum]
home = "western-europe"

[[place]]
id = "east-asia"
name = "East Asia"
continent = "asia"
x = 115                  # for a map, later
y = 35

[[route]]
from = "persia"
to = "east-asia"

[taste]
decay = 0.15             # GlassBox map decay and diffusion for every taste map
diffuse = 0.2
origin = 2               # a place's and a culture's taste where they come from
jitter = 1               # the salon's taste at home, drawn from the seed
exhibit = 0.08           # what each work hung adds at home, per tag, after its round
steps = 1                # GlassBox ticks between rounds

[fashion]
top = 3                  # the tags in vogue: the highest taste at home
points = 1               # at the end, per work, per tag in vogue it carries
```

The places are GlassBox places; the routes are its graph. Every tag of every scoring facet has a map, `Taste.<facet>.<value>`, declared by the engine. A game's `.gbx` files (listed in `scripts = [...]` at the top of `game.toml`) add rules, which run between rounds after the exhibited works raise their tags' taste:

```text
# Pompeii is being dug: antiquity is the rage, everywhere.
mapRule grand-tour
  test map Taste.era.antiquity less 3
  map Taste.era.antiquity out $grand_tour
end
```

GlassBox's language is documented with [Lilienstern](https://github.com/sirmmo/lilienstern/blob/main/docs/SCRIPTING.md); `[[map]]` tables in `game.toml` can declare more maps or redefine one.

## The campaign

A game may also have a long campaign: `[campaign]` tables (Wunderkammer keeps them in `campaign.toml`, `include`d from `game.toml`), with its own GlassBox scripts and event blocks and a texts file. The quick game ignores them. See [The campaign](campaign.html).

## Defaults

<!-- defaults -->
