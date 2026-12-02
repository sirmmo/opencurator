# Roadmap

OpenCurator is built in three phases: a short game of drafting and hanging works, then the long campaign on the same engine, then online play. Each was planned so that nothing before it has to be undone.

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

## Phase 3: online play

Games on the [Lilienstern room server](https://github.com/sirmmo/lilienstern/tree/main/crates/lilienstern-server), which runs rooms, not games: seats, an ordered command log, a pace clock. OpenCurator fits it as it is: the state is replayed from the seed and the commands, each seat sends its own command stream (`take`, `swap`; in the campaign `hang`, `bid`, `expedition`… and `end`, which resolves a turn when every curator has sent it), and every client runs the engine and arrives at the same state. Hidden hands will need the server to deal, or a commitment scheme; the draft's picks are simultaneous, which suits rooms that collect every seat's command before resolving a turn.
