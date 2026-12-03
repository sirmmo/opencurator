// Loading a game's campaign: game.toml's [campaign] tables (usually in their own file, included),
// its scripts (GlassBox blocks and the campaign's event and decision blocks) and its texts. The
// campaign has its own GlassBox rules, apart from the quick game's: the same taste maps, its own
// maps (movements, risk), its units (the museum, its wings, its works, its expeditions) and rules,
// so that nothing in it changes the quick game.
import { substitute } from './params.js';
import { Rules, compile, GlassBoxError } from './glassbox.js';
import { TomlError } from './toml.js';
import { compileBlocks, checkBlocks, ScriptError } from './script.js';

const tasteMap = (facet, value) => `Taste.${facet}.${value}`;

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

/** Every number of the campaign, with its default (a game says only what it changes). */
export const CAMPAIGN_DEFAULTS = {
  campaign: { start: 1750, end: 1850, years: 3, money: 500, reputation: 50, founding: 8, goals: 3 },
  fame: { maker: 2, maker_wikidata: 1, wikidata: 1, rare: 1, rare_below: 75, age_facet: 'era' },
  economy: {
    fame_weight: 1, taste_weight: 0.3, visitors_per_point: 10, ticket: 0.1, rep_base: 0.5, rep_scale: 0.01,
    value_base: 40, value_fame: 20, value_taste: 0.1, move_cost: 10, unpaid_rep: 5, rep_recover: 1, rep_rest: 50, return_rep: 5,
  },
  wings: { cost: 800, growth: 3 },
  expedition: {
    cost: 150, step_cost: 50, speed: 2, dig: 1, finds: 3, max: 2, delay: 0.1, emit: 0.5,
    spoils_cost: 0.6, spoils_dig: 0, spoils_finds: 4, spoils_rep: 3, spoils_heat: 0.03,
  },
  auction: { lots: 1, reserve: 0.6, increment: 0.05, interest: 0.5, jitter: 0.35, like: 0.6 },
  loan: { turns: 2, fee: 0.25, rep: 1, fame: 1, min_reputation: 30, slots: 3 },
  sale: { share: 0.8, rep: 4, spoils_share: 0.5 },
  commission: { cost: 150, turns: 1, window: 30, latest: 1720 },
  rivals: { stipend: 150, buy: 0.5, wing_margin: 1.5, bid: 1 },
  taste: { decay: 0.08, diffuse: 0.15, origin: 2, jitter: 1, exhibit: 0.02, steps: 1 },
  final: { quality: 1, visitors: 0.01, reputation: 2, breadth: 3, money: 0.02 },
  fair: { hand: 4, picks: 3, markup: 1.6, discount: 0.15, taste: 0.5, rivals: 1, rival_margin: 2, rival_reserve: 400 },
  // The long campaign's (a campaign with [[campaign.era]] tables, or `endless`): see long.js.
  care: { cost: 1, store: 0.3, climate: 0.5, capacity: 400, crowd: 1, wear: 4, recover: 4, unpaid: 8, floor: 40 },
  climate: { cost: 500, upkeep: 15, from: 1950 },
  digital: { cost: 3, online: 40, open_online: 3, open_rep: 6, rep_turn: 1, rep_cap: 85, from: 1995, open_from: 2012 },
  tour: { works: 6, turns: 2, fee: 0.15, renown: 1, rep: 2, min_reputation: 40 },
  shop: { cost: 800, rate: 0.01, upkeep: 20 },
  timed: { cap: 1, rep: 1 },
  claims: { visitors: 0.03, max_visitors: 0.3, loot_discount: 0.5, resale: 12, store_cap: 24, adopt: 0.08, colonial_until: 1960, unesco: [] },
  war: { evacuated_visitors: 0.25 },
  record: { decade: 10, online: 0.002 },
};

/** An era's rules (`[[campaign.era]]`), each with its default: what holds from its year on. */
export const ERA_DEFAULTS = {
  tourism: 1, ticket: 1, prices: 1, care: 0, insurance: 0, grant: 0, sponsor: 0, deaccession: 0, store: 0,
  spoils: true, expedition_cost: 1, expedition_finds: 1, expedition_risk: 1, expedition_speed: 0,
  unesco: false, climate: false, digital: false, open: false, shop: false, timed: false, tour: false,
  partnership: false, loan_slots: 0, rival_stipend: 1, permit: '', spoils_label: '',
};

