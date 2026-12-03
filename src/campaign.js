// The long campaign: a museum's century, a few years a turn, on the same rules of hanging as the
// quick game and the same works. The state is plain JSON, every random draw comes from the
// generator kept in it, and each museum's actions are a command stream, so a campaign is its seed,
// its setup and its commands: `replay` rebuilds it exactly (saves, and online play later).
//
// A turn: the curators act (hang and move works, build a wing, bid at the auction, send an
// expedition, commission, lend, sell, return, answer the questions events ask), then `end`. When
// every curator has ended, the turn resolves: the auction, the commissions, the loans, the
// expeditions (agents on the graph of regions, with the risks of each route), the computer
// museums, then the season's economy (quality, visitors from quality and the public's taste, money)
// and one GlassBox tick (the works and wings as units with their upkeep, the taste maps moving
// under the game's rules). Then the next turn's events: history (dated, or shuffled in a
// randomised timeline), the world's and each museum's (gifts, requests for return, debates).
import { seedFrom, rand, randInt } from './rng.js';
import { newState, step, addUnit, sync } from './glassbox.js';
import { score } from './rules.js';
import { buildGrid, tasteMap } from './game.js';
import { passes, QUANTITIES } from './script.js';
import { cmpTest } from './glassbox.js';

export const CAMPAIGN_VERSION = 1;
export class CampaignError extends Error {}
const fail = (m) => { throw new CampaignError(m); };
const list = (x) => (x === undefined || x === null ? [] : Array.isArray(x) ? x : [x]);
const round = (x) => Math.round(x);
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// ------------------------------------------------------------------------------------- context

/** Everything the campaign needs at hand: works, fame, plans by number of wings, scripts. */
export function campaignContext(game) {
  const K = game.campaign;
  if (!K) throw new CampaignError(`${game.world.name} has no campaign ([campaign] in game.toml)`);
  const W = game.world;
  const CW = K.world;
  const works = new Map(game.works.map((w) => [w.id, w]));
  const tagMaps = [];
  for (const f of W.facets) {
    if (!f.scoring) continue;
    for (const v of f.values) tagMaps.push({ key: `${f.id}:${v.id}`, facet: f.id, value: v.id, map: K.gb.map(tasteMap(f.id, v.id)) });
  }
  const C = {
    game, W, K, CW, gb: K.gb, works, tagMaps, plans: [], fame: new Map(),
    res: Object.fromEntries(K.gb.resources.map((r, i) => [r.id, i])),
    events: K.events, decisions: K.decisions, eventByName: new Map(K.events.map((e) => [e.name, e])),
    order: game.works.map((w) => w.id),
  };
  // Fame, from the data: a known maker, on Wikidata, the age, the rarity of a culture or kind.
  const F = CW.fame;
  const rareFacets = list(F.rare_facets || ['culture', 'type']).filter((f) => W.facetById.has(f));
  const counts = new Map(rareFacets.map((f) => [f, new Map()]));
  for (const w of game.works) for (const f of rareFacets) counts.get(f).set(w.tags[f], (counts.get(f).get(w.tags[f]) || 0) + 1);
  for (const w of game.works) {
    const why = [];
    if (w.maker && w.maker !== 'unknown' && F.maker) why.push({ k: 'maker', points: F.maker, text: 'a known maker' });
    if (w.maker_qid && F.maker_wikidata) why.push({ k: 'maker_wikidata', points: F.maker_wikidata, text: 'its maker is on Wikidata' });
    if (w.qid && F.wikidata) why.push({ k: 'wikidata', points: F.wikidata, text: 'the work is on Wikidata' });
    const age = F.age && F.age[w.tags[F.age_facet]];
    if (age) why.push({ k: 'age', points: age, text: `${labelOf(W, F.age_facet, w.tags[F.age_facet])}` });
    for (const f of rareFacets) {
      if (F.rare && counts.get(f).get(w.tags[f]) < F.rare_below) why.push({ k: 'rare', points: F.rare, text: `few ${labelOf(W, f, w.tags[f])} works` });
    }
    C.fame.set(w.id, { points: why.reduce((a, b) => a + b.points, 0), why });
  }
  return C;
}

const labelOf = (W, facet, value) => {
  const f = W.facetById.get(facet);
  const v = f && f.values[f.index.get(value)];
  return v ? v.label : value;
};

/** The plan of a museum with `n` wings: the wings stacked, apart, so the first wing's places keep their numbers. */
export function planFor(C, n) {
  if (C.plans[n]) return C.plans[n];
  const wings = C.CW.wings.slice(0, n);
  const rowsOf = (w) => (w.rooms ? list(w.rooms).map((r) => r.trim().split(/\s+/)) : Array.from({ length: w.height ?? 4 }, () => new Array(w.width ?? 5).fill('A')));
  const width = Math.max(...wings.map((w) => Math.max(...rowsOf(w).map((r) => r.length))));
  const rows = []; const spots = []; const walls = []; const defs = []; const offsets = [];
  const shift = (s, y0) => { const [x, y] = String(s).split(',').map((v) => Number(v.trim())); return `${x},${y + y0}`; };
  wings.forEach((w, k) => {
    if (k > 0) rows.push(new Array(width).fill('#'));
    const y0 = rows.length;
    offsets.push(y0);
    for (const r of rowsOf(w)) rows.push([...r, ...new Array(width - r.length).fill('#')]);
    for (const sp of w.spots) spots.push({ ...sp, cells: list(sp.cells).map((s) => shift(s, y0)) });
    for (const wl of list(w.walls)) walls.push(String(wl).split('|').map((s) => shift(s, y0)).join('|'));
    defs.push(...w.roomDefs);
  });
  const errs = [];
  const grid = buildGrid({ rooms: rows.map((r) => r.join(' ')), spot: spots, walls }, defs, (p, m) => errs.push(`${p}: ${m}`));
  if (errs.length) throw new CampaignError(`the plan of ${n} wings: ${errs.join('; ')}`);
  grid.offsets = offsets;
  grid.wingOf = grid.cells.map((c) => { let k = 0; while (k + 1 < offsets.length && c.y >= offsets[k + 1]) k++; return k; });
  const plan = { grid, world: { ...C.W, grid }, wings: n };
  C.plans[n] = plan;
  return plan;
}

// ------------------------------------------------------------------------------------- the state

const shuffle = (st, xs) => {
  for (let i = xs.length - 1; i > 0; i--) { const j = randInt(st, i + 1); [xs[i], xs[j]] = [xs[j], xs[i]]; }
  return xs;
};
const drawFrom = (st, xs) => (xs.length ? xs[randInt(st, xs.length)] : null);

/** The years a turn spans: [first, last]. */
export function turnYears(C, turn) {
  const a = C.CW.start + turn * C.CW.years;
  return [a, Math.min(a + C.CW.years - 1, C.CW.end - 1)];
}

/**
 * A new campaign. `opts.seed` (any string); `opts.players` (the curators' museums' names, one for
 * a solo campaign); `opts.timeline` ('history', the real events at their dates, or 'random', the
 * same kinds of events shuffled, told as fiction); `opts.rivals` (how many computer museums, up
 * to the game's; all by default).
 */
