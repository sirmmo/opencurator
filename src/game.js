// Loading a game folder, the way Lilienstern and OpenColumns load one:
//
//   game.toml     the museum: facets (the tags works carry and how much a shared one is worth),
//                 the floor plan (size, rooms, walls, special spots), the draft, the sequences,
//                 the room themes, the goal cards, swaps, ties, the solo target; the world's
//                 regions as GlassBox places, with routes between them, and taste
//   params.toml   its numbers, used as $name in game.toml and the scripts
//   *.gbx         GlassBox rules (mapRule...) run on the regions between rounds
//   the works     a JSON file of artworks (`[works] file`), each with one value per facet
//
// `[game] mode = "shelf"` is the other kind of game: items put in order on shelves, with no floor
// plan and no draft (src/shelf-game.js loads it, src/shelf.js plays it).
//
// `loadGame(read, opts)` takes a function that reads a file of the folder by name (from disk in
// Node, by fetch in a browser) and gives back the game, checked: every error names its file and
// the key. `opts.params` overrides parameters; `opts.works` gives the works instead of the file.
import { parseToml, TomlError } from './toml.js';
import { readParams, applyParams, substitute } from './params.js';
import { Rules, compile, GlassBoxError } from './glassbox.js';
import { THEME_KINDS, GOAL_KINDS } from './rules.js';
import { loadCampaign } from './campaign-game.js';
import { loadShelf } from './shelf-game.js';

export class GameError extends Error {
  constructor(errors) {
    super(errors.length === 1 ? errors[0] : `${errors.length} problems:\n  ${errors.join('\n  ')}`);
    this.errors = errors;
  }
}

const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

/** Defaults for everything a game.toml may leave out: a 5×4 museum, four rounds of five picks. */
export const DEFAULTS = {
  grid: { width: 5, height: 4 },
  draft: { rounds: 4, hand: 7, picks: 5, pass: ['left', 'right'], solo_hand: 4 },
  sequence: { min: 3, points: [0, 0, 0, 3, 6, 10], step: 5 },
  rooms: { score: 'best' },
  goals: { deal: 3 },
  swap: { per_game: 0 },
  ties: { order: ['goals', 'rooms', 'sequences', 'adjacency', 'swaps', 'seat'] },
  solo: { target: 60 },
  taste: { decay: 0.1, diffuse: 0.2, origin: 1, jitter: 0.5, exhibit: 0.1, steps: 1 },
  fashion: { top: 3, points: 1 },
};

/**
 * A variant's tables over its base's (`extends`): a table merges key by key, the variant's
 * winning; an array of tables merges item by item where both have the same `id`, and the
 * variant's other items are appended; anything else is the variant's.
 */
export function mergeDoc(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    if (isObj(v) && isObj(b)) out[k] = { ...b, ...v };
    else if (Array.isArray(v) && Array.isArray(b) && v.every(isObj) && b.every(isObj)) {
      const items = b.map((x) => ({ ...x }));
      for (const x of v) {
        const at = x.id === undefined ? -1 : items.findIndex((y) => y.id === x.id);
        if (at >= 0) items[at] = { ...items[at], ...x }; else items.push(x);
      }
      out[k] = items;
    } else out[k] = v;
  }
  return out;
}

/**
 * The game folder's game.toml (or another entry file: a variant of the game) and its includes,
 * merged. An entry that says `extends = "game.toml"` starts from that file's own tables (not its
 * includes: the variant lists its own), merged with its own by mergeDoc.
 */
async function readDoc(read, params, entry = 'game.toml') {
  const errors = [];
  const parse = async (file) => parseToml(substitute(params, file, await read(file)), file).value;
  let doc = await parse(entry);
  if (doc.extends) {
    const base = await parse(String(doc.extends));
    delete base.include;
    const own = { ...doc };
    delete own.extends;
    doc = mergeDoc(base, own);
  }
  for (const inc of list(doc.include)) {
    if (!inc) continue;
    const part = await parse(inc);
    for (const [k, v] of Object.entries(part)) {
      if (Array.isArray(v) && Array.isArray(doc[k])) doc[k].push(...v);
      else if (isObj(v) && isObj(doc[k])) {
        for (const [kk, vv] of Object.entries(v)) {
          if (kk in doc[k]) errors.push(`${inc}: ${k}.${kk} is set in game.toml too`);
          doc[k][kk] = vv;
        }
      } else if (k in doc) errors.push(`${inc}: ${k} is set in game.toml too`);
      else doc[k] = v;
    }
  }
  return { doc, errors };
}

