// The engine's rules on small games written here, and on the aquarium example: the plan, every
// part of the score, the draft and its passing, swaps, ties, the taste, determinism and replay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame, createEngine, score, GameError, CommandError, fingerprint } from '../src/index.js';
import { engineFromDir } from '../src/node.js';

const VOCAB = { a: [['x', 'X'], ['y', 'Y'], ['z', 'Z']], b: [['p', 'P'], ['q', 'Q']] };

/** A game from a game.toml text, with `n` works cycling through the tags (or the given works). */
async function mini(toml, { works = null, params = '' } = {}) {
  const ws = works || Array.from({ length: 200 }, (_, i) => ({ id: `w${String(i).padStart(3, '0')}`, title: `Work ${i}`, year: 1500 + i, tags: { a: 'xyz'[i % 3], b: 'pq'[Math.floor(i / 3) % 2] } }));
  const draft = toml.includes('[draft]') ? '' : '\n[draft]\nrounds = 1\npicks = 1\nhand = 1\nsolo_hand = 1\n';
  const files = { 'game.toml': toml + draft, 'params.toml': params };
  const game = await loadGame((n) => { if (!(n in files)) throw new Error(`no ${n}`); return files[n]; }, { works: { vocabulary: VOCAB, works: ws } });
  return createEngine(game);
}
const BASE = `
[game]
id = "mini"
[[facet]]
id = "a"
weight = 2
[[facet]]
id = "b"
`;
/** A museum: a work with the given tags ("xp" = a x, b p) or null, per place. */
const W = (s) => (s === '.' ? null : { id: s, tags: { a: s[0], b: s[1] } });
const museum = (rows) => rows.join(' ').split(/\s+/).map(W);

test('the plan: rooms, holes, walls, lines, spots', async () => {
  const e = await mini(`${BASE}
[grid]
rooms = ["A A B", "A # B", "C C C"]
walls = ["0,0|1,0"]
[[grid.spot]]
kind = "hall"
cells = ["2,2"]
multiplier = 2
`);
  const G = e.world.grid;
  assert.equal(G.cells.length, 8);
  assert.deepEqual(G.rooms.map((r) => [r.id, r.cells.length]), [['A', 3], ['B', 2], ['C', 3]]);
  // The wall between 0,0 and 1,0 cuts their edge and the top row's line.
  const c = (x, y) => G.at[y * G.width + x];
  assert.ok(!G.neighbours[c(0, 0)].includes(c(1, 0)));
  assert.ok(G.neighbours[c(0, 0)].includes(c(0, 1)));
  assert.deepEqual(G.lines.map((l) => l.map((i) => `${G.cells[i].x},${G.cells[i].y}`).join(' ')).sort(),
    ['0,0 0,1 0,2', '0,2 1,2 2,2', '1,0 2,0', '2,0 2,1 2,2'].sort());
  assert.equal(G.cells[c(2, 2)].spot, 0);
});

test('room walls with doors', async () => {
  const e = await mini(`${BASE}
[grid]
rooms = ["A A B B"]
room_walls = true
doors = []
`);
  assert.equal(e.world.grid.edges.length, 2);
  const e2 = await mini(`${BASE}
[grid]
rooms = ["A A B B"]
room_walls = true
doors = ["1,0|2,0"]
`);
  assert.equal(e2.world.grid.edges.length, 3);
});

test('adjacency: the weight of every shared tag, doubled by a hall', async () => {
  const e = await mini(`${BASE}
[grid]
rooms = ["A A A"]
[[grid.spot]]
kind = "hall"
cells = ["2,0"]
multiplier = 2
[sequence]
min = 9
`);
  const s = score(e.world, museum(['xp xp yp']));
  // xp-xp: a (2) + b (1) = 3; xp-yp: b (1), doubled by the hall = 2.
  assert.deepEqual(s.edges.map((x) => [x.facets.join(), x.points]), [['a,b', 3], ['b', 2]]);
  assert.equal(s.adjacency, 5);
  assert.equal(s.total, 5);
});