export function newCampaign(C, opts = {}) {
  const { W, CW, K } = C;
  const names = (opts.players && opts.players.length ? opts.players : [W.museum.name]).map(String);
  const seed = String(opts.seed ?? 'campaign');
  const timeline = opts.timeline || CW.timelines[0] || 'history';
  if (!CW.timelines.includes(timeline)) fail(`no ${JSON.stringify(timeline)} timeline: ${CW.timelines.join(' or ')}`);
  const nRivals = Math.min(opts.rivals ?? CW.rivals.length, CW.rivals.length);
  const st = {
    engine: 'opencurator', mode: 'campaign', version: CAMPAIGN_VERSION, game: W.id,
    seed, rng: seedFrom(`${seed}/campaign`), timeline, turn: 0, year: CW.start, over: false,
    museums: [], world: { public: 1, prices: 1 }, goals: [], vogue: [], closed: {}, lots: [], lotFilter: null,
    pending: [], cards: [], fired: {}, passed: {}, years: {}, held: {}, gone: {}, ended: [], nextId: 1, log: [], final: null,
  };
  st.setup = { seed, players: names, timeline, rivals: nRivals };
  // The dealers' fair: only in a campaign that has it, so that one without plays as it always did.
  if (opts.fair) st.setup.fair = true;
  const base = planFor(C, 1);
  const museum = (name, home, money, reputation, rival) => ({
    name, home, rival, money, reputation, wings: 1, cells: new Array(base.grid.cells.length).fill(null), store: [], loans: [], expeditions: [], commissions: [],
    prov: {}, sold: [], returned: [], lostWorks: 0, quality: 0, visitors: 0, visitorsTotal: 0, ledger: [], books: [], bids: {},
  });
  for (const n of names) st.museums.push(museum(n, W.museum.home, CW.campaign.money, CW.campaign.reputation, null));
  for (const r of CW.rivals.slice(0, nRivals)) st.museums.push(museum(r.name, r.home, r.money, r.reputation, r.id));
  st.ended = st.museums.map((m) => m.rival !== null);
  st.goals = shuffle(st, W.goals.map((g) => g.id)).slice(0, Math.min(CW.campaign.goals, W.goals.length));
  // The random timeline: the dated events' years dealt among them, chains kept in order.
  const dated = C.events.filter((e) => e.year !== null);
  if (timeline === 'random') {
    const ys = shuffle(st, dated.map((e) => e.year));
    dated.forEach((e, i) => { st.years[e.name] = ys[i]; });
    for (let pass = 0; pass < dated.length; pass++) {
      let moved = false;
      for (const e of dated) {
        if (e.after && st.years[e.after] !== undefined && st.years[e.name] < st.years[e.after]) {
          [st.years[e.name], st.years[e.after]] = [st.years[e.after], st.years[e.name]];
          moved = true;
        }
      }
      if (!moved) break;
    }
  } else for (const e of dated) st.years[e.name] = e.year;
  // The taste of the world, as in the quick game: places and cultures liked where they come from,
  // a salon's taste at home drawn from the seed.
  st.gb = newState(C.gb, W.places.length, 1 + st.museums.length);
  const T = CW.taste;
  const homes = cultureHomes(C);
  for (const t of C.tagMaps) {
    if (t.map === null) continue;
    if (t.facet === 'place' && W.placeIndex.has(t.value)) st.gb.maps[t.map][W.placeIndex.get(t.value)] += T.origin;
    if (homes.has(t.key)) st.gb.maps[t.map][homes.get(t.key)] += T.origin;
    if (W.home >= 0) st.gb.maps[t.map][W.home] += rand(st) * T.jitter;
  }
  // The founding collections.
  st.museums.forEach((m, seat) => {
    for (let i = 0; i < CW.founding.n; i++) {
      const pool = available(C, st).filter((w) => !CW.founding.where || passes(w, { tags: Object.fromEntries(Object.entries(CW.founding.where).map(([k, v]) => [k, list(v)])) }));
      const w = drawFrom(st, pool);
      if (!w) break;
      receive(C, st, seat, w.id, { how: 'founding' });
    }
    if (m.rival) hangAll(C, st, seat);
  });
  st.vogue = vogue(C, st);
  for (const m of st.museums) settle(C, st, m, true);
  startTurn(C, st);
  return st;
}

/** Where each culture is most at home: the region most of its works come from. */
function cultureHomes(C) {
  if (C.homes) return C.homes;
  const homes = new Map();
  const W = C.W;
  if (W.facetById.has('place') && W.facetById.has('culture')) {
    const n = new Map();
    for (const w of C.game.works) {
      const k = `culture:${w.tags.culture}`;
      if (!n.has(k)) n.set(k, new Map());
      n.get(k).set(w.tags.place, (n.get(k).get(w.tags.place) || 0) + 1);
    }
    for (const [k, m] of [...n].sort()) {
      const [pl] = [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      if (W.placeIndex.has(pl)) homes.set(k, W.placeIndex.get(pl));
    }
  }
  C.homes = homes;
  return homes;
}

/** The tags most in vogue at the world's home, best first. */
export function vogue(C, st) {
  const W = C.W;
  if (W.home < 0 || !W.fashion.top) return [];
  const xs = C.tagMaps.filter((t) => t.map !== null).map((t, i) => ({ key: t.key, v: st.gb.maps[t.map][W.home], i }));
  xs.sort((a, b) => b.v - a.v || a.i - b.i);
  return xs.slice(0, W.fashion.top).map((x) => x.key);
}

/** The works that can come into play now: made by the end of this turn, held by nobody, not gone. */
export function available(C, st) {
  const [, last] = turnYears(C, st.turn);
  const out = [];
  for (const id of C.order) {
    if (id in st.held || id in st.gone) continue;
    const w = C.works.get(id);
    if ((w.year_end ?? w.year) > last) continue;
    out.push(w);
  }
  return out;
}

/** A work comes into a museum's storeroom, with its provenance. */
function receive(C, st, seat, id, prov) {
  const m = st.museums[seat];
  st.held[id] = seat;
  m.store.push(id);
  m.prov[id] = { how: prov.how, turn: st.turn, year: st.year, from: prov.from ?? null, price: prov.price ?? null, contested: false, renown: 0, ...(prov.extra || {}) };
}

/** A work leaves a museum (wherever it is in it). */
function release(st, seat, id) {
  const m = st.museums[seat];
  const c = m.cells.indexOf(id);
  if (c >= 0) m.cells[c] = null;
  const s = m.store.indexOf(id);
  if (s >= 0) m.store.splice(s, 1);
  delete st.held[id];
}

const where = (m, id) => (m.cells.includes(id) ? 'hung' : m.store.includes(id) ? 'stored' : m.loans.some((l) => l.work === id) ? 'loaned' : null);
const ledger = (m, k, label, amount) => { if (amount) m.ledger.push({ k, label, amount: round(amount) }); };

// ------------------------------------------------------------------------------------- what things are worth

/** A work's fame: the data's (maker, Wikidata, age, rarity) and the renown it has gained in a museum. */
export function fameOf(C, st, id, seat = null) {
  const f = C.fame.get(id);
  const renown = seat !== null ? st.museums[seat].prov[id]?.renown || 0 : 0;
  return { points: f.points + renown, why: renown ? [...f.why, { k: 'renown', points: renown, text: 'renown from its loans' }] : f.why };
}

/** How much the public at a place likes a work's tags: the taste maps, summed over its facets. */
export function interest(C, st, w, place = C.W.home) {
  let v = 0;
  for (const t of C.tagMaps) if (t.map !== null && w.tags[t.facet] === t.value) v += st.gb.maps[t.map][place];
  return v;
}

/** A work's price on the market now: its fame, the taste for it at the world's home, the prices of the day. */
export function valueOf(C, st, id, seat = null) {
  const E = C.CW.economy;
  const w = C.works.get(id);
  return round((E.value_base + E.value_fame * fameOf(C, st, id, seat).points) * (1 + E.value_taste * interest(C, st, w)) * st.world.prices);
}

/** A museum's quality now: its plan's score (as the quick game's) plus the fame of what is hung, and the visitors it draws. */
export function quality(C, st, seat, cells = null) {
  const m = st.museums[seat];
  const E = C.CW.economy;
  const plan = planFor(C, m.wings);
  const ids = cells || m.cells;
  const ws = ids.map((id) => (id === null ? null : C.works.get(id)));
  const s = score(plan.world, ws, { goals: st.goals, vogue: st.vogue });
  let fame = 0; let appeal = 0;
  const home = C.W.placeIndex.get(m.home);
  for (const id of ids) if (id !== null) { fame += fameOf(C, st, id, seat).points; appeal += interest(C, st, C.works.get(id), home); }
  const q = s.total + E.fame_weight * fame;
  const draw = q + E.taste_weight * appeal;
  const repFactor = E.rep_base + E.rep_scale * m.reputation;
  const visitors = round(draw * E.visitors_per_point * repFactor * st.world.public);
  return { score: s, fame, appeal, quality: round(q), draw, repFactor, public: st.world.public, visitors, tickets: round(visitors * E.ticket) };
}

// ------------------------------------------------------------------------------------- previews

/** The price of the museum's next wing, and of every one after it: steeply more each time. */
export function wingPrices(C, st, seat) {
  const m = st.museums[seat];
  return C.CW.wings.slice(1).map((w, i) => {
    const k = i + 1;
    const plan = planFor(C, k + 1);
    const places = plan.grid.wingOf.filter((x) => x === k).length;
    return { k, name: w.name, text: w.text, cost: C.CW.wingCost(k), places, rooms: w.roomDefs.length, built: m.wings > k, next: m.wings === k };
  });
}

/** What hanging a stored work at an empty place would do to quality and visitors. */
export function previewHang(C, st, seat, work, cell) {
  const m = st.museums[seat];
  if (m.cells[cell] !== null) return null;
  const before = quality(C, st, seat);
  const cells = m.cells.slice();
  cells[cell] = work;
  const after = quality(C, st, seat, cells);
  return { work, cell, quality: after.quality - before.quality, score: after.score.total - before.score.total, fame: after.fame - before.fame, visitors: after.visitors - before.visitors, after };
}

/** The shortest path by routes from one region to another, around closed regions; null if none. */
export function route(C, st, from, to) {
  const W = C.W;
  const a = W.placeIndex.get(from); const b = W.placeIndex.get(to);
  const closed = (p) => p !== a && (st.closed[W.places[p].id] ?? -1) > st.turn;
  if (closed(b)) return null;
  const prev = new Array(W.places.length).fill(-2);
  prev[a] = -1;
  const q = [a];
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    if (p === b) break;
    for (const n of W.routes[p]) if (prev[n] === -2 && !closed(n)) { prev[n] = p; q.push(n); }
  }
  if (prev[b] === -2) return null;
  const path = [];
  for (let p = b; p !== -1; p = prev[p]) path.push(p);
  return path.reverse();
}