/**
 * Loads a game. `read(name)` returns a file's text (or a promise of it). Returns
 * { world, gb, works, deck, params, warnings, campaign, sources }.
 */
export async function loadGame(read, opts = {}) {
  let params = {};
  try {
    params = readParams(await read('params.toml'), 'params.toml');
  } catch (e) {
    if (e instanceof TomlError) throw new GameError([e.message]);
    params = {};   // no params.toml: fine
  }
  try { params = applyParams(params, opts.params || {}); } catch (e) { throw new GameError([e.message]); }
  let doc; let errors;
  try { ({ doc, errors } = await readDoc(read, params, opts.entry || 'game.toml')); } catch (e) { if (e instanceof TomlError) throw new GameError([e.message]); throw e; }
  const bad = (path, m) => errors.push(`game.toml: ${path}: ${m}`);

  let worksDoc = opts.works || null;
  if (!worksDoc && doc.works?.file) {
    try { worksDoc = JSON.parse(await read(doc.works.file)); } catch (e) { errors.push(`${doc.works.file}: ${e.message}`); }
  }
  if (errors.length) throw new GameError(errors);
  // The shelf mode: items put in order on shelves (src/shelf.js), no floor plan and no draft.
  if (doc.game?.mode === 'shelf') {
    const game = loadShelf(doc, worksDoc, params, errors);
    if (errors.length) throw new GameError(errors.slice(0, 20).concat(errors.length > 20 ? [`... and ${errors.length - 20} more`] : []));
    return game;
  }
  if (doc.game?.mode !== undefined && doc.game.mode !== 'museum') throw new GameError([`game.toml: game.mode: ${JSON.stringify(doc.game.mode)} is not a mode (museum or shelf)`]);
  const world = buildWorld(doc, worksDoc?.vocabulary || {}, bad);
  if (errors.length) throw new GameError(errors);

  // GlassBox: the regions are its places; a taste map per tag, on every region.
  const gb = new Rules();
  const T = world.taste;
  for (const f of world.facets) {
    if (!f.scoring) continue;
    for (const v of f.values) gb.declareMap(tasteMap(f.id, v.id), { decay: T.decay, diffuse: T.diffuse, min: 0, max: Infinity });
  }
  for (const [i, m] of list(doc.map).entries()) {
    if (!m.id) { bad(`map.${i}`, 'needs an id'); continue; }
    const at = gb.map(m.id);
    const def = { id: m.id, decay: num(m.decay, 0), diffuse: num(m.diffuse, 0), min: num(m.min, 0), max: m.max === undefined ? Infinity : num(m.max, Infinity) };
    if (at === null) gb.maps.push(def); else gb.maps[at] = def;
  }
  const warnings = [];
  for (const file of [...list(doc.scripts), ...(opts.scripts || [])]) {
    try {
      const { warnings: w, rest } = compile(gb, file, substitute(params, file, await read(file)));
      warnings.push(...w);
      for (const b of rest) errors.push(`${file}:${b.no}: ${b.kind} blocks are not part of OpenCurator yet`);
    } catch (e) {
      if (e instanceof GlassBoxError || e instanceof TomlError) errors.push(e.message);
      else throw e;
    }
  }
  if (errors.length) throw new GameError(errors);

  const works = worksDoc ? checkWorks(world, worksDoc.works || [], errors) : [];
  if (errors.length) throw new GameError(errors.slice(0, 20).concat(errors.length > 20 ? [`... and ${errors.length - 20} more`] : []));
  const deck = works.filter((w) => world.works.minYear === null || w.year >= world.works.minYear)
    .filter((w) => world.works.maxYear === null || (w.year_end ?? w.year) <= world.works.maxYear);
  if (worksDoc && deck.length < world.draft.needed) {
    throw new GameError([`the works: ${deck.length} in the deck, but a game of ${world.players.max} players needs ${world.draft.needed}`]);
  }
  // The long campaign, when the game has one: its own GlassBox rules, scripts and texts.
  let campaign = null;
  if (doc.campaign) {
    campaign = await loadCampaign(doc, world, params, read, errors);
    if (errors.length) throw new GameError(errors);
    warnings.push(...campaign.warnings);
  }
  // The works file's sources (their names, licences and links), for credits and exports.
  const sources = worksDoc && isObj(worksDoc.sources) ? worksDoc.sources : {};
  return { world, gb, works, deck, params, warnings, campaign, sources };
}

