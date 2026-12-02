// The simulator: seeded games played by strategies, summarised, to balance a game's scoring. A
// strategy chooses a work from the hand and a place for it; its own random draws come from its
// own generator, so the game's draws (the deck, the goals, the taste) are the same whoever plays.
//
//   random    any work, any empty place
//   greedy    the move that scores most now (the preview's delta)
//   goals     greedy, plus credit for progress on the goal cards in play
//   planner   goals, plus credit for rooms that can still be finished on a theme
import { seedFrom, rand } from './rng.js';
import { GOAL_KINDS, score } from './rules.js';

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
  greedy: (engine, st, seat, r) => pickBest(r, moves(engine, st, seat, () => 0)),
  goals: (engine, st, seat, r) => pickBest(r, moves(engine, st, seat, (cells) => goalCredit(engine.world, cells, st.goals, 0.6))),
  planner: (engine, st, seat, r) => pickBest(r, moves(engine, st, seat, (cells) => goalCredit(engine.world, cells, st.goals, 0.6) + roomCredit(engine.world, cells, 0.5))),
};

/** Every move from the hand to an empty place, valued by its score plus `extra` on the museum after it. */
function moves(engine, st, seat, extra) {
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
