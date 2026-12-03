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
// game's seed, the seat and the pick, so every browser makes the same one. A table seats two to
// twenty (as many as the game's [players] max allows; the deck must hold a hand for each, every round).
//
// A person the clock overtakes twice in a row (MISSES_TO_AUTO) is handed to the computer: from the
// next pick the planner (AUTO_STRATEGY) picks for them, until they pick again (a `hang` from them),
// come back (`claim`, which their page asks for when it rejoins), or the host undoes it (`wake
// {seat}`, from the host's seat). The rule reads nothing but the log, so every browser hands over
// the same person at the same step. The seat stays theirs (`isAuto`); their page ends each day for
// them meanwhile, so the room does not wait for them.
//
// The campaign (createCampaignTable): one turn is one day. A museum's commands (hang, bid, send an
// expedition...) apply as they come; at the step, each museum no person plays (a seat the computer
// took over) plays its turn by a campaign strategy, every museum ends its turn, and the turn
// resolves for all at once: sealed bids are opened together, expeditions arrive, history moves.
// With the dealers' fair, each turn begins with the fair, one pick a day, as the quick game's draft:
// each person sends the work they take from their hand and where it goes (`hang {work, at, turn}`,
// with `at` a place or STORE_AT for the storeroom, `turn` the fair's pick number, and an empty
// `work` to pass); nothing is bought until the step, a person may change their mind until then, and
// at the step every museum's pick is made in seat order (the computer's for a seat it plays, the
// careful curator's for a person the clock ran out on); the hands pass. After the last pick, the
// next day is the rest of the turn.
//
// The room's commands (each a few short fields, with the seat as `faction`, which the room adds):
//   quick game   hang {work, at, turn}   swap {a, b}   wake {seat}   the host gives an idle person's seat back
//   campaign     hang {work, at}  rehang {work, at}  (with the fair) hang {work, at, turn}  store {work}  build  bid {lot, amount}
//                expedition {region, mode}  commission  lend {work}  sell {work}  give {work}
//                answer {event, option}
//   both         sign {name}   a person signs their seat with their name
//                claim         a person takes a seat over from the computer (the room adds it), or takes
//                              back a seat the computer has been playing for them (their page asks)
//                release       the host hands a person's seat to the computer (the room adds it)
//                step          the day ends (only the room sends it)
// A command the rules refuse is refused by every browser alike: { ok: false, error }.
import { STRATEGIES } from './simulate.js';
import { CAMPAIGN_STRATEGIES, CAMPAIGN_FAIR } from './simulate-campaign.js';
import { fairPickNo } from './campaign.js';
import { seedFrom } from './rng.js';
import { fingerprint as fp } from './engine.js';

/** The ops each kind of table takes from a room (besides claim, release and step). */
export const QUICK_OPS = ['sign', 'hang', 'swap', 'wake'];
export const CAMPAIGN_OPS = ['sign', 'hang', 'rehang', 'store', 'build', 'bid', 'expedition', 'commission', 'lend', 'sell', 'give', 'answer'];
/** The long campaign's, besides the campaign's: a project funded, and the host retiring the museums. */
export const LONG_OPS = [...CAMPAIGN_OPS, 'fund', 'retire'];

