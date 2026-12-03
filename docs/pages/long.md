# The long campaign

A campaign with no last turn: a museum's life from the eighteenth century to the present and on, until its curators retire it. It is [the campaign](campaign.html) with more: **eras**, each with its own rules and numbers; **starts** in later years, with a fitting collection; **provenance** on every work, which comes back decades later as **claims**; **war**; the museum's **building** (conservation, climate control, insurance, crowds and condition); **projects** of each age (digitisation and open access, the shop, timed tickets, touring exhibitions); and a **lifetime record**. Everything lives in `src/long.js`, and runs only in a campaign that has `[[campaign.era]]` tables or `endless = true`: a campaign without them plays exactly as before, and every fingerprint recorded for one still holds.

Wunderkammer's long campaign runs from 1750 to the present (2026) and beyond, three years a turn, with 3,482 works (the 2,000 of the century, and 1,482 made after 1750, some of them in copyright and shown as data-only cards).

## A game's variant: `extends`

The long campaign usually needs another game: more works, another vocabulary (new kinds, cultures, regions), another campaign. A game folder can hold a variant beside `game.toml`, loaded with `loadGame(read, { entry: 'long.toml' })` (`engineFromDir(dir, { entry })`, `engineFromUrl(base, { entry })`):

```toml
# long.toml
extends = "game.toml"            # its tables, not its includes
include = ["long-campaign.toml"] # the variant's own

[works]
file = "../data/artworks-long.json"
max_year = 9999

[[facet]]                        # merged with game.toml's facet of the same id
id = "continent"
values = [["europe", "Europe"], ["asia", "Asia"], ["africa", "Africa"], ["americas", "The Americas"], ["oceania", "Oceania"]]

[[place]]                        # a new id: appended
id = "oceania"
continent = "oceania"
```