/** The risk of crossing from place a to b now: the route's own, plus the Risk map at b. */
export function stepRisk(C, st, a, b) {
  const base = C.CW.routeRisk.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 0.02;
  const ri = C.gb.map('Risk');
  return clamp(base + (ri === null ? 0 : st.gb.maps[ri][b]), 0, 0.95);
}

/** The turns an expedition takes, with no delays: out, digging, back. */
function plannedTurns(X, d, mode) {
  const dig = mode === 'spoils' ? X.spoils_dig : X.dig;
  let turns = 0; let at = 0; let leg = 'out'; let digLeft = 0;
  for (let guard = 0; guard < 100; guard++) {
    turns++;
    let moves = X.speed;
    if (leg === 'dig') { digLeft--; if (digLeft <= 0) leg = 'back'; continue; }
    while (moves > 0) {
      if (leg === 'out') { at++; moves--; if (at === d) { if (dig > 0) { leg = 'dig'; digLeft = dig; break; } leg = 'back'; } } else { at--; moves--; if (at === 0) return turns; }
    }
  }
  return turns;
}

/** The money GlassBox's unit rules take from a museum each turn for one unit of a kind. */
export function unitMoney(C, def) {
  const d = C.gb.unit(def);
  const res = C.res.Money;
  let v = 0;
  for (const r of C.gb.unitRules) if (r.units.includes(d)) for (const i of r.body.inputs) if (i.resource === res) v += i.amount;
  return v;
}

/** An expedition's terms and odds before it is sent: the price, the route, the time, the risk, what it may bring. */
export function expeditionPlan(C, st, seat, region, mode = 'permit') {
  const X = C.CW.expedition;
  const m = st.museums[seat];
  const W = C.W;
  if (!W.placeIndex.has(region)) return { ok: false, why: `no region ${region}` };
  if (region === m.home) return { ok: false, why: 'the museum is there already: buy at the auction instead' };
  const path = route(C, st, m.home, region);
  const pool = available(C, st).filter((w) => w.tags.place === region).length;
  if (!path) return { ok: false, why: (st.closed[region] ?? -1) > st.turn ? `${W.places[W.placeIndex.get(region)].name} is closed (until ${turnYears(C, st.closed[region])[0]})` : 'no way there now', pool };
  const d = path.length - 1;
  const spoils = mode === 'spoils';
  const cost = round((X.cost + X.step_cost * d) * (spoils ? X.spoils_cost : 1));
  let keep = 1; let onTime = 1;
  const legs = [];
  for (let i = 0; i < d; i++) legs.push([path[i], path[i + 1]]);
  for (let i = d; i > 0; i--) legs.push([path[i], path[i - 1]]);
  for (const [a, b] of legs) { keep *= 1 - stepRisk(C, st, a, b); onTime *= 1 - X.delay; }
  const finds = Math.min(spoils ? X.spoils_finds : X.finds, pool);
  const turns = plannedTurns(X, d, mode);
  const out = {
    ok: true, region, mode, path: path.map((p) => W.places[p].id), steps: d, cost, turns,
    lost: 1 - keep, delayed: 1 - onTime, finds, pool, reputation: spoils ? -X.spoils_rep * finds : 0,
    wages: round(unitMoney(C, 'expedition') * turns), max: X.max, under: m.expeditions.length,
  };
  if (m.money < cost) { out.ok = false; out.why = `it costs £${cost}; the museum has £${m.money}`; }
  if (m.expeditions.length >= X.max) { out.ok = false; out.why = `${X.max} expeditions are out already`; }
  if (!pool) { out.ok = false; out.why = 'nothing more is to be found there'; }
  return out;
}

/** A lot's estimate, the room's interest, and the odds a bid would carry it (by the room's mood, not its secrets). */
export function lotView(C, st, seat, i, amount = null) {
  const lot = st.lots[i];
  if (!lot) return null;
  const A = C.CW.auction;
  const rivals = lot.rivals.filter((r) => r.seat !== seat).map((r) => {
    const m = st.museums[r.seat];
    return { seat: r.seat, name: m.name, keen: r.likes, mean: lot.estimate * r.interest };
  });
  let win = null;
  if (amount !== null) {
    if (amount < lot.reserve) win = 0;
    else {
      win = 1;
      for (const r of rivals) {
        // A rival's ceiling is uniform in mean × (1 ± jitter); it is beaten below the bid.
        const lo = r.mean * (1 - A.jitter); const hi = r.mean * (1 + A.jitter);
        const p = hi <= lo ? (amount > r.mean ? 1 : 0) : clamp((amount - lo) / (hi - lo), 0, 1);
        win *= r.mean < lot.reserve * (1 - A.jitter) ? 1 : p;
      }
      // The other curators' sealed bids are theirs alone: the odds never read them.
    }
  }
  return { ...lot, rivalsView: rivals, bid: lot.bids[seat] ?? 0, win };
}

/** What lending a work brings: the fee each turn, the turns away, the renown. */
export function loanTerms(C, st, seat, id) {
  const L = C.CW.loan;
  const m = st.museums[seat];
  const fee = round(L.fee * valueOf(C, st, id, seat));
  const why = m.reputation < L.min_reputation ? `lenders' trust needs a reputation of ${L.min_reputation}` : m.loans.length >= L.slots ? `${L.slots} works are out on loan already` : null;
  return { ok: !why, why, fee, turns: L.turns, total: fee * L.turns, renown: L.fame, reputation: L.rep };
}

/** What selling a work brings: money now, reputation lost. */
export function saleTerms(C, st, seat, id) {
  const S = C.CW.sale;
  const pv = st.museums[seat].prov[id];
  const doubtful = pv && (pv.how === 'spoils' || pv.contested);
  return { money: round((doubtful ? S.spoils_share : S.share) * valueOf(C, st, id, seat)), reputation: -S.rep, doubtful };
}

// ------------------------------------------------------------------------------------- commands

const seatOk = (st, seat) => {
  if (!Number.isInteger(seat) || seat < 0 || seat >= st.museums.length) fail(`no museum ${seat}`);
  if (st.museums[seat].rival) fail(`${st.museums[seat].name} is a computer museum`);
};

/**
 * Applies one command of a museum's stream: { seat, type, ... }. The types: hang, takeDown, move,
 * build, bid, expedition, commission, loan, sell, return, decide, end.
 */
