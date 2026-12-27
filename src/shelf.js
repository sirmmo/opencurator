// The shelf mode: a game of putting things in order. Boxes of items arrive, a day at a time; the
// player unpacks them onto shelves in whatever order and groups they like, with decorations as
// separators, and the arrangement scorer (src/arrange.js) recognises what they made. There is no
// failing and no clock: a new shelf opens when the others fill, visitors ask now and then for
// something (a run of items sharing a tag) and leave a small gift, and decorations come as
// rewards. As in the rest of OpenCurator the state is plain JSON, every random draw comes from the
// generator kept in it, and a game is its seed, its setup and its commands: `replay` rebuilds it.
//
// A row (a shelf) is a list of slots: an item's id, or a decoration "~kind". Commands:
//   { type: 'open' }                          the next box (a new day)
//   { type: 'put', item, row, at }            an item, from the box or a shelf, to slot `at` of `row`
//   { type: 'back', item }                    an item back to the box
//   { type: 'deco', kind, row, at }           a decoration from the stock onto a shelf
//   { type: 'shift', row, at, to, toAt }      whatever is in a slot, to another slot
//   { type: 'undeco', row, at }               a decoration back to the stock
//   { type: 'store', item } / { type: 'unstore', item }   an item to the reserve, or back
import { seedFrom, randInt } from './rng.js';
import { arrange, segments } from './arrange.js';

export const SHELF_VERSION = 1;
export class ShelfError extends Error {}

const DECO = '~';
const isDeco = (s) => typeof s === 'string' && s.startsWith(DECO);
const tagsOf = (item, facet) => {
  const v = item.tags?.[facet];
  return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
};

/** Everything at hand for a loaded shelf game. */
export function shelfContext(game) {
  const items = new Map(game.items.map((w) => [w.id, w]));
  return { game, world: game.world, items, shares: game.shares };
}

