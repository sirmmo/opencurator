// A table: a game played by several seats at once, from a room's log. Online, every browser runs
// the same table on the same log (Lilienstern's room server keeps the log, sends each command to
// everyone and ends a "day", `step`, when every seated person has ended it or the pace's clock
// says so); so they all reach the same state, and `fingerprint()` lets them check it. The same
// table plays from a saved log, on one device, or in the tests.
//
// The quick game (createTable): one pick is one day. Each person sends the work they draft and
// the place for it (`hang`); nothing is hung until the step, so nobody's pick depends on another's,
// and a person may change their mind until then. At the step every seat's pick is made, in seat
// order: the person's own, or, for a computer seat, its strategy's; for a person who has not chosen
// when the clock runs out, the best-scoring move now (the simulator's `greedy`). Then the hands
// pass, as the engine says. Every pick the table makes itself draws from a generator seeded by the
// game's seed, the seat and the pick, so every browser makes the same one.
//
// The campaign (createCampaignTable): one turn is one day. A museum's commands (hang, bid, send an
// expedition...) apply as they come; at the step, each museum no person plays (a seat the computer
// took over) plays its turn by a campaign strategy, every museum ends its turn, and the turn
// resolves for all at once: sealed bids are opened together, expeditions arrive, history moves.
//
// The room's commands (each a few short fields, with the seat as `faction`, which the room adds):
//   quick game   hang {work, at, turn}   swap {a, b}
//   campaign     hang {work, at}  rehang {work, at}  store {work}  build  bid {lot, amount}
//                expedition {region, mode}  commission  lend {work}  sell {work}  give {work}
//                answer {event, option}
//   both         sign {name}   a person signs their seat with their name
//                claim         a person takes a seat over from the computer (the room adds it)
//                release       the host hands a person's seat to the computer (the room adds it)
//                step          the day ends (only the room sends it)
// A command the rules refuse is refused by every browser alike: { ok: false, error }.
import { STRATEGIES } from './simulate.js';
import { CAMPAIGN_STRATEGIES } from './simulate-campaign.js';
import { seedFrom } from './rng.js';
import { fingerprint as fp } from './engine.js';

/** The ops each kind of table takes from a room (besides claim, release and step). */
export const QUICK_OPS = ['sign', 'hang', 'swap'];
export const CAMPAIGN_OPS = ['sign', 'hang', 'rehang', 'store', 'build', 'bid', 'expedition', 'commission', 'lend', 'sell', 'give', 'answer'];

/** What the table does for a person who has not picked when the day ends. */
export const MISSING_PICK = 'greedy';

/** A curator's name as a seat signs it: printable, trimmed, at most 24 characters. */
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

/** A generator for a pick the table makes itself: the same in every browser. */
export const pickRng = (seed, seat, turn, strategy) => ({ rng: seedFrom(`${seed}/table/${seat}/${turn}/${strategy}`) });

/** The move a strategy makes for `seat` now (deterministic: seeded by the game, the seat and the pick). */
export function autoPick(engine, st, seat, strategy = MISSING_PICK) {
  const s = STRATEGIES[strategy] || STRATEGIES[MISSING_PICK];
  return s(engine, st, seat, pickRng(st.seed, seat, st.turn, strategy));
}

/** The common part of both tables: seats, people, names, the log followed, the fingerprint. */
function seats(n, humans, computer, strategies, names) {
  return {
    humans: new Set(humans),
    names: Array.from({ length: n }, (_, i) => cleanName((names || [])[i]) || null),
    strategies: Array.from({ length: n }, (_, i) => (strategies && strategies[i]) || computer),
    log: [],
  };
}

function seatOf(t, c) {
  const seat = c.faction;
  if (!Number.isInteger(seat) || seat < 0 || seat >= t.size) throw new Error(`no seat ${seat}`);
  return seat;
}

/**
 * Runs a room command on a table: claim, release, sign, or the table's own ops (`own(seat, c)`).
 * Returns { ok, error }, and keeps the command in the table's log.
 */
