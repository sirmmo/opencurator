// The long campaign: a museum's life from the eighteenth century to the present and on, with no
// last turn. A campaign is long when its [campaign] has `[[campaign.era]]` tables (or is
// `endless`); everything here runs only then, so a campaign without eras plays exactly as before.
//
//   eras          each [[campaign.era]] holds from its year: its rules (spoils allowed or not, the
//                 UNESCO rule, lenders who want climate control, what may be built and funded) and
//                 its numbers (tourism, tickets, the art market's prices, wages for conservation,
//                 insurance, grants and sponsors, the cost of deaccessioning). When one ends, every
//                 museum's standing in it is recorded.
//   starts        [[campaign.begin]]: the years a campaign may begin in, each with a fitting
//                 founding collection (acquired over the years before, each work with its
//                 provenance), wings, money and reputation; history before it is passed.
//   provenance    how each work came to the museum, from where, when, and what the data knows of it:
//                 spoils, colonial-era acquisitions, works looted in a war, works bought after the
//                 UNESCO rule with gaps in their papers, real claims in the data. Claims (`do ask
//                 claim prov=...`) ask about them decades later; decisions return, keep, lend back
//                 or share custody.
//   the museum    conservation (each work's need, by material and age, times the era's wages;
//                 climate control halves it), insurance (a share of the value hung), crowds (more
//                 visitors than the places hold well wear the building), condition (visitors fall
//                 with it), grants and sponsors, the shop, timed tickets, digitisation and open
//                 access (online visitors, reputation), touring exhibitions.
//   war           evacuation (decision), bombs, works seized and recovered, works looted onto the
//                 market (cheap, and claimed later).
//   the record    every museum's lifetime: visitors by decade, its peaks, the firsts it achieved,
//                 its place in each era. The campaign ends when its curators retire.
import { rand, randInt } from './rng.js';
import { passes } from './script.js';

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const round = (x) => Math.round(x);
const list = (x) => (x === undefined || x === null ? [] : Array.isArray(x) ? x : [x]);

/** The projects a museum may fund, in the order the page shows them. */
export const PROJECTS = ['climate', 'digitise', 'open', 'shop', 'timed', 'tour'];

// ------------------------------------------------------------------------------------- eras

/** The era a year falls in (its index in [[campaign.era]]). */
export function eraIndex(C, year) {
  const E = C.CW.eras;
  let k = 0;
  for (let i = 0; i < E.length; i++) if (year >= E[i].from) k = i;
  return k;
}

/** The era now. */
export const eraNow = (C, st) => C.CW.eras[st.era ?? 0];

/** A start ([[campaign.begin]]) by id or year; the first, by default. */
export function startOf(C, id) {
  const S = C.CW.starts;
  if (!S.length) return { id: String(C.CW.start), year: C.CW.start, name: String(C.CW.start), text: '', money: C.CW.campaign.money, reputation: C.CW.campaign.reputation, founding: C.CW.founding.n, wings: 1, since: C.CW.start, hang: false, climate: false, digital: false, grant: 1, rival_wings: 1, rival_money: null, history: { founding: 1 } };
  if (id === undefined || id === null || id === '') return S[0];
  return S.find((s) => s.id === String(id) || s.year === Number(id)) || null;
}

/** The long fields of a museum. */
export function longMuseum(m, start) {
  Object.assign(m, {
    dormant: false, grant: start.grant ?? 1, sponsor: 0, goodwill: 0, condition: 100, climate: !!start.climate, shop: false, timed: false, open: false,
    digital: {}, evacuated: -1, shows: [], tours: [], online: 0, eraVisitors: 0, eraOnline: 0, crowd: 0, billsUnpaid: 0,
    record: { visitors: 0, online: 0, decades: {}, peak: null, repPeak: null, returned: 0, claims: 0, destroyed: 0 },
  });
}

/** The state's long parts, at the start: the year, the era, history before the start, rivals not yet founded. */
export function setupLong(C, st, start) {
  st.long = 1;
  st.start = start.year;
  st.year = start.year;
  st.era = eraIndex(C, start.year + C.CW.years - 1);
  st.before = {};
  st.looted = {}; st.seized = {}; st.away = {}; st.firsts = {}; st.eraStand = [];
  st.eraFrom = start.year;
  for (const m of st.museums) longMuseum(m, start);
}

