// Scoring a museum: the edges between neighbours, the sequences along lines, the themes of
// finished rooms, the goal cards and the fashion of the day. Everything here is a pure function of
// the world (game.toml, loaded) and the museum (one work or null per place of the plan), so the
// same museum always scores the same, the preview of a move is the difference of two scores, and
// the breakdown says where every point came from.

const same = (ws, f) => ws.every((w) => w.tags[f] === ws[0].tags[f]);
const values = (ws, f) => new Set(ws.map((w) => w.tags[f]));
const most = (ws, f) => {
  const n = new Map();
  for (const w of ws) n.set(w.tags[f], (n.get(w.tags[f]) || 0) + 1);
  let best = null; let count = 0;
  for (const [v, c] of n) if (c > count) { best = v; count = c; }
  return { value: best, count };
};

/**
 * Room themes: what a finished room can be about. Each `test` takes the room's works and the
 * theme and says whether it holds, and on what (`value`: the shared tag, if any).
 */
export const THEME_KINDS = {
  same: {
    needs: ['facet'],
    doc: 'every work in the room shares its `facet` (all one culture, say)',
    test: (ws, t) => ({ met: same(ws, t.facet), value: ws[0].tags[t.facet] }),
  },
  distinct: {
    needs: ['facet'],
    doc: 'no two works in the room share their `facet` (all different types, say)',
    test: (ws, t) => ({ met: values(ws, t.facet).size === ws.length, value: null }),
  },
  span: {
    needs: ['facet', 'across', 'n'],
    doc: 'every work shares its `facet`, across at least `n` values of `across` (one subject in three eras, say)',
    test: (ws, t) => ({ met: same(ws, t.facet) && values(ws, t.across).size >= t.n, value: ws[0].tags[t.facet] }),
  },
  majority: {
    needs: ['facet', 'n'],
    doc: 'at least `n` works in the room share their `facet`',
    test: (ws, t) => { const m = most(ws, t.facet); return { met: m.count >= t.n, value: m.value }; },
  },
};

/**
 * Whether a work matches a goal's filter ({ facet: [values] }, every facet must hold). Kept for each
 * filter and work once found: the goals ask it of the same works again and again (twenty computer
 * curators value every move by them), and a work's tags never change.
 */
const MATCHED = new WeakMap();
export function matches(w, f) {
  if (!f) return true;
  if (typeof f !== 'object' || typeof w !== 'object' || w === null) return Object.entries(f).every(([k, vs]) => vs.includes(w.tags[k]));
  let m = MATCHED.get(f);
  if (!m) { m = new WeakMap(); MATCHED.set(f, m); }
  let r = m.get(w);
  if (r === undefined) { r = Object.entries(f).every(([k, vs]) => vs.includes(w.tags[k])); m.set(w, r); }
  return r;
}

/** The longest run along the plan's lines of places whose works pass `ok`; returns its cells. */
function longestRun(world, cells, ok) {
  let best = [];
  for (const line of world.grid.lines) {
    let cur = [];
    for (const c of line) {
      if (cells[c] && ok(cells[c])) { cur.push(c); if (cur.length > best.length) best = cur.slice(); } else cur = [];
    }
  }
  return best;
}

/** The longest run along a line whose `facet` strictly rises (read either way). */
function longestRise(world, cells, facet) {
  const f = world.facetById.get(facet);
  let best = [];
  for (const base of world.grid.lines) {
    for (const line of [base, base.slice().reverse()]) {
      let cur = [];
      for (const c of line) {
        const w = cells[c];
        if (!w) { cur = []; continue; }
        const prev = cur.length ? cells[cur[cur.length - 1]] : null;
        if (prev && f.index.get(w.tags[facet]) > f.index.get(prev.tags[facet])) cur.push(c); else cur = [c];
        if (cur.length > best.length) best = cur.slice();
      }
    }
  }
  return best;
}

/** The biggest group of orthogonal neighbours (not through walls) whose works pass `ok`. */
function biggestCluster(world, cells, ok) {
  const seen = new Set();
  let best = [];
  for (let c = 0; c < cells.length; c++) {
    if (seen.has(c) || !cells[c] || !ok(cells[c])) continue;
    const group = [c];
    seen.add(c);
    for (let k = 0; k < group.length; k++) {
      for (const n of world.grid.neighbours[group[k]]) {
        if (!seen.has(n) && cells[n] && ok(cells[n])) { seen.add(n); group.push(n); }
      }
    }
    if (group.length > best.length) best = group;
  }
  return best.sort((a, b) => a - b);
}

