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
  if (!(K.end > K.start)) bad('campaign.end', 'must be after campaign.start');
  CW.turns = Math.ceil((K.end - K.start) / K.years);
  CW.scripts = list(K.scripts);
  CW.texts = K.texts || null;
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
    CW.wings.push({ name: w.name || `Wing ${i + 2}`, text: w.text || '', rooms: list(w.rooms), spots: list(w.spot), roomDefs: defs, letters: own, cost: w.cost ?? null });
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
    return { id: r.id, name: r.name || r.id, short: r.short || r.name || r.id, home: r.home, money: r.money ?? K.money, reputation: r.reputation ?? K.reputation, likes, bid: r.bid ?? rivalNums.bid, text: r.text || '' };
  });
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
  let texts = {};
  if (CW.texts) {
    try { texts = JSON.parse(await read(CW.texts)); } catch (e) { errors.push(`${CW.texts}: ${e.message}`); }
  }
  if (errors.length) return null;
  errors.push(...checkBlocks(blocks, texts.events || null));
  for (const e of blocks.events) if (e.year !== null && (e.year < CW.start || e.year >= CW.end)) errors.push(`${e.file}:${e.no}: event ${e.name}: year ${e.year} is outside the campaign (${CW.start}-${CW.end})`);
  if (errors.length) return null;
  return { world: CW, gb, events: blocks.events, decisions: blocks.decisions, texts, warnings };
}