/**
 * The dated events' years: those before the start are history already (passed, and counted as
 * fired for the chains that follow them); in a randomised timeline the rest are dealt among
 * themselves within each era, so that the wars stay in the age of wars, chains kept in order.
 */
export function datedYears(C, st, dated, timeline, shuffle) {
  const live = [];
  for (const e of dated) {
    st.years[e.name] = e.year;
    if (e.year < st.start) { st.before[e.name] = true; st.passed[e.name] = true; } else live.push(e);
  }
  if (timeline !== 'random') return;
  const groups = new Map();
  for (const e of live) { const k = eraIndex(C, e.year); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  for (const k of [...groups.keys()].sort((a, b) => a - b)) {
    const es = groups.get(k);
    const ys = shuffle(st, es.map((e) => e.year));
    es.forEach((e, i) => { st.years[e.name] = ys[i]; });
  }
  for (let pass = 0; pass < live.length; pass++) {
    let moved = false;
    for (const e of live) {
      if (e.after && !st.before[e.after] && st.years[e.after] !== undefined && st.years[e.name] < st.years[e.after]) {
        [st.years[e.name], st.years[e.after]] = [st.years[e.after], st.years[e.name]];
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Draws a key of a table of weights. */
function weighted(st, table) {
  const xs = Object.entries(table).filter(([, v]) => v > 0);
  const total = xs.reduce((a, [, v]) => a + v, 0);
  let r = rand(st) * total;
  for (const [k, v] of xs) { r -= v; if (r < 0) return k; }
  return xs.length ? xs[xs.length - 1][0] : 'founding';
}

/**
 * The founding collections of a long campaign's museums, by its start: `founding` works made by
 * then, acquired over the years since `since` (each by `history`'s weights: bought, gifts,
 * excavated, spoils... a work from home is bought, not dug up), the museum's wings built, the
 * collection hung if `hang`. Rivals not yet founded wait, dormant.
 */
export function found(C, st, start, H) {
  const CW = C.CW;
  const [, last] = H.turnYears(0);
  const where = CW.founding.where ? { tags: Object.fromEntries(Object.entries(CW.founding.where).map(([k, v]) => [k, list(v)])) } : null;
  st.museums.forEach((m, seat) => {
    if (m.rival && !foundedBy(C, m, last)) { m.dormant = true; m.money = 0; return; }
    const wings = m.rival ? start.rival_wings : start.wings;
    for (let k = 1; k < wings && m.wings < CW.wings.length; k++) H.addWing(m);
    if (start.digital && !m.rival) m.digital = {};
    for (let i = 0; i < start.founding; i++) {
      let pool = H.available().filter((w) => (w.year_end ?? w.year) < start.year || start.year === CW.start);
      if (where && start.year === CW.start) pool = pool.filter((w) => passes(w, where));
      const w = H.draw(pool);
      if (!w) break;
      let how = start.year === CW.start ? 'founding' : weighted(st, start.history);
      const home = w.tags.place === m.home;
      if ((how === 'spoils' || how === 'excavated') && home) how = 'bought';
      let year = start.since + Math.floor(rand(st) * Math.max(1, start.year - start.since));
      year = Math.min(start.year, Math.max(year, w.year_end ?? w.year));
      const turn = Math.floor((year - start.year) / CW.years);
      const from = how === 'spoils' || how === 'excavated' ? w.tags.place : null;
      H.receive(seat, w.id, { how, from, extra: { year, turn } });
      if (start.digital && !m.rival) m.digital[w.id] = 1;
    }
    if (m.rival || start.hang) H.hangAll(seat);
  });
}

/** Which rivals are founded by a year's turn (their `from`). */
export const foundedBy = (C, m, last) => {
  const r = C.CW.rivals.find((x) => x.id === m.rival);
  return !r || r.from === null || r.from <= last;
};

// ------------------------------------------------------------------------------------- provenance

/** The documented provenance the data gives a work: real text, not a bare credit line, and no gaps flagged. */
export const documented = (w) => !!(w.provenance && w.provenance.text && /^provenance/.test(w.provenance.from || '') && !(w.provenance.flags || []).includes('unknown-gaps'));

/** The home continent of a museum's home region. */
const continentOf = (C, place) => C.W.places[C.W.placeIndex.get(place)]?.continent ?? null;

/**
 * How a museum holds a work, in words (`prov=` in a filter, PROV_WORDS): how it came (bought,
 * gift, founding, excavated, partnership, spoils), and what makes it questionable: colonial (taken
 * by force, or excavated or acquired far from home before `colonial_until`, or flagged so in the
 * data), looted (in a war, in the game or in the data), gaps (bought under the UNESCO rule without
 * documented provenance), claimed (a real claim in the data), contested (kept after a claim),
 * custody (shared). `clean` when none of those.
 */
export function provenanceOf(C, st, seat, id) {
  const m = st.museums[seat];
  const pv = m.prov[id];
  const w = C.works.get(id);
  const out = new Set();
  if (!pv) return out;
  out.add(pv.how === 'commissioned' ? 'bought' : pv.how);
  const flags = w.provenance?.flags || [];
  const Q = C.CW.claims;
  const until = Q.colonial_until ?? 1960;
  const far = pv.from && C.W.placeIndex.has(pv.from) && continentOf(C, pv.from) !== continentOf(C, m.home);
  if (pv.how === 'spoils' || (far && (pv.year ?? 0) < until && ['excavated', 'founding', 'bought'].includes(pv.how)) || flags.includes('colonial-era-acquisition')) out.add('colonial');
  if (pv.looted || flags.includes('wartime-displacement')) out.add('looted');
  if (pv.gaps) out.add('gaps');
  if (w.provenance?.claim) out.add('claimed');
  if (pv.contested) out.add('contested');
  if (pv.custody) { out.add('custody'); out.delete('contested'); }
  if (!['spoils', 'colonial', 'looted', 'gaps', 'claimed', 'contested'].some((x) => out.has(x))) out.add('clean');
  return out;
}

/** Whether a held work passes a filter's `prov=` words (any of them). */
export function provPasses(C, st, seat, id, f) {
  if (!f || !f.provs) return true;
  const p = provenanceOf(C, st, seat, id);
  if (p.has('custody') && !f.provs.includes('custody')) return false;   // a shared work is no longer claimed
  return f.provs.some((x) => p.has(x));
}

/** What a work's provenance adds when a museum acquires it now (receive's extra fields). */
export function acquired(C, st, id, how) {
  const out = {};
  if (st.looted[id]) out.looted = true;
  const era = eraNow(C, st);
  const w = C.works.get(id);
  if (era.unesco && ['bought', 'spoils'].includes(how) && !documented(w) && unescoScope(C, w)) out.gaps = true;
  return out;
}

/** Whether the UNESCO rule watches a kind of work (`[campaign.claims] unesco`, filters; all works without). */
function unescoScope(C, w) {
  const fs = C.unescoFilters;
  return !fs || !fs.length || fs.some((f) => passes(w, f));
}

// ------------------------------------------------------------------------------------- the museum's needs

/** A work's conservation need: `[campaign.care] materials` for its material plus `ages` for its age. */
export function careOf(C, w) {
  const K = C.CW.care;
  return (K.materials?.[w.tags.material] ?? 1) + (K.ages?.[w.tags[C.CW.fame.age_facet || 'era']] ?? 0);
}

/** What the museum pays and earns each turn, besides tickets and GlassBox's upkeep: each a line of the ledger. */
export function billsOf(C, st, seat, q = null) {
  const m = st.museums[seat];
  const era = eraNow(C, st);
  const K = C.CW.care;
  const climate = m.climate ? K.climate : 1;
  const crowd = Math.max(1, m.crowd || 0);
  const crowdK = 1 + K.crowd * (crowd - 1);
  let hung = 0; let stored = 0; let value = 0;
  for (const id of m.cells) if (id !== null) { hung += careOf(C, C.works.get(id)); value += C.valueOfNow(st, id, seat); }
  for (const id of m.store) stored += careOf(C, C.works.get(id));
  const lines = [];
  const add = (k, label, amount, note) => { if (Math.abs(amount) >= 0.5) lines.push({ k, label, amount: round(amount), note }); };
  add('conservation', 'Conservation of the works hung', -hung * K.cost * era.care * climate * crowdK, `need ${hung.toFixed(0)} × ${(K.cost * era.care * climate * crowdK).toFixed(2)}`);
  add('conservation', 'Conservation in the storeroom', -stored * K.cost * era.care * K.store * climate, `need ${stored.toFixed(0)} × ${(K.cost * era.care * K.store * climate).toFixed(2)}`);
  add('storeroom', 'The storeroom\'s keepers', -m.store.length * era.store, `${m.store.length} × ${era.store}`);
  if (m.climate) add('climate', 'Climate control', -C.CW.climate.upkeep * m.wings, `${m.wings} wing${m.wings > 1 ? 's' : ''}`);
  const tourValue = m.tours.reduce((a, t) => a + t.value, 0);
  add('insurance', 'Insurance', -era.insurance * (value + tourValue), `${(era.insurance * 100).toFixed(1)}% of ${C.CW.money(value + tourValue)}`);
  if (m.shop) add('shop', 'The shop\'s staff', -C.CW.shop.upkeep, '');
  const visitors = q ? q.visitors : m.visitors;
  if (m.shop) add('shop', 'The shop', C.CW.shop.rate * visitors * era.ticket, `${visitors.toLocaleString('en')} visitors`);
  if (era.grant) add('grant', 'The public grant', era.grant * m.grant * (0.5 + m.reputation / 100), `×${m.grant.toFixed(2)}, reputation ${m.reputation}`);
  if (era.sponsor && m.sponsor) add('sponsor', 'Sponsors', era.sponsor * m.sponsor, '');
  for (const t of m.tours) add('tour', 'The touring exhibition', t.fee, `${t.works.length} works, back ${t.back}`);
  return lines;
}

/** The museum's online visitors a turn: its digitised works, the more if released (open access; works in copyright cannot be). */
export function onlineOf(C, st, seat) {
  const m = st.museums[seat];
  const D = C.CW.digital;
  let pd = 0; let cr = 0;
  for (const id of heldOwned(m)) if (m.digital[id]) { if (C.works.get(id).image) pd++; else cr++; }
  const rep = C.CW.economy.rep_base + C.CW.economy.rep_scale * m.reputation;
  return { visitors: round(D.online * (pd * (m.open ? D.open_online : 1) + cr) * rep), released: m.open ? pd : 0, inCopyright: cr, digitised: pd + cr };
}

/** The works a museum owns: hung, stored, lent, on tour (not those borrowed or lent back). */
export const heldOwned = (m) => [...m.cells.filter(Boolean), ...m.store, ...m.loans.map((l) => l.work), ...m.tours.flatMap((t) => t.works)].filter((id) => !m.prov[id]?.borrowed);

/** The visitors' factor of the long campaign's museum: tourism, condition, evacuation, exhibitions, protests. */
export function visitorFactor(C, st, seat, contestedHung) {
  const m = st.museums[seat];
  const era = eraNow(C, st);
  let k = era.tourism * (0.5 + m.condition / 200);
  if (m.evacuated > st.turn) k *= C.CW.war?.evacuated_visitors ?? 0.25;
  for (const s of m.shows) if (s.until > st.turn) k *= 1 + s.boost;
  const Q = C.CW.claims;
  k *= 1 - Math.min(Q.max_visitors, Q.visitors * contestedHung);
  return k;
}

/** The visitors a museum's hung places hold well in a turn: the cap of timed tickets, the measure of crowds. */
export const capacityOf = (C, m) => Math.max(1, m.cells.filter(Boolean).length) * C.CW.care.capacity;

/**
 * The season's long accounts, before GlassBox's upkeep: each museum pays its bills (what it cannot
 * pay is not paid, which wears its condition and costs reputation), earns its grants, sponsors,
 * shop and tours; crowds wear the building, conservation paid mends it; online visitors; the record.
 */
export function longSeason(C, st, seat, q, ledger) {
  const m = st.museums[seat];
  const K = C.CW.care;
  const lines = billsOf(C, st, seat, q);
  let owed = 0;
  for (const l of lines) {
    if (l.amount >= 0) { m.money += l.amount; ledger(m, l.k, l.label, l.amount); continue; }
    const pay = Math.min(m.money, -l.amount);
    m.money -= pay;
    ledger(m, l.k, l.label, -pay);
    owed += -l.amount - pay;
  }
  m.billsUnpaid = round(owed);
  // Crowds: visitors over what the hung places hold well wear the building and the works.
  m.crowd = q.visitors / capacityOf(C, m);
  let cond = m.condition;
  if (m.crowd > 1) cond -= K.wear * (m.crowd - 1) * (m.climate ? K.climate : 1);
  if (owed > 0) cond -= K.unpaid;
  if (m.crowd <= 1 && owed <= 0) cond += K.recover;
  m.condition = clamp(round(cond), 0, 100);
  // Online.
  const on = onlineOf(C, st, seat);
  m.online = on.visitors;
  m.eraOnline += on.visitors;
  m.record.online += on.visitors;
  if (m.open && m.reputation < (C.CW.digital.rep_cap ?? 85)) m.reputation = Math.min(100, m.reputation + C.CW.digital.rep_turn);
  // The record.
  const R = m.record;
  R.visitors += q.visitors;
  const dec = Math.floor(st.year / C.CW.record.decade) * C.CW.record.decade;
  R.decades[dec] = (R.decades[dec] || 0) + q.visitors;
  if (!R.peak || q.quality > R.peak.quality) R.peak = { quality: q.quality, year: st.year };
  if (!R.repPeak || m.reputation > R.repPeak.value) R.repPeak = { value: m.reputation, year: st.year };
  m.eraVisitors += q.visitors;
}

// ------------------------------------------------------------------------------------- projects

/** A project's terms for a museum now: whether it may, why not, its cost, what it does. */
export function projectTerms(C, st, seat, id) {
  const m = st.museums[seat];
  const era = eraNow(C, st);
  const CW = C.CW;
  const out = { id, ok: false, why: null, cost: 0, done: false };
  const not = (why) => { out.why = why; return out; };
  const owned = heldOwned(m);
  switch (id) {
    case 'climate':
      out.cost = CW.climate.cost * m.wings; out.done = m.climate;
      if (m.climate) return not('installed');
      if (!era.climate || st.year < CW.climate.from) return not('not yet: no one builds it in this age');
      break;
    case 'digitise': {
      const todo = owned.filter((x) => !m.digital[x]).length;
      out.cost = round(CW.digital.cost * todo * era.care); out.n = todo; out.done = todo === 0 && owned.length > 0;
      if (!era.digital || st.year < CW.digital.from) return not('not yet: there is nothing to digitise with');
      if (!todo) return not('every work is digitised');
      break;
    }
    case 'open': {
      out.done = m.open;
      if (m.open) return not('released');
      if (!era.open || st.year < CW.digital.open_from) return not('not yet: no museum releases its images');
      out.n = owned.filter((x) => m.digital[x] && C.works.get(x).image).length;
      if (!out.n) return not('digitise the collection first (works in copyright cannot be released)');
      break;
    }
    case 'shop':
      out.cost = CW.shop.cost; out.done = m.shop;
      if (m.shop) return not('open');
      if (!era.shop) return not('not yet: museums have no shops in this age');
      break;
    case 'timed':
      out.done = m.timed; out.toggle = true;
      if (!era.timed) return not('not yet');
      out.ok = true;
      return out;
    case 'tour': {
      const T = CW.tour;
      const works = tourWorks(C, st, seat);
      out.works = works; out.turns = T.turns;
      out.value = works.reduce((a, x) => a + C.valueOfNow(st, x, seat), 0);
      out.fee = round(T.fee * out.value);
      out.done = m.tours.length > 0;
      if (!era.tour) return not('not yet: no exhibition tours in this age');
      if (m.tours.length) return not('the exhibition is on tour');
      if (m.reputation < T.min_reputation) return not(`lenders' trust needs a reputation of ${T.min_reputation}`);
      if (works.length < Math.min(3, T.works)) return not(`it needs ${Math.min(3, T.works)} works hung`);
      break;
    }
    default: return not(`no project ${JSON.stringify(id)}`);
  }
  if (out.cost > m.money) return not(`it costs ${CW.money(out.cost)}; the museum has ${CW.money(m.money)}`);
  out.ok = true;
  return out;
}

/** The works a touring exhibition takes: the most famous hung, owned outright. */
export function tourWorks(C, st, seat) {
  const m = st.museums[seat];
  const xs = m.cells.filter((id) => id !== null && !m.prov[id]?.borrowed && !m.prov[id]?.custody);
  xs.sort((a, b) => C.fame.get(b).points - C.fame.get(a).points || (a < b ? -1 : 1));
  return xs.slice(0, C.CW.tour.works);
}

/** Funds a project (or, with `free`, grants it: an event's `do project`). */
export function fundProject(C, st, seat, id, H, free = false) {
  const m = st.museums[seat];
  const t = projectTerms(C, st, seat, id);
  if (free ? t.done || id === 'tour' : !t.ok) H.fail(`${H.projectName(id)}: ${t.why}`);
  if (!free && t.cost) { m.money -= t.cost; H.ledger(m, 'projects', H.projectName(id), -t.cost); }
  switch (id) {
    case 'climate': m.climate = true; break;
    case 'digitise': for (const x of heldOwned(m)) m.digital[x] = 1; break;
    case 'open': m.open = true; m.reputation = clamp(m.reputation + C.CW.digital.open_rep, 0, 100); break;
    case 'shop': m.shop = true; break;
    case 'timed': m.timed = !m.timed; break;
    case 'tour': {
      const works = t.works;
      for (const x of works) m.cells[m.cells.indexOf(x)] = null;
      m.tours.push({ works, back: st.turn + C.CW.tour.turns, fee: t.fee, value: t.value, turn: st.turn });
      break;
    }
    default: break;
  }
  if (id !== 'timed' || m.timed) first(C, st, seat, `project-${id}`);
}

/** A first: the first museum to do something, for the record (and its card). */
export function first(C, st, seat, key) {
  if (!st.firsts || st.firsts[key]) return false;
  st.firsts[key] = { seat, year: st.year, turn: st.turn };
  return true;
}

// ------------------------------------------------------------------------------------- the turn

/** The start of a turn: a new era (the last one's standings recorded), rivals founded, works back on the market. */
export function beginTurn(C, st, H) {
  const [, last] = H.turnYears(st.turn);
  // An era begins in the turn that holds its first year.
  const k = eraIndex(C, last);
  if (k !== st.era) {
    const prev = C.CW.eras[st.era];
    st.eraStand.push({ era: prev.id, from: st.eraFrom, to: st.year, rows: H.assess({ era: true }) });
    for (const m of st.museums) { m.eraVisitors = 0; m.eraOnline = 0; }
    st.era = k;
    st.eraFrom = st.year;
    st.cards.push(H.card('era-begins', null, { era: C.CW.eras[k].id, from: prev.id }));
  }
  st.museums.forEach((m, seat) => {
    if (!m.dormant || !foundedBy(C, m, last)) return;
    m.dormant = false;
    const r = C.CW.rivals.find((x) => x.id === m.rival);
    m.money = r.money;
    for (let i = 0; i < C.CW.founding.n; i++) {
      const w = H.draw(H.available());
      if (!w) break;
      H.receive(seat, w.id, { how: 'founding' });
    }
    H.hangAll(seat);
    st.cards.push(H.card('rival-founded', seat, { museum: seat }));
  });
  for (const [id, t] of Object.entries(st.away)) if (t <= st.turn) delete st.away[id];
}

/** The end of a turn's comings and goings: tours home, borrowed works and works lent back leave. */
export function comingsAndGoings(C, st, seat, H) {
  const m = st.museums[seat];
  for (const t of m.tours.filter((x) => x.back <= st.turn + 1)) {
    for (const id of t.works) { m.store.push(id); m.prov[id].renown += C.CW.tour.renown; }
    m.reputation = clamp(m.reputation + C.CW.tour.rep, 0, 100);
    st.cards.push(H.card('tour-home', seat, { works: t.works, n: t.works.length }));
  }
  m.tours = m.tours.filter((x) => x.back > st.turn + 1);
  for (const id of [...m.cells.filter(Boolean), ...m.store]) {
    const b = m.prov[id]?.borrowed;
    if (!b || b.back > st.turn + 1) continue;
    H.release(seat, id);
    if (b.lentBack) st.gone[id] = 'returned'; else delete st.held[id];
    st.cards.push(H.card(b.lentBack ? 'lent-back-leaves' : 'borrowed-leaves', seat, { work: id }));
  }
  m.shows = m.shows.filter((s) => s.until > st.turn + 1);
}

/** A rival's long turn: the projects of its age, now and then; a storeroom kept in bounds. */
export function rivalLong(C, st, seat, H) {
  const m = st.museums[seat];
  const Q = C.CW.claims;
  for (const id of ['climate', 'digitise', 'open', 'shop']) {
    const t = projectTerms(C, st, seat, id);
    if (!t.ok || !(rand(st) < Q.adopt) || m.money < t.cost * 1.5) continue;
    fundProject(C, st, seat, id, H);
  }
  if (m.store.length > Q.store_cap) {
    const xs = m.store.slice().sort((a, b) => C.fame.get(a).points - C.fame.get(b).points || (a < b ? -1 : 1));
    for (const id of xs.slice(0, m.store.length - Q.store_cap)) {
      if (m.prov[id]?.borrowed) continue;
      H.release(seat, id);
      st.away[id] = st.turn + Q.resale;
    }
  }
}

// ------------------------------------------------------------------------------------- effects

/** Whether a museum has still to answer whether to evacuate: the war waits for its answer. */
const deciding = (st, seat) => st.pending.some((q) => q.seat === seat && q.kind === 'evacuate');

/** The long campaign's effects (script.js), on a museum (ctx.seat) or the world. */
export function longEffect(C, st, x, ctx, block, H) {
  const m = ctx.seat === null || ctx.seat === undefined ? null : st.museums[ctx.seat];
  switch (x.t) {
    case 'ask': {
      const asked = new Set(st.pending.flatMap((q) => (q.seat === ctx.seat ? q.works : [])));
      const xs = [...m.cells.filter(Boolean), ...m.store].filter((id) => !asked.has(id) && !m.prov[id]?.borrowed && passes(C.works.get(id), x.filter) && H.provOk(m, id, x.filter) && provPasses(C, st, ctx.seat, id, x.filter));
      const id = H.draw(xs);
      if (!id) return false;
      const w = C.works.get(id);
      const pv = m.prov[id];
      Object.assign(ctx.vars, { work: id, region: pv.from && C.W.placeIndex.has(pv.from) ? pv.from : w.tags.place, acquired: pv.year, how: pv.how });
      if (w.provenance?.claim) Object.assign(ctx.vars, { claim: w.provenance.claim.id, url: w.provenance.claim.url || null });
      m.record.claims++;
      H.ask(ctx, x.kind, [id], block);
      return true;
    }
    case 'question': H.ask(ctx, x.kind, [], block); return true;
    case 'loot': {
      const xs = H.available().filter((w) => passes(w, x.filter) && !st.looted[w.id]);
      const got = [];
      for (let i = 0; i < x.n && xs.length; i++) {
        const w = xs.splice(randInt(st, xs.length), 1)[0];
        st.looted[w.id] = { year: st.year };
        got.push(w.id);
      }
      if (!got.length) return false;
      Object.assign(ctx.vars, { works: got, work: got[0], n: got.length });
      return true;
    }
    case 'seize': {
      if (m.evacuated > st.turn || deciding(st, ctx.seat)) return false;
      const xs = m.cells.filter((id) => id !== null && !m.prov[id]?.borrowed);
      const got = [];
      for (let i = 0; i < x.n && xs.length; i++) {
        const id = xs.splice(randInt(st, xs.length), 1)[0];
        H.release(ctx.seat, id);
        st.held[id] = 'seized';
        st.seized[id] = { seat: ctx.seat, prov: m.prov[id], year: st.year };
        got.push(id);
      }
      if (!got.length) return false;
      Object.assign(ctx.vars, { works: got, work: got[0], n: got.length });
      return true;
    }
    case 'recover': {
      const back = []; const lost = [];
      for (const [id, s] of Object.entries(st.seized)) {
        if (s.seat !== ctx.seat) continue;
        delete st.seized[id];
        delete st.held[id];
        if (rand(st) < x.p) {
          H.receive(ctx.seat, id, { how: s.prov.how, from: s.prov.from, price: s.prov.price, extra: { year: s.prov.year, turn: s.prov.turn, recovered: st.year } });
          back.push(id);
        } else { st.looted[id] = { year: s.year, from: ctx.seat }; lost.push(id); }
      }
      if (!back.length && !lost.length) return false;
      Object.assign(ctx.vars, { works: back.length ? back : lost, work: (back[0] || lost[0]), n: back.length, lost: lost.length });
      return true;
    }
    case 'bomb': {
      if (m.evacuated > st.turn || deciding(st, ctx.seat)) return false;
      const got = [];
      for (const id of m.cells.slice()) {
        if (id === null || !(rand(st) < x.p)) continue;
        H.release(ctx.seat, id);
        if (m.prov[id]?.borrowed) delete st.held[id]; else st.gone[id] = 'destroyed';
        got.push(id);
      }
      m.condition = clamp(m.condition - 10 - 3 * got.length, 0, 100);
      m.record.destroyed += got.length;
      Object.assign(ctx.vars, { works: got, work: got[0], n: got.length });
      return true;
    }
    case 'evacuate': {
      const n = m.cells.filter(Boolean).length;
      const cost = Math.min(m.money, round(x.cost * n));
      m.money -= cost;
      H.ledger(m, 'war', block.label, -cost);
      m.evacuated = st.turn + x.turns;
      return true;
    }
    case 'exhibit': {
      m.shows.push({ boost: x.boost, until: st.turn + x.turns, label: block.label, event: ctx.event?.name || block.name });
      first(C, st, ctx.seat, 'exhibition');
      return true;
    }
    case 'borrow': {
      const got = [];
      for (let i = 0; i < x.n; i++) {
        const w = H.draw(H.available().filter((v) => passes(v, x.filter)));
        if (!w) break;
        H.receive(ctx.seat, w.id, { how: 'borrowed', from: ctx.event?.name || block.name, extra: { borrowed: { back: st.turn + x.turns } } });
        got.push(w.id);
      }
      if (!got.length) return false;
      Object.assign(ctx.vars, { works: got, work: got[0], n: got.length });
      if (m.rival) H.hangAll(ctx.seat);
      return true;
    }
    case 'project': {
      if (x.id === 'tour' || projectTerms(C, st, ctx.seat, x.id).done) return false;
      fundProject(C, st, ctx.seat, x.id, H, true);
      return true;
    }
    case 'lendback': {
      for (const id of ctx.works) {
        const pv = m.prov[id];
        if (!pv || !H.where(m, id)) continue;
        if (H.where(m, id) === 'loaned') continue;
        pv.borrowed = { back: st.turn + x.turns, lentBack: true, from: ctx.vars.region || null };
        pv.contested = false;
        m.returned.push(id);
        m.record.returned++;
      }
      return true;
    }
    case 'custody': {
      for (const id of ctx.works) if (m.prov[id]) { m.prov[id].custody = true; m.prov[id].contested = false; }
      return true;
    }
    default: return null;
  }
}

/** The long quantities (script.js QUANTITIES). */
export function longQuantity(C, st, q, m, seat) {
  if (!st.long) return 0;
  switch (q) {
    case 'era': return st.era;
    case 'grant': return m.grant;
    case 'sponsor': return m.sponsor;
    case 'goodwill': return m.goodwill;
    case 'condition': return m.condition;
    case 'digitised': return Object.keys(m.digital).length;
    case 'open': return m.open ? 1 : 0;
    case 'climate': return m.climate ? 1 : 0;
    case 'shop': return m.shop ? 1 : 0;
    case 'evacuated': return Math.max(0, m.evacuated - st.turn);
    case 'crowd': return m.crowd;
    case 'seized': return Object.values(st.seized).filter((s) => s.seat === seat).length;
    case 'looted': case 'colonial': case 'gaps': case 'claimed':
      return heldOwned(m).filter((id) => provenanceOf(C, st, seat, id).has(q)).length;
    default: return null;
  }
}

// ------------------------------------------------------------------------------------- the record

/** A museum's lifetime record: its best decade, peaks, firsts, its place in each era. */
export function recordOf(C, st, seat) {
  const m = st.museums[seat];
  const R = m.record;
  const decades = Object.entries(R.decades).map(([d, v]) => ({ decade: Number(d), visitors: v })).sort((a, b) => b.visitors - a.visitors || a.decade - b.decade);
  const firsts = Object.entries(st.firsts).filter(([, f]) => f.seat === seat).map(([k, f]) => ({ key: k, year: f.year })).sort((a, b) => a.year - b.year || (a.key < b.key ? -1 : 1));
  const eras = st.eraStand.map((e) => {
    const r = e.rows.find((x) => x.seat === seat);
    return { era: e.era, from: e.from, to: e.to, place: r ? r.place : null, of: e.rows.length, standing: r ? r.standing : null };
  });
  return {
    visitors: R.visitors, online: R.online, bestDecade: decades[0] || null, decades: decades.sort((a, b) => a.decade - b.decade),
    peak: R.peak, repPeak: R.repPeak, firsts, eras, returned: m.returned.length, claims: R.claims, destroyed: R.destroyed,
    founded: st.start, years: st.year - st.start,
  };
}

export { list };