/** A start's setup (`[[campaign.begin]]`: the years a long campaign may begin in), each with its default. */
export const START_DEFAULTS = {
  money: null, reputation: null, founding: null, wings: 1, since: null, hang: false, climate: false, digital: false, grant: 1,
  rival_wings: 1, rival_money: null, history: { bought: 1 },
};

/** The units the engine puts in the campaign's GlassBox state, each turn, for rules to apply to. */
export const UNITS = [
  ['museum', 'A museum (one per museum, at its home)'],
  ['wing', 'A wing of a museum (the first floor too)'],
  ['exhibited', 'A work hung in a museum'],
  ['stored', 'A work in a storeroom'],
  ['loaned', 'A work out on loan'],
  ['expedition', 'An expedition, where it is'],
];

/** Global resources in every museum's account (and the world's, account 0). */
export const RESOURCES = ['Money', 'Reputation', 'Visitors', 'Quality', 'Public', 'Prices'];

function section(doc, key, bad) {
  const raw = key === 'campaign' ? doc.campaign : doc.campaign[key];
  if (raw !== undefined && !isObj(raw)) { bad(`campaign.${key}`, 'must be a table'); return { ...CAMPAIGN_DEFAULTS[key] }; }
  const out = { ...CAMPAIGN_DEFAULTS[key] };
  for (const [k, v] of Object.entries(raw || {})) {
    if (isObj(v) || Array.isArray(v)) { out[k] = v; continue; }
    if (key === 'campaign' && !(k in CAMPAIGN_DEFAULTS.campaign)) { out[k] = v; continue; }
    if (key !== 'campaign' && !(k in CAMPAIGN_DEFAULTS[key])) { bad(`campaign.${key}.${k}`, `is not a setting (${Object.keys(CAMPAIGN_DEFAULTS[key]).join(', ')})`); continue; }
    out[k] = v;
  }
  return out;
}