/** What the table does for a person who has not picked when the day ends. */
export const MISSING_PICK = 'greedy';
/** Picks the clock makes for a person, in a row, before the computer takes their seat over. */
export const MISSES_TO_AUTO = 2;
/** The strategy that picks for a person the computer has taken over from. */
export const AUTO_STRATEGY = 'planner';
/** At the dealers' fair, the campaign strategy that picks for a person the clock ran out on. */
export const MISSING_FAIR_PICK = 'careful';
/** A fair's pick `at` this place goes to the storeroom. */
export const STORE_AT = -1;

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
    if (c.op === 'claim') { t.humans.add(seat); t.back?.(seat); return { ok: true }; }
    if (c.op === 'release') { t.humans.delete(seat); t.back?.(seat); return { ok: true }; }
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
 * two to the game's most, twenty for Wunderkammer), humans (the seats people play; the rest are the
 * computer's), computer (the strategy of the computer's seats: random, greedy, goals or planner),
 * strategies (one per seat, instead), names (the people's names, by seat), goals (the goal cards,
 * instead of dealing them), host (the host's seat, who may `wake` a seat: 0).
 */
export function createTable(engine, { seed, players, humans = players.map((_, i) => i), computer = 'planner', strategies = null, names = null, goals = null, host = 0 }) {
  if (!players || players.length < 2) throw new Error('a table needs two seats at least');
  const st = engine.newGame({ seed, players, goals });
  const n = players.length;
  const t = {
    kind: 'quick', engine, st, size: n,
    ...seats(n, humans, computer, strategies, names),
    /** Each seat's pick for this turn, until the step: { work, cell } or null. */
    chosen: new Array(n).fill(null),
    /** The people the computer picks for, after the clock overtook them MISSES_TO_AUTO times in a row. */
    auto: new Set(),
    /** Each seat's picks in a row the clock has made for its person. */
    missed: new Array(n).fill(0),
    host,
    /**
     * What the last step did: { turn, round, pick, picks: [{ seat, work, cell, how }], handed: [seats] }
     * (how: chosen, computer, clock, auto; handed: the people the computer takes over from now).
     */
    last: null,
    get over() { return st.over; },
    isComputer: (seat) => !t.humans.has(seat),
    /** Whether the computer is picking for this seat's person (they missed their picks). */
    isAuto: (seat) => t.auto.has(seat),
    /** A person is back (they picked, claimed, were woken, or left for good): no misses, no computer. */
    back(seat) { t.auto.delete(seat); t.missed[seat] = 0; },
    /** A seat's name to show: its person's, or the seat's own. */
    nameOf: (seat) => t.names[seat] || st.players[seat].name,
    /** Whether a seat has chosen its pick this turn (a computer seat picks at the step). */
    hasChosen: (seat) => !!t.chosen[seat],
    /** The people who have not chosen yet. */
    get waiting() { return st.over ? [] : [...t.humans].filter((s) => !t.chosen[s] && !t.auto.has(s)).sort((a, b) => a - b); },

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
        t.back(seat);
      } else if (x.op === 'swap') {
        engine.swap(st, seat, x.a, x.b);
      } else if (x.op === 'wake') {
        if (seat !== t.host) throw new Error('only the host gives a seat back');
        const s = x.seat;
        if (!Number.isInteger(s) || s < 0 || s >= n) throw new Error(`no seat ${s}`);
        if (!t.auto.has(s)) throw new Error(`the computer is not picking for ${t.nameOf(s)}`);
        t.back(s);
      } else throw new Error(`unknown command ${x.op}`);
    }),

    /**
     * Ends the pick: every seat's pick is made, in seat order (the person's choice; the computer's
     * strategy; or, for a person who has not chosen, the best-scoring move now), and the hands pass.
     */
    step() {
      t.log.push({ op: 'step' });
      if (st.over) return null;
      const report = { turn: st.turn, round: st.round, pick: st.pick, picks: [], handed: [] };
      for (let seat = 0; seat < n; seat++) {
        const c = t.chosen[seat];
        let how = 'chosen';
        let m = c && st.hands[seat].includes(c.work) && st.museums[seat].cells[c.cell] === null ? c : null;
        if (!m) {
          how = !t.humans.has(seat) ? 'computer' : t.auto.has(seat) ? 'auto' : 'clock';
          m = autoPick(engine, st, seat, how === 'clock' ? MISSING_PICK : how === 'auto' ? AUTO_STRATEGY : t.strategies[seat]);
        }
        report.picks.push({ seat, work: m.work, cell: m.cell, how });
      }
      for (const p of report.picks) engine.take(st, p.seat, p.work, p.cell);
      // Two picks in a row by the clock: the computer takes the person's seat over.
      for (const p of report.picks) {
        if (p.how === 'chosen') t.missed[p.seat] = 0;
        else if (p.how === 'clock' && ++t.missed[p.seat] >= MISSES_TO_AUTO) { t.auto.add(p.seat); report.handed.push(p.seat); }
      }
      t.chosen = t.chosen.map(() => null);
      t.last = report;
      return report;
    },

    /** The state's fingerprint, with the table's own (the picks chosen, who plays, the names). */
    fingerprint: () => fp({ st, chosen: t.chosen, humans: [...t.humans].sort((a, b) => a - b), names: t.names, auto: [...t.auto].sort((a, b) => a - b), missed: t.missed }),
    standings: () => engine.standings(st),
    /** Each seat's commands from the room, in order: its stream. */
    streamOf: (seat) => t.log.filter((c) => c.faction === seat),
    /** What `tableFrom` needs to play the same table again. */
    save: () => ({ kind: 'quick', setup: { seed, players, humans: [...humans], computer, strategies, names, goals, host }, log: t.log.slice() }),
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
    case 'fund': return { seat, type: 'project', id: String(c.project ?? '') };
    case 'retire': return { seat, type: 'retire' };
    default: throw new Error(`unknown command ${c.op}`);
  }
}