test('sequences: three or more in a line sharing a tag, growing, stopped by gaps and walls', async () => {
  const e = await mini(`${BASE}
[grid]
rooms = ["A A A A A", "A A A A A"]
walls = ["3,1|4,1"]
[sequence]
min = 3
points = [0, 0, 0, 3, 6]
step = 5
`);
  // Top row: five p's (a mixed so a gives none): 6 + 5 = 11 for length 5.
  let s = score(e.world, museum(['xp yp zp xp yp', '. . . . .']));
  assert.deepEqual(s.runs.map((r) => [r.facet, r.value, r.length, r.points]), [['b', 'p', 5, 11]]);
  // A gap breaks it into 2 and 2: nothing.
  s = score(e.world, museum(['xp yp . xp yp', '. . . . .']));
  assert.equal(s.runs.length, 0);
  // The wall in the bottom row cuts a run of four into three (scores) and one.
  s = score(e.world, museum(['. . . . .', 'xq yq zq xq yq']));
  assert.deepEqual(s.runs.map((r) => [r.facet, r.length, r.points]), [['b', 4, 6]]);
  s = score(e.world, museum(['. . . . .', 'xq xq xq yp yq']));
  assert.deepEqual(s.runs.map((r) => [r.facet, r.value, r.length]), [['a', 'x', 3], ['b', 'q', 3]]);
});

test('rooms: a finished room scores its best theme; unfinished rooms nothing', async () => {
  const toml = (mode) => `${BASE}
[grid]
rooms = ["A A A B B"]
[sequence]
min = 9
[rooms]
score = "${mode}"
[[theme]]
id = "one-a"
kind = "same"
facet = "a"
per_work = 2
[[theme]]
id = "all-b"
kind = "same"
facet = "b"
points = 1
[[theme]]
id = "mixed-a"
kind = "distinct"
facet = "a"
points = 4
[[theme]]
id = "span"
kind = "span"
facet = "b"
across = "a"
n = 3
points = 10
[[theme]]
id = "two-of"
kind = "majority"
facet = "a"
n = 2
points = 1
`;
  const best = await mini(toml('best'));
  let s = score(best.world, museum(['xp xp xp . .']));
  assert.deepEqual(s.roomScores.map((r) => [r.theme, r.points]), [['one-a', 6]]);
  s = score(best.world, museum(['xp yp zp yq yq']));
  assert.deepEqual(s.roomScores.map((r) => [r.room, r.theme, r.points]), [[0, 'span', 10], [1, 'one-a', 4]]);
  const all = await mini(toml('all'));
  s = score(all.world, museum(['xp yp zp yq yq']));
  assert.deepEqual(s.roomScores.map((r) => r.theme), ['span', 'mixed-a', 'all-b', 'one-a', 'all-b', 'two-of']);
});

