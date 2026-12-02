# Roadmap

OpenCurator is built in three phases. The first, this one, is a short game of drafting and hanging works. The second and third are planned so that nothing in the first has to be undone.

## Phase 1: the simple game (done)

- Rounds and a draft, solo against a target or two to four players on one device.
- A floor plan with rooms, walls and special places; edges, sequences, room themes, goal cards and fashion; every point broken down.
- A pure, seeded state and a command stream per player; saves that replay exactly.
- The simulator and its strategies; the documentation; Wunderkammer, with about three thousand real works made by 1750.
- GlassBox in place: the world's regions as places with routes, a taste map per tag, rules that move taste between rounds.

## Phase 2: the long campaign, 1750 to 1850

A museum's life over a century, a year or a season per turn, on the same engine and the same works.

- **Visitors and money.** A museum's quality (the same scoring, read as the experience of a visit) brings visitors; visitors bring money and reputation. Taste moves with GlassBox: the maps already on the regions become what the public wants to see, and visitors are agents drawn by it.
- **Expeditions.** GlassBox agents travelling the graph of regions (the `[[place]]` and `[[route]]` tables already in Wunderkammer) bring back works: the works' `place` tag says where each can be found, and their `year` when it can exist (a work made in 1790 cannot be found in 1760).
- **Space.** The floor plan grows: each new wing costs steeply more. Works can be exhibited, stored, loaned or sold.
- **History.** Real events (the Grand Tour, the opening of the British Museum in 1759 and the Louvre in 1793, the Napoleonic seizures, the Elgin marbles), or a randomised timeline from the seed.
- **Provenance and reputation.** Spoils are cheap but cost reputation; repatriation requests come later. Every work keeps its provenance.
- The engine will gain event and decision blocks (as OpenColumns has), and GlassBox units for wings and expeditions. The dataset already stores each work's dates and region for this.

## Phase 3: online play

Games on the [Lilienstern room server](https://github.com/sirmmo/lilienstern/tree/main/crates/lilienstern-server), which runs rooms, not games: seats, an ordered command log, a pace clock. OpenCurator fits it as it is: the state is replayed from the seed and the commands, each seat sends its own command stream (`take`, `swap`), and every client runs the engine and arrives at the same state. Hidden hands will need the server to deal, or a commitment scheme; the draft's picks are simultaneous, which suits rooms that collect every seat's command before resolving a turn.
