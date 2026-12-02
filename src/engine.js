// The game: a draft of works into museums, round by round. The state is plain JSON and every
// random draw comes from the generator kept in it, so a game is its seed, its setup and its
// command stream: `replay` rebuilds it exactly, which is what saves are, and what online play
// will send (each seat's commands, in order).
//
// A round deals a hand to every seat. Each pick, every seat takes one work from its hand and hangs
// it on an empty place of its museum; when all have, the hands pass (left or right, alternating as
// the game says) and the next pick begins. After the round's picks the rest is discarded. Alone,
// a seat gets a fresh hand for every pick and the rest is discarded. Between rounds the taste of
// the world moves (GlassBox, on the world's regions): the works just hung raise their tags' taste
// at home, then the maps decay and diffuse and the game's .gbx rules run.
import { seedFrom, rand, randInt } from './rng.js';
import { newState, step } from './glassbox.js';
import { score, GOAL_KINDS } from './rules.js';
import { tasteMap } from './game.js';

export const STATE_VERSION = 1;

export class CommandError extends Error {}

/** Everything the engine needs at hand for a loaded game. */
export function context(game) {
  const works = new Map(game.works.map((w) => [w.id, w]));
  const tagMaps = [];
  for (const f of game.world.facets) {
    if (!f.scoring) continue;
    for (const v of f.values) tagMaps.push({ key: `${f.id}:${v.id}`, facet: f.id, value: v.id, map: game.gb.map(tasteMap(f.id, v.id)) });
  }
  return { game, world: game.world, gb: game.gb, works, deckIds: game.deck.map((w) => w.id), tagMaps };
}