test('goals: each kind', async () => {
  const e = await mini(`${BASE}
[grid]
rooms = ["A A B", "A A B", "C C B"]
[[grid.spot]]
kind = "hall"
cells = ["1,1"]
[[facet]]
id = "c"
from = "a"
values = [["xy", "X or Y"], ["zz", "Z"]]
map = { x = "xy", y = "xy", z = "zz" }
[goals]
deal = 0
[[goal]]
id = "count"
kind = "count"
n = 3
where = { a = "x" }
points = 1
[[goal]]
id = "room"
kind = "room"
n = 3
where = { b = "q" }
points = 1
[[goal]]
id = "line"
kind = "line"
n = 3
where = { a = ["x", "y"] }
points = 1
[[goal]]
id = "cluster"
kind = "cluster"
n = 4
where = { c = "xy" }
points = 1
[[goal]]
id = "distinct"
kind = "distinct"
n = 3
of = "a"
points = 1
[[goal]]
id = "pair"
kind = "pair"
n = 2
where = { a = "z" }
with = { b = "p" }
points = 1
[[goal]]
id = "spot"
kind = "spot"
spot = "hall"
where = { a = "z" }
points = 1
[[goal]]
id = "rooms"
kind = "rooms"
where = { b = "q" }
points = 1
[[goal]]
id = "timeline"
kind = "timeline"
n = 3
of = "a"
points = 1
`);
  const cells = museum(['xp yp zq', 'xq zq zq', 'xp xq zq']);
  for (const w of cells) if (w) w.tags.c = w.tags.a === 'z' ? 'zz' : 'xy';
  const s = score(e.world, cells, { goals: e.world.goals.map((g) => g.id) });
  const got = Object.fromEntries(s.goalScores.map((g) => [g.goal, `${g.have}/${g.need}${g.met ? ' met' : ''}`]));
  assert.deepEqual(got, {
    count: '3/3 met',       // three x
    room: '3/3 met',        // room B: zq zq zq
    line: '3/3 met',        // the left column: x x x
    cluster: '4/4 met',     // x and y joined: xp yp xq xp xq (5)
    distinct: '3/3 met',
    pair: '2/2 met',        // zq-yp (0,1... ) and zq-xp
    spot: '1/1 met',        // the hall (1,1) holds zq
    rooms: '3/3 met',
    timeline: '3/3 met',    // x, y, z along the top row
  });
  const empty = score(e.world, museum(['. . .', '. . .', '. . .']), { goals: ['rooms', 'spot'] });
  assert.deepEqual(empty.goalScores.map((g) => [g.have, g.need, g.met]), [[0, 3, false], [0, 1, false]]);
});

const DRAFT = `${BASE}
[grid]
rooms = ["A A A", "B B B"]
[draft]
rounds = 2
hand = 4
picks = 3
pass = ["left", "right"]
solo_hand = 3
[swap]
per_game = 1
`;

test('the draft: hands of K, pick one, pass the rest, alternating; discard after the picks', async () => {
  const e = await mini(DRAFT);
  const st = e.newGame({ seed: 's', players: ['A', 'B', 'C'] });
  assert.equal(st.hands.length, 3);
  assert.ok(st.hands.every((h) => h.length === 4));
  const before = st.hands.map((h) => h.slice());
  e.take(st, 0, before[0][0], 0);
  assert.throws(() => e.take(st, 0, before[0][1], 1), CommandError);           // once per turn
  assert.throws(() => e.take(st, 1, before[0][1], 1), CommandError);           // not in B's hand
  e.take(st, 1, before[1][0], 0);
  assert.deepEqual(e.waiting(st), [2]);
  e.take(st, 2, before[2][0], 0);
  // Round 1 passes left: seat 1 now holds what seat 0 had left.
  assert.deepEqual(st.hands[1], before[0].slice(1));
  assert.deepEqual(st.hands[0], before[2].slice(1));
  assert.throws(() => e.take(st, 0, st.hands[0][0], 0), CommandError);         // place taken
  for (let p = 0; p < 2; p++) for (let s = 0; s < 3; s++) e.take(st, s, st.hands[s][0], p + 1);
  // Three picks from hands of four: one left each, discarded; round 2 deals afresh, passing right.
  assert.equal(st.round, 1);
  assert.equal(st.discard.length, 3);
  const r2 = st.hands.map((h) => h.slice());
  for (let s = 0; s < 3; s++) e.take(st, s, st.hands[s][0], 3);
  assert.deepEqual(st.hands[0], r2[1].slice(1));
  for (let p = 0; p < 2; p++) for (let s = 0; s < 3; s++) e.take(st, s, st.hands[s][0], 4 + p);
  assert.ok(st.over);
  assert.ok(st.museums.every((m) => m.cells.every(Boolean)));
  assert.throws(() => e.take(st, 0, 'w000', 0), /over/);
  // Nobody holds a work twice.
  const all = st.museums.flatMap((m) => m.cells);
  assert.equal(new Set(all).size, all.length);
});