export function apply(C, st, cmd) {
  if (st.over) fail('the campaign is over');
  const { seat } = cmd;
  seatOk(st, seat);
  const m = st.museums[seat];
  if (st.ended[seat] && cmd.type !== 'end') fail(`${m.name} has ended this turn`);
  // While the fair is on, nothing but the fair, and hanging what the storeroom holds (free, and the plan the picks are judged on).
  if (st.fair && st.fair.open && cmd.type !== 'fair' && cmd.type !== 'hang') fail('the dealers\' fair comes first: choose a work there, or pass');
  const E = C.CW.economy;
  const pay = (k, label, amount) => {
    if (amount > m.money) fail(`${label}: £${amount}, but the museum has £${m.money}`);
    m.money -= amount;
    ledger(m, k, label, -amount);
  };
  const workIn = (id, places) => { const at = where(m, id); if (!at || !places.includes(at)) fail(`${id} is not ${places.join(' or ')} in ${m.name}`); return at; };
  const cellOk = (c) => { if (!Number.isInteger(c) || c < 0 || c >= m.cells.length) fail(`no place ${c}`); };
  switch (cmd.type) {
    case 'hang': {
      workIn(cmd.work, ['stored']);
      cellOk(cmd.cell);
      if (m.cells[cmd.cell] !== null) fail(`place ${cmd.cell} is taken`);
      m.store.splice(m.store.indexOf(cmd.work), 1);
      m.cells[cmd.cell] = cmd.work;
      break;
    }
    case 'takeDown': {
      cellOk(cmd.cell);
      const id = m.cells[cmd.cell];
      if (id === null) fail(`place ${cmd.cell} is empty`);
      pay('moves', 'Porters and joiners', E.move_cost);
      m.cells[cmd.cell] = null;
      m.store.push(id);
      break;
    }
    case 'move': {
      cellOk(cmd.from); cellOk(cmd.to);
      if (m.cells[cmd.from] === null) fail(`place ${cmd.from} is empty`);
      if (cmd.from === cmd.to) fail('a move needs two places');
      pay('moves', 'Porters and joiners', E.move_cost);
      [m.cells[cmd.from], m.cells[cmd.to]] = [m.cells[cmd.to], m.cells[cmd.from]];
      break;
    }
    case 'build': {
      if (m.wings >= C.CW.wings.length) fail('there is no wing left to build');
      const cost = C.CW.wingCost(m.wings);
      pay('wings', `Building ${C.CW.wings[m.wings].name}`, cost);
      addWing(C, m);
      break;
    }
    case 'bid': {
      const lot = st.lots[cmd.lot];
      if (!lot) fail(`no lot ${cmd.lot}`);
      const amount = Math.round(Number(cmd.amount));
      if (!Number.isFinite(amount) || amount < 0) fail('a bid is a sum of money');
      if (amount > 0 && amount < lot.reserve) fail(`the reserve is £${lot.reserve}`);
      if (amount > m.money) fail(`a bid of £${amount}, but the museum has £${m.money}`);
      if (amount) lot.bids[seat] = amount; else delete lot.bids[seat];
      break;
    }
    case 'expedition': {
      const mode = cmd.mode || 'permit';
      if (!['permit', 'spoils'].includes(mode)) fail('an expedition goes with permission (permit) or for spoils');
      const p = expeditionPlan(C, st, seat, cmd.region, mode);
      if (!p.ok) fail(`no expedition to ${cmd.region}: ${p.why}`);
      pay('expeditions', `Fitting out an expedition to ${C.W.places[C.W.placeIndex.get(cmd.region)].name}`, p.cost);
      const path = route(C, st, m.home, cmd.region);
      m.expeditions.push({ id: st.nextId++, region: cmd.region, mode, path, at: 0, leg: 'out', digLeft: 0, finds: [], cost: p.cost, turn: st.turn, eta: st.turn + p.turns, diary: [] });
      break;
    }
    case 'commission': {
      const K = C.CW.commission;
      pay('commissions', 'A commission', K.cost);
      m.commissions.push({ due: st.turn + K.turns, cost: K.cost, turn: st.turn });
      break;
    }
    case 'loan': {
      workIn(cmd.work, ['hung', 'stored']);
      const t = loanTerms(C, st, seat, cmd.work);
      if (!t.ok) fail(`no loan: ${t.why}`);
      release(st, seat, cmd.work);
      st.held[cmd.work] = seat;
      m.loans.push({ work: cmd.work, back: st.turn + t.turns, fee: t.fee });
      break;
    }
    case 'sell': {
      workIn(cmd.work, ['hung', 'stored']);
      const t = saleTerms(C, st, seat, cmd.work);
      release(st, seat, cmd.work);
      m.money += t.money;
      ledger(m, 'sales', `Sold: ${C.works.get(cmd.work).title}`, t.money);
      m.reputation = clamp(m.reputation + t.reputation, 0, 100);
      m.sold.push(cmd.work);
      sellOn(C, st, seat, cmd.work, t.money);
      break;
    }
    case 'return': {
      workIn(cmd.work, ['hung', 'stored']);
      const pv = m.prov[cmd.work];
      if (pv.how !== 'spoils' && !pv.contested) fail('only works taken as spoils, or kept after a request, are returned');
      returnWork(C, st, seat, cmd.work, C.CW.economy.return_rep ?? 5);
      break;
    }
    case 'decide': {
      const q = st.pending.find((x) => x.id === cmd.id && x.seat === seat);
      if (!q) fail(`no question ${cmd.id} for ${m.name}`);
      const d = C.decisions.find((x) => x.for === q.kind && x.name === cmd.choice);
      if (!d) fail(`no answer ${JSON.stringify(cmd.choice)} to a ${q.kind}`);
      if (!condsHold(C, st, d.conds, { seat, works: q.works })) fail(`${d.label}: not now`);
      st.pending.splice(st.pending.indexOf(q), 1);
      answer(C, st, q, d);
      break;
    }
    case 'fair': {
      const f = st.fair;
      if (!f || !f.open) fail('there is no fair now');
      const i = f.seats.indexOf(seat);
      if (i < 0) fail(`${m.name} is not at the fair`);
      if (f.chosen[seat] !== undefined) fail(`${m.name} has chosen at this pick already`);
      if (cmd.work === null || cmd.work === undefined || cmd.work === '') f.chosen[seat] = { work: null, cell: null };
      else {
        if (!f.hands[i].includes(cmd.work)) fail(`${cmd.work} is not in ${m.name}'s hand at the fair`);
        const price = fairPrice(C, st, cmd.work);
        if (price > m.money) fail(`it costs £${price}; the museum has £${m.money}`);
        const cell = cmd.cell ?? null;
        if (cell !== null) { cellOk(cell); if (m.cells[cell] !== null) fail(`place ${cell} is taken`); }
        f.chosen[seat] = { work: cmd.work, cell };
      }
      st.log.push(cmd);
      // Every curator has chosen: the pick is made, for everyone at once.
      if (f.seats.every((s) => st.museums[s].rival || f.chosen[s] !== undefined)) resolveFairPick(C, st);
      return st;
    }
    case 'end': {
      if (st.ended[seat]) fail(`${m.name} has ended this turn already`);
      st.ended[seat] = true;
      st.log.push({ seat, type: 'end' });
      if (st.ended.every(Boolean)) endTurn(C, st);
      return st;
    }
    default: fail(`unknown command ${JSON.stringify(cmd.type)}`);
  }
  st.log.push(cmd);
  return st;
}

function addWing(C, m) {
  m.wings++;
  const plan = planFor(C, m.wings);
  while (m.cells.length < plan.grid.cells.length) m.cells.push(null);
}

/** A work sold goes to a computer museum that wants it and can pay, or into private hands. */
function sellOn(C, st, seat, id, price) {
  const buyers = st.museums.map((m, s) => ({ m, s })).filter(({ m, s }) => s !== seat && m.rival && m.money >= price * 1.2);
  const likes = (m) => rivalLikes(C, m, C.works.get(id));
  buyers.sort((a, b) => likes(b.m) - likes(a.m) || b.m.money - a.m.money || a.s - b.s);
  if (buyers.length && likes(buyers[0].m) > 0) {
    const b = buyers[0];
    b.m.money -= price;
    ledger(b.m, 'auction', `Bought from ${st.museums[seat].name}`, -price);
    receive(C, st, b.s, id, { how: 'bought', from: st.museums[seat].name, price });
  } else st.gone[id] = 'sold';
}

function returnWork(C, st, seat, id, rep) {
  const m = st.museums[seat];
  release(st, seat, id);
  st.gone[id] = 'returned';
  m.returned.push(id);
  m.reputation = clamp(m.reputation + rep, 0, 100);
}

// ------------------------------------------------------------------------------------- the dealers' fair

// Each turn of a campaign with the fair, before anything else: dealers bring their stock, a hand of
// `hand` works for each museum at the fair (the curators', and the rivals' if `rivals`), drawn from
// the works nobody holds and made by the turn's end, the more likely the more the public at home
// likes them (`taste`). Everyone takes one at once, or passes; the picks are paid at the price of
// the day and hung at once or stored; the hands pass on (to the left one turn, to the right the
// next), for `picks` picks. What nobody takes goes back to the market.
// While the fair is on, a museum may only hang what its storeroom holds; a pick bound for a place
// hung meanwhile goes to the storeroom.

/** What a work costs at the fair now: its value × `markup`, less `discount` for each time its hand has been passed on. */
export function fairPrice(C, st, id) {
  const F = C.CW.fair;
  let k = F.markup;
  const passed = st.fair ? st.fair.pick : 0;
  for (let i = 0; i < passed; i++) k *= 1 - F.discount;
  return round(valueOf(C, st, id) * k);
}

/** The number of a pick at the fair, the same in every browser: the turn's picks, counted from the start. */
export const fairPickNo = (st) => (st.fair ? st.turn * st.fair.picks + st.fair.pick : null);

function dealFair(C, st) {
  const F = C.CW.fair;
  const seats = st.museums.map((m, s) => s).filter((s) => !st.museums[s].rival || F.rivals);
  const pool = available(C, st);
  const weights = pool.map((w) => 1 + F.taste * interest(C, st, w));
  let total = weights.reduce((a, b) => a + b, 0);
  const hands = seats.map(() => []);
  for (let k = 0; k < F.hand; k++) {
    for (const h of hands) {
      if (total <= 0) break;
      let r = rand(st) * total;
      let at = -1;
      for (let i = 0; i < pool.length; i++) {
        if (!weights[i]) continue;
        at = i;
        r -= weights[i];
        if (r < 0) break;
      }
      if (at < 0) break;
      total -= weights[at];
      weights[at] = 0;
      h.push(pool[at].id);
      st.held[pool[at].id] = 'fair';
    }
  }
  const picks = Math.max(1, Math.min(F.picks, F.hand));
  st.fair = { turn: st.turn, pick: 0, picks, open: true, dir: st.turn % 2 ? -1 : 1, seats, hands, chosen: {}, taken: [] };
  if (hands.every((h) => !h.length)) closeFair(st);
}

/** A rival's pick at the fair: the work it likes most that it can pay for with money to spare, while it has an empty place; or none. */
function rivalFairChoice(C, st, seat, hand) {
  const F = C.CW.fair;
  const m = st.museums[seat];
  if (!m.cells.includes(null)) return null;   // it buys only what it can hang
  let best = null;
  for (const id of hand) {
    const likes = rivalLikes(C, m, C.works.get(id));
    if (!likes) continue;
    const price = fairPrice(C, st, id);
    if (m.money < price * F.rival_margin || m.money - price < F.rival_reserve) continue;
    const v = likes * 100 + C.fame.get(id).points;
    if (!best || v > best.v) best = { work: id, cell: null, v };
  }
  return best;
}