/** The campaign command a page makes as the room's (the inverse of campaignCommand), or null. */
export function roomCommand(st, seat, cmd) {
  const m = st.museums[seat];
  switch (cmd.type) {
    case 'hang': return { op: 'hang', work: cmd.work, at: cmd.cell };
    case 'move': return { op: 'rehang', work: m.cells[cmd.from], at: cmd.to };
    case 'takeDown': return { op: 'store', work: m.cells[cmd.cell] };
    case 'build': return { op: 'build' };
    case 'bid': return { op: 'bid', lot: cmd.lot, amount: Math.round(Number(cmd.amount) || 0) };
    case 'expedition': return { op: 'expedition', region: cmd.region, mode: cmd.mode || 'permit' };
    case 'commission': return { op: 'commission' };
    case 'loan': return { op: 'lend', work: cmd.work };
    case 'sell': return { op: 'sell', work: cmd.work };
    case 'return': return { op: 'give', work: cmd.work };
    case 'decide': return { op: 'answer', event: cmd.id, option: cmd.choice };
    case 'fair': return { op: 'hang', work: cmd.work || '', at: cmd.cell ?? STORE_AT, turn: fairPickNo(st) };
    case 'project': return { op: 'fund', project: cmd.id };
    case 'retire': return { op: 'retire' };
    default: return null;
  }
}

/** A person's pick at the fair, checked as the step will make it: { work, cell } (work null: a pass). */
function fairChoice(c, st, seat, x) {
  if (!st.fair || !st.fair.open || x.turn !== fairPickNo(st)) throw new Error('that pick was for another pick at the fair');
  const work = String(x.work ?? '');
  if (!work) return { work: null, cell: null };
  const v = c.fairView(st, seat);
  const h = v.hand.find((y) => y.work === work);
  if (!h) throw new Error(`${work} is not in ${st.museums[seat].name}'s hand at the fair`);
  if (!h.ok) throw new Error(`it costs £${h.price}; the museum has £${st.museums[seat].money}`);
  const cells = st.museums[seat].cells;
  if (x.at === STORE_AT) return { work, cell: null };
  if (!Number.isInteger(x.at) || x.at < 0 || x.at >= cells.length) throw new Error(`no place ${x.at}`);
  if (cells[x.at] !== null) throw new Error(`place ${x.at} is taken`);
  return { work, cell: x.at };
}

/**
 * A table for the campaign: two to four curators' museums in the same century, with the computer's
 * rival museums. Options: seed, players (the museums' names), humans (the seats people play),
 * timeline ('history' or 'random'), rivals (how many computer rival museums, 0 to the game's),
 * fair (the dealers' fair each turn), computer (the campaign strategy for a museum the computer
 * plays for a person who left: careful, collector, spoiler, seller, idle), strategies (one per
 * seat, instead), names.
 */
