// The shelf mode (src/shelf.js, src/shelf-game.js) on the example pantry: loading, boxes, moves,
// separators, shelves opening, visitors, rewards, previews, and replays that give the same state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { engineFromDir, loadGameDir } from '../src/node.js';
import { loadGame, GameError } from '../src/index.js';

const DIR = fileURLToPath(new URL('../examples/pantry/', import.meta.url));
const engine = await engineFromDir(DIR);

test('the pantry loads as a shelf game', async () => {
  assert.equal(engine.mode, 'shelf');
  assert.equal(engine.world.shelf.rows, 3);
  assert.equal(engine.items.size, 32);
  assert.equal(engine.world.harmonies.length, 7);
  assert.equal(engine.label('origin', 'india', 'it'), 'India');
  assert.deepEqual(engine.item('cumin').tags.use.constructor, Array);
  const g = await loadGameDir(DIR, { params: { shelf_width: 80 } });
  assert.equal(g.world.shelf.width, 80);
});

test('a box: clusters sharing a tag, dealt from the seed', () => {
  const st = engine.newGame({ seed: 'jars' });
  engine.apply(st, { type: 'open' });
  assert.equal(st.day, 1);
  assert.equal(st.box.length, 6);
  const again = engine.newGame({ seed: 'jars' });
  engine.apply(again, { type: 'open' });
  assert.deepEqual(again.box, st.box);
  const other = engine.newGame({ seed: 'other' });
  engine.apply(other, { type: 'open' });
  assert.notDeepEqual(other.box, st.box);
  // Some tag of a cluster facet is shared by at least two jars of the box.
  const shared = ['origin', 'use'].some((f) => {
    const n = new Map();
    for (const id of st.box) for (const v of [].concat(engine.item(id).tags[f])) n.set(v, (n.get(v) || 0) + 1);
    return [...n.values()].some((c) => c >= 2);
  });
  assert.ok(shared);
});

test('putting, moving, taking back, decorating', () => {
  const st = engine.newGame({ seed: 'jars' });
  engine.apply(st, { type: 'open' });
  const [a, b, c] = st.box;
  engine.apply(st, { type: 'put', item: a, row: 0, at: 0 });
  engine.apply(st, { type: 'put', item: b, row: 0, at: 0 });
  assert.deepEqual(st.rows[0], [b, a]);
  engine.apply(st, { type: 'put', item: b, row: 0, at: 1 });   // moved after a
  assert.deepEqual(st.rows[0], [a, b]);
  engine.apply(st, { type: 'deco', kind: 'divider', row: 0, at: 1 });
  assert.deepEqual(st.rows[0], [a, '~divider', b]);
  assert.equal(st.stock.divider, 1);
  engine.apply(st, { type: 'shift', row: 0, at: 1, to: 0, toAt: 2 });
  assert.deepEqual(st.rows[0], [a, b, '~divider']);
  engine.apply(st, { type: 'undeco', row: 0, at: 2 });
  assert.equal(st.stock.divider, 2);
  engine.apply(st, { type: 'back', item: a });
  assert.ok(st.box.includes(a));
  engine.apply(st, { type: 'store', item: c });
  assert.deepEqual(st.reserve, [c]);
  engine.apply(st, { type: 'unstore', item: c });
  assert.ok(st.box.includes(c));
  assert.throws(() => engine.apply(st, { type: 'put', item: a, row: 1, at: 0 }), /shelf 1 is not open/);
  assert.throws(() => engine.apply(st, { type: 'put', item: 'nope', row: 0, at: 0 }), /not in the game/);
  assert.throws(() => engine.apply(st, { type: 'deco', kind: 'basil', row: 0, at: 0 }), /no basil left/);
  assert.throws(() => engine.apply(st, { type: 'dance' }), /unknown command/);
});

test('a full shelf refuses more; a new shelf opens on a later day once the open ones are full enough', () => {
  const st = engine.newGame({ seed: 'full' });
  for (let day = 0; day < 3; day++) {
    engine.apply(st, { type: 'open' });
    for (const id of st.box.slice()) {
      const row = st.rows.findIndex((r, i) => i < st.open && engine.rowWidth(r) + engine.widthOf(id) <= engine.world.shelf.width);
      if (row >= 0) engine.apply(st, { type: 'put', item: id, row, at: st.rows[row].length });
    }
  }
  assert.ok(st.open >= 2, `open ${st.open}`);
  const full = st.rows[0];
  assert.ok(engine.rowWidth(full) <= engine.world.shelf.width);
});