/** Every museum's pick at once, in seat order: paid, hung or stored; then the hands pass on. */
function resolveFairPick(C, st) {
  const f = st.fair;
  const n = f.seats.length;
  const bought = new Set();
  f.seats.forEach((seat, i) => {
    const m = st.museums[seat];
    const ch = m.rival ? rivalFairChoice(C, st, seat, f.hands[i]) : f.chosen[seat];
    const row = { pick: f.pick, seat, work: null, price: 0, cell: null };
    if (ch && ch.work && f.hands[i].includes(ch.work)) {
      const id = ch.work;
      const price = fairPrice(C, st, id);
      if (price <= m.money) {
        m.money -= price;
        ledger(m, 'fair', `At the dealers' fair: ${C.works.get(id).title}`, -price);
        f.hands[i].splice(f.hands[i].indexOf(id), 1);
        delete st.held[id];
        receive(C, st, seat, id, { how: 'bought', from: 'the dealers\' fair', price });
        if (ch.cell !== null && ch.cell !== undefined && m.cells[ch.cell] === null) {
          m.store.splice(m.store.indexOf(id), 1);
          m.cells[ch.cell] = id;
          row.cell = ch.cell;
        }
        row.work = id; row.price = price;
        if (m.rival) bought.add(seat);
      }
    }
    f.taken.push(row);
  });
  for (const seat of bought) hangAll(C, st, seat);
  f.pick++;
  f.chosen = {};
  if (f.pick >= f.picks || f.hands.every((h) => !h.length)) { closeFair(st); return; }
  const h = f.hands;
  f.hands = f.seats.map((_, i) => h[(i - f.dir + n) % n]);
}

/** The fair closes: what nobody took goes back to the market. */
function closeFair(st) {
  const f = st.fair;
  for (const h of f.hands) for (const id of h) if (st.held[id] === 'fair') delete st.held[id];
  f.left = f.hands.reduce((a, h) => a + h.length, 0);
  f.hands = f.seats.map(() => []);
  f.open = false;
}

/** The fair as a museum sees it: its hand with the prices, its choice, the picks made so far. */
export function fairView(C, st, seat) {
  const f = st.fair;
  if (!f) return null;
  const m = st.museums[seat];
  const i = f.seats.indexOf(seat);
  const hand = i < 0 ? [] : f.hands[i].map((id) => {
    const price = fairPrice(C, st, id);
    return { work: id, price, ok: price <= m.money, why: price <= m.money ? null : `£${price - m.money} short` };
  });
  const n = f.seats.length;
  const to = i < 0 ? null : f.seats[(i + f.dir + n) % n];
  const from = i < 0 ? null : f.seats[(i - f.dir + n) % n];
  return { open: f.open, turn: f.turn, pick: f.pick, picks: f.picks, no: fairPickNo(st), hand, chosen: f.chosen[seat] ?? null, passTo: to, passFrom: from, taken: f.taken, seats: f.seats, left: f.left ?? null };
}

// ------------------------------------------------------------------------------------- the end of a turn

function endTurn(C, st) {
  // Questions left unanswered take their default answer.
  for (const q of st.pending.slice()) {
    const d = C.decisions.find((x) => x.for === q.kind && x.default);
    st.pending.splice(st.pending.indexOf(q), 1);
    answer(C, st, q, d);
  }
  resolveAuction(C, st);
  const shared = st.setup.players.length > 1;
  for (const [seat, m] of st.museums.entries()) {
    // Commissions due.
    for (const k of m.commissions.filter((x) => x.due <= st.turn)) {
      const w = commissioned(C, st);
      if (w) { receive(C, st, seat, w.id, { how: 'commissioned', price: k.cost }); st.cards.push(card(st, 'commission-arrives', seat, { work: w.id })); }
    }
    m.commissions = m.commissions.filter((x) => x.due > st.turn);
    // Loans: their fees, and those that come home.
    for (const l of m.loans) { m.money += l.fee; ledger(m, 'loans', `Loan fee: ${C.works.get(l.work).title}`, l.fee); }
    for (const l of m.loans.filter((x) => x.back <= st.turn + 1)) {
      m.store.push(l.work);
      m.prov[l.work].renown += C.CW.loan.fame;
      m.reputation = clamp(m.reputation + C.CW.loan.rep, 0, 100);
    }
    m.loans = m.loans.filter((x) => x.back > st.turn + 1);
    if (!shared) advanceExpeditions(C, st, seat);
  }
  // Several curators: their expeditions travel in one order, so that two bound for the same region
  // share its works first come, first served: the nearest to it first, then by seat, then the older.
  if (shared) {
    const all = st.museums.flatMap((m, seat) => m.expeditions.map((x) => ({ seat, x, left: x.leg === 'out' ? x.path.length - 1 - x.at : 0 })));
    all.sort((a, b) => a.left - b.left || a.seat - b.seat || a.x.id - b.x.id);
    for (const { seat, x } of all) advanceOne(C, st, seat, x);
    for (const m of st.museums) m.expeditions = m.expeditions.filter((x) => x.leg !== 'home' && x.leg !== 'lost');
  }
  for (const [seat, m] of st.museums.entries()) if (m.rival) rivalTurn(C, st, seat);
  economy(C, st);
  st.turn++;
  if (st.turn >= C.CW.turns) { st.over = true; st.year = C.CW.end; st.final = assess(C, st); return; }
  st.year = turnYears(C, st.turn)[0];
  st.ended = st.museums.map((m) => m.rival !== null);
  startTurn(C, st);
}

/** The start of a turn: its events, then the lots on offer, then (if the campaign has it) the dealers' fair. */
function startTurn(C, st) {
  st.lotFilter = null;
  runEvents(C, st);
  drawLots(C, st);
  st.vogue = vogue(C, st);
  if (st.setup.fair) dealFair(C, st);
}

function commissioned(C, st) {
  const K = C.CW.commission;
  const pool = available(C, st);
  let xs = pool.filter((w) => (w.year_end ?? w.year) >= st.year - K.window);
  if (!xs.length) xs = pool.filter((w) => w.year >= K.latest);   // the data's latest works, standing in for new art
  if (!xs.length) xs = pool;
  return drawFrom(st, xs);
}

/** How much a computer museum likes a work: the number of its liked tags the work carries. */
function rivalLikes(C, m, w) {
  const r = C.CW.rivals.find((x) => x.id === m.rival);
  if (!r) return 0;
  return r.likes.filter((t) => { const [f, v] = t.split(':'); return w.tags[f] === v; }).length;
}

function drawLots(C, st) {
  const A = C.CW.auction;
  st.lots = [];
  for (let i = 0; i < A.lots; i++) {
    let pool = available(C, st);
    if (st.lotFilter) { const f = pool.filter((w) => passes(w, st.lotFilter)); if (f.length) pool = f; }
    const w = drawFrom(st, pool);
    if (!w) break;
    st.held[w.id] = 'lot';
    const estimate = valueOf(C, st, w.id);
    const rivals = [];
    st.museums.forEach((m, seat) => {
      if (!m.rival) return;
      const likes = rivalLikes(C, m, w);
      const interest = (A.interest + A.like * likes) * C.CW.rivals.find((r) => r.id === m.rival).bid;
      const max = round(estimate * interest * (1 + A.jitter * (rand(st) * 2 - 1)));
      rivals.push({ seat, likes, interest, max });
    });
    st.lots.push({ work: w.id, estimate, reserve: round(estimate * A.reserve), rivals, bids: {} });
  }
}

function resolveAuction(C, st) {
  const A = C.CW.auction;
  for (const lot of st.lots) {
    const bids = [];
    for (const [s, amount] of Object.entries(lot.bids)) {
      const seat = Number(s);
      if (amount >= lot.reserve && amount <= st.museums[seat].money) bids.push({ seat, amount });
    }
    for (const r of lot.rivals) {
      const amount = Math.min(r.max, st.museums[r.seat].money);
      if (amount >= lot.reserve) bids.push({ seat: r.seat, amount });
    }
    bids.sort((a, b) => b.amount - a.amount || st.museums[b.seat].reputation - st.museums[a.seat].reputation || a.seat - b.seat);
    delete st.held[lot.work];
    lot.result = null;
    if (!bids.length) { lot.result = { seat: null }; continue; }
    const win = bids[0];
    const price = Math.min(win.amount, Math.max(lot.reserve, bids[1] ? bids[1].amount + round(A.increment * lot.estimate) : lot.reserve));
    const m = st.museums[win.seat];
    m.money -= price;
    ledger(m, 'auction', `At auction: ${C.works.get(lot.work).title}`, -price);
    receive(C, st, win.seat, lot.work, { how: 'bought', from: 'auction', price });
    lot.result = { seat: win.seat, price, bids: bids.length };
    st.cards.push(card(st, 'auction-result', null, { work: lot.work, museum: win.seat, price }));
  }
  st.lastLots = st.lots;
  st.lots = [];
}

function advanceExpeditions(C, st, seat) {
  const m = st.museums[seat];
  for (const x of m.expeditions.slice()) advanceOne(C, st, seat, x);
  m.expeditions = m.expeditions.filter((x) => x.leg !== 'home' && x.leg !== 'lost');
}

