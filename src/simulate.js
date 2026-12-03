// The simulator: seeded games played by strategies, summarised, to balance a game's scoring. A
// strategy chooses a work from the hand and a place for it; its own random draws come from its
// own generator, so the game's draws (the deck, the goals, the taste) are the same whoever plays.
//
//   random    any work, any empty place
//   greedy    the move that scores most now (the preview's delta)
//   goals     greedy, plus credit for progress on the goal cards in play
//   planner   goals, plus credit for rooms that can still be finished on a theme
import { seedFrom, rand } from './rng.js';
import { GOAL_KINDS, THEME_KINDS, score, sequencePoints } from './rules.js';

const pickBest = (r, moves) => {
  let best = -Infinity; let pool = [];
  for (const m of moves) {
    if (m.value > best + 1e-9) { best = m.value; pool = [m]; } else if (Math.abs(m.value - best) <= 1e-9) pool.push(m);
  }
  return pool[Math.floor(rand(r) * pool.length)];
};

/** Progress on the goal cards, each worth its points times the share of it done (unfinished ones count less). */
function goalCredit(world, cells, goals, lambda) {
  let v = 0;
  for (const id of goals) {
    const g = world.goals.find((x) => x.id === id);
    const r = GOAL_KINDS[g.kind].test(world, cells, g);
    const done = Math.min(r.have, r.need) / r.need;
    v += g.points * (done >= 1 ? 1 : done * lambda);
  }
  return v;
}

/** Whether a room's theme can still be met, given the works in it so far and the places left. */
function themePossible(t, ws, left) {
  if (!ws.length) return true;
  const vals = new Set(ws.map((w) => w.tags[t.facet]));
  if (t.kind === 'same') return vals.size === 1;
  if (t.kind === 'distinct') return vals.size === ws.length;
  if (t.kind === 'span') return vals.size === 1 && new Set(ws.map((w) => w.tags[t.across])).size + left >= t.n;
  if (t.kind === 'majority') {
    const n = new Map();
    for (const w of ws) n.set(w.tags[t.facet], (n.get(w.tags[t.facet]) || 0) + 1);
    return Math.max(...n.values()) + left >= t.n;
  }
  return false;
}

/** Credit for unfinished rooms whose best possible theme is still open, by how full they are. */
function roomCredit(world, cells, mu) {
  let v = 0;
  for (const r of world.grid.rooms) {
    const ws = r.cells.map((c) => cells[c]).filter(Boolean);
    if (ws.length === r.cells.length || !ws.length) continue;
    let best = 0;
    for (const t of world.themes) {
      if (r.cells.length < t.min || !themePossible(t, ws, r.cells.length - ws.length)) continue;
      best = Math.max(best, t.points + t.perWork * r.cells.length);
    }
    v += best * (ws.length / r.cells.length) * mu;
  }
  return v;
}

export const STRATEGIES = {
  random: (engine, st, seat, r) => {
    const hand = st.hands[seat];
    const empty = st.museums[seat].cells.flatMap((x, c) => (x === null ? [c] : []));
    return { work: hand[Math.floor(rand(r) * hand.length)], cell: empty[Math.floor(rand(r) * empty.length)] };
  },
  greedy: (engine, st, seat, r) => pickBest(r, moves(engine, st, seat, {})),
  goals: (engine, st, seat, r) => pickBest(r, moves(engine, st, seat, { lambda: 0.6 })),
  planner: (engine, st, seat, r) => pickBest(r, moves(engine, st, seat, { lambda: 0.6, mu: 0.5 })),
};

// ------------------------------------------------------------------------------------- valuing moves
//
// A move's value is what it adds to the museum's score, plus (for goals and the planner) credit
// for progress on the goal cards and for rooms still open to a theme. Hanging one work changes only
// the edges at its place, the lines through it, its room, its fashion and the goals, so each move is
// valued by those parts alone (the result is the whole score's difference, exactly: the tests hold
// it against the plain way, `movesByScore`). That keeps a table of twenty computer curators quick.

