# Roadmap

OpenCurator was built in three phases: a short game of drafting and hanging works, then the long campaign on the same engine, then online play. Each was planned so that nothing before it had to be undone, and nothing was.

## Phase 1: the simple game (done)

- Rounds and a draft, solo against a target or two to four players on one device.
- A floor plan with rooms, walls and special places; edges, sequences, room themes, goal cards and fashion; every point broken down.
- A pure, seeded state and a command stream per player; saves that replay exactly.
- The simulator and its strategies; the documentation; Wunderkammer, with two thousand real works made by 1750.
- GlassBox in place: the world's regions as places with routes, a taste map per tag, rules that move taste between rounds.

## Phase 2: the long campaign (done)

A museum's life over decades, a few years a turn, on the same engine and the same works: see [The campaign](campaign.html). What was built:

- **The campaign loop.** A separate mode (`engine.campaign`), configured by `[campaign]` tables and its own scripts; the quick game is untouched, and its seeds play exactly as before (Wunderkammer's tests hold the fingerprints recorded before phase 2).
- **Quality, visitors, money.** Quality is the quick game's score plus the works' fame, explained from the data (a known maker, Wikidata, age, rarity). Visitors come from quality and the public's taste (GlassBox maps that history's movements push), times reputation and the public's appetite; tickets bring money; upkeep is GlassBox unit rules on the museum's works, wings and expeditions.
- **Space.** Wings stacked under the first plan, each `growth` times dearer than the last and dearer to keep. Works are hung, stored, lent, sold or returned; rearranging costs money.
- **Expeditions** as GlassBox-style agents on the graph of regions, by the shortest open route, with a risk per crossing (each route's, plus a `Risk` map raised by wars and by plunder), delays, digging, finds drawn from the region's works made by the turn's year; with permission, or for spoils.
- **The market.** Sealed-bid auctions against the computer museums, with odds shown from the room's mood; dealers' offers, gifts and bequests; commissions.
- **Provenance and reputation.** Every work keeps how it came; spoils cost reputation, bring requests for return and public debates; returning raises it.
- **History.** Event and decision blocks (`.cur`, in the family of OpenColumns' `.col`): Wunderkammer's forty dated events from the Grand Tour to 1848, or a randomised timeline (the same events, shuffled, chains in order, told as fiction).
- **Rivals** that bid, buy, hang and build; a final assessment, a ranking and an epilogue.
- **Measured.** Campaign strategies in the simulator (careful, collector, spoiler, seller, idle, nowings), and the numbers on [The campaign](campaign.html#measured).

Still to come: rivals that send expeditions and lend; loans between museums; a dataset that runs past 1750, so that the year filter brings new works in as the century passes.

## Phase 3: online play (done)

Games on the [Lilienstern room server](https://github.com/sirmmo/lilienstern/tree/main/crates/lilienstern-server), which runs rooms, not games: seats, an ordered command log, a pace clock. See [Playing together](multiplayer.html). What was built:

- **The table** (`src/table.js`): a multi-seat game played from a room's log, by every browser alike; each seat's command stream; names; seats taken over and handed to the computer; a fingerprint after every step; saves of the table that replay it.
- **The quick game online.** One pick is one of the room's days: everyone chooses at once (`hang {work, at, turn}`), the step hangs every pick and passes the hands. The once-a-game `swap` is a command. Missing picks are made alike everywhere: a computer seat's strategy from the simulator, or, for a person the clock ran out on, the best-scoring move now, from a generator seeded by the game, the seat and the pick.
- **The campaign online.** Two to four curators' museums in the same century, with or instead of the computer's rivals; every museum's turn at once (hang, rehang, store, build, bid, send expeditions, commission, lend, sell, give back, answer), resolved by one step for all: sealed bids opened together, people against each other and the rivals; shared expedition regions, first come by distance, then seat order. A museum whose curator left is played by a campaign strategy.
- **The room server's ops** for both (`sign`, `hang`, `swap`, `rehang`, `store`, `build`, `bid`, `expedition`, `commission`, `lend`, `sell`, `give`, `answer`).
- **Unchanged alone**: the quick game's and the solo campaign's seeds play exactly as before (Wunderkammer's tests hold fingerprints recorded before phase 3).
- **Together, and the fair** (after phase 3): the campaign on one device, two to four curators behind a curtain on the same table as online; and the dealers' fair, the quick game's draft inside the campaign (`fair`), measured so that it does not drown the auction, the expeditions or the wings. A campaign without the fair plays exactly as before.

## Phase 4: the long campaign, past 1850 (done)

The campaign with no last turn, on a dataset that runs to the present: see [The long campaign](long.html). Eras each with their rules and numbers, starts in later years with a fitting collection and history, provenance words on every work and claims that come back from a museum's own acquisitions (answered by returning, lending back, sharing custody or keeping), the UNESCO rule, war (evacuation, bombs, works seized, looted and recovered), conservation by material and age, climate control, insurance, crowds and condition, grants and sponsors, the shop, timed tickets, digitisation and open access, touring exhibitions, deaccessioning, rivals founded as the years come, the history after the present by chance, and a lifetime record. Game variants (`extends`) hold its larger vocabulary beside the quick game's. The room server's ops `fund` and `retire`. Everything before it plays as it did.

Still to come: hands hidden for real (the server dealing, or commitments: today a hand is private in the page, not from a determined player); rivals and loans between the curators' museums; spectators.