/** One expedition's season: digging, or its moves along the route (each with its risk and delays). */
function advanceOne(C, st, seat, x) {
  const m = st.museums[seat];
  const X = C.CW.expedition;
  const W = C.W;
  let moves = X.speed;
  if (x.leg === 'dig') {
    // Digging takes the turn; the last turn of it, the finds are packed.
    x.digLeft--;
    if (x.digLeft > 0) x.diary.push({ turn: st.turn, at: x.path[x.at], what: 'dig' });
    else collect(C, st, x);
    return;
  }
  while (moves > 0 && x.leg !== 'home') {
    const from = x.path[x.at];
    const to = x.path[x.leg === 'out' ? x.at + 1 : x.at - 1];
    if (rand(st) < stepRisk(C, st, from, to)) {
      x.leg = 'lost';
      for (const id of x.finds) { delete st.held[id]; st.gone[id] = 'lost'; }
      m.lostWorks += x.finds.length;
      x.diary.push({ turn: st.turn, at: to, what: 'lost' });
      st.cards.push(card(st, 'expedition-lost', seat, { region: x.region, place: W.places[to].id, n: x.finds.length }));
      break;
    }
    if (rand(st) < X.delay) { x.diary.push({ turn: st.turn, at: from, what: 'delayed' }); x.eta++; break; }
    x.at += x.leg === 'out' ? 1 : -1;
    moves--;
    x.diary.push({ turn: st.turn, at: to, what: 'moved' });
    if (x.leg === 'out' && x.at === x.path.length - 1) {
      const dig = x.mode === 'spoils' ? X.spoils_dig : X.dig;
      if (dig > 0) { x.leg = 'dig'; x.digLeft = dig; break; }
      collect(C, st, x);
    } else if (x.leg === 'back' && x.at === 0) {
      x.leg = 'home';
      const prov = x.mode === 'spoils' ? 'spoils' : 'excavated';
      for (const id of x.finds) { delete st.held[id]; receive(C, st, seat, id, { how: prov, from: x.region }); }
      if (x.mode === 'spoils') m.reputation = clamp(m.reputation - X.spoils_rep * x.finds.length, 0, 100);
      const tm = C.gb.map(tasteMap('place', x.region));
      if (tm !== null) st.gb.maps[tm][W.placeIndex.get(m.home)] += X.emit;
      st.cards.push(card(st, x.mode === 'spoils' ? 'expedition-spoils' : 'expedition-home', seat, { region: x.region, n: x.finds.length, works: x.finds.slice() }));
    }
  }
}

function collect(C, st, x) {
  const X = C.CW.expedition;
  const n = x.mode === 'spoils' ? X.spoils_finds : X.finds;
  for (let i = 0; i < n; i++) {
    const w = drawFrom(st, available(C, st).filter((v) => v.tags.place === x.region));
    if (!w) break;
    st.held[w.id] = 'expedition';
    x.finds.push(w.id);
  }
  x.leg = 'back';
  x.diary.push({ turn: st.turn, at: x.path[x.at], what: 'found', n: x.finds.length });
  // Taking spoils makes the region dangerous: its Risk map rises with every work taken.
  if (x.mode === 'spoils' && X.spoils_heat) {
    const ri = C.gb.map('Risk');
    const p = x.path[x.at];
    st.gb.maps[ri][p] = Math.min(C.gb.maps[ri].max, st.gb.maps[ri][p] + X.spoils_heat * x.finds.length);
  }
}

/** The season's economy: quality and visitors, tickets; then a GlassBox tick (upkeep, taste). */
function economy(C, st) {
  const { gb, CW, W, res } = C;
  const s = st.gb;
  sync(gb, s, W.places.length);
  for (const [seat, m] of st.museums.entries()) {
    const q = quality(C, st, seat);
    m.quality = q.quality;
    m.visitors = q.visitors;
    m.visitorsTotal += q.visitors;
    m.money += q.tickets;
    ledger(m, 'tickets', `Visitors: ${q.visitors.toLocaleString('en')}`, q.tickets);
    if (m.rival) { const st2 = CW.rivalRules.stipend; m.money += st2; ledger(m, 'patron', 'The patron\'s allowance', st2); }
    // The exhibited works raise their tags' taste at the museum's home.
    const home = W.placeIndex.get(m.home);
    for (const id of m.cells) {
      if (id === null) continue;
      const w = C.works.get(id);
      for (const t of C.tagMaps) if (t.map !== null && w.tags[t.facet] === t.value) s.maps[t.map][home] += CW.taste.exhibit;
    }
  }
  // GlassBox: the world's account (0) and each museum's (seat + 1); the units, rebuilt.
  s.accounts[0][res.Public] = st.world.public;
  s.accounts[0][res.Prices] = st.world.prices;
  s.units = [];
  const expected = st.museums.map(() => 0);
  const moneyRules = gb.unitRules.map((r) => r.body.inputs.filter((i) => i.resource === res.Money).reduce((a, b) => a + b.amount, 0));
  const byUnit = gb.rulesByUnit();
  const unit = (def, place, seat) => {
    const d = gb.unit(def);
    addUnit(gb, s, d, place, seat + 1);
    for (const ri of byUnit[d]) expected[seat] += moneyRules[ri];
  };
  for (const [seat, m] of st.museums.entries()) {
    const a = s.accounts[seat + 1];
    a[res.Money] = m.money; a[res.Reputation] = m.reputation; a[res.Visitors] = m.visitors; a[res.Quality] = m.quality;
    a[res.Public] = st.world.public; a[res.Prices] = st.world.prices;
    const home = W.placeIndex.get(m.home);
    unit('museum', home, seat);
    // The k-th wing is k `wing` units: every wing costs more to keep than the one before.
    for (let k = 0; k < m.wings; k++) for (let j = 0; j <= k; j++) unit('wing', home, seat);
    for (const id of m.cells) if (id !== null) unit('exhibited', home, seat);
    for (let i = 0; i < m.store.length; i++) unit('stored', home, seat);
    for (let i = 0; i < m.loans.length; i++) unit('loaned', home, seat);
    for (const x of m.expeditions) unit('expedition', x.path[x.at], seat);
  }
  for (let i = 0; i < CW.taste.steps; i++) step(gb, W.routes, s);
  // Read back, and the season's accounts from GlassBox's ledger of flows.
  const nr = gb.resources.length;
  st.world.public = s.accounts[0][res.Public];
  st.world.prices = s.accounts[0][res.Prices];
  for (const [seat, m] of st.museums.entries()) {
    const a = s.accounts[seat + 1];
    gb.unitRules.forEach((r, ri) => {
      const d = s.flows[ri][(seat + 1) * nr + res.Money];
      if (Math.abs(d) > 1e-9) ledger(m, 'upkeep', r.name, d);
    });
    const paid = m.money - a[res.Money];
    m.money = round(a[res.Money]);
    m.reputation = clamp(round(a[res.Reputation]), 0, 100);
    if (expected[seat] - paid > 0.5) {
      m.reputation = clamp(m.reputation - CW.economy.unpaid_rep, 0, 100);
      ledger(m, 'unpaid', 'Wages and bills unpaid', 0);
      m.unpaid = round(expected[seat] - paid);
    } else m.unpaid = 0;
    if (m.reputation < CW.economy.rep_rest) m.reputation = Math.min(CW.economy.rep_rest, m.reputation + CW.economy.rep_recover);
    settle(C, st, m, false);
  }
}

/** The museum's books for the turn just ended. */
function settle(C, st, m, start) {
  if (start) { m.books = []; m.ledger = []; return; }
  const items = m.ledger.slice();
  m.books.push({ turn: st.turn, year: st.year, items, money: m.money, reputation: m.reputation, visitors: m.visitors, quality: m.quality, unpaid: m.unpaid || 0 });
  m.ledger = [];
}

// ------------------------------------------------------------------------------------- computer museums

/** A computer museum's turn: buy what it likes when it can, hang greedily, build when rich. */
function rivalTurn(C, st, seat) {
  const m = st.museums[seat];
  const R = C.CW.rivalRules;
  const tries = 1 + (m.money > 2000 ? 1 : 0) + (m.money > 5000 ? 1 : 0);
  for (let t = 0; t < tries; t++) {
    if (!(rand(st) < R.buy)) continue;
    const pool = available(C, st);
    const liked = pool.filter((w) => rivalLikes(C, m, w) > 0);
    const w = drawFrom(st, liked.length ? liked : pool);
    if (w) {
      const price = valueOf(C, st, w.id);
      if (m.money >= price * 1.2) { m.money -= price; ledger(m, 'auction', `Bought: ${w.title}`, -price); receive(C, st, seat, w.id, { how: 'bought', from: 'a dealer', price }); }
    }
  }
  if (m.wings < C.CW.wings.length && !m.cells.includes(null) && m.money >= C.CW.wingCost(m.wings) * R.wing_margin) {
    const cost = C.CW.wingCost(m.wings);
    m.money -= cost;
    ledger(m, 'wings', `Building ${C.CW.wings[m.wings].name}`, -cost);
    addWing(C, m);
  }
  hangAll(C, st, seat);
}