/** The campaign's world: its numbers, wings, rivals, regions' risks, checked. */
export function buildCampaign(doc, world, bad) {
  const c = doc.campaign;
  const CW = {};
  for (const k of Object.keys(CAMPAIGN_DEFAULTS)) CW[k] = section(doc, k, bad);
  const K = CW.campaign;
  CW.name = K.name || 'The campaign';
  CW.start = K.start; CW.end = K.end; CW.years = K.years;
  if (!Number.isInteger(K.years) || K.years < 1) bad('campaign.years', 'must be a whole number >= 1');
  // An endless campaign has no last turn: it goes on past `present` (where history ends and the
  // events without a date carry on) until its curators retire their museums.
  CW.endless = K.endless === true;
  CW.present = K.present ?? null;
  if (CW.endless) {
    if (!Number.isInteger(CW.present) || CW.present <= K.start) bad('campaign.present', 'an endless campaign needs the year of the present, after its start');
    CW.end = null;
    CW.turns = Infinity;
  } else {
    if (!(K.end > K.start)) bad('campaign.end', 'must be after campaign.start');
    CW.turns = Math.ceil((K.end - K.start) / K.years);
  }
  // Money's words: a prefix and a suffix (£120, or 120 gns).
  const cur = list(K.currency ?? ['£', '']);
  CW.currency = { prefix: String(cur[0] ?? ''), suffix: String(cur[1] ?? '') };
  CW.money = (x) => `${CW.currency.prefix}${Math.round(x).toLocaleString('en')}${CW.currency.suffix}`;
  CW.scripts = list(K.scripts);
  CW.texts = K.texts ? list(K.texts) : null;
  CW.timelines = list(K.timelines || ['history', 'random']);
  for (const t of CW.timelines) if (!['history', 'random'].includes(t)) bad('campaign.timelines', `${JSON.stringify(t)}: each must be history or random`);
  CW.founding = { n: K.founding, where: K.founding_where || null };

  // Wings: the first is the game's [grid]; [[campaign.wing]] are the ones a museum can build, in order.
  const wingNums = CW.wings;
  CW.wings = [{ name: K.first_wing || world.museum.name, rooms: doc.grid?.rooms || null, spots: list(doc.grid?.spot), roomDefs: list(doc.room), width: doc.grid?.width, height: doc.grid?.height }];
  const letters = new Set(world.grid.rooms.map((r) => r.id));
  for (const [i, w] of list(c.wing).entries()) {
    const p = `campaign.wing.${i}`;
    if (!w.rooms) { bad(`${p}.rooms`, 'a wing needs its rooms (a plan, as [grid] rooms)'); continue; }
    const defs = list(w.room);
    const own = new Set(list(w.rooms).flatMap((row) => row.trim().split(/\s+/)).filter((t) => t !== '.' && t !== '#'));
    for (const t of own) {
      if (letters.has(t)) bad(`${p}.rooms`, `room ${JSON.stringify(t)} is in another wing already: every room needs its own letter`);
      letters.add(t);
    }
    CW.wings.push({ name: w.name || `Wing ${i + 2}`, text: w.text || '', rooms: list(w.rooms), spots: list(w.spot), roomDefs: defs, letters: own, cost: w.cost ?? null, from: w.from ?? null });
  }
  // The price of the k-th wing built (k = 1 for the first after the museum's own floor): its own
  // `cost`, or [campaign.wings] cost × growth^(k-1).
  const wc = CW.wings;
  CW.wingTable = { cost: wingNums.cost, growth: wingNums.growth };
  CW.wingCost = (k) => {
    const w = wc[k];
    if (w && w.cost !== null && w.cost !== undefined) return w.cost;
    return Math.round(CW.wingTable.cost * CW.wingTable.growth ** (k - 1));
  };

  // Risks of routes and regions: [[route]] risk (per crossing), [[place]] risk (staying there).
  CW.routeRisk = new Map();
  for (const r of list(doc.route)) {
    const a = world.placeIndex.get(r.from); const b = world.placeIndex.get(r.to);
    if (a === undefined || b === undefined) continue;
    const risk = r.risk ?? 0.02;
    if (!(risk >= 0 && risk < 1)) bad(`route ${r.from}-${r.to}.risk`, 'must be a chance, from 0 to under 1');
    CW.routeRisk.set(a < b ? `${a}|${b}` : `${b}|${a}`, risk);
  }

  // Rivals: computer museums with a home, money, tastes.
  const rivalNums = CW.rivals;
  CW.rivals =list(c.rival).map((r, i) => {
    const p = `campaign.rival.${i}`;
    if (!r.id || !ID.test(r.id)) bad(`${p}.id`, 'needs an id');
    if (!world.placeIndex.has(r.home)) bad(`${p}.home`, `no region ${JSON.stringify(r.home)}`);
    const likes = list(r.likes).map((t) => {
      const [f, v] = String(t).split(':');
      const fc = world.facetById.get(f);
      if (!fc || !fc.index.has(v)) bad(`${p}.likes`, `${JSON.stringify(t)} is not facet:value`);
      return `${f}:${v}`;
    });
    return { id: r.id, name: r.name || r.id, short: r.short || r.name || r.id, home: r.home, money: r.money ?? K.money, reputation: r.reputation ?? K.reputation, likes, bid: r.bid ?? rivalNums.bid, text: r.text || '', from: r.from ?? null };
  });
  // The long campaign: its eras (each with its rules, from its year on) and the years it may start in.
  CW.eras = list(c.era).map((e, i) => {
    const p = `campaign.era.${i}`;
    if (!e.id || !ID.test(e.id)) bad(`${p}.id`, 'needs an id');
    if (!Number.isInteger(e.from)) bad(`${p}.from`, 'needs the year it begins');
    const out = { id: e.id, name: e.name || e.id, short: e.short || e.name || e.id, text: e.text || '', from: e.from, style: e.style || e.id };
    for (const [k, d] of Object.entries(ERA_DEFAULTS)) out[k] = e[k] ?? d;
    for (const k of Object.keys(e)) if (!(k in out) && !['id', 'name', 'short', 'text', 'from', 'style'].includes(k)) bad(`${p}.${k}`, `is not an era's rule (${Object.keys(ERA_DEFAULTS).join(', ')})`);
    return out;
  }).sort((a, b) => a.from - b.from);
  if (CW.eras.length && CW.eras[0].from > K.start) bad('campaign.era', `the first era must begin by ${K.start}`);
  CW.starts = list(c.begin).map((x, i) => {
    const p = `campaign.begin.${i}`;
    if (!Number.isInteger(x.year) || x.year < K.start) bad(`${p}.year`, `needs a year, from ${K.start}`);
    const out = { id: String(x.id ?? x.year), year: x.year, name: x.name || String(x.year), text: x.text || '' };
    for (const [k, d] of Object.entries(START_DEFAULTS)) out[k] = x[k] ?? d;
    out.money ??= K.money; out.reputation ??= K.reputation; out.founding ??= K.founding; out.since ??= K.start;
    return out;
  });
  CW.long = CW.endless || CW.eras.length > 0;
  CW.rivalRules = rivalNums;
  CW.ranks = list(c.ranks || K.ranks).map(([at, name]) => ({ at, name })).sort((a, b) => a.at - b.at);
  CW.maps = list(c.map);
  return CW;
}