test('solo: a fresh hand each pick, the rest discarded; one swap per game', async () => {
  const e = await mini(DRAFT);
  const st = e.newGame({ seed: 'solo' });
  assert.ok(st.solo);
  for (let t = 0; t < 6; t++) {
    assert.equal(st.hands[0].length, 3);
    e.take(st, 0, st.hands[0][1], t);
    assert.equal(st.discard.length, 2 * (t + 1));
    if (t === 2) {
      const [a, b] = [st.museums[0].cells[0], st.museums[0].cells[1]];
      e.swap(st, 0, 0, 1);
      assert.deepEqual(st.museums[0].cells.slice(0, 2), [b, a]);
      assert.throws(() => e.swap(st, 0, 0, 1), /no swap left/);
    }
  }
  assert.ok(st.over);
  const r = e.soloResult(st);
  assert.equal(typeof r.total, 'number');
});

test('determinism: the same seed deals the same game; a save replays exactly', async () => {
  const e = await engineFromDir(new URL('../examples/aquarium', import.meta.url).pathname);
  const a = e.newGame({ seed: 'x', players: ['A', 'B'] });
  const b = e.newGame({ seed: 'x', players: ['A', 'B'] });
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint(e.newGame({ seed: 'y', players: ['A', 'B'] })));
  let k = 0;
  while (!a.over) {
    for (const s of e.waiting(a)) {
      const empty = a.museums[s].cells.findIndex((x) => x === null);
      e.take(a, s, a.hands[s][k++ % a.hands[s].length], empty);
      if (k === 5) e.swap(a, 0, 0, 1);
    }
  }
  const saved = JSON.parse(JSON.stringify(e.save(a)));
  const again = e.load(saved);
  assert.equal(fingerprint(again), fingerprint(a));
  assert.deepEqual(e.standings(again).map((r) => r.total), e.standings(a).map((r) => r.total));
  // Each seat's command stream, merged in order, is the log.
  assert.equal(e.commandsOf(a, 0).length + e.commandsOf(a, 1).length, a.log.length);
  // The state is plain JSON.
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});

test('ties are broken by the game\'s order, then by seat', async () => {
  const e = await mini(`${DRAFT}
[ties]
order = ["rooms", "last-seat"]
`);
  const st = e.newGame({ seed: 't', players: ['A', 'B'] });
  const s = e.standings(st);
  assert.deepEqual(s.map((r) => r.seat), [1, 0]);   // 0 points each, no rooms: the later seat
  assert.ok(s[0].tiedOnPoints);
});

test('taste: GlassBox maps per tag on the regions, moved between rounds; the vogue', async () => {
  const e = await engineFromDir(new URL('../examples/aquarium', import.meta.url).pathname);
  assert.ok(e.game.gb.map('Taste.colour.blue') !== null);
  assert.equal(e.game.gb.mapRules.length, 1);
  const st = e.newGame({ seed: 'taste' });
  const blue = e.game.gb.map('Taste.colour.blue');
  const before = st.taste.maps[blue].slice();
  assert.equal(st.vogue.length, 2);
  while (st.round === 0) e.take(st, 0, st.hands[0][0], st.museums[0].cells.indexOf(null));
  // The warm current raised blue everywhere it was below 2 (after decay and diffusion).
  assert.ok(st.taste.maps[blue].some((v, i) => v !== before[i]));
  assert.equal(st.vogueHistory.length, 1);
});

test('errors name the key', async () => {
  await assert.rejects(mini(`${BASE}
[grid]
rooms = ["A A"]
[draft]
rounds = 3
picks = 1
hand = 1
solo_hand = 1
`), (err) => err instanceof GameError && /3 picks, but the museum has only 2 places/.test(err.message));
  await assert.rejects(mini(`${BASE}
[[goal]]
id = "g"
kind = "count"
n = 2
where = { a = "nope" }
`), /goal\.0\.where\.a: "nope" is not a value of a/);
});