A table merges key by key (the variant's win); an array of tables merges item by item where both have the same `id`, and the variant's other items are appended; anything else is the variant's.

## The campaign's own keys

```toml
[campaign]
start = 1750
endless = true          # no last turn: the curators retire the museum
present = 2026          # history's dated events stop here; the undated ones carry on
years = 3
currency = ["", " gns"] # money's prefix and suffix (1,200 gns)
texts = ["campaign.json", "long.json"]   # merged, the later winning
```

**Money.** Wunderkammer counts it in guineas of 1750 (`gns`): a fixed unit, so that a work's price can be compared across the ages. Inflation is left out; what changes in real terms is in the eras' numbers: tourism (mass tourism after 1950), the art market's prices, the cost of conservation and of the storeroom's keepers (wages rise), insurance, grants and sponsors. The upkeep of GlassBox's unit rules rises with the ages too: a rule may test the year (`test global Year atLeast 1945`), which the engine sets in every museum's account.

## Eras

```toml
[[campaign.era]]
id = "blockbuster"
name = "The blockbuster"
from = 1970
text = "Touring exhibitions, insurance and loans; climate control..."
tourism = 6          # × visitors
ticket = 0.8         # × what each pays
prices = 3.5         # × the market's prices
care = 2.5           # × conservation, gns a point of need
insurance = 0.003    # a share of the value hung, a turn
grant = 1300         # gns a turn (× the museum's grant, × its reputation's)
sponsor = 800        # gns a turn for a museum with a sponsor
store = 18           # the keepers' wages for each stored work, a turn
deaccession = 4      # reputation a sale costs, besides [campaign.sale] rep
spoils = false       # no expeditions for spoils
unesco = true        # the 1970 rule (below)
partnership = true   # an expedition's finds are a partnership's: shared, clean
climate = true       # what may be funded: climate, digital, open, shop, timed, tour
shop = true
tour = true
```

<!-- era-defaults -->

An era begins in the turn that holds its year. When it does, every museum's standing in the era that ends is recorded (`st.eraStand`: the campaign's standing, with the era's visitors), and its card goes on the timeline. A randomised timeline shuffles the dated events within their eras, so that the wars stay in the age of wars.

## Starts

```toml
[[campaign.begin]]
id = "1945"
year = 1945
money = 12000
reputation = 60
founding = 40        # works, made before the start
wings = 3
since = 1780         # acquired over the years since
hang = true          # hung, where they score most
climate = false
digital = false      # already digitised
rival_wings = 3
history = { bought = 6, gift = 4, excavated = 3, spoils = 2 }   # how they came
```

<!-- begin-defaults -->

`newCampaign({ start: '1945' })`. A later start's collection comes with its provenance: each work acquired in a year between `since` and the start (never before it was made), by `history`'s weights (a work from the museum's own region is bought, not dug up or taken). The dated events before the start are history: passed, and counted as fired for the chains after them. A rival with `from` (`[[campaign.rival]] from = 1870`) is founded in the turn holding that year, with money and a collection; until then it is dormant.

## Provenance

Every work a museum holds keeps how it came (`how`: founding, bought, commissioned, excavated, partnership, spoils, gift, borrowed), from where and when, its price; whether it was looted in a war (`looted`), bought under the UNESCO rule without documented provenance (`gaps`), its return asked and refused (`contested`), returned and lent back (`borrowed`), shared (`custody`). `provenance(st, seat, id)` gives it in words, which a filter can name (`prov=spoils|colonial`):

| Word | When |
|---|---|
| `spoils` | taken as spoils |
| `colonial` | taken as spoils, or excavated, bought or in the founding collection from a region of another continent before `[campaign.claims] colonial_until`, or flagged so in the data |
| `looted` | looted in a war in the game (`do loot`, `do recover`), or displaced in wartime in the data |
| `gaps` | bought while the era's `unesco` holds, of a kind the rule watches (`[campaign.claims] unesco`, filters), without documented provenance (real provenance text in the data, no gaps flagged) |
| `claimed` | the data records a real-world claim (its text and source go on the question's card) |
| `contested` | kept after a claim |
| `custody` | held in joint custody: no longer claimed |
| `clean` | none of spoils, colonial, looted, gaps, claimed, contested |

The data's provenance flags are few (a handful of works); the claims are driven mainly by the game's own history: how each museum came by each work. A claim is the game's fiction ("a letter from…"); a work with a real claim in the data is asked about with that claim's text and its source.

## Claims, and the other questions

`do ask <kind> <filter>` asks a museum a question about one work it holds that passes the filter (`do ask claim prov=spoils|colonial`); `do question <kind>` asks one about nothing in particular (`do question evacuate`). The decisions that answer a claim may `do return` (the work goes home: reputation, and in the long campaign goodwill), `do lendback <turns>` (returned, and lent back: it stays that many turns, then goes), `do custody` (shared: it stays, and is no longer claimed) or `do contest` (kept). A contested work on the walls keeps visitors away: `[campaign.claims] visitors` of them each, at most `max_visitors`. Goodwill (`do goodwill add`) makes partnerships cheaper (5% a point, at most 40%), and events may read it (`if goodwill atLeast 1`: a partner lends a work, `do borrow 1 2 any`).

## War

`do loot <n> <filter>` marks works on the market as looted (they sell at `loot_discount`, and are claimed later); `do seize <n>` takes works from a museum's walls (unless it evacuated); `do recover <p>` brings each back with that chance, the rest onto the market as looted; `do bomb <p>` destroys each work hung with that chance, and wears the building; `do evacuate <turns> <cost a work>` empties the galleries (visitors × `[campaign.war] evacuated_visitors`). The war waits for a museum's answer: no bomb falls and nothing is seized while it has still to say whether it evacuates.

## The building, and the projects

Each turn a museum pays, before GlassBox's upkeep (what it cannot pay is not paid: its condition wears, and its reputation):

- **conservation**: each work's need (`[campaign.care] materials` for its material, plus `ages` for its age) × `cost` × the era's `care`; a stored work's × `store`; climate control × `climate`; crowds raise it;
- **the storeroom's keepers**: the era's `store` a work;
- **climate control**: `[campaign.climate] upkeep` a wing;
- **insurance**: the era's `insurance` × the value hung and on tour;
- the shop's staff.

And earns the **grant** (the era's × its `grant`, × 0.5 + reputation/100), its **sponsors**, the **shop** (`rate` × visitors), **tours**.

**Crowds.** The hung places hold `[campaign.care] capacity` visitors each a turn well. Above that, the building's **condition** wears by `wear` for each crowd's worth over (halved with climate control); unpaid bills wear it by `unpaid`; it mends by `recover` a turn. Visitors come at × (0.5 + condition/200).

**Projects** (`apply(st, { seat, type: 'project', id })`, a table's `fund {project}`): `climate` (from `[campaign.climate] from`, a price a wing), `digitise` (a price a work: online visitors, `[campaign.digital] online` a work a turn), `open` (from `open_from`: the public-domain works' images released, CC0: reputation now and each turn, × `open_online` the online visitors; works in copyright cannot be released), `shop`, `timed` (timed tickets: no more visitors than the places hold well; on and off), `tour` (the most famous works hung, `[campaign.tour] works`, away for `turns`: a fee a turn, renown and reputation on their return). `projects(st, seat)` gives each one's terms. An event may grant one (`do project climate`). The rivals take up the projects of their age now and then (`[campaign.claims] adopt`).

**Deaccessioning.** A sale costs `[campaign.sale] rep` and the era's `deaccession`; the work comes back to the market `[campaign.claims] resale` turns later.

## No last turn

After `present`, the dated events are over; the undated ones carry on (Wunderkammer's `future.cur`: the issues of the age, drawn by chance). `apply(st, { seat, type: 'retire' })` ends the campaign: `st.final` is the standing in the era it ends in, recorded beside the others (`st.eraStand`), and `record(st, seat)` the museum's lifetime: visitors and online visitors, its best decade, its peak quality and reputation, its claims and returns, works lost in war, the **firsts** it achieved (`st.firsts`: the first with climate control, the first to release its images, the first to answer a claim by returning or sharing a work...), and its place in each era. At a table only the host retires (the room's `retire`).

## Saves and speed

A long campaign is its seed, its setup (with `start`) and its commands, as any campaign; it replays exactly. Its state is bigger (a turn's books keep their totals for ever, their items for the last twelve turns; a rival's, none). Wunderkammer also saves the state itself beside the log, and loads it at once when it is of the same rules. Over 3,482 works the engine finds each work's tag maps, each rival's likes and each turn's market once, and a long campaign's rivals hang their works by their neighbours instead of rescoring the whole plan.

<!-- file:long-performance -->

## Measured

`simulateLong(c, { games, strategies, starts, until })` plays solo long campaigns of each strategy from each start until a year, then retires; `reportLong` summarises them. The strategies answer the long campaign's questions and fund its projects by their style (`LONG_STYLE`): the careful curator evacuates, returns what is claimed (or lends it back), funds every project of its age, rewrites its displays, drops a protested sponsor and caps its crowds; the collector shares custody and keeps its sponsors; the spoiler keeps everything and never evacuates; the seller sells its storeroom down.

Wunderkammer, three campaigns of each strategy from each start, to 2116 (thirty turns past the present):

<!-- file:sim-long -->

<!-- file:long-balance -->