function run(t, c, own) {
  if (!c || typeof c.op !== 'string') return { ok: false, error: 'no command' };
  if (c.op === 'step') return { ok: false, error: 'only the room ends the day' };
  t.log.push(c);
  try {
    const seat = seatOf(t, c);
    if (c.op === 'claim') { t.humans.add(seat); return { ok: true }; }
    if (c.op === 'release') { t.humans.delete(seat); return { ok: true }; }
    if (c.op === 'sign') {
      const name = cleanName(c.name);
      if (!name) throw new Error('a name, please');
      t.names[seat] = name;
      return { ok: true };
    }
    if (t.over) throw new Error('the game is over');
    if (!t.humans.has(seat)) throw new Error('the computer plays that seat');
    own(seat, c);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ------------------------------------------------------------------------------------- the quick game

/**
 * A table for the quick game. Options: seed, players (the seats' names, as the engine keeps them:
 * two to four), humans (the seats people play; the rest are the computer's), computer (the
 * strategy of the computer's seats: random, greedy, goals or planner), strategies (one per seat,
 * instead), names (the people's names, by seat), goals (the goal cards, instead of dealing them).
 */
export function createTable(engine, { seed, players, humans = players.map((_, i) => i), computer = 'planner', strategies = null, names = null, goals = null }) {
  if (!players || players.length < 2) throw new Error('a table needs two seats at least');
  const st = engine.newGame({ seed, players, goals });
  const n = players.length;
  const t = {
    kind: 'quick', engine, st, size: n,
    ...seats(n, humans, computer, strategies, names),
    /** Each seat's pick for this turn, until the step: { work, cell } or null. */
    chosen: new Array(n).fill(null),
    /** What the last step did: { turn, round, pick, picks: [{ seat, work, cell, how }] } (how: chosen, computer, clock). */
    last: null,
    get over() { return st.over; },
    isComputer: (seat) => !t.humans.has(seat),
    /** A seat's name to show: its person's, or the seat's own. */
    nameOf: (seat) => t.names[seat] || st.players[seat].name,
    /** Whether a seat has chosen its pick this turn (a computer seat picks at the step). */
    hasChosen: (seat) => !!t.chosen[seat],
    /** The people who have not chosen yet. */
    get waiting() { return st.over ? [] : [...t.humans].filter((s) => !t.chosen[s]).sort((a, b) => a - b); },

    /** One of the room's commands. Returns { ok, error }. */
    command: (c) => run(t, c, (seat, x) => {
      if (x.op === 'hang') {
        if (x.turn !== undefined && x.turn !== st.turn) throw new Error('that pick was for another turn');
        const work = String(x.work ?? '');
        const cell = x.at;
        if (!st.hands[seat].includes(work)) throw new Error(`${work} is not in ${t.nameOf(seat)}'s hand`);
        const cells = st.museums[seat].cells;
        if (!Number.isInteger(cell) || cell < 0 || cell >= cells.length) throw new Error(`no place ${cell}`);
        if (cells[cell] !== null) throw new Error(`place ${cell} is taken`);
        t.chosen[seat] = { work, cell };
      } else if (x.op === 'swap') {
        engine.swap(st, seat, x.a, x.b);
      } else throw new Error(`unknown command ${x.op}`);
    }),

    /**
     * Ends the pick: every seat's pick is made, in seat order (the person's choice; the computer's
     * strategy; or, for a person who has not chosen, the best-scoring move now), and the hands pass.
     */
    step() {
      t.log.push({ op: 'step' });
      if (st.over) return null;
      const report = { turn: st.turn, round: st.round, pick: st.pick, picks: [] };
      for (let seat = 0; seat < n; seat++) {
        const c = t.chosen[seat];
        let how = 'chosen';
        let m = c && st.hands[seat].includes(c.work) && st.museums[seat].cells[c.cell] === null ? c : null;
        if (!m) {
          how = t.humans.has(seat) ? 'clock' : 'computer';
          m = autoPick(engine, st, seat, how === 'clock' ? MISSING_PICK : t.strategies[seat]);
        }
        report.picks.push({ seat, work: m.work, cell: m.cell, how });
      }
      for (const p of report.picks) engine.take(st, p.seat, p.work, p.cell);
      t.chosen = t.chosen.map(() => null);
      t.last = report;
      return report;
    },

    /** The state's fingerprint, with the table's own (the picks chosen, who plays, the names). */
    fingerprint: () => fp({ st, chosen: t.chosen, humans: [...t.humans].sort((a, b) => a - b), names: t.names }),
    standings: () => engine.standings(st),
    /** Each seat's commands from the room, in order: its stream. */
    streamOf: (seat) => t.log.filter((c) => c.faction === seat),
    /** What `tableFrom` needs to play the same table again. */
    save: () => ({ kind: 'quick', setup: { seed, players, humans: [...humans], computer, strategies, names, goals }, log: t.log.slice() }),
  };
  return t;
}

// ------------------------------------------------------------------------------------- the campaign

/** Where a work hangs in a museum (its place), or a refusal. */
function cellOf(m, work) {
  const k = m.cells.indexOf(work);
  if (k < 0) throw new Error(`${work} is not hung in ${m.name}`);
  return k;
}

/** A room's campaign command as the campaign's own: { seat, type, ... }. */
export function campaignCommand(st, seat, c) {
  const m = st.museums[seat];
  const work = String(c.work ?? '');
  switch (c.op) {
    case 'hang': return { seat, type: 'hang', work, cell: c.at };
    case 'rehang': return { seat, type: 'move', from: cellOf(m, work), to: c.at };
    case 'store': return { seat, type: 'takeDown', cell: cellOf(m, work) };
    case 'build': return { seat, type: 'build' };
    case 'bid': return { seat, type: 'bid', lot: c.lot, amount: c.amount };
    case 'expedition': return { seat, type: 'expedition', region: String(c.region ?? ''), mode: c.mode === 'spoils' ? 'spoils' : 'permit' };
    case 'commission': return { seat, type: 'commission' };
    case 'lend': return { seat, type: 'loan', work };
    case 'sell': return { seat, type: 'sell', work };
    case 'give': return { seat, type: 'return', work };
    case 'answer': return { seat, type: 'decide', id: c.event, choice: String(c.option ?? '') };
    default: throw new Error(`unknown command ${c.op}`);
  }
}

/**
 * A table for the campaign: two to four curators' museums in the same century, with the computer's
 * rival museums. Options: seed, players (the museums' names), humans (the seats people play),
 * timeline ('history' or 'random'), rivals (how many computer rival museums, 0 to the game's),
 * computer (the campaign strategy for a museum the computer plays for a person who left:
 * careful, collector, spoiler, seller, idle), strategies (one per seat, instead), names.
 */
export function createCampaignTable(engine, { seed, players, humans = players.map((_, i) => i), timeline = 'history', rivals = undefined, computer = 'careful', strategies = null, names = null }) {
  const c = engine.campaign;
  if (!c) throw new Error('this game has no campaign');
  if (!players || !players.length) throw new Error('a campaign needs a museum');
  const st = c.newCampaign({ seed, players, timeline, rivals });
  const n = players.length;
  const t = {
    kind: 'campaign', engine, campaign: c, st, size: n,
    ...seats(n, humans, computer, strategies, names),
    /** What the last step did: { turn, year, cards } (the timeline's new cards). */
    last: null,
    get over() { return st.over; },
    isComputer: (seat) => !t.humans.has(seat),
    nameOf: (seat) => t.names[seat] || st.museums[seat].name,
    command: (x) => run(t, x, (seat, y) => { c.apply(st, campaignCommand(st, seat, y)); }),
    /**
     * Ends the turn for everyone: museums the computer plays for a person take their turn, then
     * every museum ends it, in seat order, and it resolves once for all.
     */
    step() {
      t.log.push({ op: 'step' });
      if (st.over) return null;
      const report = { turn: st.turn, year: st.year, from: st.cards.length, cards: [] };
      for (let seat = 0; seat < n; seat++) {
        if (t.humans.has(seat) || st.ended[seat]) continue;
        const s = CAMPAIGN_STRATEGIES[t.strategies[seat]] || CAMPAIGN_STRATEGIES.careful;
        try { s(c, st, seat, pickRng(st.seed, seat, st.turn, t.strategies[seat])); } catch { /* the strategy stops where the rules refuse it, alike everywhere */ }
      }
      // The museums to end, counted first: the last one's end resolves the turn and opens the next.
      for (const seat of st.ended.flatMap((e, s) => (e ? [] : [s]))) c.apply(st, { seat, type: 'end' });
      report.cards = st.cards.slice(report.from);
      t.last = report;
      return report;
    },
    fingerprint: () => fp({ st, humans: [...t.humans].sort((a, b) => a - b), names: t.names }),
    streamOf: (seat) => t.log.filter((x) => x.faction === seat),
    save: () => ({ kind: 'campaign', setup: { seed, players, humans: [...humans], timeline, rivals, computer, strategies, names }, log: t.log.slice() }),
  };
  return t;
}

// ------------------------------------------------------------------------------------- following a room

/** A table from a save (its setup and the log it followed): the same table, the same state. */
export function tableFrom(engine, saved) {
  const t = saved.kind === 'campaign' ? createCampaignTable(engine, saved.setup) : createTable(engine, saved.setup);
  for (const c of saved.log) follow(t, c);
  return t;
}

/** Follows one command of a room's log on a table: `step`, or a seat's command. Returns what the table did. */
export function follow(t, c) {
  return c && c.op === 'step' ? t.step() : t.command(c);
}