/** For each plan: the edges at each place (with their multiplier), and the lines through it. */
const PLANS = new WeakMap();
function planIndex(world) {
  const G = world.grid;
  let p = PLANS.get(G);
  if (p) return p;
  const mult = (c) => (G.cells[c].spot >= 0 ? G.spots[G.cells[c].spot].multiplier : 1);
  const edgesOf = G.cells.map(() => []);
  for (const [a, b] of G.edges) {
    const m = Math.max(mult(a), mult(b));
    edgesOf[a].push([b, m]);
    edgesOf[b].push([a, m]);
  }
  const linesOf = G.cells.map(() => []);
  for (const line of G.lines) for (const c of line) linesOf[c].push(line);
  p = { edgesOf, linesOf };
  PLANS.set(G, p);
  return p;
}

/** The points of the sequences on one line for one facet (as `score` counts them). */
function linePoints(world, cells, line, f) {
  const seq = world.sequence;
  let pts = 0;
  let i = 0;
  while (i < line.length) {
    const w = cells[line[i]];
    if (!w) { i++; continue; }
    let j = i + 1;
    while (j < line.length && cells[line[j]] && cells[line[j]].tags[f] === w.tags[f]) j++;
    pts += sequencePoints(seq, j - i);
    i = j;
  }
  return pts;
}

/** A room's points (as `score` counts them): its best theme once finished, or every theme met. */
function roomPoints(world, cells, r) {
  const ws = r.cells.map((c) => cells[c]);
  if (!ws.length || ws.some((w) => !w)) return 0;
  const met = [];
  for (const t of world.themes) {
    if (ws.length < t.min) continue;
    if (THEME_KINDS[t.kind].test(ws, t).met) met.push(t.points + t.perWork * ws.length);
  }
  if (!met.length) return 0;
  return world.rooms.score === 'all' ? met.reduce((a, b) => a + b, 0) : Math.max(...met);
}

/** The planner's credit for one unfinished room (roomCredit's part for it). */
function roomCreditOf(world, cells, r, mu) {
  const ws = r.cells.map((c) => cells[c]).filter(Boolean);
  if (ws.length === r.cells.length || !ws.length) return 0;
  let best = 0;
  for (const t of world.themes) {
    if (r.cells.length < t.min || !themePossible(t, ws, r.cells.length - ws.length)) continue;
    best = Math.max(best, t.points + t.perWork * r.cells.length);
  }
  return best * (ws.length / r.cells.length) * mu;
}

/** The goal cards' points and credit for a museum: { points, credit }. */
function goalParts(world, cells, goals, lambda) {
  let points = 0; let credit = 0;
  for (const g of goals) {
    const r = GOAL_KINDS[g.kind].test(world, cells, g);
    if (r.have >= r.need) points += g.points;
    const done = Math.min(r.have, r.need) / r.need;
    credit += g.points * (done >= 1 ? 1 : done * lambda);
  }
  return { points, credit };
}

/**
 * Every move from the hand to an empty place, valued by the score it adds, plus `lambda` x the
 * goals' credit (if given) and `mu` x the rooms' (if given). In the hand's order, then the places'.
 */
export function moves(engine, st, seat, { lambda = null, mu = null } = {}) {
  const world = engine.world;
  const G = world.grid;
  const { edgesOf, linesOf } = planIndex(world);
  const W = world.adjacency.weights;
  const facets = world.facets.filter((f) => W[f.id]);
  const seqFacets = world.sequence.facets;
  const vogue = world.fashion.points && st.vogue?.length ? st.vogue.map((t) => t.split(':')) : [];
  const goals = st.goals.map((id) => world.goals.find((x) => x.id === id)).filter(Boolean);
  const cells = engine.museum(st, seat);
  const before = goalParts(world, cells, goals, lambda ?? 0);
  const roomBefore = G.rooms.map((r) => ({ points: roomPoints(world, cells, r), credit: mu === null ? 0 : roomCreditOf(world, cells, r, mu) }));
  const linesBefore = linesOf.map((ls, c) => (cells[c] === null ? ls.map((line) => seqFacets.map((f) => linePoints(world, cells, line, f))) : null));
  const out = [];
  for (const work of st.hands[seat]) {
    const w = engine.work(work);
    let fashion = 0;
    for (const [f, v] of vogue) if (w.tags[f] === v) fashion += world.fashion.points;
    for (let c = 0; c < cells.length; c++) {
      if (cells[c] !== null) continue;
      cells[c] = w;
      let v = 0;
      for (const [n, m] of edgesOf[c]) {
        const o = cells[n];
        if (!o) continue;
        let pts = 0;
        for (const f of facets) if (w.tags[f.id] === o.tags[f.id]) pts += W[f.id];
        v += pts * m;
      }
      linesOf[c].forEach((line, k) => seqFacets.forEach((f, j) => { v += linePoints(world, cells, line, f) - linesBefore[c][k][j]; }));
      const ri = G.cells[c].room;
      let credit = 0;
      if (ri >= 0) {
        const r = G.rooms[ri];
        v += roomPoints(world, cells, r) - roomBefore[ri].points;
        if (mu !== null) credit += roomCreditOf(world, cells, r, mu) - roomBefore[ri].credit;
      }
      v += fashion;
      const after = goalParts(world, cells, goals, lambda ?? 0);
      v += after.points - before.points;
      if (lambda !== null) credit += after.credit - before.credit;
      out.push({ work, cell: c, value: v + credit });
      cells[c] = null;
    }
  }
  return out;
}

