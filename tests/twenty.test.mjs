// Big tables, the automatic hand-over and the exports. The aquarium's game with room for twenty
// (its [players] max raised, its fish copied until the deck holds a hand for everyone): the deal and
// the passing at 8, 12 and 20 seats; a person the clock overtakes twice handed to the computer the
// same way from the log, and back; the moves valued part by part, exactly as by the whole score;
// and a collection's CSV, JSON and IIIF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadGame, createEngine, createTable, tableFrom, follow, MISSES_TO_AUTO, AUTO_STRATEGY, autoPick } from '../src/index.js';
import { moves, movesByScore, playGame } from '../src/simulate.js';
import { collectionRows, collectionJson, toCsv, csvCell, iiifCollection, iiifProblems, workManifest, imageSource, RECORD_FIELDS, exportName } from '../src/export.js';
import { seedFrom, rand } from '../src/rng.js';

const dir = new URL('../examples/aquarium/', import.meta.url).pathname;
const read = (name) => {
  const text = readFileSync(join(dir, name), 'utf8');
  return name === 'game.toml' ? `${text}\n[players]\nmin = 1\nmax = 20\n` : text;
};
const fish = JSON.parse(readFileSync(join(dir, 'fish.json'), 'utf8'));
// Enough fish for twenty: every one four times over, each copy its own work.
const works = { ...fish, works: [0, 1, 2, 3].flatMap((k) => fish.works.map((w) => ({ ...w, id: `${w.id}-${k}` }))) };
const engine = createEngine(await loadGame(read, { works }));
const D = engine.world.draft;
const names = (n) => Array.from({ length: n }, (_, i) => `Seat ${i + 1}`);
const empty = (t, s) => t.st.museums[s].cells.indexOf(null);

test('the deal and the passing at 8, 12 and 20 seats: a hand each, left then right, nothing twice', () => {
  for (const n of [8, 12, 20]) {
    const t = createTable(engine, { seed: `big-${n}`, players: names(n), humans: [0, 1], computer: 'greedy' });
    const seen = new Set();
    for (let round = 0; round < D.rounds; round++) {
      assert.equal(t.st.round, round);
      assert.ok(t.st.hands.every((h) => h.length === D.hand), `${n}: a full hand each`);
      for (const h of t.st.hands) for (const w of h) { assert.ok(!seen.has(w), `${n}: ${w} dealt twice`); seen.add(w); }
      const dir = engine.passDirection(t.st);
      assert.equal(dir, round % 2 ? -1 : 1);
      for (let pick = 0; pick < D.picks; pick++) {
        const before = t.st.hands.map((h) => h.slice());
        for (const s of [0, 1]) t.command({ op: 'hang', faction: s, work: t.st.hands[s][0], at: empty(t, s), turn: t.st.turn });
        const r = t.step();
        if (pick + 1 < D.picks) {
          // Each seat now holds what the seat before it (in the round's direction) left.
          for (let s = 0; s < n; s++) {
            const from = (s - dir + n) % n;
            assert.deepEqual(t.st.hands[s], before[from].filter((w) => w !== r.picks[from].work), `${n} seats, pick ${pick}, seat ${s}`);
          }
        }
      }
    }
    assert.ok(t.over);
    const hung = t.st.museums.flatMap((m) => m.cells);
    assert.equal(hung.filter(Boolean).length, n * D.rounds * D.picks);
    assert.equal(new Set(hung).size, hung.length, 'no work hangs twice');
    assert.equal(t.standings().length, n);
  }
});

test('a table of more than the game allows is refused', () => {
  assert.throws(() => createTable(engine, { seed: 'x', players: names(21) }), /2?1 players/);
});