function shuffle(st, xs) {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = randInt(st, i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/** The items of a collection (all of them, or those its filter lets through), sorted by id. */
export function collectionItems(C, id) {
  const W = C.world;
  const col = id ? W.collections.find((c) => c.id === id) : null;
  if (id && !col) throw new ShelfError(`no collection ${JSON.stringify(id)}`);
  const ok = (it) => !col?.where || Object.entries(col.where).every(([f, vs]) => tagsOf(it, f).some((v) => vs.includes(v)));
  return C.game.items.filter(ok).map((it) => it.id);
}

/**
 * A new game. `opts.seed` (any string); `opts.collection` (a [[collection]]'s id, or none for all
 * items); `opts.visitors` and `opts.rewards` (default true) switch those off.
 */
export function newShelf(C, opts = {}) {
  const W = C.world;
  const seed = String(opts.seed ?? 'shelf');
  const setup = { seed, collection: opts.collection ?? null, visitors: opts.visitors !== false, rewards: opts.rewards !== false };
  const st = {
    engine: 'opencurator', mode: 'shelf', version: SHELF_VERSION, game: W.id,
    seed, rng: seedFrom(seed), setup,
    day: 0, deck: [], box: [], reserve: [],
    rows: Array.from({ length: W.shelf.rows }, () => []), open: W.shelf.start,
    stock: Object.fromEntries(W.decorations.map((d) => [d.id, d.start])),
    visitor: null, visitors: [], rewards: [], found: {}, news: [], log: [],
  };
  st.deck = shuffle(st, collectionItems(C, setup.collection));
  return st;
}

/** The width an item or a decoration takes on a shelf. */
export function widthOf(C, slot) {
  if (isDeco(slot)) return C.world.decorationById.get(slot.slice(1))?.width ?? 0;
  const it = C.items.get(slot);
  return Number(it?.keys?.[C.world.shelf.size] ?? C.world.shelf.itemWidth);
}
export const rowWidth = (C, row) => row.reduce((s, x) => s + widthOf(C, x), 0);
/** How full the open shelves are, 0 to 1. */
export function fill(C, st) {
  const cap = C.world.shelf.width * st.open;
  return cap ? st.rows.slice(0, st.open).reduce((s, r) => s + rowWidth(C, r), 0) / cap : 1;
}

/** Where an item is: { box: true }, { row, at }, { reserve: true }, or null. */
export function whereIs(st, id) {
  if (st.box.includes(id)) return { box: true };
  if (st.reserve.includes(id)) return { reserve: true };
  for (let r = 0; r < st.rows.length; r++) { const at = st.rows[r].indexOf(id); if (at >= 0) return { row: r, at }; }
  return null;
}

/**
 * Deals the next box: `size` items, partly in small clusters sharing a tag of one of the box's
 * cluster facets (two or three books by one author, say), so that every box holds something to
 * put together; the rest as they come. Deterministic: it reads only the deck and the generator.
 */
function dealBox(C, st) {
  const B = C.world.box;
  const size = st.day === 1 && B.first ? B.first : B.size;
  const out = [];
  for (let k = 0; k < B.clusters && out.length < size && st.deck.length; k++) {
    const head = st.deck.shift();
    out.push(head);
    const item = C.items.get(head);
    const facets = B.cluster.filter((f) => tagsOf(item, f).length);
    if (!facets.length) continue;
    const f = facets[randInt(st, facets.length)];
    const vs = tagsOf(item, f);
    const v = vs[randInt(st, vs.length)];
    const want = B.clusterSize[0] + randInt(st, B.clusterSize[1] - B.clusterSize[0] + 1) - 1;
    for (let i = 0; i < st.deck.length && out.length < size && want > 0; i++) {
      if (out.filter((id) => tagsOf(C.items.get(id), f).includes(v)).length > want) break;
      if (tagsOf(C.items.get(st.deck[i]), f).includes(v)) { out.push(st.deck[i]); st.deck.splice(i, 1); i--; }
    }
  }
  while (out.length < size && st.deck.length) out.push(st.deck.shift());
  return out;
}

const rowOk = (C, st, row) => {
  if (!Number.isInteger(row) || row < 0 || row >= st.open) throw new ShelfError(`shelf ${row} is not open`);
};
const atOk = (st, row, at, extra = 0) => {
  if (!Number.isInteger(at) || at < 0 || at > st.rows[row].length + extra) throw new ShelfError(`no slot ${at} on shelf ${row}`);
};
const fits = (C, st, row, slot, leaving = null) => {
  const w = rowWidth(C, st.rows[row]) - (leaving !== null && leaving.row === row ? widthOf(C, slot) : 0) + widthOf(C, slot);
  if (w > C.world.shelf.width + 1e-9) throw new ShelfError(`shelf ${row} is full`);
};
/** Takes an item out of wherever it is (box, a shelf, the reserve). */
function lift(st, id) {
  const where = whereIs(st, id);
  if (!where) throw new ShelfError(`${id} is not in the game`);
  if (where.box) st.box.splice(st.box.indexOf(id), 1);
  else if (where.reserve) st.reserve.splice(st.reserve.indexOf(id), 1);
  else st.rows[where.row].splice(where.at, 1);
  return where;
}

/** Applies one command; `st.news` then says what it brought (new harmonies, a visitor pleased, a gift). */
export function apply(C, st, cmd) {
  const W = C.world;
  const before = scoreShelf(C, st);
  st.news = [];
  const t = cmd.type;
  if (t === 'open') {
    if (st.box.length >= W.box.limit) throw new ShelfError('unpack the box first');
    st.day++;
    if (st.day > 1 && st.open < W.shelf.rows && fill(C, st) >= W.shelf.unlock) { st.open++; st.news.push({ type: 'shelf', row: st.open - 1 }); }
    const box = dealBox(C, st);
    st.box.push(...box);
    st.news.push({ type: 'box', day: st.day, items: box });
    if (!box.length) st.news.push({ type: 'empty' });
    if (st.setup.visitors) arrive(C, st);
  } else if (t === 'put') {
    const where = whereIs(st, cmd.item);
    if (!where) throw new ShelfError(`${cmd.item} is not in the game`);
    rowOk(C, st, cmd.row);
    atOk(st, cmd.row, cmd.at, where.row === cmd.row ? -1 : 0);
    fits(C, st, cmd.row, cmd.item, where.row !== undefined ? where : null);
    lift(st, cmd.item);
    st.rows[cmd.row].splice(cmd.at, 0, cmd.item);
  } else if (t === 'back') {
    const where = whereIs(st, cmd.item);
    if (!where || where.box) throw new ShelfError(`${cmd.item} is not on a shelf`);
    lift(st, cmd.item);
    st.box.push(cmd.item);
  } else if (t === 'deco') {
    const d = W.decorationById.get(cmd.kind);
    if (!d) throw new ShelfError(`no decoration ${JSON.stringify(cmd.kind)}`);
    if ((st.stock[cmd.kind] || 0) < 1) throw new ShelfError(`no ${cmd.kind} left`);
    rowOk(C, st, cmd.row);
    atOk(st, cmd.row, cmd.at);
    fits(C, st, cmd.row, DECO + cmd.kind);
    st.stock[cmd.kind]--;
    st.rows[cmd.row].splice(cmd.at, 0, DECO + cmd.kind);
  } else if (t === 'shift') {
    rowOk(C, st, cmd.row);
    rowOk(C, st, cmd.to);
    const slot = st.rows[cmd.row][cmd.at];
    if (slot === undefined) throw new ShelfError(`no slot ${cmd.at} on shelf ${cmd.row}`);
    atOk(st, cmd.to, cmd.toAt, cmd.to === cmd.row ? -1 : 0);
    fits(C, st, cmd.to, slot, { row: cmd.row });
    st.rows[cmd.row].splice(cmd.at, 1);
    st.rows[cmd.to].splice(cmd.toAt, 0, slot);
  } else if (t === 'undeco') {
    rowOk(C, st, cmd.row);
    const slot = st.rows[cmd.row][cmd.at];
    if (!isDeco(slot)) throw new ShelfError(`slot ${cmd.at} on shelf ${cmd.row} holds no decoration`);
    st.rows[cmd.row].splice(cmd.at, 1);
    st.stock[slot.slice(1)] = (st.stock[slot.slice(1)] || 0) + 1;
  } else if (t === 'store') {
    const where = whereIs(st, cmd.item);
    if (!where || where.reserve) throw new ShelfError(`${cmd.item} cannot be put away`);
    lift(st, cmd.item);
    st.reserve.push(cmd.item);
  } else if (t === 'unstore') {
    if (!st.reserve.includes(cmd.item)) throw new ShelfError(`${cmd.item} is not in the reserve`);
    lift(st, cmd.item);
    st.box.push(cmd.item);
  } else {
    throw new ShelfError(`unknown command ${JSON.stringify(t)}`);
  }
  st.log.push(cleanCommand(cmd));
  settle(C, st, before);
  return st;
}

const cleanCommand = (cmd) => {
  const keep = { open: [], put: ['item', 'row', 'at'], back: ['item'], deco: ['kind', 'row', 'at'], shift: ['row', 'at', 'to', 'toAt'], undeco: ['row', 'at'], store: ['item'], unstore: ['item'] }[cmd.type];
  const out = { type: cmd.type };
  for (const k of keep) out[k] = cmd[k];
  return out;
};

/** A visitor may come in with a day's box: one whose wish the items in the game could meet. */
function arrive(C, st) {
  const W = C.world;
  if (st.visitor || !W.visitors.list.length) return;
  if (st.day < W.visitors.first || (st.day - W.visitors.first) % W.visitors.every) return;
  const have = [...st.box, ...st.rows.flat().filter((x) => !isDeco(x))].map((id) => C.items.get(id));
  const able = W.visitors.list.filter((v) => !st.visitors.includes(v.id) && have.filter((it) => tagsOf(it, v.facet).includes(v.value)).length >= v.n);
  if (!able.length) return;
  const v = able[randInt(st, able.length)];
  st.visitor = { id: v.id, day: st.day };
  st.news.push({ type: 'visitor', visitor: v.id });
}

/** Whether a visitor's wish is on a shelf now: `n` items side by side sharing their tag. */
export function wishMet(C, st, v) {
  for (const row of rowsOf(C, st)) {
    for (const seg of segments(row)) {
      let run = 0;
      for (const it of seg.items) { run = tagsOf(it, v.facet).includes(v.value) ? run + 1 : 0; if (run >= v.n) return true; }
    }
  }
  return false;
}

/** After a command: the notebook, the visitor, the rewards. */
function settle(C, st, before) {
  const W = C.world;
  const now = scoreShelf(C, st);
  const had = new Set(before.harmonies.map((h) => `${h.key}@${h.row}:${h.start}-${h.end}`));
  for (const h of now.harmonies) {
    const isNew = !had.has(`${h.key}@${h.row}:${h.start}-${h.end}`);
    const first = !st.found[h.key];
    if (first) st.found[h.key] = { criterion: h.criterion, day: st.day, best: h.points, length: h.length, ...pickNamed(h) };
    else if (h.points > st.found[h.key].best) Object.assign(st.found[h.key], { best: h.points, length: h.length, ...pickNamed(h) });
    if (isNew) st.news.push({ type: 'harmony', key: h.key, row: h.row, start: h.start, end: h.end, points: h.points, first });
  }
  if (st.visitor) {
    const v = W.visitors.byId.get(st.visitor.id);
    if (wishMet(C, st, v)) {
      st.visitors.push(v.id);
      if (v.gift && W.decorationById.has(v.gift)) st.stock[v.gift] = (st.stock[v.gift] || 0) + 1;
      st.news.push({ type: 'pleased', visitor: v.id, gift: v.gift });
      st.visitor = null;
    }
  }
  if (st.setup.rewards) {
    W.rewards.forEach((r, i) => {
      if (st.rewards.includes(i) || now.total < r.at) return;
      st.rewards.push(i);
      st.stock[r.give] = (st.stock[r.give] || 0) + r.n;
      st.news.push({ type: 'reward', give: r.give, n: r.n, at: r.at });
    });
  }
}
const pickNamed = (h) => {
  const out = {};
  for (const k of ['value', 'values', 'from', 'to', 'dir']) if (h[k] !== undefined) out[k] = h[k];
  return out;
};

/** The shelves as the scorer reads them: each slot { item } or { sep }. */
export function rowsOf(C, st) {
  return st.rows.map((row) => row.map((s) => (isDeco(s) ? { sep: s.slice(1) } : { item: C.items.get(s) })));
}

/** The harmony on the shelves now: the total, each shelf's, and every harmony found. */
export function scoreShelf(C, st) {
  return arrange(C.world.harmonies, rowsOf(C, st), { shares: C.shares });
}

/**
 * What putting `item` at slot `at` of `row` would bring: the change in harmony, and the harmonies
 * it would make that are not there now. Null if it cannot go there.
 */
export function preview(C, st, item, row, at) {
  const copy = { ...st, rows: st.rows.map((r) => r.slice()), box: st.box.slice(), reserve: st.reserve.slice() };
  const before = scoreShelf(C, st);
  try {
    const where = whereIs(copy, item);
    if (!where) return null;
    rowOk(C, copy, row);
    atOk(copy, row, at, where.row === row ? -1 : 0);
    fits(C, copy, row, item, where.row !== undefined ? where : null);
    lift(copy, item);
    copy.rows[row].splice(at, 0, item);
  } catch (e) {
    if (e instanceof ShelfError) return null;
    throw e;
  }
  const after = scoreShelf(C, copy);
  const had = new Set(before.harmonies.map((h) => `${h.key}|${h.items.join(',')}`));
  return { delta: after.total - before.total, total: after.total, made: after.harmonies.filter((h) => h.items.includes(item) && !had.has(`${h.key}|${h.items.join(',')}`)) };
}

/** A game from its setup and commands: the same state, every time. */
export function replayShelf(C, setup, log) {
  const st = newShelf(C, setup);
  for (const cmd of log) apply(C, st, cmd);
  return st;
}

/** A save: what replayShelf needs. */
export const saveShelf = (st) => ({ engine: 'opencurator', mode: 'shelf', version: SHELF_VERSION, game: st.game, setup: st.setup, log: st.log });
