// Loading a game in the shelf mode ([game] mode = "shelf"): items to put in order on shelves,
// and the criteria the arrangement scorer recognises. The same folder as any OpenCurator game:
//
//   game.toml     the facets (tags, one value or several per item), the keys (numbers or texts that
//                 go in order), the shelves, the boxes, the decorations, the rewards, the visitors,
//                 the collections, and the harmonies ([[harmony]], see src/arrange.js)
//   params.toml   its numbers, used as $name
//   the items     a JSON file ([works] file): { vocabulary, sources, works: [{ id, tags, keys, ... }] }
//
// Every error names its file and its key, as the rest of the engine's do.
import { buildHarmonies, tagShares, textIn } from './arrange.js';

const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

export const SHELF_DEFAULTS = {
  shelf: { rows: 4, start: 1, width: 100, size: 'width', item_width: 5, unlock: 0.75 },
  box: { size: 8, first: 0, clusters: 2, cluster: [], cluster_size: [2, 3], limit: 40 },
  visitors: { first: 2, every: 2 },
};

/** The shelf mode's world from game.toml, checked. */
export function buildShelfWorld(doc, vocabulary, bad) {
  const g = doc.game || {};
  const world = { id: g.id || 'shelf', mode: 'shelf', name: g.name || g.id || 'Shelves', version: g.version || '0', words: { ...(doc.words || {}) } };
  if (!ID.test(world.id)) bad('game.id', 'must be lower-case letters, digits and dashes');

  world.facets = [];
  for (const [i, f] of list(doc.facet).entries()) {
    const p = `facet.${i}`;
    if (!f.id || !ID.test(f.id)) { bad(`${p}.id`, 'needs an id of lower-case letters, digits and dashes'); continue; }
    const raw = f.values || vocabulary[f.id];
    const values = list(raw).map((v) => (Array.isArray(v) ? { id: v[0], label: v[1] ?? v[0] } : isObj(v) ? { ...v, label: v.label ?? v.id } : { id: v, label: v }));
    if (!values.length) bad(`${p}.values`, `facet ${f.id} has no values (list them, or give the items file a vocabulary.${f.id})`);
    world.facets.push({ id: f.id, label: f.label || f.id, multi: !!f.multi, values, index: new Map(values.map((v, k) => [v.id, k])) });
  }
  world.facetById = new Map(world.facets.map((f) => [f.id, f]));
  world.keys = list(doc.key).map((k, i) => {
    if (!k.id || !ID.test(k.id)) bad(`key.${i}.id`, 'needs an id');
    if (k.kind && !['number', 'text'].includes(k.kind)) bad(`key.${i}.kind`, 'must be number or text');
    return { id: k.id, label: k.label || k.id, kind: k.kind || 'number' };
  });
  world.keyById = new Map(world.keys.map((k) => [k.id, k]));

  const s = { ...SHELF_DEFAULTS.shelf, ...(doc.shelf || {}) };
  world.shelf = { rows: s.rows, start: s.start, width: s.width, size: s.size, itemWidth: s.item_width, unlock: s.unlock, colour: s.colour || 'colour' };
  for (const k of ['rows', 'start']) if (!Number.isInteger(world.shelf[k]) || world.shelf[k] < 1) bad(`shelf.${k}`, 'must be a whole number >= 1');
  if (world.shelf.start > world.shelf.rows) bad('shelf.start', 'cannot be more than shelf.rows');
  if (!isNum(world.shelf.width) || world.shelf.width <= 0) bad('shelf.width', 'must be a number > 0');
  if (!isNum(world.shelf.unlock) || world.shelf.unlock < 0 || world.shelf.unlock > 1) bad('shelf.unlock', 'must be between 0 and 1');

  const b = { ...SHELF_DEFAULTS.box, ...(doc.box || {}) };
  world.box = { size: b.size, first: b.first, clusters: b.clusters, cluster: list(b.cluster), clusterSize: list(b.cluster_size), limit: b.limit };
  if (!Number.isInteger(world.box.size) || world.box.size < 1) bad('box.size', 'must be a whole number >= 1');
  for (const f of world.box.cluster) if (!world.facetById.has(f)) bad('box.cluster', `no facet ${JSON.stringify(f)}`);
  if (world.box.clusterSize.length !== 2 || world.box.clusterSize[0] > world.box.clusterSize[1] || world.box.clusterSize[0] < 1) bad('box.cluster_size', 'must be [least, most], 1 or more');

  world.decorations = list(doc.decoration).map((d, i) => {
    if (!d.id || !ID.test(d.id)) bad(`decoration.${i}.id`, 'needs an id');
    return { id: d.id, name: d.name || d.id, text: d.text || '', width: d.width ?? 4, start: d.start ?? 0 };
  });
  world.decorationById = new Map(world.decorations.map((d) => [d.id, d]));
  world.rewards = list(doc.reward).map((r, i) => {
    if (!world.decorationById.has(r.give)) bad(`reward.${i}.give`, `no decoration ${JSON.stringify(r.give)}`);
    if (!isNum(r.at)) bad(`reward.${i}.at`, 'must be a number (the harmony that earns it)');
    return { at: r.at, give: r.give, n: r.n ?? 1 };
  }).sort((x, y) => x.at - y.at);

  const knownTag = (facet, value, path) => {
    const f = world.facetById.get(facet);
    if (!f) { bad(path, `no facet ${JSON.stringify(facet)}`); return false; }
    for (const v of list(value)) if (!f.index.has(v)) { bad(path, `${JSON.stringify(v)} is not a value of ${facet}`); return false; }
    return true;
  };
  const vs = { ...SHELF_DEFAULTS.visitors, ...(doc.visitors || {}) };
  world.visitors = {
    first: vs.first, every: Math.max(1, vs.every),
    list: list(doc.visitor).map((v, i) => {
      const p = `visitor.${i}`;
      if (!v.id || !ID.test(v.id)) bad(`${p}.id`, 'needs an id');
      knownTag(v.facet, v.value, `${p}.value`);
      if (v.gift !== undefined && !world.decorationById.has(v.gift)) bad(`${p}.gift`, `no decoration ${JSON.stringify(v.gift)}`);
      return { id: v.id, name: v.name || v.id, text: v.text || '', thanks: v.thanks || '', facet: v.facet, value: v.value, n: v.n ?? 3, gift: v.gift ?? null };
    }),
  };
  world.visitors.byId = new Map(world.visitors.list.map((v) => [v.id, v]));
  world.collections = list(doc.collection).map((c, i) => {
    if (!c.id || !ID.test(c.id)) bad(`collection.${i}.id`, 'needs an id');
    const where = {};
    for (const [k, v] of Object.entries(c.where || {})) if (knownTag(k, v, `collection.${i}.where.${k}`)) where[k] = list(v);
    return { id: c.id, name: c.name || c.id, text: c.text || '', where };
  });

  world.harmonies = buildHarmonies(list(doc.harmony), { facets: world.facetById, keys: world.keyById, colour: world.shelf.colour }, bad);
  if (!world.harmonies.length) bad('harmony', 'a shelf game needs at least one [[harmony]]');
  if (new Set(world.harmonies.map((h) => h.id)).size !== world.harmonies.length) bad('harmony', 'harmony ids must be unique');
  world.colourNames = list(doc.colour_name).map((c) => ({ from: c.from, to: c.to, name: c.name, light: c.light ?? null }));
  return world;
}