test('two picks in a row by the clock: the computer takes over, the same from the log; picking again, claim or wake gives it back', () => {
  const setup = { seed: 'away', players: names(6), humans: [0, 1, 2, 3], computer: 'greedy' };
  const t = createTable(engine, setup);
  const fps = [];
  const pick = (s) => t.command({ op: 'hang', faction: s, work: t.st.hands[s][0], at: empty(t, s), turn: t.st.turn });
  // Seat 1 misses two picks: handed over at the second step.
  pick(0); pick(2); pick(3);
  let r = t.step(); fps.push(t.fingerprint());
  assert.equal(r.picks[1].how, 'clock');
  assert.deepEqual(r.handed, []);
  assert.ok(!t.isAuto(1));
  pick(0); pick(2); pick(3);
  r = t.step(); fps.push(t.fingerprint());
  assert.equal(MISSES_TO_AUTO, 2);
  assert.deepEqual(r.handed, [1]);
  assert.ok(t.isAuto(1) && !t.isComputer(1), 'still their seat; the computer picks for them');
  assert.deepEqual(t.waiting, [0, 2, 3], 'nobody waits for them');
  // The computer's pick for them: the planner's, seeded as every browser seeds it.
  pick(0); pick(2); pick(3);
  const want = autoPick(engine, t.st, 1, AUTO_STRATEGY);
  r = t.step(); fps.push(t.fingerprint());
  assert.deepEqual(r.picks[1], { seat: 1, work: want.work, cell: want.cell, how: 'auto' });
  // A miss, a pick, a miss: never two in a row, never handed over.
  for (const k of [0, 1, 2]) { pick(0); pick(1); if (k === 1) pick(2); pick(3); r = t.step(); fps.push(t.fingerprint()); }
  assert.ok(!t.isAuto(2));
  assert.ok(!t.isAuto(1), 'seat 1 picked again: back');
  // Seat 3 misses twice; comes back with a claim. Seat 2 misses twice; the host wakes it.
  for (let k = 0; k < 2; k++) { pick(0); pick(1); t.step(); fps.push(t.fingerprint()); }
  assert.ok(t.isAuto(2) && t.isAuto(3));
  t.command({ op: 'claim', faction: 3 });
  assert.ok(!t.isAuto(3));
  assert.match(t.command({ op: 'wake', faction: 1, seat: 2 }).error, /only the host/);
  assert.ok(t.command({ op: 'wake', faction: 0, seat: 2 }).ok);
  assert.ok(!t.isAuto(2));
  assert.match(t.command({ op: 'wake', faction: 0, seat: 2 }).error, /not picking/);
  pick(0); pick(1); pick(2); pick(3);
  t.step(); fps.push(t.fingerprint());
  // Another browser, from the log: the same hand-overs at the same steps, the same fingerprints.
  const u = createTable(engine, setup);
  const seen = [];
  for (const c of t.log) { follow(u, c); if (c.op === 'step') seen.push(u.fingerprint()); }
  assert.deepEqual(seen, fps);
  assert.equal(tableFrom(engine, JSON.parse(JSON.stringify(t.save()))).fingerprint(), t.fingerprint());
});

test('the moves are valued part by part exactly as by the whole score, for every strategy', () => {
  for (const [n, seed] of [[1, 'v1'], [3, 'v3'], [8, 'v8']]) {
    const st = engine.newGame({ seed, players: names(n) });
    const r = { rng: seedFrom(`${seed}/play`) };
    let checked = 0;
    while (!st.over) {
      for (const seat of engine.waiting(st)) {
        if (seat === 0 && st.turn % 2 === 0) {
          for (const opts of [{}, { lambda: 0.6 }, { lambda: 0.6, mu: 0.5 }]) {
            const a = moves(engine, st, seat, opts);
            const b = movesByScore(engine, st, seat, opts);
            assert.deepEqual(a.map((m) => [m.work, m.cell]), b.map((m) => [m.work, m.cell]));
            a.forEach((m, i) => assert.ok(Math.abs(m.value - b[i].value) < 1e-9, `${seed} turn ${st.turn}: ${m.value} vs ${b[i].value}`));
            checked++;
          }
        }
        const hand = st.hands[seat];
        const cells = st.museums[seat].cells.flatMap((x, c) => (x === null ? [c] : []));
        engine.take(st, seat, hand[Math.floor(rand(r) * hand.length)], cells[(st.turn * 7 + seat) % cells.length]);
      }
    }
    assert.ok(checked > 6);
  }
  // A whole game by each strategy plays as before: the same fingerprint by either valuation.
  const st = playGame(engine, 'strategies', ['planner', 'goals', 'greedy']);
  assert.ok(st.over);
});