test('harmonies, the notebook and the news after a move', () => {
  const st = engine.newGame({ seed: 'jars' });
  engine.apply(st, { type: 'open' });
  // Two jars of one origin side by side.
  const byOrigin = new Map();
  for (const id of st.box) { const o = engine.item(id).tags.origin; byOrigin.set(o, [...(byOrigin.get(o) || []), id]); }
  const pair = [...byOrigin.values()].find((x) => x.length >= 2);
  assert.ok(pair, 'the box has two jars of one origin');
  engine.apply(st, { type: 'put', item: pair[0], row: 0, at: 0 });
  const p = engine.preview(st, pair[1], 0, 1);
  assert.ok(p.delta > 0);
  assert.ok(p.made.some((h) => h.criterion === 'origin'));
  engine.apply(st, { type: 'put', item: pair[1], row: 0, at: 1 });
  const s = engine.score(st);
  assert.equal(s.total, p.total);
  const h = s.harmonies.find((x) => x.criterion === 'origin');
  assert.ok(st.news.some((n) => n.type === 'harmony' && n.key === h.key && n.first));
  assert.ok(st.found[h.key]);
  assert.match(engine.name(h, 'en'), /^From /);
  assert.match(engine.name(h, 'it'), /^Da /);
  // The notebook keeps it when the run is broken.
  engine.apply(st, { type: 'back', item: pair[1] });
  assert.ok(st.found[h.key]);
  assert.equal(engine.preview(st, pair[1], 2, 0), null);   // shelf 2 is not open
});

test('a visitor comes with a later box, is pleased by a run of their tag, and leaves a gift', () => {
  // Find a seed where the baker comes.
  for (let k = 0; k < 40; k++) {
    const st = engine.newGame({ seed: `v${k}` });
    engine.apply(st, { type: 'open' });
    engine.apply(st, { type: 'open' });
    if (!st.visitor) continue;
    const v = engine.world.visitors.byId.get(st.visitor.id);
    const sweet = [...st.box, ...st.rows.flat()].filter((id) => engine.item(id).tags.use.includes(v.value));
    assert.ok(sweet.length >= v.n);
    sweet.slice(0, v.n).forEach((id, i) => engine.apply(st, { type: 'put', item: id, row: 0, at: i }));
    assert.equal(st.visitor, null);
    assert.deepEqual(st.visitors, ['baker']);
    assert.equal(st.stock.basil >= 1, true);
    assert.ok(st.news.some((n) => n.type === 'pleased'));
    // Without visitors, nobody comes.
    const quiet = engine.newGame({ seed: `v${k}`, visitors: false });
    engine.apply(quiet, { type: 'open' });
    engine.apply(quiet, { type: 'open' });
    assert.equal(quiet.visitor, null);
    return;
  }
  assert.fail('no seed brought the baker');
});

test('collections filter the deck', () => {
  const st = engine.newGame({ seed: 'asia', collection: 'asia' });
  assert.ok(st.deck.length > 0);
  for (const id of st.deck) assert.ok(['india', 'china'].includes(engine.item(id).tags.origin));
  assert.throws(() => engine.newGame({ collection: 'mars' }), /no collection/);
});

test('a seed and its moves give the same state and the same harmony', () => {
  const st = engine.newGame({ seed: 'replay' });
  for (let day = 0; day < 4; day++) {
    engine.apply(st, { type: 'open' });
    for (const id of st.box.slice()) {
      for (let row = 0; row < st.open; row++) {
        const at = engine.rowWidth(st.rows[row]) + engine.widthOf(id) <= engine.world.shelf.width ? Math.floor(st.rows[row].length / 2) : -1;
        if (at >= 0) { engine.apply(st, { type: 'put', item: id, row, at }); break; }
      }
    }
    if (st.stock.divider && engine.rowWidth(st.rows[0]) + 2 <= engine.world.shelf.width) engine.apply(st, { type: 'deco', kind: 'divider', row: 0, at: 1 });
  }
  const saved = JSON.parse(JSON.stringify(engine.save(st)));
  const again = engine.load(saved);
  assert.equal(engine.fingerprint(again), engine.fingerprint(st));
  assert.equal(engine.score(again).total, engine.score(st).total);
  assert.ok(engine.score(st).total > 0);
});

test('errors name the file and the key', async () => {
  const files = {
    'game.toml': '[game]\nid = "x"\nmode = "shelf"\n[[facet]]\nid = "a"\nvalues = ["p"]\n[[harmony]]\nkind = "group"\nfacet = "b"\n[shelf]\nstart = 5\n',
  };
  await assert.rejects(loadGame((n) => { if (!(n in files)) throw new Error('no file'); return files[n]; }), (e) => {
    assert.ok(e instanceof GameError);
    assert.deepEqual(e.errors, ['game.toml: shelf.start: cannot be more than shelf.rows', 'game.toml: harmony.0.facet: no facet "b"']);
    return true;
  });
  const bad = { 'game.toml': '[game]\nid = "x"\nmode = "gallery"\n' };
  await assert.rejects(loadGame((n) => { if (!(n in bad)) throw new Error('no file'); return bad[n]; }), /not a mode/);
});