/**
 * The campaign's GlassBox rules and scripts: taste maps (as the quick game's, with the campaign's
 * decay and diffusion), its own maps, the engine's units and resources, then each script.
 */
export async function loadCampaign(doc, world, params, read, errors) {
  const bad = (path, m) => errors.push(`game.toml: ${path}: ${m}`);
  const CW = buildCampaign(doc, world, bad);
  if (errors.length) return null;
  const gb = new Rules();
  const T = CW.taste;
  for (const f of world.facets) {
    if (!f.scoring) continue;
    for (const v of f.values) gb.declareMap(tasteMap(f.id, v.id), { decay: T.decay, diffuse: T.diffuse, min: 0, max: Infinity });
  }
  gb.declareMap('Risk', { decay: 0.25, diffuse: 0, min: 0, max: 1 });
  for (const [i, m] of CW.maps.entries()) {
    if (!m.id) { bad(`campaign.map.${i}`, 'needs an id'); continue; }
    const def = { id: m.id, decay: Number(m.decay ?? 0), diffuse: Number(m.diffuse ?? 0), min: Number(m.min ?? 0), max: m.max === undefined ? Infinity : Number(m.max) };
    const at = gb.map(m.id);
    if (at === null) gb.maps.push(def); else gb.maps[at] = def;
  }
  for (const [id, name] of UNITS) gb.declareUnit(id, name);
  for (const r of RESOURCES) gb.declareResource(r, 'global');
  const blocks = { events: [], decisions: [] };
  const warnings = [];
  for (const file of CW.scripts) {
    try {
      const { warnings: w, rest } = compile(gb, file, substitute(params, file, await read(file)), ['event', 'decision']);
      warnings.push(...w);
      const got = compileBlocks(rest, file, world, gb);
      blocks.events.push(...got.events);
      blocks.decisions.push(...got.decisions);
    } catch (e) {
      if (e instanceof GlassBoxError || e instanceof ScriptError || e instanceof TomlError) errors.push(e.message);
      else throw e;
    }
  }
  // The texts: one file, or several merged (each table key by key, the later winning).
  let texts = {};
  for (const file of CW.texts || []) {
    try {
      const t = JSON.parse(await read(file));
      for (const [k, v] of Object.entries(t)) texts[k] = v && typeof v === 'object' && !Array.isArray(v) && texts[k] ? { ...texts[k], ...v } : v;
    } catch (e) { errors.push(`${file}: ${e.message}`); }
  }
  if (errors.length) return null;
  errors.push(...checkBlocks(blocks, texts.events || null));
  const last = CW.endless ? CW.present : CW.end;
  for (const e of blocks.events) if (e.year !== null && (e.year < CW.start || e.year >= last)) errors.push(`${e.file}:${e.no}: event ${e.name}: year ${e.year} is outside the campaign (${CW.start}-${last})`);
  if (errors.length) return null;
  return { world: CW, gb, events: blocks.events, decisions: blocks.decisions, texts, warnings };
}