export const tasteMap = (facet, value) => `Taste.${facet}.${value}`;
const num = (x, d) => (x === undefined ? d : Number(x));

/** The world from game.toml: everything checked, numbers in place. */
export function buildWorld(doc, vocabulary, bad) {
  const g = doc.game || {};
  const world = {
    id: g.id || 'game', name: g.name || g.id || 'A museum', version: g.version || '0',
    words: { work: 'work', works: 'works', room: 'room', museum: 'museum', ...(doc.words || {}) },
  };
  if (!ID.test(world.id)) bad('game.id', 'must be lower-case letters, digits and dashes');

  // Facets: the tags a work carries. Values from game.toml, else from the works file's vocabulary.
  world.facets = [];
  for (const [i, f] of list(doc.facet).entries()) {
    const p = `facet.${i}`;
    if (!f.id || !ID.test(f.id)) { bad(`${p}.id`, 'needs an id of lower-case letters, digits and dashes'); continue; }
    const raw = f.values || vocabulary[f.id];
    const values = list(raw).map((v) => (Array.isArray(v) ? { id: v[0], label: v[1] ?? v[0] } : isObj(v) ? { id: v.id, label: v.label ?? v.id } : { id: v, label: v }));
    if (!values.length) bad(`${p}.values`, `facet ${f.id} has no values (list them, or give the works file a vocabulary.${f.id})`);
    const facet = {
      id: f.id, label: f.label || f.id, values, index: new Map(values.map((v, k) => [v.id, k])),
      weight: num(f.weight, 1), sequence: f.sequence !== false, scoring: f.scoring !== false, from: f.from || null, map: f.map || null,
    };
    if (facet.from) {
      facet.scoring = f.scoring === true;
      if (!isObj(facet.map)) bad(`${p}.map`, `a facet derived from ${facet.from} needs a map of its values`);
    }
    if (!isNum(facet.weight) || facet.weight < 0) bad(`${p}.weight`, 'must be a number >= 0');
    world.facets.push(facet);
  }
  world.facetById = new Map(world.facets.map((f) => [f.id, f]));
  if (!world.facets.length) bad('facet', 'a game needs at least one [[facet]]');
  for (const f of world.facets) {
    if (!f.from) continue;
    const src = world.facetById.get(f.from);
    if (!src || src.from) { bad(`facet.${f.id}.from`, `no plain facet ${JSON.stringify(f.from)}`); continue; }
    for (const v of src.values) {
      const to = f.map?.[v.id];
      if (to === undefined) bad(`facet.${f.id}.map`, `says nothing about ${f.from} ${JSON.stringify(v.id)}`);
      else if (!f.index.has(to)) bad(`facet.${f.id}.map.${v.id}`, `${JSON.stringify(to)} is not a value of ${f.id}`);
    }
  }
  const knownTag = (facet, value, path) => {
    const f = world.facetById.get(facet);
    if (!f) { bad(path, `no facet ${JSON.stringify(facet)}`); return false; }
    for (const v of list(value)) if (!f.index.has(v)) { bad(path, `${JSON.stringify(v)} is not a value of ${facet}`); return false; }
    return true;
  };

  // The works the deck may hold.
  const w = doc.works || {};
  world.works = { file: w.file || null, minYear: w.min_year ?? null, maxYear: w.max_year ?? null };

  // Places: the world's regions (GlassBox places), routes between them, the museum's home.
  world.places = list(doc.place).map((p, i) => {
    if (!p.id) bad(`place.${i}.id`, 'needs an id');
    return { id: p.id, name: p.name || p.id, continent: p.continent || null, x: p.x ?? null, y: p.y ?? null };
  });
  world.placeIndex = new Map(world.places.map((p, i) => [p.id, i]));
  world.routes = world.places.map(() => []);
  for (const [i, r] of list(doc.route).entries()) {
    const a = world.placeIndex.get(r.from); const b = world.placeIndex.get(r.to);
    if (a === undefined || b === undefined) { bad(`route.${i}`, `${r.from} - ${r.to}: both ends must be places`); continue; }
    if (!world.routes[a].includes(b)) { world.routes[a].push(b); world.routes[b].push(a); }
  }
  const museum = doc.museum || {};
  world.museum = { name: museum.name || 'The museum', home: museum.home || world.places[0]?.id || null };
  world.home = world.placeIndex.get(world.museum.home) ?? -1;
  if (world.places.length && world.home < 0) bad('museum.home', `no place ${JSON.stringify(world.museum.home)}`);
  const pf = world.facetById.get('place');
  if (pf && world.places.length) {
    for (const v of pf.values) if (!world.placeIndex.has(v.id)) bad('place', `the facet place has ${JSON.stringify(v.id)}, which is not a [[place]]`);
  }

  world.grid = buildGrid(doc.grid || {}, list(doc.room), bad);
  const d = { ...DEFAULTS.draft, ...(doc.draft || {}) };
  world.draft = { rounds: d.rounds, hand: d.hand, picks: d.picks, pass: list(d.pass), soloHand: d.solo_hand };
  for (const k of ['rounds', 'hand', 'picks', 'soloHand']) if (!Number.isInteger(world.draft[k]) || world.draft[k] < 1) bad(`draft.${k}`, 'must be a whole number >= 1');
  if (world.draft.pass.some((x) => !['left', 'right', 'none'].includes(x))) bad('draft.pass', 'each must be left, right or none');
  if (world.draft.picks > world.draft.hand) bad('draft.picks', 'cannot be more than the hand');
  const turns = world.draft.rounds * world.draft.picks;
  if (turns > world.grid.cells.length) bad('draft', `${turns} picks, but the museum has only ${world.grid.cells.length} places`);
  const pl = doc.players || {};
  world.players = { min: pl.min ?? 1, max: pl.max ?? 4 };
  world.draft.needed = Math.max(world.players.max * world.draft.hand, world.draft.soloHand * world.draft.picks) * world.draft.rounds;

  // Scoring.
  const adj = doc.adjacency || {};
  world.adjacency = { weights: {} };
  for (const f of world.facets) world.adjacency.weights[f.id] = f.scoring ? num(adj.weight?.[f.id], f.weight) : 0;
  const s = { ...DEFAULTS.sequence, ...(doc.sequence || {}) };
  world.sequence = { min: s.min, points: list(s.points), step: s.step, facets: s.facets ? list(s.facets) : world.facets.filter((f) => f.scoring && f.sequence).map((f) => f.id) };
  for (const f of world.sequence.facets) if (!world.facetById.has(f)) bad('sequence.facets', `no facet ${JSON.stringify(f)}`);
  if (!Number.isInteger(s.min) || s.min < 2) bad('sequence.min', 'must be a whole number >= 2');

  world.rooms = { score: (doc.rooms || {}).score || DEFAULTS.rooms.score };
  if (!['best', 'all'].includes(world.rooms.score)) bad('rooms.score', 'must be best or all');
  world.themes = list(doc.theme).map((t, i) => {
    const p = `theme.${i}`;
    const kind = THEME_KINDS[t.kind];
    if (!kind) bad(`${p}.kind`, `must be one of ${Object.keys(THEME_KINDS).join(', ')}`);
    for (const k of ['facet', 'across']) if (t[k] !== undefined) knownTag(t[k], [], `${p}.${k}`);
    if (kind) for (const k of kind.needs) if (t[k] === undefined) bad(`${p}.${k}`, `a ${t.kind} theme needs ${k}`);
    return { id: t.id || `theme-${i + 1}`, name: t.name || t.id, text: t.text || '', kind: t.kind, facet: t.facet, across: t.across, n: t.n ?? 0, min: t.min ?? 2, points: num(t.points, 0), perWork: num(t.per_work, 0) };
  });

  world.goalsDeal = (doc.goals || {}).deal ?? Math.min(DEFAULTS.goals.deal, list(doc.goal).length);
  world.goals = list(doc.goal).map((gl, i) => {
    const p = `goal.${i}`;
    const kind = GOAL_KINDS[gl.kind];
    if (!kind) bad(`${p}.kind`, `must be one of ${Object.keys(GOAL_KINDS).join(', ')}`);
    if (!gl.id || !ID.test(gl.id)) bad(`${p}.id`, 'needs an id');
    const where = checkFilter(gl.where, `${p}.where`, knownTag);
    const withF = checkFilter(gl.with, `${p}.with`, knownTag);
    if (gl.of !== undefined) knownTag(gl.of, [], `${p}.of`);
    if (kind) for (const k of kind.needs) if (gl[k] === undefined) bad(`${p}.${k}`, `a ${gl.kind} goal needs ${k}`);
    if (gl.spot !== undefined && !world.grid.spots.some((sp) => sp.kind === gl.spot)) bad(`${p}.spot`, `no spot of kind ${JSON.stringify(gl.spot)} in the plan`);
    return { id: gl.id, name: gl.name || gl.id, text: gl.text || '', kind: gl.kind, n: gl.n ?? 1, where, with: withF, of: gl.of, spot: gl.spot, points: num(gl.points, 0) };
  });
  if (new Set(world.goals.map((x) => x.id)).size !== world.goals.length) bad('goal', 'goal ids must be unique');
  if (world.goalsDeal > world.goals.length) bad('goals.deal', `deals ${world.goalsDeal} goals, but there are ${world.goals.length}`);

  world.swap = { perGame: (doc.swap || {}).per_game ?? DEFAULTS.swap.per_game };
  world.ties = list((doc.ties || {}).order || DEFAULTS.ties.order);
  for (const t of world.ties) if (!['total', 'adjacency', 'sequences', 'rooms', 'goals', 'fashion', 'swaps', 'seat', 'last-seat'].includes(t)) bad('ties.order', `${JSON.stringify(t)} is not a tie-breaker`);
  const solo = { ...DEFAULTS.solo, ...(doc.solo || {}) };
  world.solo = { target: solo.target, ranks: list(solo.ranks).map(([at, name]) => ({ at, name })).sort((a, b) => a.at - b.at) };
  world.taste = { ...DEFAULTS.taste, ...(doc.taste || {}) };
  world.fashion = { ...DEFAULTS.fashion, ...(doc.fashion || {}) };
  if (doc.fashion && world.fashion.points > 0 && world.home < 0) bad('fashion', 'needs [[place]]s and a museum.home');
  if (world.home < 0) world.fashion.points = 0;
  return world;
}