export function createCampaignTable(engine, { seed, players, humans = players.map((_, i) => i), timeline = 'history', rivals = undefined, fair = false, computer = 'careful', strategies = null, names = null, start = undefined, host = 0 }) {
  const c = engine.campaign;
  if (!c) throw new Error('this game has no campaign');
  if (!players || !players.length) throw new Error('a campaign needs a museum');
  const st = c.newCampaign({ seed, players, timeline, rivals, ...(fair ? { fair: true } : {}), ...(start !== undefined ? { start } : {}) });
  const n = players.length;
  const t = {
    kind: 'campaign', engine, campaign: c, st, size: n, fair: !!fair, host,
    ...seats(n, humans, computer, strategies, names),
    /** Each seat's pick at the fair this day, until the step: { work, cell } (work null: a pass), or null. */
    fairChosen: new Array(n).fill(null),
    /** What the last step did: { turn, year, cards } (the timeline's new cards); at the fair { turn, year, fair, pick, picks: [{ seat, work, price, cell, how }] }. */
    last: null,
    get over() { return st.over; },
    /** Whether the fair is on now: the day is a pick at the fair. */
    get atFair() { return !!(st.fair && st.fair.open); },
    isComputer: (seat) => !t.humans.has(seat),
    nameOf: (seat) => t.names[seat] || st.museums[seat].name,
    /** Whether a seat has chosen its pick at the fair this day. */
    hasChosen: (seat) => !!t.fairChosen[seat],
    command: (x) => run(t, x, (seat, y) => {
      if (y.op === 'hang' && y.turn !== undefined) t.fairChosen[seat] = fairChoice(c, st, seat, y);
      else if (y.op === 'retire' && seat !== t.host) throw new Error('only the host retires the museums');
      else c.apply(st, campaignCommand(st, seat, y));
    }),
    /**
     * Ends the day for everyone. At the fair: every museum's pick is made, in seat order, and the
     * hands pass. Else the turn: museums the computer plays for a person take their turn, then
     * every museum ends it, in seat order, and it resolves once for all.
     */
    step() {
      t.log.push({ op: 'step' });
      if (st.over) return null;
      if (st.fair && st.fair.open) return t.fairStep();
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
    /** A pick at the fair for everyone: the people's choices, the computer's, the clock's. */
    fairStep() {
      const f = st.fair;
      const report = { turn: st.turn, year: st.year, fair: true, pick: f.pick, picks: [] };
      const from = f.taken.length;
      const how = new Map();
      for (const seat of f.seats) {
        if (seat >= n || st.museums[seat].rival) continue;
        let ch = t.humans.has(seat) ? t.fairChosen[seat] : null;
        let h = 'chosen';
        if (!ch) {
          h = t.humans.has(seat) ? 'clock' : 'computer';
          const s = h === 'clock' ? MISSING_FAIR_PICK : t.strategies[seat];
          ch = (CAMPAIGN_FAIR[s] || CAMPAIGN_FAIR.careful)(c, st, seat, pickRng(st.seed, seat, fairPickNo(st), s));
        }
        how.set(seat, h);
        // A place hung since the choice: the work goes to the storeroom; a work it cannot pay for now: a pass.
        try { c.apply(st, { seat, type: 'fair', work: ch.work, cell: ch.cell }); } catch {
          try { c.apply(st, { seat, type: 'fair', work: ch.work, cell: null }); } catch { c.apply(st, { seat, type: 'fair', work: null, cell: null }); }
        }
      }
      report.picks = f.taken.slice(from).map((x) => ({ ...x, how: how.get(x.seat) || 'rival' }));
      report.cards = [];
      t.fairChosen = t.fairChosen.map(() => null);
      t.last = report;
      return report;
    },
    /** The state's fingerprint, with the table's own (who plays, the names; at the fair, the picks chosen). */
    fingerprint: () => fp({ st, humans: [...t.humans].sort((a, b) => a - b), names: t.names, ...(fair ? { fair: t.fairChosen } : {}) }),
    streamOf: (seat) => t.log.filter((x) => x.faction === seat),
    save: () => ({ kind: 'campaign', setup: { seed, players, humans: [...humans], timeline, rivals, computer, strategies, names, ...(fair ? { fair: true } : {}), ...(start !== undefined ? { start } : {}), ...(host ? { host } : {}) }, log: t.log.slice() }),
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
