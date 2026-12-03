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
import { passes, QUANTITIES, parseFilter } from './script.js';
import { cmpTest } from './glassbox.js';
import * as L from './long.js';
const LONG = L;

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
    long: !!CW.long,
  };
  C.valueOfNow = (st, id, seat) => valueOf(C, st, id, seat);
  if (C.long) C.unescoFilters = list(CW.claims.unesco).map((t) => parseFilter(t, W, 'campaign.claims.unesco'));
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

/** The years a turn spans: [first, last] (from the state's own start, in a long campaign). */
export function turnYears(C, turn, st = null) {
  const a = (st && st.start !== undefined ? st.start : C.CW.start) + turn * C.CW.years;
  return [a, C.CW.end === null ? a + C.CW.years - 1 : Math.min(a + C.CW.years - 1, C.CW.end - 1)];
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
  // The long campaign begins in one of its starts' years.
  const start = C.long ? L.startOf(C, opts.start) : null;
  if (C.long && !start) fail(`no start ${JSON.stringify(opts.start)}: ${CW.starts.map((x) => x.id).join(', ')}`);
  const st = {
    engine: 'opencurator', mode: 'campaign', version: CAMPAIGN_VERSION, game: W.id,
    seed, rng: seedFrom(`${seed}/campaign`), timeline, turn: 0, year: CW.start, over: false,
    museums: [], world: { public: 1, prices: 1 }, goals: [], vogue: [], closed: {}, lots: [], lotFilter: null,
    pending: [], cards: [], fired: {}, passed: {}, years: {}, held: {}, gone: {}, ended: [], nextId: 1, log: [], final: null,
  };
  st.setup = { seed, players: names, timeline, rivals: nRivals };
  // The dealers' fair: only in a campaign that has it, so that one without plays as it always did.
  if (opts.fair) st.setup.fair = true;
  if (C.long) st.setup.start = start.id;
  const base = planFor(C, 1);
  const museum = (name, home, money, reputation, rival) => ({
    name, home, rival, money, reputation, wings: 1, cells: new Array(base.grid.cells.length).fill(null), store: [], loans: [], expeditions: [], commissions: [],
    prov: {}, sold: [], returned: [], lostWorks: 0, quality: 0, visitors: 0, visitorsTotal: 0, ledger: [], books: [], bids: {},
  });
  for (const n of names) st.museums.push(museum(n, W.museum.home, start ? start.money : CW.campaign.money, start ? start.reputation : CW.campaign.reputation, null));
  for (const r of CW.rivals.slice(0, nRivals)) st.museums.push(museum(r.name, r.home, start && start.rival_money !== null ? start.rival_money : r.money, r.reputation, r.id));
  if (C.long) L.setupLong(C, st, start);
  st.ended = st.museums.map((m) => m.rival !== null);
  st.goals = shuffle(st, W.goals.map((g) => g.id)).slice(0, Math.min(CW.campaign.goals, W.goals.length));
  // The random timeline: the dated events' years dealt among them, chains kept in order.
  const dated = C.events.filter((e) => e.year !== null);
  if (C.long) L.datedYears(C, st, dated, timeline, shuffle);
  else if (timeline === 'random') {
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
  // The founding collections (in a long campaign, a start's: acquired over the years before it).
  if (C.long) L.found(C, st, start, helpers(C, st));
  else st.museums.forEach((m, seat) => {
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
  const [, last] = turnYears(C, st.turn, st);
  const out = [];
  const away = st.away || null;
  // Each work's year, in the order of the works, found once: the year is the cheapest test.
  const ye = C.yearEnd || (C.yearEnd = C.order.map((id) => { const w = C.works.get(id); return w.year_end ?? w.year; }));
  const { held, gone } = st;
  for (let i = 0; i < ye.length; i++) {
    if (ye[i] > last) continue;
    const id = C.order[i];
    if (id in held || id in gone) continue;
    if (away && away[id] > st.turn) continue;
    out.push(C.works.get(id));
  }
  return out;
}

/** A work comes into a museum's storeroom, with its provenance. */
export function receive(C, st, seat, id, prov) {
  const m = st.museums[seat];
  st.held[id] = seat;
  m.store.push(id);
  m.prov[id] = { how: prov.how, turn: st.turn, year: st.year, from: prov.from ?? null, price: prov.price ?? null, contested: false, renown: 0, ...(st.long ? L.acquired(C, st, id, prov.how) : {}), ...(prov.extra || {}) };
}

/** A work leaves a museum (wherever it is in it). */
export function release(st, seat, id) {
  const m = st.museums[seat];
  const c = m.cells.indexOf(id);
  if (c >= 0) m.cells[c] = null;
  const s = m.store.indexOf(id);
  if (s >= 0) m.store.splice(s, 1);
  delete st.held[id];
}

export const where = (m, id) => (m.cells.includes(id) ? 'hung' : m.store.includes(id) ? 'stored' : m.loans.some((l) => l.work === id) ? 'loaned' : null);
export const ledger = (m, k, label, amount) => { if (amount) m.ledger.push({ k, label, amount: round(amount) }); };

// ------------------------------------------------------------------------------------- what things are worth

/** A work's fame: the data's (maker, Wikidata, age, rarity) and the renown it has gained in a museum. */
export function fameOf(C, st, id, seat = null) {
  const f = C.fame.get(id);
  const renown = seat !== null ? st.museums[seat].prov[id]?.renown || 0 : 0;
  return { points: f.points + renown, why: renown ? [...f.why, { k: 'renown', points: renown, text: 'renown from its loans' }] : f.why };
}

/** How much the public at a place likes a work's tags: the taste maps, summed over its facets. */
export function interest(C, st, w, place = C.W.home) {
  // The maps of a work's tags, in the order of C.tagMaps (so the sum is the same, bit for bit), found once.
  let ms = C.mapsOf && C.mapsOf.get(w.id);
  if (!ms) {
    ms = [];
    for (const t of C.tagMaps) if (t.map !== null && w.tags[t.facet] === t.value) ms.push(t.map);
    (C.mapsOf ||= new Map()).set(w.id, ms);
  }
  let v = 0;
  for (const mi of ms) v += st.gb.maps[mi][place];
  return v;
}

/** A work's price on the market now: its fame, the taste for it at the world's home, the prices of the day. */
export function valueOf(C, st, id, seat = null) {
  const E = C.CW.economy;
  const w = C.works.get(id);
  const long = st.long ? L.eraNow(C, st).prices * (st.looted[id] ? C.CW.claims.loot_discount : 1) : 1;
  return round((E.value_base + E.value_fame * fameOf(C, st, id, seat).points) * (1 + E.value_taste * interest(C, st, w)) * st.world.prices * long);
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
  for (const id of ids) if (id !== null) { fame += C.fame.get(id).points + (m.prov[id]?.renown || 0); appeal += interest(C, st, C.works.get(id), home); }
  const q = s.total + E.fame_weight * fame;
  const draw = q + E.taste_weight * appeal;
  const repFactor = E.rep_base + E.rep_scale * m.reputation;
  if (st.long) {
    // The long campaign: tourism, condition, evacuation, exhibitions and protests; timed tickets cap the crowds.
    const contested = ids.filter((id) => id !== null && m.prov[id]?.contested && !m.prov[id]?.custody).length;
    const k = L.visitorFactor(C, st, seat, contested);
    let visitors = round(draw * E.visitors_per_point * repFactor * st.world.public * k);
    const cap = L.capacityOf(C, { cells: ids });
    const capped = m.timed && visitors > cap * C.CW.timed.cap;
    if (capped) visitors = round(cap * C.CW.timed.cap);
    const era = L.eraNow(C, st);
    return { score: s, fame, appeal, quality: round(q), draw, repFactor, public: st.world.public, tourism: era.tourism, factor: k, capped, visitors, tickets: round(visitors * E.ticket * era.ticket) };
  }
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
    return { k, name: w.name, text: w.text, cost: C.CW.wingCost(k), places, rooms: w.roomDefs.length, built: m.wings > k, next: m.wings === k, from: w.from ?? null, notYet: !!w.from && w.from > turnYears(C, st.turn, st)[1] };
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
  const base = (C.CW.routeRisk.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 0.02) * (st.long ? L.eraNow(C, st).expedition_risk : 1);
  const ri = C.gb.map('Risk');
  return clamp(base + (ri === null ? 0 : st.gb.maps[ri][b]), 0, 0.95);
}

/** The turns an expedition takes, with no delays: out, digging, back. */
function plannedTurns(X, d, mode, speed = X.speed) {
  const dig = mode === 'spoils' ? X.spoils_dig : X.dig;
  let turns = 0; let at = 0; let leg = 'out'; let digLeft = 0;
  for (let guard = 0; guard < 100; guard++) {
    turns++;
    let moves = speed;
    if (leg === 'dig') { digLeft--; if (digLeft <= 0) leg = 'back'; continue; }
    while (moves > 0) {
      if (leg === 'out') { at++; moves--; if (at === d) { if (dig > 0) { leg = 'dig'; digLeft = dig; break; } leg = 'back'; } } else { at--; moves--; if (at === 0) return turns; }
    }
  }
  return turns;
}

/** The money GlassBox's unit rules take from a museum each turn for one unit of a kind. */
export function unitMoney(C, def, st = null) {
  const d = C.gb.unit(def);
  const res = C.res.Money;
  // A rule that tests the year (the long campaign's wages) counts only in its years.
  const yearOk = (r) => r.body.globalTests.every((t) => C.res.Year === undefined || t.resource !== C.res.Year || !st || cmpTest(t.cmp, st.year, t.value));
  let v = 0;
  for (const r of C.gb.unitRules) if (r.units.includes(d) && yearOk(r)) for (const i of r.body.inputs) if (i.resource === res) v += i.amount;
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
  if (!path) return { ok: false, why: (st.closed[region] ?? -1) > st.turn ? `${W.places[W.placeIndex.get(region)].name} is closed (until ${turnYears(C, st.closed[region], st)[0]})` : 'no way there now', pool };
  const d = path.length - 1;
  const spoils = mode === 'spoils';
  const era = st.long ? L.eraNow(C, st) : null;
  // The long campaign: the era's costs and finds; goodwill makes partners cheaper.
  const eraCost = era ? era.expedition_cost * Math.max(0.6, 1 - 0.05 * m.goodwill) : 1;
  const cost = round((X.cost + X.step_cost * d) * (spoils ? X.spoils_cost : 1) * eraCost);
  let keep = 1; let onTime = 1;
  const legs = [];
  for (let i = 0; i < d; i++) legs.push([path[i], path[i + 1]]);
  for (let i = d; i > 0; i--) legs.push([path[i], path[i - 1]]);
  for (const [a, b] of legs) { keep *= 1 - stepRisk(C, st, a, b); onTime *= 1 - X.delay; }
  const finds = Math.min(era ? Math.max(1, round((spoils ? X.spoils_finds : X.finds) * era.expedition_finds)) : spoils ? X.spoils_finds : X.finds, pool);
  const turns = plannedTurns(X, d, mode, X.speed + (era ? era.expedition_speed : 0));
  const out = {
    ok: true, region, mode, path: path.map((p) => W.places[p].id), steps: d, cost, turns,
    lost: 1 - keep, delayed: 1 - onTime, finds, pool, reputation: spoils ? -X.spoils_rep * finds : 0,
    wages: round(unitMoney(C, 'expedition', st) * turns), max: X.max, under: m.expeditions.length,
  };
  if (m.money < cost) { out.ok = false; out.why = `it costs ${C.CW.money(cost)}; the museum has ${C.CW.money(m.money)}`; }
  if (era && spoils && !era.spoils) { out.ok = false; out.why = era.spoils_label || 'the age of spoils is over'; }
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
  const slots = L.slots + (st.long ? LONG.eraNow(C, st).loan_slots : 0);
  const pv = m.prov[id];
  const why = st.long && (pv?.borrowed || pv?.custody) ? (pv.custody ? 'it is held in joint custody' : 'it is not the museum\'s to lend') : m.reputation < L.min_reputation ? `lenders' trust needs a reputation of ${L.min_reputation}` : m.loans.length >= slots ? `${slots} works are out on loan already` : null;
  return { ok: !why, why, fee, turns: L.turns, total: fee * L.turns, renown: L.fame, reputation: L.rep };
}

/** What selling a work brings: money now, reputation lost. */
export function saleTerms(C, st, seat, id) {
  const S = C.CW.sale;
  const pv = st.museums[seat].prov[id];
  const doubtful = pv && (pv.how === 'spoils' || pv.contested || (st.long && (pv.looted || pv.gaps)));
  // In the long campaign, deaccessioning costs what its age thinks of it.
  const rep = S.rep + (st.long ? L.eraNow(C, st).deaccession : 0);
  return { money: round((doubtful ? S.spoils_share : S.share) * valueOf(C, st, id, seat)), reputation: -rep, doubtful };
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
  if (st.ended[seat] && cmd.type !== 'end' && cmd.type !== 'retire') fail(`${m.name} has ended this turn`);
  // While the fair is on, nothing but the fair, and hanging what the storeroom holds (free, and the plan the picks are judged on).
  if (st.fair && st.fair.open && cmd.type !== 'fair' && cmd.type !== 'hang' && cmd.type !== 'retire') fail('the dealers\' fair comes first: choose a work there, or pass');
  const E = C.CW.economy;
  const pay = (k, label, amount) => {
    if (amount > m.money) fail(`${label}: ${C.CW.money(amount)}, but the museum has ${C.CW.money(m.money)}`);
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
      if (C.CW.wings[m.wings].from && C.CW.wings[m.wings].from > turnYears(C, st.turn, st)[1]) fail(`${C.CW.wings[m.wings].name} cannot be built before ${C.CW.wings[m.wings].from}`);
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
      if (amount > 0 && amount < lot.reserve) fail(`the reserve is ${C.CW.money(lot.reserve)}`);
      if (amount > m.money) fail(`a bid of ${C.CW.money(amount)}, but the museum has ${C.CW.money(m.money)}`);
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
      if (st.long && (m.prov[cmd.work]?.borrowed || m.prov[cmd.work]?.custody)) fail(m.prov[cmd.work].custody ? 'a work held in joint custody is not the museum\'s alone to sell' : 'it is not the museum\'s to sell');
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
      const can = st.long ? !pv.borrowed && !pv.custody && ['spoils', 'colonial', 'looted', 'gaps', 'contested', 'claimed'].some((x) => L.provenanceOf(C, st, seat, cmd.work).has(x)) : pv.how === 'spoils' || pv.contested;
      if (!can) fail(st.long ? 'only works whose provenance is questioned are returned' : 'only works taken as spoils, or kept after a request, are returned');
      returnWork(C, st, seat, cmd.work, C.CW.economy.return_rep ?? 5);
      break;
    }
    case 'project': {
      if (!st.long) fail('this campaign has no projects');
      L.fundProject(C, st, seat, String(cmd.id ?? ''), helpers(C, st));
      break;
    }
    case 'retire': {
      if (!C.CW.endless) fail('this campaign ends by itself');
      st.log.push({ seat, type: 'retire' });
      retire(C, st);
      return st;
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
        if (price > m.money) fail(`it costs ${C.CW.money(price)}; the museum has ${C.CW.money(m.money)}`);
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
  const buyers = st.museums.map((m, s) => ({ m, s })).filter(({ m, s }) => s !== seat && m.rival && !m.dormant && m.money >= price * 1.2);
  const likes = (m) => rivalLikes(C, m, C.works.get(id));
  buyers.sort((a, b) => likes(b.m) - likes(a.m) || b.m.money - a.m.money || a.s - b.s);
  if (buyers.length && likes(buyers[0].m) > 0) {
    const b = buyers[0];
    b.m.money -= price;
    ledger(b.m, 'auction', `Bought from ${st.museums[seat].name}`, -price);
    receive(C, st, b.s, id, { how: 'bought', from: st.museums[seat].name, price });
  } else if (st.long) st.away[id] = st.turn + C.CW.claims.resale;   // in a long campaign it comes back to the market, years later
  else st.gone[id] = 'sold';
}

function returnWork(C, st, seat, id, rep) {
  const m = st.museums[seat];
  release(st, seat, id);
  st.gone[id] = 'returned';
  m.returned.push(id);
  m.reputation = clamp(m.reputation + rep, 0, 100);
  if (st.long) { m.goodwill += 1; m.record.returned++; }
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
  const seats = st.museums.map((m, s) => s).filter((s) => (!st.museums[s].rival || F.rivals) && !st.museums[s].dormant);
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
    if (st.long) L.comingsAndGoings(C, st, seat, helpers(C, st));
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
  for (const [seat, m] of st.museums.entries()) if (m.rival && !m.dormant) rivalTurn(C, st, seat);
  economy(C, st);
  st.turn++;
  if (st.turn >= C.CW.turns) { st.over = true; st.year = C.CW.end; st.final = assess(C, st); return; }
  st.year = turnYears(C, st.turn, st)[0];
  st.ended = st.museums.map((m) => m.rival !== null);
  startTurn(C, st);
}

/** The start of a turn: its events, then the lots on offer, then (if the campaign has it) the dealers' fair. */
function startTurn(C, st) {
  st.lotFilter = null;
  if (st.long) L.beginTurn(C, st, helpers(C, st));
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
  if (!m.rival) return 0;
  // The rival's likes as [facet, value] pairs, parsed once.
  let likes = C.likes && C.likes.get(m.rival);
  if (!likes) {
    const r = C.CW.rivals.find((x) => x.id === m.rival);
    likes = r ? r.likes.map((t) => t.split(':')) : [];
    (C.likes ||= new Map()).set(m.rival, likes);
  }
  let n = 0;
  for (const [f, v] of likes) if (w.tags[f] === v) n++;
  return n;
}

function drawLots(C, st) {
  const A = C.CW.auction;
  st.lots = [];
  let all = null;
  for (let i = 0; i < A.lots; i++) {
    // The market, found once and kept as lots are drawn from it (the same list as finding it again).
    all = all ? all.filter((w) => !(w.id in st.held)) : available(C, st);
    let pool = all;
    if (st.lotFilter) { const f = pool.filter((w) => passes(w, st.lotFilter) && (!st.lotFilter.looted || st.looted?.[w.id])); if (f.length) pool = f; }
    const w = drawFrom(st, pool);
    if (!w) break;
    st.held[w.id] = 'lot';
    const estimate = valueOf(C, st, w.id);
    const rivals = [];
    st.museums.forEach((m, seat) => {
      if (!m.rival || m.dormant) return;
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
      const prov = x.mode === 'spoils' ? 'spoils' : st.long && L.eraNow(C, st).partnership ? 'partnership' : 'excavated';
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
    if (m.dormant) continue;
    const q = quality(C, st, seat);
    m.quality = q.quality;
    m.visitors = q.visitors;
    m.visitorsTotal += q.visitors;
    m.money += q.tickets;
    ledger(m, 'tickets', `Visitors: ${q.visitors.toLocaleString('en')}`, q.tickets);
    if (m.rival) { const st2 = round(CW.rivalRules.stipend * (st.long ? L.eraNow(C, st).rival_stipend : 1)); m.money += st2; ledger(m, 'patron', 'The patron\'s allowance', st2); }
    if (st.long) L.longSeason(C, st, seat, q, ledger);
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
  // A rule whose `test global` fails takes nothing: it is not expected (the long campaign's rules by the year).
  const testsPass = (ri, a) => gb.unitRules[ri].body.globalTests.every((t) => cmpTest(t.cmp, a[t.resource], t.value));
  let acct = null;
  const unit = (def, place, seat) => {
    const d = gb.unit(def);
    addUnit(gb, s, d, place, seat + 1);
    for (const ri of byUnit[d]) if (testsPass(ri, acct)) expected[seat] += moneyRules[ri];
  };
  for (const [seat, m] of st.museums.entries()) {
    const a = s.accounts[seat + 1];
    acct = a;
    a[res.Money] = m.money; a[res.Reputation] = m.reputation; a[res.Visitors] = m.visitors; a[res.Quality] = m.quality;
    a[res.Public] = st.world.public; a[res.Prices] = st.world.prices;
    if (res.Year !== undefined) a[res.Year] = st.year;
    if (m.dormant) continue;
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
    if (m.dormant) continue;
    const billed = st.long ? m.billsUnpaid : 0;
    if (expected[seat] - paid > 0.5 || billed > 0) {
      m.reputation = clamp(m.reputation - CW.economy.unpaid_rep, 0, 100);
      ledger(m, 'unpaid', 'Wages and bills unpaid', 0);
      m.unpaid = round(Math.max(0, expected[seat] - paid) + billed);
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
  // A long campaign keeps every turn's totals, and the items of the last few only (a rival's, none).
  if (st.long) {
    // Every turn's money, by kind, summed for the record.
    const F = m.record.flows || (m.record.flows = {});
    for (const it of items) F[it.k] = (F[it.k] || 0) + it.amount;
    const keep = m.rival ? 0 : 12;
    for (let i = m.books.length - 1 - keep; i >= 0 && m.books[i].items; i--) delete m.books[i].items;
  }
}

// ------------------------------------------------------------------------------------- computer museums

/** A computer museum's turn: buy what it likes when it can, hang greedily, build when rich. */
function rivalTurn(C, st, seat) {
  const m = st.museums[seat];
  const R = C.CW.rivalRules;
  const tries = 1 + (m.money > 2000 ? 1 : 0) + (m.money > 5000 ? 1 : 0);
  // The market and what it likes there, found once and kept as it buys (the same lists, in the same order, as finding them again).
  let pool = null; let liked = null;
  for (let t = 0; t < tries; t++) {
    if (!(rand(st) < R.buy)) continue;
    if (!pool) { pool = available(C, st); liked = pool.filter((w) => rivalLikes(C, m, w) > 0); } else { pool = pool.filter((w) => !(w.id in st.held)); liked = liked.filter((w) => !(w.id in st.held)); }
    const w = drawFrom(st, liked.length ? liked : pool);
    if (w) {
      const price = valueOf(C, st, w.id);
      if (m.money >= price * 1.2) { m.money -= price; ledger(m, 'auction', `Bought: ${w.title}`, -price); receive(C, st, seat, w.id, { how: 'bought', from: 'a dealer', price }); }
    }
  }
  if (m.wings < C.CW.wings.length && !m.cells.includes(null) && m.money >= C.CW.wingCost(m.wings) * R.wing_margin && !(C.CW.wings[m.wings].from > st.year)) {
    const cost = C.CW.wingCost(m.wings);
    m.money -= cost;
    ledger(m, 'wings', `Building ${C.CW.wings[m.wings].name}`, -cost);
    addWing(C, m);
  }
  if (st.long) { L.rivalLong(C, st, seat, helpers(C, st)); hangQuick(C, st, seat); return; }
  hangAll(C, st, seat);
}

/**
 * A long campaign's rival hangs faster: each stored work, the most famous first, where it shares
 * most with its neighbours (the edges it makes), the first such place on a tie. Over a century and
 * more, seven rivals' full rehangs would be most of a turn's time.
 */
function hangQuick(C, st, seat) {
  const m = st.museums[seat];
  if (!m.store.length || !m.cells.includes(null)) return;
  const G = planFor(C, m.wings).grid;
  const Wt = C.W.adjacency.weights;
  const facets = C.W.facets.filter((f) => Wt[f.id]);
  const order = m.store.slice().sort((a, b) => C.fame.get(b).points - C.fame.get(a).points || (a < b ? -1 : 1));
  for (const id of order) {
    if (!m.cells.includes(null)) break;
    const w = C.works.get(id);
    let best = -1; let bestV = -1;
    for (let c = 0; c < m.cells.length; c++) {
      if (m.cells[c] !== null) continue;
      let v = 0;
      for (const n of G.neighbours[c]) {
        const x = m.cells[n];
        if (x === null) continue;
        const o = C.works.get(x);
        for (const f of facets) if (o.tags[f.id] === w.tags[f.id]) v += Wt[f.id];
      }
      if (v > bestV) { best = c; bestV = v; }
    }
    m.store.splice(m.store.indexOf(id), 1);
    m.cells[best] = id;
  }
}

/** Hangs stored works, the most famous first, each where it scores most, while there are places. */
export function hangAll(C, st, seat) {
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
export const card = (st, id, seat, vars = {}) => ({ id, turn: st.turn, year: st.year, seat, vars, fiction: st.timeline === 'random' });

function quantity(C, st, q, seat) {
  const m = seat === null || seat === undefined ? null : st.museums[seat];
  switch (q) {
    case 'year': return st.year;
    case 'turn': return st.turn;
    case 'turnsLeft': return C.CW.turns - 1 - st.turn;
    case 'era': return st.long ? st.era : 0;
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
    default: {
      const v = L.longQuantity(C, st, q, m, seat);
      if (v === null || v === undefined) throw new CampaignError(`no quantity ${q}`);
      return v;
    }
  }
}

export const heldIds = (m) => [...m.cells.filter(Boolean), ...m.store, ...m.loans.map((l) => l.work), ...(m.tours ? m.tours.flatMap((t) => t.works) : [])];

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
        const n = heldIds(m).filter((id) => passes(C.works.get(id), c.filter) && provOk(m, id, c.filter) && (!st.long || L.provPasses(C, st, ctx.seat, id, c.filter))).length;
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
  const [, last] = turnYears(C, st.turn, st);
  // A dated event's turn is the first whose years reach its date, once the event it comes after
  // has fired (or passed before a long campaign's start); it is considered then (for each museum)
  // and never again.
  const before = st.before || {};
  const due = (e) => e.year === null || (!st.passed[e.name] && st.years[e.name] <= last && (!e.after || st.fired[e.after] || before[e.after]));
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
    if (m.dormant) return;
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
          if (m.dormant) continue;
          const before = m[x.stat];
          if (before === undefined) break;
          // Money and reputation are whole numbers (reputation and condition from 0 to 100); grants, sponsors and goodwill are factors.
          m[x.stat] = x.stat === 'reputation' || x.stat === 'condition' ? clamp(round(op(before, x.op, x.value)), 0, 100) : x.stat === 'money' ? Math.max(0, round(op(before, x.op, x.value))) : Math.max(0, op(before, x.op, x.value));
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
          const w = drawFrom(st, available(C, st).filter((v) => passes(v, x.filter) && (!x.filter.looted || st.looted?.[v.id])));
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
          const w = drawFrom(st, available(C, st).filter((v) => passes(v, x.filter) && (!x.filter.looted || st.looted?.[v.id])));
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
        const xs = [...m.cells.filter(Boolean), ...m.store].filter((id) => !asked.has(id) && passes(C.works.get(id), x.filter) && provOk(m, id, x.filter) && (!st.long || (!m.prov[id]?.borrowed && L.provPasses(C, st, ctx.seat, id, x.filter))));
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
        if (price > m.money) throw new CampaignError(`it costs ${C.CW.money(price)}; ${m.name} has ${C.CW.money(m.money)}`);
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
      default: {
        const r = st.long ? L.longEffect(C, st, x, ctx, block, helpers(C, st)) : null;
        if (r === null) throw new CampaignError(`unknown effect ${x.t}${st.long ? '' : ' (a long campaign\'s)'}`);
        if (r === false) return;
      }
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
  if (st.long && q.kind === 'claim' && d.effects.some((x) => ['return', 'lendback', 'custody'].includes(x.t))) L.first(C, st, q.seat, 'restitution');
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
export function assess(C, st, opts = {}) {
  const F = C.CW.final;
  const rows = st.museums.map((m, seat) => {
    if (m.dormant) return null;
    const ids = heldIds(m);
    const cultures = new Set(ids.map((id) => C.works.get(id).tags.culture)).size;
    const kinds = new Set(ids.map((id) => C.works.get(id).tags.type)).size;
    const q = quality(C, st, seat).quality;
    // A long campaign's standing is the era's: the visitors (and the online ones) since it began.
    const parts = {
      quality: F.quality * q,
      visitors: st.long ? F.visitors * m.eraVisitors + C.CW.record.online * m.eraOnline : F.visitors * m.visitorsTotal,
      reputation: F.reputation * m.reputation,
      breadth: F.breadth * (cultures + kinds),
      money: F.money * m.money,
    };
    void opts;
    const standing = round(Object.values(parts).reduce((a, b) => a + b, 0));
    let rank = null;
    for (const r of C.CW.ranks) if (standing >= r.at) rank = r.name;
    return { seat, name: m.name, rival: m.rival, quality: q, visitors: st.long ? m.eraVisitors : m.visitorsTotal, reputation: m.reputation, cultures, kinds, works: ids.length, money: m.money, wings: m.wings, spoils: ids.filter((id) => m.prov[id].how === 'spoils').length, sold: m.sold.length, returned: m.returned.length, parts, standing, rank };
  }).filter(Boolean);
  const sorted = rows.slice().sort((a, b) => b.standing - a.standing || a.seat - b.seat);
  sorted.forEach((r, i) => { r.place = i + 1; });
  return sorted;
}

// ------------------------------------------------------------------------------------- the long campaign

/** What long.js needs of this module, bound to a campaign and its state. */
function helpers(C, st) {
  return {
    fail, ledger, provOk, where,
    card: (id, seat, vars) => card(st, id, seat, vars),
    turnYears: (t) => turnYears(C, t, st),
    assess: (o) => assess(C, st, o),
    available: () => available(C, st),
    draw: (xs) => drawFrom(st, xs),
    receive: (seat, id, prov) => receive(C, st, seat, id, prov),
    release: (seat, id) => release(st, seat, id),
    hangAll: (seat) => hangAll(C, st, seat),
    addWing: (m) => addWing(C, m),
    ask: (ctx, kind, works, block) => ask(C, st, ctx, kind, works, block),
    projectName: (id) => C.K.texts.projects?.[id]?.name || id,
  };
}

/**
 * The curators retire their museums: an endless campaign ends now, each museum's standing in the
 * era it ends in recorded beside the others' (st.eraStand), and its lifetime record kept.
 */
export function retire(C, st) {
  st.over = true;
  st.retired = { turn: st.turn, year: st.year };
  st.final = assess(C, st);
  if (st.long) st.eraStand.push({ era: C.CW.eras[st.era].id, from: st.eraFrom, to: st.year, rows: st.final, last: true });
}

/** A long campaign's lifetime record of a museum (long.js). */
export const recordOf = (C, st, seat) => L.recordOf(C, st, seat);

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
    acquired: x.acquired, lost: x.lost, year: c.year,
    era: x.era ? C.CW.eras.find((e) => e.id === x.era)?.name : undefined, from: x.from ? C.CW.eras.find((e) => e.id === x.from)?.name : undefined,
    how: x.how ? C.K.texts.provenance?.[x.how] || x.how : undefined,
    claim: x.claim && w && w.provenance?.claim ? w.provenance.claim.text : undefined, url: x.url || undefined,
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
