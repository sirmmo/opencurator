// The table: a quick game played by several seats at once from a room's log, as online play runs
// it. The simultaneous draft (nothing hung before the step, the hands passing at it), the picks the
// table makes itself (computer seats, a person the clock ran out on), the swap, seats taken over
// and handed back, names, refusals alike everywhere, and replays of mixed logs to one fingerprint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { engineFromDir } from '../src/node.js';
import { createTable, tableFrom, follow, autoPick, MISSING_PICK } from '../src/index.js';

const engine = await engineFromDir(new URL('../examples/aquarium/', import.meta.url).pathname);
const D = engine.world.draft;
const players = ['Reef', 'Kelp', 'Delta'];
const empty = (t, seat) => t.st.museums[seat].cells.indexOf(null);

test('the simultaneous draft: picks wait for the step, then the hands pass', () => {
  const t = createTable(engine, { seed: 'sim', players });
  const hands = t.st.hands.map((h) => h.slice());
  assert.deepEqual(t.waiting, [0, 1, 2]);
  assert.ok(t.command({ op: 'hang', faction: 0, work: hands[0][1], at: 3, turn: 0 }).ok);
  assert.ok(t.command({ op: 'hang', faction: 1, work: hands[1][0], at: 0, turn: 0 }).ok);
  // A change of mind before the step: the later choice counts.
  assert.ok(t.command({ op: 'hang', faction: 1, work: hands[1][2], at: 5, turn: 0 }).ok);
  assert.ok(t.command({ op: 'hang', faction: 2, work: hands[2][0], at: 0 }).ok);
  assert.deepEqual(t.waiting, []);
  assert.ok(t.hasChosen(1));
  assert.ok(t.st.museums.every((m) => m.cells.every((x) => x === null)), 'nothing is hung before the step');
  assert.equal(t.st.turn, 0);
  const r = t.step();
  assert.deepEqual(r.picks.map((p) => [p.seat, p.work, p.cell, p.how]), [[0, hands[0][1], 3, 'chosen'], [1, hands[1][2], 5, 'chosen'], [2, hands[2][0], 0, 'chosen']]);
  assert.equal(t.st.museums[0].cells[3], hands[0][1]);
  assert.equal(t.st.turn, 1);
  // Passed to the left in the first round: seat 1 now holds what seat 0 left.
  assert.deepEqual(t.st.hands[1], hands[0].filter((x) => x !== hands[0][1]));
  assert.deepEqual(t.st.hands[0], hands[2].filter((x) => x !== hands[2][0]));
  assert.ok(!t.hasChosen(0));
});

test('refusals are the same everywhere: another hand, a taken place, an old pick, the computer\'s seat', () => {
  const t = createTable(engine, { seed: 'no', players, humans: [0, 1] });
  const h = t.st.hands;
  assert.match(t.command({ op: 'hang', faction: 0, work: h[1][0], at: 0 }).error, /not in/);
  assert.match(t.command({ op: 'hang', faction: 0, work: h[0][0], at: 99 }).error, /no place/);
  assert.match(t.command({ op: 'hang', faction: 0, work: h[0][0], at: 0, turn: 4 }).error, /another turn/);
  assert.match(t.command({ op: 'hang', faction: 2, work: h[2][0], at: 0 }).error, /computer/);
  assert.match(t.command({ op: 'hang', faction: 7, work: h[2][0], at: 0 }).error, /no seat/);
  assert.match(t.command({ op: 'swap', faction: 0, a: 0, b: 1 }).error, /holds no work/);
  assert.match(t.command({ op: 'step' }).error, /only the room/);
  assert.equal(t.command({ op: 'fly', faction: 0 }).ok, false);
  assert.equal(t.st.turn, 0);
});

test('the clock: a person who has not chosen gets the best-scoring move, the same in every browser', () => {
  const t = createTable(engine, { seed: 'clock', players });
  const want = autoPick(engine, t.st, 1, MISSING_PICK);
  t.command({ op: 'hang', faction: 0, work: t.st.hands[0][0], at: 0 });
  t.command({ op: 'hang', faction: 2, work: t.st.hands[2][0], at: 0 });
  const r = t.step();
  assert.deepEqual(r.picks[1], { seat: 1, work: want.work, cell: want.cell, how: 'clock' });
  assert.deepEqual(autoPick(engine, createTable(engine, { seed: 'clock', players }).st, 1), want, 'the same pick from the same state');
  // A pick that arrives after the step is refused (it was for the turn before).
  assert.equal(t.command({ op: 'hang', faction: 1, work: t.st.hands[1][0], at: 9, turn: 0 }).ok, false);
});