function shuffle(st, xs) {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = randInt(st, i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/**
 * A new game. `opts.seed` (any string), `opts.players` (names; one name is a solo game against the
 * target). Optional: `opts.goals` (the goal cards' ids, instead of dealing them).
 */
export function newGame(C, opts = {}) {
  const W = C.world;
  const names = (opts.players && opts.players.length ? opts.players : ['Curator']).map(String);
  if (names.length < W.players.min || names.length > W.players.max) throw new CommandError(`${names.length} players: this game takes ${W.players.min} to ${W.players.max}`);
  const seed = String(opts.seed ?? 'opencurator');
  const st = {
    engine: 'opencurator', version: STATE_VERSION, game: W.id,
    seed, rng: seedFrom(seed), players: names.map((name) => ({ name })), solo: names.length === 1,
    round: 0, pick: 0, turn: 0, over: false,
    deck: [], discard: [], hands: names.map(() => []), taken: names.map(() => null),
    museums: names.map(() => ({ cells: new Array(W.grid.cells.length).fill(null), swaps: W.swap.perGame, hung: [] })),
    goals: [], taste: null, vogue: [], vogueHistory: [], log: [],
  };
  st.deck = shuffle(st, C.deckIds.slice());
  // The goals are always dealt, so that chosen goals leave the rest of the game's draws alone.
  st.goals = shuffle(st, W.goals.map((g) => g.id)).slice(0, W.goalsDeal);
  if (opts.goals) {
    for (const g of opts.goals) if (!W.goals.some((x) => x.id === g)) throw new CommandError(`no goal ${JSON.stringify(g)}`);
    st.goals = opts.goals.slice();
  }
  st.setup = { seed, players: names, goals: opts.goals ? opts.goals.slice() : null };
  initTaste(C, st);
  deal(C, st);
  return st;
}

/** The taste maps at the start: each place and culture valued at its origin, a seeded salon at home. */
function initTaste(C, st) {
  const W = C.world;
  if (!W.places.length) return;
  const s = newState(C.gb, W.places.length, 1);
  const T = W.taste;
  const origins = cultureHomes(C);
  for (const t of C.tagMaps) {
    if (t.map === null) continue;
    if (t.facet === 'place' && W.placeIndex.has(t.value)) s.maps[t.map][W.placeIndex.get(t.value)] += T.origin;
    if (origins.has(t.key)) s.maps[t.map][origins.get(t.key)] += T.origin;
    if (W.home >= 0) s.maps[t.map][W.home] += rand(st) * T.jitter;
  }
  st.taste = s;
  st.vogue = vogue(C, st);
}

/** Where each value of every facet but place is most at home: the region most of its works come from. */
function cultureHomes(C) {
  if (C.homes) return C.homes;
  const W = C.world;
  const homes = new Map();
  if (W.facetById.has('place') && W.facetById.has('culture')) {
    const n = new Map();
    for (const w of C.game.works) {
      const k = `culture:${w.tags.culture}`;
      if (!n.has(k)) n.set(k, new Map());
      n.get(k).set(w.tags.place, (n.get(k).get(w.tags.place) || 0) + 1);
    }
    for (const [k, m] of [...n].sort()) {
      const [place] = [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      if (W.placeIndex.has(place)) homes.set(k, W.placeIndex.get(place));
    }
  }
  C.homes = homes;
  return homes;
}

/** The tags most in fashion at home, best first ("facet:value"); ties go to the facets' order. */
export function vogue(C, st) {
  const W = C.world;
  if (!st.taste || W.home < 0 || !W.fashion.top) return [];
  const xs = C.tagMaps.filter((t) => t.map !== null).map((t, i) => ({ key: t.key, v: st.taste.maps[t.map][W.home], i }));
  xs.sort((a, b) => b.v - a.v || a.i - b.i);
  return xs.slice(0, W.fashion.top).map((x) => x.key);
}

const draw = (st, n) => st.deck.splice(0, n);

/** Deals the hands for the current pick: a fresh hand each round, or each pick when alone. */
function deal(C, st) {
  const D = C.world.draft;
  if (st.solo) st.hands[0] = draw(st, D.soloHand);
  else st.hands = st.hands.map(() => draw(st, D.hand));
  if (st.hands.some((h) => h.length === 0)) throw new CommandError('the deck ran out');
}

/** The direction hands pass this round: 1 to the next seat (left), -1 to the previous (right), 0 none. */
export function passDirection(C, st, round = st.round) {
  const p = C.world.draft.pass;
  const d = p.length ? p[round % p.length] : 'none';
  return d === 'left' ? 1 : d === 'right' ? -1 : 0;
}

const seatOk = (st, seat) => {
  if (!Number.isInteger(seat) || seat < 0 || seat >= st.players.length) throw new CommandError(`no seat ${seat}`);
};

/** Applies one command: { seat, type: 'take', work, cell } or { seat, type: 'swap', a, b }. */
export function apply(C, st, cmd) {
  if (st.over) throw new CommandError('the game is over');
  const { seat } = cmd;
  seatOk(st, seat);
  const m = st.museums[seat];
  if (cmd.type === 'take') {
    if (st.taken[seat]) throw new CommandError(`${st.players[seat].name} has already taken a work this turn`);
    const h = st.hands[seat];
    const k = h.indexOf(cmd.work);
    if (k < 0) throw new CommandError(`${cmd.work} is not in ${st.players[seat].name}'s hand`);
    if (!Number.isInteger(cmd.cell) || cmd.cell < 0 || cmd.cell >= m.cells.length) throw new CommandError(`no place ${cmd.cell}`);
    if (m.cells[cmd.cell] !== null) throw new CommandError(`place ${cmd.cell} is taken`);
    h.splice(k, 1);
    m.cells[cmd.cell] = cmd.work;
    m.hung.push({ work: cmd.work, cell: cmd.cell, turn: st.turn, round: st.round });
    st.taken[seat] = { work: cmd.work, cell: cmd.cell };
    st.log.push({ seat, type: 'take', work: cmd.work, cell: cmd.cell });
    if (st.taken.every(Boolean)) endPick(C, st);
  } else if (cmd.type === 'swap') {
    if (m.swaps < 1) throw new CommandError(`${st.players[seat].name} has no swap left`);
    const { a, b } = cmd;
    for (const c of [a, b]) if (!Number.isInteger(c) || c < 0 || c >= m.cells.length || m.cells[c] === null) throw new CommandError(`place ${c} holds no work`);
    if (a === b) throw new CommandError('a swap needs two places');
    [m.cells[a], m.cells[b]] = [m.cells[b], m.cells[a]];
    m.swaps--;
    st.log.push({ seat, type: 'swap', a, b });
  } else {
    throw new CommandError(`unknown command ${JSON.stringify(cmd.type)}`);
  }
  return st;
}

/** Every seat has taken: pass the hands (or discard them), maybe end the round. */
function endPick(C, st) {
  const D = C.world.draft;
  st.taken = st.taken.map(() => null);
  st.pick++;
  st.turn++;
  if (st.solo) {
    st.discard.push(...st.hands[0]);
    st.hands[0] = [];
    if (st.pick < D.picks) { deal(C, st); return; }
  } else if (st.pick < D.picks) {
    const dir = passDirection(C, st);
    const n = st.hands.length;
    if (dir) st.hands = st.hands.map((_, i) => st.hands[(i - dir + n) % n]);
    return;
  } else {
    for (const h of st.hands) st.discard.push(...h);
    st.hands = st.hands.map(() => []);
  }
  endRound(C, st);
}

/** The round is over: taste moves; then the next round, or the end. */
function endRound(C, st) {
  const W = C.world;
  if (st.taste) {
    const T = W.taste;
    if (W.home >= 0 && T.exhibit) {
      for (const m of st.museums) {
        for (const h of m.hung) {
          if (h.round !== st.round) continue;
          const w = C.works.get(h.work);
          for (const t of C.tagMaps) if (t.map !== null && w.tags[t.facet] === t.value) st.taste.maps[t.map][W.home] += T.exhibit;
        }
      }
    }
    const graph = W.routes;
    for (let i = 0; i < T.steps; i++) step(C.gb, graph, st.taste);
    st.vogueHistory.push(st.vogue);
    st.vogue = vogue(C, st);
  }
  st.round++;
  st.pick = 0;
  if (st.round >= W.draft.rounds) { st.over = true; return; }
  deal(C, st);
}

/** The works in a seat's museum, place by place (null where empty). */
export const museumWorks = (C, st, seat) => st.museums[seat].cells.map((id) => (id === null ? null : C.works.get(id)));

/** A seat's score now, with its breakdown. */
export function scoreOf(C, st, seat) {
  return score(C.world, museumWorks(C, st, seat), { goals: st.goals, vogue: st.vogue });
}

/**
 * What hanging `work` at `cell` would bring: the change in score and its parts, and the places
 * it would join (neighbours sharing a tag, sequences through it, its room, goals it advances).
 */
export function preview(C, st, seat, work, cell) {
  const cells = museumWorks(C, st, seat);
  if (cells[cell] !== null) return null;
  const before = score(C.world, cells, { goals: st.goals, vogue: st.vogue });
  const w = C.works.get(work);
  cells[cell] = w;
  const after = score(C.world, cells, { goals: st.goals, vogue: st.vogue });
  const parts = {};
  for (const k of ['adjacency', 'sequences', 'rooms', 'goals', 'fashion']) parts[k] = after[k] - before[k];
  const key = (x) => JSON.stringify(x);
  const old = new Set([...before.runs, ...before.roomScores].map(key));
  const goalsBefore = new Map(before.goalScores.map((g) => [g.goal, g]));
  return {
    work, cell, delta: after.total - before.total, total: after.total, parts,
    edges: after.edges.filter((e) => e.a === cell || e.b === cell),
    runs: after.runs.filter((r) => r.cells.includes(cell) && !old.has(key(r))),
    rooms: after.roomScores.filter((r) => !old.has(key(r))),
    goals: after.goalScores.filter((g) => g.cells.includes(cell) && (g.have > goalsBefore.get(g.goal).have || (g.met && !goalsBefore.get(g.goal).met))),
    fashion: after.fashionScores.filter((f) => f.cell === cell),
  };
}

/** The players in order of their scores, ties broken as the game says; the first has won. */
export function standings(C, st) {
  const rows = st.players.map((p, seat) => {
    const s = scoreOf(C, st, seat);
    return { seat, name: p.name, total: s.total, adjacency: s.adjacency, sequences: s.sequences, rooms: s.rooms, goals: s.goals, fashion: s.fashion, swaps: st.museums[seat].swaps, score: s };
  });
  const order = ['total', ...C.world.ties.filter((t) => t !== 'total')];
  const cmp = (a, b) => {
    for (const t of order) {
      if (t === 'seat') return a.seat - b.seat;          // the earlier seat
      if (t === 'last-seat') return b.seat - a.seat;     // the later seat
      const d = b[t] - a[t];                              // more is better; for swaps, more left
      if (d) return d;
    }
    return a.seat - b.seat;
  };
  const sorted = rows.slice().sort(cmp);
  sorted.forEach((r, i) => {
    r.place = i + 1;
    r.tiedOnPoints = sorted.some((o) => o !== r && o.total === r.total);
  });
  return sorted;
}

/** The solo verdict: the score, the target, and the rank reached. */
export function soloResult(C, st) {
  const s = scoreOf(C, st, 0);
  const ranks = C.world.solo.ranks;
  let rank = null;
  for (const r of ranks) if (s.total >= r.at) rank = r.name;
  return { total: s.total, target: C.world.solo.target, beaten: s.total >= C.world.solo.target, rank };
}

/** Whose move it is: the seats that have not taken this turn (all of them, at its start). */
export const waiting = (st) => (st.over ? [] : st.taken.flatMap((t, seat) => (t ? [] : [seat])));

/** The goal cards in play and how far a seat is on each. */
export function goalProgress(C, st, seat) {
  const cells = museumWorks(C, st, seat);
  return st.goals.map((id) => {
    const g = C.world.goals.find((x) => x.id === id);
    const r = GOAL_KINDS[g.kind].test(C.world, cells, g);
    return { ...g, have: Math.min(r.have, r.need), need: r.need, met: r.have >= r.need, cells: r.cells };
  });
}

/** A game from its seed, setup and commands: the same state, every time. */
export function replay(C, setup, log) {
  const st = newGame(C, setup);
  for (const cmd of log) apply(C, st, cmd);
  return st;
}

/** A save: what `replay` needs. */
export const save = (st) => ({ engine: 'opencurator', version: STATE_VERSION, game: st.game, setup: st.setup, log: st.log });

/** Each seat's own commands, in order: its stream, as online play will send it. */
export const commandsOf = (st, seat) => st.log.filter((c) => c.seat === seat);

/** A short fingerprint of a state (FNV-1a over its JSON), to compare replays. */
export function fingerprint(st) {
  const s = JSON.stringify(st);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