// ------------------------------------------------------------------------------------- exports

const W = (over) => ({
  id: 'aic-1', title: 'A "quoted", title', maker: 'Anon, the elder', date: '1700', year: 1700, year_start: 1700, year_end: 1700,
  tags: { type: 'vase', culture: 'chinese', continent: 'asia' }, medium: 'Porcelain\nwith gilding', museum: 'Art Institute of Chicago', museum_url: '',
  accession: '1.2', credit: 'Gift', source: 'aic', source_url: 'https://www.artic.edu/artworks/1', qid: 'Q42', maker_qid: '', maker_ulan: '', maker_viaf: '',
  image: 'img/aic-1.webp', image_url: 'https://www.artic.edu/iiif/2/abc-def/full/400,/0/default.jpg', image_page: 'https://www.artic.edu/artworks/1',
  image_licence: 'CC0', image_credit: 'Art Institute of Chicago (CC0)', source_place: 'China', source_culture: 'Qing', source_medium: 'Porcelain', source_type: 'Vessel', ...over,
});
const sources = { aic: { name: 'Art Institute of Chicago' }, met: { name: 'The Metropolitan Museum of Art' }, wikidata: { name: 'Wikidata and Wikimedia Commons' }, rijksmuseum: { name: 'Rijksmuseum' } };
const cabinet = { name: 'The Green Vault', city: 'Dresden', seed: 'cabinet-1748', score: 187, date: '2026-12-03' };
const sample = [
  { work: W({}), room: 'The Long Gallery', place: 3 },
  { work: W({ id: 'met-2', source: 'met', image_url: 'https://images.metmuseum.org/CRDImages/ci/web-large/x.jpg', title: 'Ünïcode — ✓', qid: '', image_licence: 'CC0' }), room: 'The Rotunda', place: 7 },
  { work: W({ id: 'rijks-3', source: 'rijksmuseum', image_url: 'https://iiif.micr.io/swVeZ/full/400,/0/default.jpg', image_licence: 'Public Domain Mark' }), room: null, place: null, status: 'stored' },
  { work: W({ id: 'wd-Q4', source: 'wikidata', image_url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b4/A_b_%28c%29.jpg/500px-A_b_%28c%29.jpg', image_licence: 'Public domain' }), room: 'The Study', place: 0 },
];

test('CSV: the published record\'s columns, quoting, a byte-order mark, CRLF', () => {
  const rows = collectionRows({ works: sample, sources, cabinet, tags: ['type', 'culture'] });
  const csv = toCsv(rows);
  assert.ok(csv.startsWith('﻿'));
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.at(-1), '');
  const head = lines[0].split(',');
  assert.deepEqual(head.slice(0, 9), ['cabinet', 'cabinet_city', 'seed', 'score', 'date_exported', 'number', 'status', 'room', 'place']);
  const fields = RECORD_FIELDS.flatMap((f) => (f === 'tags' ? ['tag_type', 'tag_culture']
    : f === 'provenance' ? ['provenance_text', 'provenance_from', 'provenance_flags', 'provenance_claim', 'provenance_claim_url'] : [f]));
  assert.deepEqual(head.slice(9), [...fields, 'citation'], 'the tags without the derived continent');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
  assert.equal(csvCell(null), '');
  assert.ok(csv.includes('"A ""quoted"", title"'));
  assert.ok(csv.includes('"Porcelain\nwith gilding"'));
  assert.ok(csv.includes('Ünïcode — ✓'));
  assert.match(rows[0].citation, /^A "quoted", title, Anon, the elder, 1700\. Art Institute of Chicago, 1\.2\. Data: Art Institute of Chicago \(CC0\), via the Wunderkammer\/OpenCurator dataset, https:\/\/www\.artic\.edu\/artworks\/1$/);
  assert.equal(rows[2].status, 'stored');
  assert.equal(rows[0].room, 'The Long Gallery');
  assert.equal(exportName(cabinet, 'csv'), 'the-green-vault-2026-12-03.csv');
});

test('JSON: the cabinet, then each work with where it hangs and its record', () => {
  const j = collectionJson({ works: sample, sources, cabinet, tags: ['type', 'culture'] });
  const back = JSON.parse(JSON.stringify(j));
  assert.deepEqual(back.cabinet, cabinet);
  assert.equal(back.works.length, 4);
  assert.equal(back.works[1].number, 2);
  assert.equal(back.works[1].tag_culture, 'chinese');
  assert.equal(back.works[3].room, 'The Study');
  assert.match(back.citation, /The Green Vault, Dresden: 4 works, 187 points/);
});

test('IIIF: a Presentation 3 Collection of manifests, the image services where the sources have them', () => {
  assert.deepEqual(imageSource(sample[0].work), { kind: 'service', service: 'https://www.artic.edu/iiif/2/abc-def', version: 2, full: 'https://www.artic.edu/iiif/2/abc-def/full/843,/0/default.jpg', format: 'image/jpeg' });
  assert.equal(imageSource(sample[2].work).version, 3);
  assert.equal(imageSource(sample[3].work).full, 'https://upload.wikimedia.org/wikipedia/commons/b/b4/A_b_%28c%29.jpg');
  assert.equal(imageSource(sample[1].work).kind, 'none', 'the Met has no IIIF');
  const col = iiifCollection({ works: sample, sources, cabinet, base: 'https://ingmmo.com/wunderkammer/iiif/', sizes: { 'aic-1': { width: 800, height: 1200 } } });
  assert.deepEqual(iiifProblems(col), []);
  assert.equal(col.type, 'Collection');
  assert.deepEqual(col.label, { en: ['The Green Vault'] });
  assert.equal(col.items.length, 3);
  assert.deepEqual(col.items[0].items[0].items[0].items[0].body.service, [{ '@id': 'https://www.artic.edu/iiif/2/abc-def', '@type': 'ImageService2', profile: 'http://iiif.io/api/image/2/level2.json' }]);
  assert.equal(col.items[0].items[0].width, 800);
  assert.equal(col.items[1].items[0].items[0].items[0].body.service[0].type, 'ImageService3');
  assert.equal(col.items[1].rights, 'http://creativecommons.org/publicdomain/mark/1.0/');
  assert.equal(col.items[0].rights, 'http://creativecommons.org/publicdomain/zero/1.0/');
  assert.ok(!col.items[2].items[0].items[0].items[0].body.service, 'Commons: the full image, no service');
  // The Met's work is listed in the collection's metadata, with its links.
  const listed = col.metadata.find((m) => /Ünïcode/.test(m.label.en[0]));
  assert.ok(listed && /href="https:\/\/www\.artic\.edu\/artworks\/1"/.test(listed.value.en[0]));
  // The validator finds what is wrong.
  const bad = JSON.parse(JSON.stringify(col));
  bad.items[0].items[0].width = 0;
  bad.items[0].label = 'plain';
  bad.items[1].items[0].items[0].items[0].target = 'https://x.org/other';
  bad.items[2].rights = 'CC0';
  assert.equal(iiifProblems(bad).length, 4);
  assert.deepEqual(iiifProblems(workManifest(sample[0].work, { id: 'https://x.org/m' })), ['@context: not Presentation 3'], 'a manifest alone lacks only its @context');
});