test('computer seats play by their strategy; a whole game with nobody choosing ends', () => {
  for (const computer of ['random', 'greedy', 'goals', 'planner']) {
    const t = createTable(engine, { seed: `cpu-${computer}`, players, humans: [0], computer });
    let steps = 0;
    while (!t.over) {
      const r = t.step();
      steps++;
      // The clock picks for the person twice; then the computer takes their seat over.
      assert.deepEqual(r.picks.map((p) => p.how), [steps <= 2 ? 'clock' : 'auto', 'computer', 'computer']);
    }
    assert.equal(steps, D.rounds * D.picks);
    assert.ok(t.st.museums.every((m) => m.cells.filter(Boolean).length === D.rounds * D.picks));
    assert.equal(t.step(), null, 'nothing after the end');
    assert.match(t.command({ op: 'hang', faction: 0, work: 'x', at: 0 }).error, /over/);
  }
});

test('seats change hands: a person takes over from the computer, the host hands a seat back', () => {
  const t = createTable(engine, { seed: 'claim', players, humans: [0] });
  assert.ok(t.isComputer(2));
  t.command({ op: 'claim', faction: 2 });
  assert.ok(!t.isComputer(2));
  t.command({ op: 'sign', faction: 2, name: '  Clara <b>  ' });
  assert.equal(t.nameOf(2), 'Clara b');
  assert.equal(t.nameOf(1), 'Kelp');
  t.command({ op: 'hang', faction: 2, work: t.st.hands[2][1], at: 2 });
  t.command({ op: 'release', faction: 2 });
  assert.ok(t.isComputer(2));
  const r = t.step();
  assert.equal(r.picks[2].how, 'chosen', 'a choice made before leaving still counts');
  assert.equal(t.step().picks[2].how, 'computer');
});

test('the swap is a command; once a game', () => {
  const t = createTable(engine, { seed: 'swap', players: ['A', 'B'] });
  for (let i = 0; i < 2; i++) {
    for (const s of [0, 1]) t.command({ op: 'hang', faction: s, work: t.st.hands[s][0], at: empty(t, s) });
    t.step();
  }
  const [a, b] = t.st.museums[0].cells.slice(0, 2);
  assert.ok(t.command({ op: 'swap', faction: 0, a: 0, b: 1 }).ok);
  assert.deepEqual(t.st.museums[0].cells.slice(0, 2), [b, a]);
  assert.match(t.command({ op: 'swap', faction: 0, a: 0, b: 1 }).error, /no swap left/);
});

test('mixed logs replay to the same fingerprint, step by step', () => {
  const t = createTable(engine, { seed: 'mixed', players, humans: [0, 1], computer: 'goals' });
  const fps = [];
  let k = 0;
  while (!t.over) {
    // Seat 0 always picks; seat 1 picks two turns in three (the clock takes the third); seat 2 is the computer's.
    t.command({ op: 'hang', faction: 0, work: t.st.hands[0].at(-1), at: empty(t, 0), turn: t.st.turn });
    if (k % 3 !== 2) t.command({ op: 'hang', faction: 1, work: t.st.hands[1][0], at: empty(t, 1) });
    if (k === 2) t.command({ op: 'sign', faction: 0, name: 'Anna' });
    if (k === 3) t.command({ op: 'swap', faction: 1, a: 0, b: 2 });
    if (k === 4) t.command({ op: 'claim', faction: 2 });
    if (k === 7) t.command({ op: 'release', faction: 1 });
    if (k === 5) t.command({ op: 'hang', faction: 0, work: 'nope', at: 0 });
    t.step();
    fps.push(t.fingerprint());
    k++;
  }
  // Another browser, following the same log command by command, has the same fingerprint after every step.
  const u = createTable(engine, { seed: 'mixed', players, humans: [0, 1], computer: 'goals' });
  const seen = [];
  for (const c of t.log) { follow(u, c); if (c.op === 'step') seen.push(u.fingerprint()); }
  assert.deepEqual(seen, fps);
  // And a save, through JSON.
  const v = tableFrom(engine, JSON.parse(JSON.stringify(t.save())));
  assert.equal(v.fingerprint(), t.fingerprint());
  assert.deepEqual(v.standings().map((r) => [r.seat, r.total]), t.standings().map((r) => [r.seat, r.total]));
  assert.equal(t.nameOf(0), 'Anna');
  assert.ok(t.streamOf(1).every((c) => c.faction === 1));
  // The engine's own save replays the game itself (without the table's people and names).
  assert.equal(engine.fingerprint(engine.load(engine.save(t.st))), engine.fingerprint(t.st));
});