/** A goal's filter: { facet: value or [values] }, every key must hold. */
function checkFilter(f, path, knownTag) {
  if (f === undefined) return null;
  if (!isObj(f)) { return null; }
  const out = {};
  for (const [k, v] of Object.entries(f)) if (knownTag(k, v, `${path}.${k}`)) out[k] = list(v);
  return out;
}

/**
 * The floor plan. `rooms` is one string per row, a token per place: a room's letter, `.` for a
 * place in no room, `#` for no place at all (so rooms and museums can have any shape). Walls
 * ("x,y|x,y") stop adjacency and sequences; `room_walls = true` puts one on every room boundary
 * but for the `doors`. Spots ([[grid.spot]]) are special places, such as a hall that multiplies
 * the points of the edges that touch it.
 */
export function buildGrid(g, roomDefs, bad) {
  const plan = g.rooms ? list(g.rooms).map((r) => r.trim().split(/\s+/)) : null;
  const width = plan ? Math.max(...plan.map((r) => r.length)) : (g.width ?? DEFAULTS.grid.width);
  const height = plan ? plan.length : (g.height ?? DEFAULTS.grid.height);
  if (g.width !== undefined && g.width !== width) bad('grid.width', `is ${g.width}, but the plan is ${width} wide`);
  if (g.height !== undefined && g.height !== height) bad('grid.height', `is ${g.height}, but the plan has ${height} rows`);
  const at = new Array(width * height).fill(-1);
  const cells = [];
  const roomIds = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = plan ? (plan[y][x] ?? '#') : 'A';
      if (t === '#') continue;
      let room = -1;
      if (t !== '.') {
        room = roomIds.indexOf(t);
        if (room < 0) { roomIds.push(t); room = roomIds.length - 1; }
      }
      at[y * width + x] = cells.length;
      cells.push({ i: cells.length, x, y, room, spot: -1 });
    }
  }
  const cellAt = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? -1 : at[y * width + x]);
  const parseCell = (s, path) => {
    const m = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(String(s));
    const c = m ? cellAt(Number(m[1]), Number(m[2])) : -1;
    if (c < 0) bad(path, `${JSON.stringify(s)} is not a place of the plan ("x,y", from 0,0 at the top left)`);
    return c;
  };
  const edgeKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const parseEdge = (s, path) => {
    const [a, b] = String(s).split('|').map((p) => parseCell(p, path));
    if (a < 0 || b < 0) return null;
    if (Math.abs(cells[a].x - cells[b].x) + Math.abs(cells[a].y - cells[b].y) !== 1) { bad(path, `${s}: the two places must be neighbours`); return null; }
    return edgeKey(a, b);
  };
  const walls = new Set(list(g.walls).map((s) => parseEdge(s, 'grid.walls')).filter(Boolean));
  const doors = new Set(list(g.doors).map((s) => parseEdge(s, 'grid.doors')).filter(Boolean));
  const open = (a, b) => {
    const k = edgeKey(a, b);
    if (walls.has(k)) return false;
    if (g.room_walls && cells[a].room !== cells[b].room && !doors.has(k)) return false;
    return true;
  };
  // Neighbours (orthogonal, not through a wall), and the edges, each once.
  const neighbours = cells.map(() => []);
  const edges = [];
  for (const c of cells) {
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const n = cellAt(c.x + dx, c.y + dy);
      if (n >= 0 && open(c.i, n)) {
        neighbours[c.i].push(n); neighbours[n].push(c.i);
        edges.push([c.i, n]);
      }
    }
  }
  // Lines: the straight runs of places along rows and columns, broken by holes and walls.
  const lines = [];
  const walk = (starts, dx, dy) => {
    for (const [sx, sy] of starts) {
      let cur = [];
      for (let x = sx, y = sy; x < width && y < height; x += dx, y += dy) {
        const c = cellAt(x, y);
        const prev = cur.length ? cur[cur.length - 1] : -1;
        if (c < 0 || (prev >= 0 && !open(prev, c))) { if (cur.length >= 2) lines.push(cur); cur = c < 0 ? [] : [c]; continue; }
        cur.push(c);
      }
      if (cur.length >= 2) lines.push(cur);
    }
  };
  walk(Array.from({ length: height }, (_, y) => [0, y]), 1, 0);
  walk(Array.from({ length: width }, (_, x) => [x, 0]), 0, 1);

  const rooms = roomIds.map((id) => {
    const def = roomDefs.find((r) => r.id === id) || {};
    return { id, name: def.name || `Room ${id}`, cells: cells.filter((c) => c.room === roomIds.indexOf(id)).map((c) => c.i) };
  });
  for (const r of roomDefs) if (!roomIds.includes(r.id)) bad('room', `room ${JSON.stringify(r.id)} is not in the plan`);
  const spots = list(g.spot).map((sp, i) => {
    const cs = list(sp.cells).map((s) => parseCell(s, `grid.spot.${i}.cells`)).filter((c) => c >= 0);
    const spot = { kind: sp.kind || `spot-${i + 1}`, name: sp.name || sp.kind || 'Spot', cells: cs, multiplier: num(sp.multiplier, 1) };
    for (const c of cs) {
      if (cells[c].spot >= 0) bad(`grid.spot.${i}`, `place ${cells[c].x},${cells[c].y} is in two spots`);
      cells[c].spot = i;
    }
    return spot;
  });
  return { width, height, cells, at, neighbours, edges, lines, rooms, spots, walls: [...walls], open };
}

/**
 * The works, checked against the facets; derived facets (such as a continent from a place) are
 * added to each work's tags. Returns the works, sorted by id.
 */
export function checkWorks(world, works, errors) {
  const seen = new Set();
  const out = [];
  for (const w of works) {
    if (!w || !w.id) { errors.push('works: a work without an id'); continue; }
    if (seen.has(w.id)) { errors.push(`works: ${w.id} twice`); continue; }
    seen.add(w.id);
    const tags = { ...(w.tags || {}) };
    let ok = true;
    for (const f of world.facets) {
      if (f.from) continue;
      if (!f.index.has(tags[f.id])) { errors.push(`works: ${w.id}: ${f.id} ${JSON.stringify(tags[f.id])} is not a value of the facet`); ok = false; }
    }
    if (!ok) continue;
    for (const f of world.facets) if (f.from) tags[f.id] = f.map[tags[f.from]];
    out.push({ ...w, tags });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