/** Hangs stored works, the most famous first, each where it scores most, while there are places. */
function hangAll(C, st, seat) {
  const m = st.museums[seat];
  const order = m.store.slice().sort((a, b) => C.fame.get(b).points - C.fame.get(a).points || (a < b ? -1 : 1));
  for (const id of order) {
    if (!m.cells.includes(null)) break;
    const P = planFor(C, m.wings);
    const opts = { goals: st.goals, vogue: st.vogue };
    const ws = m.cells.map((x) => (x === null ? null : C.works.get(x)));
    const base = score(P.world, ws, opts).total;
    let best = null;
    for (let c = 0; c < ws.length; c++) {
      if (ws[c] !== null) continue;
      ws[c] = C.works.get(id);
      const v = score(P.world, ws, opts).total - base;
      ws[c] = null;
      if (!best || v > best.v) best = { c, v };
    }
    m.store.splice(m.store.indexOf(id), 1);
    m.cells[best.c] = id;
  }
}

// ------------------------------------------------------------------------------------- events

/** A card for the timeline: an event's text, filled in later from the texts file. */
const card = (st, id, seat, vars = {}) => ({ id, turn: st.turn, year: st.year, seat, vars, fiction: st.timeline === 'random' });

function quantity(C, st, q, seat) {
  const m = seat === null || seat === undefined ? null : st.museums[seat];
  switch (q) {
    case 'year': return st.year;
    case 'turn': return st.turn;
    case 'turnsLeft': return C.CW.turns - 1 - st.turn;
    case 'public': return st.world.public;
    case 'prices': return st.world.prices;
    case 'money': return m.money;
    case 'reputation': return m.reputation;
    case 'visitors': return m.visitors;
    case 'quality': return m.quality;
    case 'wings': return m.wings;
    case 'works': return m.cells.filter(Boolean).length + m.store.length + m.loans.length;
    case 'exhibited': return m.cells.filter(Boolean).length;
    case 'stored': return m.store.length;
    case 'loans': return m.loans.length;
    case 'expeditions': return m.expeditions.length;
    case 'spoils': return heldIds(m).filter((id) => m.prov[id].how === 'spoils').length;
    case 'contested': return heldIds(m).filter((id) => m.prov[id].contested).length;
    case 'sold': return m.sold.length;
    case 'returned': return m.returned.length;
    default: throw new CampaignError(`no quantity ${q}`);
  }
}

const heldIds = (m) => [...m.cells.filter(Boolean), ...m.store, ...m.loans.map((l) => l.work)];

function condsHold(C, st, conds, ctx) {
  for (const c of conds) {
    switch (c.t) {
      case 'chance': if (!(rand(st) < c.p)) return false; break;
      case 'q': if (!cmpTest(c.cmp, quantity(C, st, c.q, ctx.seat), c.value)) return false; break;
      case 'map': {
        const mi = C.gb.map(c.map);
        const at = c.at ? C.W.placeIndex.get(c.at) : ctx.place;
        if (!cmpTest(c.cmp, mi === null ? 0 : st.gb.maps[mi][at], c.value)) return false;
        break;
      }
      case 'closed': if (!((st.closed[c.place] ?? -1) > st.turn)) return false; break;
      case 'open': if ((st.closed[c.place] ?? -1) > st.turn) return false; break;
      case 'fired': if (!st.fired[c.event]) return false; break;
      case 'notFired': if (st.fired[c.event]) return false; break;
      case 'timeline': if (st.timeline !== c.mode) return false; break;
      case 'holds': {
        const m = st.museums[ctx.seat];
        const n = heldIds(m).filter((id) => passes(C.works.get(id), c.filter) && provOk(m, id, c.filter)).length;
        if (!cmpTest(c.cmp, n, c.value)) return false;
        break;
      }
      case 'afford': if (st.museums[ctx.seat].money < priceOf(C, st, ctx.works || [], c.k)) return false; break;
      case 'rival': if (!st.museums[ctx.seat].rival) return false; break;
      case 'player': if (st.museums[ctx.seat].rival) return false; break;
      default: throw new CampaignError(`unknown condition ${c.t}`);
    }
  }
  return true;
}

/** What a share of some works' market value comes to. */
const priceOf = (C, st, ids, k) => round(k * ids.reduce((a, id) => a + valueOf(C, st, id), 0));

const provOk = (m, id, f) => !f.prov || (f.prov === 'spoils' ? m.prov[id].how === 'spoils' : m.prov[id].contested);

/** Runs the events of a turn: history first (by date), then the world's, then each museum's. */
function runEvents(C, st) {
  const [, last] = turnYears(C, st.turn);
  // A dated event's turn is the first whose years reach its date, once the event it comes after
  // has fired; it is considered then (for each museum) and never again.
  const due = (e) => e.year === null || (!st.passed[e.name] && st.years[e.name] <= last && (!e.after || st.fired[e.after]));
  const ordered = C.events.slice().sort((a, b) => (a.year === null) - (b.year === null) || (st.years[a.name] ?? 0) - (st.years[b.name] ?? 0));
  const considered = new Set();
  const groups = new Set();
  // The world's events; again while one fires, so that an event can follow its cause in the same turn.
  for (let pass = 0; pass < 4; pass++) {
    let fired = false;
    for (const e of ordered) {
      if (e.scope !== 'world' || (e.once && st.fired[e.name]) || considered.has(e.name) || !due(e)) continue;
      if (e.year === null && pass > 0) continue;
      if (e.group && groups.has(e.group)) continue;
      if (e.year !== null) considered.add(e.name);
      const ctx = { seat: null, place: C.W.home, event: e, vars: {} };
      if (!condsHold(C, st, e.conds, ctx)) continue;
      if (e.group) groups.add(e.group);
      st.fired[e.name] = (st.fired[e.name] || 0) + 1;
      fired = true;
      effects(C, st, e, ctx);
    }
    if (!fired) break;
  }
  const museumDue = ordered.filter((e) => e.scope === 'museum' && due(e));
  st.museums.forEach((m, seat) => {
    const gs = new Set();
    for (const e of museumDue) {
      const key = `${e.name}@${seat}`;
      if (e.once && st.fired[key]) continue;
      if (e.group && gs.has(e.group)) continue;
      const ctx = { seat, place: C.W.placeIndex.get(m.home), event: e, vars: { museum: seat } };
      if (!condsHold(C, st, e.conds, ctx)) continue;
      if (e.group) gs.add(e.group);
      st.fired[key] = (st.fired[key] || 0) + 1;
      st.fired[e.name] = (st.fired[e.name] || 0) + 1;
      effects(C, st, e, ctx);
    }
  });
  for (const e of museumDue) if (e.year !== null) considered.add(e.name);
  for (const name of considered) st.passed[name] = true;
}

/** An event's (or a decision's) effects, in order. One that finds nothing to act on stops the rest. */
function effects(C, st, block, ctx) {
  const W = C.W;
  const museumsOf = () => (ctx.seat === null || ctx.seat === undefined ? st.museums.map((_, s) => s) : [ctx.seat]);
  for (const x of block.effects) {
    switch (x.t) {
      case 'stat': {
        if (x.stat === 'public' || x.stat === 'prices') { st.world[x.stat] = op(st.world[x.stat], x.op, x.value); break; }
        for (const s of museumsOf()) {
          const m = st.museums[s];
          const before = m[x.stat];
          m[x.stat] = x.stat === 'reputation' ? clamp(round(op(before, x.op, x.value)), 0, 100) : Math.max(0, round(op(before, x.op, x.value)));
          if (x.stat === 'money') ledger(m, 'events', block.label, m.money - before);
        }
        break;
      }
      case 'map': {
        const mi = C.gb.map(x.map);
        const at = x.at ? W.placeIndex.get(x.at) : ctx.place;
        const v = st.gb.maps[mi];
        if (x.op === 'add' && x.radius > 0) { for (const [p, d] of aroundPlaces(W.routes, at, x.radius)) v[p] += x.value / (1 + d); } else v[at] = Math.max(0, op(v[at], x.op, x.value));
        break;
      }
      case 'close': st.closed[x.place] = Math.max(st.closed[x.place] ?? -1, st.turn + x.turns); ctx.vars.region = x.place; break;
      case 'open': delete st.closed[x.place]; break;
      case 'lot': st.lotFilter = x.filter; break;
      case 'gift': {
        const got = [];
        for (let i = 0; i < x.n; i++) {
          const w = drawFrom(st, available(C, st).filter((v) => passes(v, x.filter)));
          if (!w) break;
          receive(C, st, ctx.seat, w.id, { how: 'gift', from: block.name });
          got.push(w.id);
        }
        if (!got.length) return;
        ctx.vars.work = got[0]; ctx.vars.works = got; ctx.vars.n = got.length;
        if (st.museums[ctx.seat].rival) hangAll(C, st, ctx.seat);
        break;
      }
      case 'offer': {
        const got = [];
        for (let i = 0; i < x.n; i++) {
          const w = drawFrom(st, available(C, st).filter((v) => passes(v, x.filter)));
          if (!w) break;
          st.held[w.id] = 'offer';
          got.push(w.id);
        }
        if (!got.length) return;
        ctx.vars.work = got[0]; ctx.vars.works = got; ctx.vars.n = got.length;
        ask(C, st, ctx, x.kind, got, block);
        break;
      }
      case 'request': {
        const m = st.museums[ctx.seat];
        const asked = new Set(st.pending.flatMap((q) => (q.seat === ctx.seat ? q.works : [])));
        const xs = [...m.cells.filter(Boolean), ...m.store].filter((id) => !asked.has(id) && passes(C.works.get(id), x.filter) && provOk(m, id, x.filter));
        const id = drawFrom(st, xs);
        if (!id) return;
        ctx.vars.work = id; ctx.vars.region = C.works.get(id).tags.place;
        ask(C, st, ctx, 'request', [id], block);
        break;
      }
      case 'accept': {
        for (const id of ctx.works) { delete st.held[id]; receive(C, st, ctx.seat, id, { how: x.prov, from: ctx.event?.name }); }
        if (st.museums[ctx.seat].rival) hangAll(C, st, ctx.seat);
        break;
      }
      case 'buy': {
        const m = st.museums[ctx.seat];
        const price = priceOf(C, st, ctx.works, x.k);
        if (price > m.money) throw new CampaignError(`it costs £${price}; ${m.name} has £${m.money}`);
        m.money -= price;
        ledger(m, 'auction', block.label, -price);
        for (const id of ctx.works) { delete st.held[id]; receive(C, st, ctx.seat, id, { how: x.prov, from: ctx.event?.name, price: round(price / ctx.works.length) }); }
        if (m.rival) hangAll(C, st, ctx.seat);
        break;
      }
      case 'return': for (const id of ctx.works) if (where(st.museums[ctx.seat], id) && where(st.museums[ctx.seat], id) !== 'loaned') returnWork(C, st, ctx.seat, id, 0); break;
      case 'contest': for (const id of ctx.works) if (st.museums[ctx.seat].prov[id]) st.museums[ctx.seat].prov[id].contested = true; break;
      case 'raise': st.cards.push(card(st, x.id, ctx.seat ?? null, { ...ctx.vars })); break;
      case 'log': break;
      default: throw new CampaignError(`unknown effect ${x.t}`);
    }
  }
}