/** The items, checked: every tag a value of its facet (one, or a list where the facet is multi). */
export function checkItems(world, items, errors) {
  const seen = new Set();
  const out = [];
  for (const w of items) {
    if (!w || !w.id) { errors.push('items: an item without an id'); continue; }
    if (String(w.id).startsWith('~')) { errors.push(`items: ${w.id}: an id cannot start with ~`); continue; }
    if (seen.has(w.id)) { errors.push(`items: ${w.id} twice`); continue; }
    seen.add(w.id);
    const tags = {};
    let ok = true;
    for (const f of world.facets) {
      const v = w.tags?.[f.id];
      if (v === undefined || v === null || (Array.isArray(v) && !v.length)) continue;   // a facet an item lacks: fine
      const vs = list(v);
      if (vs.length > 1 && !f.multi) { errors.push(`items: ${w.id}: ${f.id} has ${vs.length} values, but the facet takes one`); ok = false; }
      for (const x of vs) if (!f.index.has(x)) { errors.push(`items: ${w.id}: ${f.id} ${JSON.stringify(x)} is not a value of the facet`); ok = false; }
      tags[f.id] = f.multi ? vs : vs[0];
    }
    for (const k of world.keys) {
      const x = w.keys?.[k.id];
      if (x === undefined || x === null) continue;
      if (k.kind === 'number' ? !isNum(x) : typeof x !== 'string') { errors.push(`items: ${w.id}: key ${k.id} must be a ${k.kind}`); ok = false; }
    }
    if (!ok) continue;
    out.push({ ...w, tags });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Loads the shelf mode's parts of a game, given its merged game.toml and its items file. */
export function loadShelf(doc, worksDoc, params, errors) {
  const bad = (path, m) => errors.push(`game.toml: ${path}: ${m}`);
  const world = buildShelfWorld(doc, worksDoc?.vocabulary || {}, bad);
  if (errors.length) return null;
  const items = worksDoc ? checkItems(world, worksDoc.works || worksDoc.items || [], errors) : [];
  if (errors.length) return null;
  const shares = tagShares(items, world.facets.map((f) => f.id));
  const sources = worksDoc && isObj(worksDoc.sources) ? worksDoc.sources : {};
  return { mode: 'shelf', world, items, works: items, deck: items, shares, params, warnings: [], campaign: null, sources };
}

/** A tag's label in a language (or another field of its vocabulary entry, such as `phrase`). */
export function tagLabel(world, facet, value, lang = 'en', field = 'label') {
  const f = world.facetById.get(facet);
  const v = f && f.values[f.index.get(value)];
  if (!v) return String(value);
  return textIn(v[field] ?? v.label, lang);
}

/** A colour's name for a hue (and lightness), from the game's [[colour_name]] table. */
export function colourName(world, c, lang = 'en') {
  if (!c) return '';
  for (const n of world.colourNames) {
    if (n.light && (c.l < n.light[0] || c.l > n.light[1])) continue;
    const inHue = n.from <= n.to ? c.h >= n.from && c.h < n.to : c.h >= n.from || c.h < n.to;
    if (inHue) return textIn(n.name, lang);
  }
  return '';
}