/** The same moves valued the plain way, by scoring the whole museum before and after each (for the tests). */
export function movesByScore(engine, st, seat, { lambda = null, mu = null } = {}) {
  const extra = (cells) => (lambda === null ? 0 : goalCredit(engine.world, cells, st.goals, lambda)) + (mu === null ? 0 : roomCredit(engine.world, cells, mu));
  const cells = engine.museum(st, seat);
  const opts = { goals: st.goals, vogue: st.vogue };
  const base = score(engine.world, cells, opts).total + extra(cells);
  const out = [];
  for (const work of st.hands[seat]) {
    for (let c = 0; c < cells.length; c++) {
      if (cells[c] !== null) continue;
      cells[c] = engine.work(work);
      out.push({ work, cell: c, value: score(engine.world, cells, opts).total + extra(cells) - base });
      cells[c] = null;
    }
  }
  return out;
}

/** Plays one game to the end; `strategies` is one name per seat. Returns the final state. */
export function playGame(engine, seed, strategies) {
  const st = engine.newGame({ seed, players: strategies.map((s, i) => `${s}-${i + 1}`) });
  const rs = strategies.map((s, i) => ({ rng: seedFrom(`${seed}/${i}/${s}`) }));
  while (!st.over) {
    for (const seat of engine.waiting(st)) {
      const m = STRATEGIES[strategies[seat]](engine, st, seat, rs[seat]);
      engine.take(st, seat, m.work, m.cell);
    }
  }
  return st;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const pct = (xs, p) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
const PARTS = ['adjacency', 'sequences', 'rooms', 'goals', 'fashion'];

/**
 * Plays `games` games for each table (`tables`: lists of strategy names, one per seat) and
 * summarises them: the totals and their parts per strategy, the goals and themes met, the
 * sequences' lengths, the tags shared on edges, wins by seat, ties.
 */
export function simulate(engine, { games = 100, tables = [['greedy']], seed = 'sim' } = {}) {
  const W = engine.world;
  const out = [];
  for (const table of tables) {
    const rows = table.map(() => ({ totals: [], parts: Object.fromEntries(PARTS.map((p) => [p, []])) }));
    const goalSeen = new Map(); const goalMet = new Map();
    const themes = new Map(); const runLengths = new Map(); const edgeFacets = new Map(); const runFacets = new Map();
    const wins = table.map(() => 0);
    let ties = 0; let roomsDone = 0; let roomsThemed = 0;
    for (let g = 0; g < games; g++) {
      const st = playGame(engine, `${seed}-${table.join('+')}-${g}`, table);
      const stand = engine.standings(st);
      wins[stand[0].seat]++;
      if (stand.length > 1 && stand[0].total === stand[1].total) ties++;
      for (const r of stand) {
        const s = r.score;
        const row = rows[r.seat];
        row.totals.push(s.total);
        for (const p of PARTS) row.parts[p].push(s[p]);
        for (const gs of s.goalScores) {
          goalSeen.set(gs.goal, (goalSeen.get(gs.goal) || 0) + 1);
          if (gs.met) goalMet.set(gs.goal, (goalMet.get(gs.goal) || 0) + 1);
        }
        roomsDone += W.grid.rooms.length;
        for (const rs of s.roomScores) { themes.set(rs.theme, (themes.get(rs.theme) || 0) + 1); }
        roomsThemed += new Set(s.roomScores.map((x) => x.room)).size;
        for (const run of s.runs) {
          runLengths.set(run.length, (runLengths.get(run.length) || 0) + 1);
          runFacets.set(run.facet, (runFacets.get(run.facet) || 0) + 1);
        }
        for (const e of s.edges) for (const f of e.facets) edgeFacets.set(f, (edgeFacets.get(f) || 0) + 1);
      }
    }
    const players = table.length * games;
    out.push({
      table, games,
      seats: rows.map((row, i) => ({
        strategy: table[i], mean: mean(row.totals), sd: sd(row.totals), min: Math.min(...row.totals), max: Math.max(...row.totals),
        p10: pct(row.totals, 0.1), p50: pct(row.totals, 0.5), p90: pct(row.totals, 0.9),
        parts: Object.fromEntries(PARTS.map((p) => [p, mean(row.parts[p])])),
        wins: wins[i] / games,
        beatTarget: table.length === 1 ? row.totals.filter((t) => t >= W.solo.target).length / games : null,
      })),
      ties: ties / games,
      goals: [...goalSeen].map(([id, n]) => ({ id, dealt: n, met: (goalMet.get(id) || 0) / n })).sort((a, b) => b.met - a.met || (a.id < b.id ? -1 : 1)),
      themes: [...themes].map(([id, n]) => ({ id, perGame: n / players })).sort((a, b) => b.perGame - a.perGame),
      themedRooms: roomsThemed / roomsDone,
      runLengths: [...runLengths].sort((a, b) => a[0] - b[0]).map(([len, n]) => ({ len, perGame: n / players })),
      runFacets: [...runFacets].map(([f, n]) => ({ facet: f, perGame: n / players })).sort((a, b) => b.perGame - a.perGame),
      edgeFacets: [...edgeFacets].map(([f, n]) => ({ facet: f, perGame: n / players })).sort((a, b) => b.perGame - a.perGame),
    });
  }
  return out;
}

const f1 = (x) => x.toFixed(1);
const pc = (x) => `${Math.round(x * 100)}%`;

/** The simulator's summary as plain text, as the docs show it. */
export function report(engine, results) {
  const W = engine.world;
  const lines = [];
  for (const r of results) {
    lines.push(`== ${r.table.length === 1 ? 'Solo' : `${r.table.length} players`}: ${r.table.join(' vs ')} (${r.games} games)`);
    lines.push('seat  strategy  mean   sd    p10  p50  p90   adjacency sequences rooms goals fashion   wins');
    r.seats.forEach((s, i) => {
      const tot = s.mean || 1;
      const part = (p) => `${f1(s.parts[p]).padStart(5)} ${pc(s.parts[p] / tot).padStart(4)}`;
      lines.push(`${String(i + 1).padStart(4)}  ${s.strategy.padEnd(8)} ${f1(s.mean).padStart(5)} ${f1(s.sd).padStart(5)} ${String(s.p10).padStart(4)} ${String(s.p50).padStart(4)} ${String(s.p90).padStart(4)}   ${part('adjacency')} ${part('sequences')} ${part('rooms')} ${part('goals')} ${part('fashion')}   ${s.beatTarget !== null ? `target ${W.solo.target}: ${pc(s.beatTarget)}` : pc(s.wins)}`);
    });
    if (r.table.length > 1) lines.push(`ties on points: ${pc(r.ties)}`);
    lines.push(`goals met: ${r.goals.map((g) => `${g.id} ${pc(g.met)}`).join(', ')}`);
    lines.push(`rooms finished on a theme: ${pc(r.themedRooms)}; themes per museum: ${r.themes.map((t) => `${t.id} ${t.perGame.toFixed(2)}`).join(', ')}`);
    lines.push(`sequences per museum by length: ${r.runLengths.map((x) => `${x.len}: ${x.perGame.toFixed(2)}`).join(', ')}; by facet: ${r.runFacets.map((x) => `${x.facet} ${x.perGame.toFixed(2)}`).join(', ')}`);
    lines.push(`shared tags on edges per museum: ${r.edgeFacets.map((x) => `${x.facet} ${x.perGame.toFixed(1)}`).join(', ')}`);
    lines.push('');
  }
  return lines.join('\n');
}
