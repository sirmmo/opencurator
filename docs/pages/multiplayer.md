# Playing together online

OpenCurator games are played online on the [Lilienstern room server](https://github.com/sirmmo/lilienstern/tree/main/crates/lilienstern-server), which runs rooms, not games. A room keeps an ordered log of commands and sends each to everyone; every browser runs the same engine on that log and arrives at the same state. The engine's part is `src/table.js`: a **table** that plays a multi-seat game from a room's log. [Wunderkammer](wunderkammer.html) plays both its quick game and its campaign this way.

## The room

The server knows nothing of museums. It gives a room:

- **seats** (`factions`): the host opens the room with the seats there are, people pick one each, the host begins; seats nobody picked are the computer's;
- **an ordered log**: a person asks for a command (`req`); the room adds the person's seat as `faction`, keeps only the fields listed for that op (numbers, or strings of at most 64 characters), appends it to the log and sends it to everyone, in the same order;
- **days**: a `step` command ends the day when every seated person still connected has said they are done (`ready`), or when the pace's clock runs out (`wait`, `limit-30` … `limit-600`, `run-N`); a person who has lost the line does not hold the day up;
- **fingerprints**: after each step every browser reports a fingerprint of its state; if two differ, the room has everyone replay the log from the start;
- **reconnecting**: a reload, or a line that comes back, gets the commands it missed (or the whole log), so the game is rebuilt where it was; a seat whose person is away can be taken over, and the host can hand it to the computer (`release`; a newcomer's `claim`).

## The table

```js
import { createTable, createCampaignTable, follow } from './vendor/opencurator/src/table.js';

const t = createTable(engine, { seed: 'room-1', players: ['The Ashmolean', 'The Kunsthaus'], humans: [0], computer: 'planner' });
follow(t, { op: 'hang', faction: 0, work: t.st.hands[0][0], at: 7, turn: t.st.turn });
follow(t, { op: 'step' });     // the room's step: every pick is made, the hands pass
t.fingerprint();               // the same in every browser that followed the same log
```

A table holds the engine's state (`t.st`), which seats people play (`t.humans`), the names they signed with, and the log it has followed; `t.save()` and `tableFrom(engine, saved)` play the same table again. Every command the rules refuse is refused by every browser alike, and returns `{ ok: false, error }`.

### The quick game: one pick is one day

The draft is simultaneous. Each person sends the work they draft and the place for it:

| Op | Fields | What it does |
|---|---|---|
| `hang` | `work`, `at`, `turn` | chooses the seat's pick for this turn (a later `hang` in the same turn replaces it); nothing is hung yet. `turn` binds the pick to its turn: one that reaches the room after the step is refused, not counted for the next pick. |
| `swap` | `a`, `b` | the once-a-game rehang, at once |
| `sign` | `name` | the person's name on the seat |
| `claim` | | the person takes back a seat the computer has been picking for them (their page asks for it when they come back) |
| `wake` | `seat` | from the host's seat (`host`, 0 by default): gives a seat the computer took over back to its person |

The page sends `ready` once its `hang` has come back through the log. At the **step**, every seat's pick is made in seat order and the engine passes the hands (left, then right by round) or deals the next round:

- a person's own choice, if they made one;
- a **computer seat**'s strategy from the [simulator](measuring.html) (`random`, `greedy`, `goals`, `planner`);
- for a person who had not chosen when the clock ran out, the **best-scoring move now** (`greedy`: the work and place with the largest preview).

**Missed picks.** A person the clock overtakes `MISSES_TO_AUTO` (2) picks in a row is handed to the computer at that step: from the next pick the planner (`AUTO_STRATEGY`) picks for them, and the step's report says so (`handed`, and `how: 'auto'` for their picks). The seat stays theirs (`t.isAuto(seat)`; `t.waiting` leaves them out), and their own page ends each day for them, so the room does not wait. A `hang` of theirs, a `claim`, or the host's `wake` gives it back, with no misses counted. The rule reads only the log, so every browser hands over the same person at the same step; the counts are part of the fingerprint.

**Big tables.** A table seats two to the game's `[players] max`: twenty for Wunderkammer, whose 2,000 works deal four rounds of hands of seven to twenty seats (560 works) without a repeat. The deck is shuffled and dealt as before, so a table of two to four deals exactly as it always did. The strategies value each move by the parts of the score it changes (the edges at its place, the lines through it, its room, its fashion and the goal cards), which is exactly the whole score's difference (`movesByScore` is the plain way, and the tests hold one against the other), and the goal cards' filters remember the works they matched: a step of twenty seats with fourteen planners takes about 15 ms in Node, 20 ms in a desktop browser and 70 ms on a phone-speed CPU (four times slower), and rebuilding the whole game from its log after twenty picks about 0.2 s (0.8 s on the slow CPU).

Picks the table makes itself draw from a generator seeded by the game's seed, the seat, the turn and the strategy (`pickRng`), never from the game's own generator, so every browser makes the same pick and the deck, goals and taste are the same whoever played.

### The campaign: one turn is one day

Several curators' museums share the century with the computer's rivals (`createCampaignTable`, with `rivals` from 0 to the game's; in a long campaign, `start` too, and `host`, the seat that may retire the museums). Each museum's commands apply to the state as they come, and every museum's turn happens at once:

| Op | Fields | The campaign's command |
|---|---|---|
| `hang` | `work`, `at` | hang a stored work on an empty place |
| `rehang` | `work`, `at` | move a hung work (exchanging it with what is there) |
| `store` | `work` | take a work down |
| `build` | | build the next wing |
| `bid` | `lot`, `amount` | a sealed bid (0 withdraws it) |
| `expedition` | `region`, `mode` | send an expedition, `permit` or `spoils` |
| `commission` | | commission a work |
| `lend`, `sell`, `give` | `work` | lend, sell, or give back (return) a work |
| `answer` | `event`, `option` | answer a question (`event` is the question's id) |
| `fund` | `project` | ([the long campaign](long.html)) fund a project of the age: `climate`, `digitise`, `open`, `shop`, `timed`, `tour` |
| `retire` | | (the long campaign) the host retires the museums: the campaign ends for everyone, its record final; from another seat it is refused |

With the **dealers' fair** (`createCampaignTable(engine, { ..., fair: true })`), each turn begins with the fair, one pick a day, as the quick game's draft:

| Op | Fields | What it does |
|---|---|---|
| `hang` | `work`, `at`, `turn` | chooses the seat's pick at the fair: `turn` is the fair's pick number (`fairPickNo(st)`, the turn × the picks + the pick, so a pick that reaches the room after its step is refused), `at` a place or `-1` (`STORE_AT`) for the storeroom, and an empty `work` takes nothing. Nothing is bought until the step, and a later `hang` the same day replaces it. A `hang` without `turn` is the campaign's own (a stored work onto a place), which the fair allows meanwhile. |

The fair reuses the quick game's `hang`, field for field, so the room server needs nothing new. The page sends `ready` once its pick has come back through the log. At the step every museum's pick is made, in seat order: the person's own; a computer seat's by its strategy's `CAMPAIGN_FAIR`; for a person the clock ran out on, the careful curator's (`MISSING_FAIR_PICK`), deterministic, as the quick game's clock; the rivals' by their likes. A pick that can no longer be made as chosen (its place hung meanwhile) goes to the storeroom; one the museum can no longer pay for is a pass. The hands pass; after the last pick the next day is the rest of the turn. `roomCommand(st, seat, cmd)` turns a page's campaign command into the room's (the inverse of `campaignCommand`).

At the **step** of the rest of the turn, a museum whose person left is played by a campaign strategy (`careful` by default), then every museum ends its turn in seat order and it resolves once for all: the questions left unanswered take their default answers, the auction's sealed bids are opened together (people bid against each other and against the rivals' agents, the winner paying the second bid and a step), commissions and loans come in, and expeditions move. With more than one curator, the expeditions of all museums travel in one order, the one nearest its region first, then by seat, then the older, so two expeditions to the same region share its works first come, first served. A campaign with one curator plays exactly as before.

## On one device

Wunderkammer plays the campaign together on one device with the same table, every seat a person's: each curator acts behind a curtain and ends the turn (at the fair, picks), and when all have, the page calls the table's `step` itself. So the rules are the same as online, sealed bids are opened together at the step, and the save is the table's own (`t.save()`: the setup and the log, with what the page keeps beside it, who has ended the turn), played again by `tableFrom`.

## Fingerprints

`t.fingerprint()` is FNV-1a over the JSON of the state, with the table's own part (the picks chosen and not yet hung, who plays which seat, the names; with the fair, the fair's picks chosen and not yet made). The engine uses only `+ − × ÷` and square roots on numbers, which every JavaScript engine computes alike, so browsers agree bit for bit; a disagreement means a browser missed or misread a command, and the room's replay mends it.

## Hidden hands

A hand is private in the page, as in a real draft: the others' cabinets are shown, their hands and their choices before the step are not, and nor are the other curators' bids (`lotView`'s odds read the rivals' mood, never another curator's bid). But every browser runs the whole game, so a determined player could read the others' hands, and the log carries each command to everyone. Truly hidden hands would need the server to deal, or a commitment scheme (a hash of the pick sent first, the pick revealed at the step); the protocol leaves room for both.

## Tested

OpenCurator's tests (`tests/table.test.mjs`, `tests/twenty.test.mjs`, and the campaign's in `tests/campaign.test.mjs`) play the deal and the passing at 8, 12 and 20 seats, the hand-over after two missed picks (and back by a pick, a claim and a wake) replayed from the log, the moves valued part by part against the whole score, the simultaneous draft and the hands passing, refusals, the clock's picks, computer seats with every strategy, seats changing hands, the swap, and mixed logs followed by another table to the same fingerprint after every step; the campaign's tables play turns at once, a sealed auction between two people, every op, shared expedition regions, a museum the computer takes over, and replays; with the fair, picks waiting for the step, passes, the storeroom, the clock's picks, late picks refused, a place hung meanwhile, and mixed logs replayed to the same fingerprint. Wunderkammer's tests do the same with its two thousand works, and its online play is tried in three browsers against a local room server: a whole game, a reload, a pick ended by the clock, the swap, a curator who leaves, and the fingerprints compared after every pick; a table of twenty, six browsers (desktops and phones) and fourteen computer curators, with a curator handed over and back three ways; and a campaign with the fair, two desktops and a phone, several seasons, a reload in the middle of a fair, the fingerprints compared after every day.