/**
 * Goal cards: patterns in a whole museum. Each `test` returns { met, have, need, cells }: how far
 * the museum is (have of need), and the places that count, to show.
 */
export const GOAL_KINDS = {
  count: {
    needs: ['n', 'where'],
    doc: 'at least `n` works matching `where`, anywhere',
    test: (world, cells, g) => {
      const cs = cells.flatMap((w, c) => (w && matches(w, g.where) ? [c] : []));
      return { have: cs.length, need: g.n, cells: cs };
    },
  },
  room: {
    needs: ['n', 'where'],
    doc: 'a room holding at least `n` works matching `where`',
    test: (world, cells, g) => {
      let best = [];
      for (const r of world.grid.rooms) {
        const cs = r.cells.filter((c) => cells[c] && matches(cells[c], g.where));
        if (cs.length > best.length) best = cs;
      }
      return { have: best.length, need: g.n, cells: best };
    },
  },
  line: {
    needs: ['n', 'where'],
    doc: 'a straight line of at least `n` works matching `where`, side by side',
    test: (world, cells, g) => {
      const cs = longestRun(world, cells, (w) => matches(w, g.where));
      return { have: cs.length, need: g.n, cells: cs };
    },
  },
  cluster: {
    needs: ['n', 'where'],
    doc: 'at least `n` works matching `where`, joined as neighbours',
    test: (world, cells, g) => {
      const cs = biggestCluster(world, cells, (w) => matches(w, g.where));
      return { have: cs.length, need: g.n, cells: cs };
    },
  },
  distinct: {
    needs: ['n', 'of'],
    doc: 'works with at least `n` different values of `of` (among those matching `where`, if given)',
    test: (world, cells, g) => {
      const first = new Map();
      cells.forEach((w, c) => { if (w && matches(w, g.where) && !first.has(w.tags[g.of])) first.set(w.tags[g.of], c); });
      return { have: first.size, need: g.n, cells: [...first.values()].sort((a, b) => a - b) };
    },
  },
  pair: {
    needs: ['n', 'where', 'with'],
    doc: 'at least `n` pairs of neighbours, one matching `where` and the other `with`',
    test: (world, cells, g) => {
      const cs = new Set();
      let have = 0;
      for (const [a, b] of world.grid.edges) {
        const wa = cells[a]; const wb = cells[b];
        if (!wa || !wb) continue;
        if ((matches(wa, g.where) && matches(wb, g.with)) || (matches(wb, g.where) && matches(wa, g.with))) { have++; cs.add(a); cs.add(b); }
      }
      return { have, need: g.n, cells: [...cs].sort((a, b) => a - b) };
    },
  },
  spot: {
    needs: ['spot', 'where'],
    doc: 'every place of the plan\'s `spot` holds a work matching `where`',
    test: (world, cells, g) => {
      const all = world.grid.spots.filter((s) => s.kind === g.spot).flatMap((s) => s.cells);
      const cs = all.filter((c) => cells[c] && matches(cells[c], g.where));
      return { have: cs.length, need: all.length, cells: cs };
    },
  },
  rooms: {
    needs: ['where'],
    doc: 'every room holds at least one work matching `where`',
    test: (world, cells, g) => {
      const cs = [];
      for (const r of world.grid.rooms) {
        const c = r.cells.find((x) => cells[x] && matches(cells[x], g.where));
        if (c !== undefined) cs.push(c);
      }
      return { have: cs.length, need: world.grid.rooms.length, cells: cs };
    },
  },
  timeline: {
    needs: ['n', 'of'],
    doc: 'a straight line of at least `n` works whose `of` (an ordered facet, such as the era) rises at every step',
    test: (world, cells, g) => {
      const cs = longestRise(world, cells, g.of);
      return { have: cs.length, need: g.n, cells: cs };
    },
  },
};