const op = (a, o, v) => (o === 'add' ? a + v : o === 'mul' ? a * v : v);

function aroundPlaces(graph, place, radius) {
  const out = [[place, 0]];
  const seen = new Set([place]);
  for (let i = 0; i < out.length; i++) {
    const [p, d] = out[i];
    if (d >= radius) continue;
    for (const q of graph[p]) if (!seen.has(q)) { seen.add(q); out.push([q, d + 1]); }
  }
  return out;
}

/** An event asks a museum a question: the player answers it this turn; a computer museum at once. */
function ask(C, st, ctx, kind, works, block) {
  const q = { id: st.nextId++, seat: ctx.seat, kind, works, event: block.name, turn: st.turn, vars: { ...ctx.vars } };
  if (st.museums[ctx.seat].rival) { answer(C, st, q, choose(C, st, q)); return; }
  st.pending.push(q);
}

/** The computer's answer: the highest weight among the answers whose conditions hold. */
export function choose(C, st, q) {
  let best = null; let bestW = -Infinity;
  for (const d of C.decisions.filter((x) => x.for === q.kind)) {
    if (!condsHold(C, st, d.conds.filter((c) => c.t !== 'chance'), { seat: q.seat, works: q.works })) continue;
    let w = 0;
    for (const x of d.weights) w += x.q ? x.k * quantity(C, st, x.q, q.seat) : x.k;
    if (w > bestW) { best = d; bestW = w; }
  }
  return best || C.decisions.find((x) => x.for === q.kind && x.default);
}

function answer(C, st, q, d) {
  const ctx = { seat: q.seat, place: C.W.placeIndex.get(st.museums[q.seat].home), works: q.works, vars: { ...q.vars, answer: d.name }, event: C.eventByName.get(q.event) };
  q.answer = d.name;
  effects(C, st, d, ctx);
  // Works offered and not taken go back where they were.
  for (const id of q.works) if (st.held[id] === 'offer') delete st.held[id];
  st.answered = st.answered || [];
  st.answered.push({ id: q.id, seat: q.seat, kind: q.kind, works: q.works, answer: d.name, turn: st.turn, event: q.event });
}

/** The questions waiting for a museum, with the answers it may give now. */
export function questions(C, st, seat) {
  return st.pending.filter((q) => q.seat === seat).map((q) => ({
    ...q,
    value: priceOf(C, st, q.works, 1),
    choices: C.decisions.filter((d) => d.for === q.kind).map((d) => ({ name: d.name, label: d.label, default: d.default, ok: condsHold(C, st, d.conds.filter((c) => c.t !== 'chance'), { seat, works: q.works }), effects: d.effects.map((e) => e.src).filter(Boolean), price: d.effects.filter((e) => e.t === 'buy').reduce((a, e) => a + priceOf(C, st, q.works, e.k), 0) })),
  }));
}

// ------------------------------------------------------------------------------------- the end

/** The final assessment: each museum's quality, visitors, reputation, breadth, money; the standing and the ranking. */
export function assess(C, st) {
  const F = C.CW.final;
  const rows = st.museums.map((m, seat) => {
    const ids = heldIds(m);
    const cultures = new Set(ids.map((id) => C.works.get(id).tags.culture)).size;
    const kinds = new Set(ids.map((id) => C.works.get(id).tags.type)).size;
    const q = quality(C, st, seat).quality;
    const parts = {
      quality: F.quality * q,
      visitors: F.visitors * m.visitorsTotal,
      reputation: F.reputation * m.reputation,
      breadth: F.breadth * (cultures + kinds),
      money: F.money * m.money,
    };
    const standing = round(Object.values(parts).reduce((a, b) => a + b, 0));
    let rank = null;
    for (const r of C.CW.ranks) if (standing >= r.at) rank = r.name;
    return { seat, name: m.name, rival: m.rival, quality: q, visitors: m.visitorsTotal, reputation: m.reputation, cultures, kinds, works: ids.length, money: m.money, wings: m.wings, spoils: ids.filter((id) => m.prov[id].how === 'spoils').length, sold: m.sold.length, returned: m.returned.length, parts, standing, rank };
  });
  const sorted = rows.slice().sort((a, b) => b.standing - a.standing || a.seat - b.seat);
  sorted.forEach((r, i) => { r.place = i + 1; });
  return sorted;
}

// ------------------------------------------------------------------------------------- saves

export function replay(C, setup, log) {
  const st = newCampaign(C, setup);
  for (const cmd of log) apply(C, st, cmd);
  return st;
}

export const save = (st) => ({ engine: 'opencurator', mode: 'campaign', version: CAMPAIGN_VERSION, game: st.game, setup: st.setup, log: st.log });
export const commandsOf = (st, seat) => st.log.filter((c) => c.seat === seat);
export { QUANTITIES };

// ------------------------------------------------------------------------------------- texts

const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));

/** A timeline card's title and text, from the game's texts file (its fiction in a randomised timeline). */
export function cardText(C, st, c) {
  const t = C.K.texts.events?.[c.id] || { title: c.id, text: '' };
  const v = c.fiction && t.fiction ? t.fiction : t;
  const x = c.vars || {};
  const W = C.W;
  const seat = x.museum ?? c.seat;
  const regionName = (id) => (id && W.placeIndex.has(id) ? W.places[W.placeIndex.get(id)].name : id);
  const w = x.work ? C.works.get(x.work) : null;
  const vars = {
    work: w ? w.title : undefined, maker: w ? w.maker : undefined, region: regionName(x.region), place: regionName(x.place),
    museum: seat !== null && seat !== undefined ? st.museums[seat]?.name : undefined, n: x.n, price: x.price,
  };
  return { title: fill(v.title, vars), text: fill(v.text, vars) };
}

/** The epilogue of a museum at the end: a line for each part of the texts' `endings`, the first whose `when` holds. */
export function epilogue(C, st, seat) {
  const E = C.K.texts.endings;
  if (!E) return [];
  const rows = st.final || assess(C, st);
  const r = rows.find((x) => x.seat === seat);
  const first = rows[0].seat === seat ? rows[1] : rows[0];
  const facts = { place: r.place, reputation: r.reputation, spoils: r.spoils, returned: r.returned, sold: r.sold, wings: r.wings, cultures: r.cultures, works: r.works, quality: r.quality, visitors: r.visitors, money: r.money };
  const holds = (when = {}) => Object.entries(when).every(([k, v]) => {
    const m = /^(.*?)(AtLeast|Below)?$/.exec(k);
    const f = facts[m[1]];
    if (f === undefined) throw new CampaignError(`endings: no fact ${JSON.stringify(m[1])} (${Object.keys(facts).join(', ')})`);
    return m[2] === 'AtLeast' ? f >= v : m[2] === 'Below' ? f < v : f === v;
  });
  const vars = { museum: r.name, first: first ? first.name : '', cultures: r.cultures, extra: r.wings - 1, rank: r.rank, visitors: r.visitors.toLocaleString('en') };
  return Object.entries(E).map(([part, xs]) => {
    const x = xs.find((e) => holds(e.when));
    return x ? { part, text: fill(x.text, vars) } : null;
  }).filter(Boolean);
}