/** The points for a sequence of `len` works. */
export function sequencePoints(seq, len) {
  if (len < seq.min) return 0;
  const p = seq.points;
  if (len < p.length) return p[len];
  return p[p.length - 1] + (len - p.length + 1) * seq.step;
}

/**
 * The score of a museum: `cells` holds a work (with its tags) or null for every place of the
 * plan; `opts.goals` are the goal cards in play (ids), `opts.vogue` the tags in fashion
 * ("facet:value"). Returns the total and every part of it.
 */
export function score(world, cells, opts = {}) {
  const G = world.grid;
  const W = world.adjacency.weights;
  const out = { total: 0, adjacency: 0, sequences: 0, rooms: 0, goals: 0, fashion: 0, edges: [], runs: [], roomScores: [], goalScores: [], fashionScores: [] };

  // Edges: a point (the facet's weight) per tag two neighbours share, multiplied by a spot.
  for (const [a, b] of G.edges) {
    const wa = cells[a]; const wb = cells[b];
    if (!wa || !wb) continue;
    const shared = [];
    let pts = 0;
    for (const f of world.facets) {
      if (!W[f.id] || wa.tags[f.id] !== wb.tags[f.id]) continue;
      shared.push(f.id);
      pts += W[f.id];
    }
    if (!pts) continue;
    const ma = G.cells[a].spot >= 0 ? G.spots[G.cells[a].spot].multiplier : 1;
    const mb = G.cells[b].spot >= 0 ? G.spots[G.cells[b].spot].multiplier : 1;
    const mult = Math.max(ma, mb);
    out.edges.push({ a, b, facets: shared, base: pts, multiplier: mult, points: pts * mult });
    out.adjacency += pts * mult;
  }

  // Sequences: a straight line of `min` or more works sharing a tag.
  const seq = world.sequence;
  for (const line of G.lines) {
    for (const f of seq.facets) {
      let i = 0;
      while (i < line.length) {
        const w = cells[line[i]];
        if (!w) { i++; continue; }
        let j = i + 1;
        while (j < line.length && cells[line[j]] && cells[line[j]].tags[f] === w.tags[f]) j++;
        const len = j - i;
        const pts = sequencePoints(seq, len);
        if (pts > 0) {
          out.runs.push({ cells: line.slice(i, j), facet: f, value: w.tags[f], length: len, points: pts });
          out.sequences += pts;
        }
        i = j;
      }
    }
  }

  // Rooms: a finished room scores its best theme (or every theme, as the game says).
  for (const [ri, r] of G.rooms.entries()) {
    const ws = r.cells.map((c) => cells[c]);
    if (!ws.length || ws.some((w) => !w)) continue;
    const met = [];
    for (const t of world.themes) {
      if (ws.length < t.min) continue;
      const res = THEME_KINDS[t.kind].test(ws, t);
      if (res.met) met.push({ room: ri, theme: t.id, value: res.value, facet: t.facet, points: t.points + t.perWork * ws.length });
    }
    met.sort((x, y) => y.points - x.points);
    const scored = world.rooms.score === 'all' ? met : met.slice(0, 1);
    for (const m of scored) { out.roomScores.push(m); out.rooms += m.points; }
  }

  // Goals.
  for (const id of opts.goals || []) {
    const g = world.goals.find((x) => x.id === id);
    if (!g) continue;
    const res = GOAL_KINDS[g.kind].test(world, cells, g);
    const met = res.have >= res.need;
    out.goalScores.push({ goal: g.id, met, have: Math.min(res.have, res.need), need: res.need, cells: res.cells, points: met ? g.points : 0 });
    if (met) out.goals += g.points;
  }

  // Fashion: works carrying a tag the salon is talking about.
  if (world.fashion.points && opts.vogue?.length) {
    const vt = opts.vogue.map((t) => [t, ...t.split(':')]);
    cells.forEach((w, c) => {
      if (!w) return;
      let hits = null;
      for (const [t, f, v] of vt) if (w.tags[f] === v) (hits ||= []).push(t);
      if (hits) {
        const pts = hits.length * world.fashion.points;
        out.fashionScores.push({ cell: c, tags: hits, points: pts });
        out.fashion += pts;
      }
    });
  }
  out.total = out.adjacency + out.sequences + out.rooms + out.goals + out.fashion;
  return out;
}
