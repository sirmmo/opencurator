// The arrangement scorer (src/arrange.js): each kind of harmony on its own, then mixed shelves,
// separators, rarity, frames and names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrange, buildHarmonies, segments, tagShares, harmonyName, lengthPoints, textIn } from '../src/arrange.js';

const facets = new Map([['author', {}], ['theme', {}], ['family', {}], ['lang', {}]]);
const keys = new Map([['year', {}], ['title', {}], ['height', {}]]);
const H = (list) => {
  const errors = [];
  const out = buildHarmonies(list, { facets, keys }, (p, m) => errors.push(`${p}: ${m}`));
  assert.deepEqual(errors, []);
  return out;
};
let n = 0;
const item = (o = {}) => ({ id: o.id || `i${++n}`, tags: o.tags || {}, keys: o.keys || {}, colour: o.colour });
const row = (...xs) => xs.map((x) => (x === '|' ? { sep: 'bookend' } : { item: x }));
const of = (res, criterion) => res.harmonies.filter((h) => h.criterion === criterion);

test('lengthPoints grows as a triangle from the minimum', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((l) => lengthPoints(l, 2)), [0, 1, 3, 6, 10, 15]);
  assert.equal(lengthPoints(3, 4), 0);
});

test('segments split at separators and say what bounds them', () => {
  const a = item(); const b = item(); const c = item();
  const s = segments(row(a, b, '|', c));
  assert.equal(s.length, 2);
  assert.deepEqual(s.map((x) => [x.start, x.items.length, x.left, x.right]), [[0, 2, 'end', 'sep'], [3, 1, 'sep', 'end']]);
});

test('group: a run sharing a tag, multi-valued tags, broken by others and by separators', () => {
  const hs = H([{ id: 'author', kind: 'group', facet: 'author', min: 2, rarity: false }, { id: 'theme', kind: 'group', facet: 'theme', min: 3, rarity: false }]);
  const d = (t) => item({ tags: { author: 'dickens', theme: t } });
  const x = item({ tags: { author: 'austen', theme: ['sea', 'love'] } });
  const res = arrange(hs, [row(d(['sea']), d(['sea', 'city']), d(['city']), x, d([]), '|', d([]), d([]))]);
  const au = of(res, 'author');
  assert.deepEqual(au.map((h) => [h.value, h.start, h.end, h.length]), [['dickens', 0, 3, 3], ['dickens', 6, 8, 2]]);
  assert.equal(au[0].points, 3);
  // Theme sea: items 0,1 (2 < min 3): nothing; a book of sea and love alone: nothing.
  assert.deepEqual(of(res, 'theme'), []);
  const res2 = arrange(hs, [row(d(['sea']), d(['sea', 'city']), x)]);
  assert.deepEqual(of(res2, 'theme').map((h) => [h.value, h.length]), [['sea', 3]]);
});

test('group: a common tag counts for less (rarity from the collection)', () => {
  const hs = H([{ id: 'lang', kind: 'group', facet: 'lang', min: 2, weight: 4 }]);
  const en = () => item({ tags: { lang: 'en' } });
  const it = () => item({ tags: { lang: 'it' } });
  const all = [en(), en(), en(), en(), en(), en(), en(), en(), it(), it()];
  const shares = tagShares(all, ['lang']);
  assert.equal(shares.lang.en, 0.8);
  const res = arrange(hs, [row(all[0], all[1], all[2]), row(all[8], all[9], all[8])], { shares });
  const [e, i] = of(res, 'lang');
  assert.equal(e.rarity, 0.2);
  assert.equal(i.rarity, 0.8);
  assert.ok(i.points > e.points, `${i.points} > ${e.points}`);
  // With `common`, the tag most items carry makes no harmony at all.
  const [c] = H([{ id: 'lang', kind: 'group', facet: 'lang', min: 2, common: 0.5 }]);
  const res2 = arrange([c], [row(all[0], all[1], all[2]), row(all[8], all[9])], { shares });
  assert.deepEqual(res2.harmonies.map((h) => h.value), ['it']);
});

test('order: years rising or falling, ties only when allowed, constants are not an order', () => {
  const hs = H([{ id: 'year', kind: 'order', key: 'year', min: 4 }, { id: 'yearT', kind: 'order', key: 'year', min: 4, ties: true }]);
  const y = (year) => item({ keys: { year } });
  const res = arrange(hs, [row(y(1850), y(1855), y(1860), y(1899), y(1700), y(1650), y(1600), y(1500))]);
  const up = of(res, 'year').filter((h) => h.dir === 1);
  const down = of(res, 'year').filter((h) => h.dir === -1);
  assert.deepEqual(up.map((h) => [h.from, h.to, h.length]), [[1850, 1899, 4]]);
  assert.deepEqual(down.map((h) => [h.from, h.to, h.length]), [[1899, 1500, 5]]);
  const tie = arrange(hs, [row(y(1850), y(1850), y(1860), y(1870), y(1880))]);
  // Without ties the run starts again after the tie: 1850 1860 1870 1880, from slot 1.
  assert.deepEqual(of(tie, 'year').map((h) => [h.start, h.length]), [[1, 4]]);
  const t2 = arrange(hs, [row(y(1840), y(1850), y(1850), y(1860), y(1870))]);
  assert.equal(of(t2, 'yearT')[0].length, 5);
  assert.ok(of(t2, 'yearT')[0].quality < 1);
  assert.deepEqual(of(arrange(hs, [row(y(1), y(1), y(1), y(1), y(1))]), 'yearT'), []);
});

test('order: texts in order (titles), compared as given', () => {
  const hs = H([{ id: 'title', kind: 'order', key: 'title', min: 3 }]);
  const t = (title) => item({ keys: { title } });
  const res = arrange(hs, [row(t('bleak house'), t('emma'), t('moby dick'), t('ulysses'), t('dracula'))]);
  assert.deepEqual(of(res, 'title').filter((h) => h.dir === 1).map((h) => [h.from, h.to]), [['bleak house', 'ulysses']]);
});

test('gradient: hue round the wheel, each step small, enough span; greys break it', () => {
  const hs = H([{ id: 'hue', kind: 'gradient', channel: 'hue', min: 4, step: 40, span: 60 }]);
  const c = (h, s = 0.5, l = 40) => item({ colour: { h, s, l } });
  const res = arrange(hs, [row(c(200), c(180), c(150), c(120), c(100))]);
  assert.equal(of(res, 'hue').length, 1);
  assert.deepEqual([of(res, 'hue')[0].length, of(res, 'hue')[0].dir, of(res, 'hue')[0].span], [5, -1, 100]);
  // Across 0°: 330 → 350 → 10 → 30 → 50 rises.
  const wrap = arrange(hs, [row(c(330), c(350), c(10), c(30), c(50))]);
  assert.deepEqual(of(wrap, 'hue').map((h) => [h.length, h.dir]), [[5, 1]]);
  // A step too wide, a turn back, a grey: no gradient of four.
  assert.deepEqual(of(arrange(hs, [row(c(0), c(30), c(90), c(120))]), 'hue'), []);
  assert.deepEqual(of(arrange(hs, [row(c(0), c(30), c(10), c(40))]), 'hue'), []);
  assert.deepEqual(of(arrange(hs, [row(c(0), c(30), c(60, 0.02), c(90))]), 'hue'), []);
  // Too little span.
  assert.deepEqual(of(arrange(hs, [row(c(0), c(10), c(20), c(30))]), 'hue'), []);
});

test('gradient: an even gradient is cleaner than a ragged one', () => {
  const hs = H([{ id: 'hue', kind: 'gradient', channel: 'hue', min: 4, step: 40, span: 60 }]);
  const c = (h) => item({ colour: { h, s: 0.5, l: 40 } });
  const even = of(arrange(hs, [row(c(0), c(25), c(50), c(75), c(100))]), 'hue')[0];
  const ragged = of(arrange(hs, [row(c(0), c(5), c(40), c(45), c(80))]), 'hue')[0];
  assert.equal(even.quality, 1);
  assert.ok(ragged.quality < even.quality);
  assert.ok(ragged.points < even.points);
});

test('gradient: light to dark', () => {
  const hs = H([{ id: 'light', kind: 'gradient', channel: 'light', min: 4, step: 15, span: 30 }]);
  const c = (l) => item({ colour: { h: 30, s: 0.4, l } });
  const res = arrange(hs, [row(c(80), c(70), c(60), c(50), c(40))]);
  assert.deepEqual(of(res, 'light').map((h) => [h.length, h.dir]), [[5, -1]]);
});

test('mirror: a palindrome of a facet, or of a key within a tolerance, only the widest', () => {
  const hs = H([{ id: 'mf', kind: 'mirror', facet: 'family', min: 5 }, { id: 'mh', kind: 'mirror', key: 'height', tolerance: 1, min: 5 }]);
  const f = (family, height = 20) => item({ tags: { family }, keys: { height } });
  const res = arrange(hs, [row(f('red'), f('red'), f('blue'), f('green'), f('blue'), f('red'), f('red'))]);
  assert.deepEqual(of(res, 'mf').map((h) => [h.start, h.end]), [[0, 7]]);
  assert.deepEqual(of(arrange(hs, [row(f('red'), f('red'), f('red'), f('red'), f('red'))]), 'mf'), []);
  const sky = arrange(hs, [row(f('a', 24), f('b', 20), f('c', 16), f('d', 21), f('e', 23))]);
  assert.deepEqual(of(sky, 'mh').map((h) => h.length), [5]);
});

test('alternate: two values taking turns', () => {
  const hs = H([{ id: 'st', kind: 'alternate', facet: 'family', min: 4 }]);
  const f = (family) => item({ tags: { family } });
  const res = arrange(hs, [row(f('green'), f('red'), f('cream'), f('red'), f('cream'), f('red'), f('blue'))]);
  assert.deepEqual(of(res, 'st').map((h) => [h.start, h.end, h.values]), [[1, 6, ['red', 'cream']]]);
});

test('a mixed bookcase: different criteria on different shelves, a frame of bookends', () => {
  const hs = H([
    { id: 'author', kind: 'group', facet: 'author', min: 2, weight: 3, rarity: false },
    { id: 'year', kind: 'order', key: 'year', min: 4 },
    { id: 'hue', kind: 'gradient', channel: 'hue', min: 4, step: 40, span: 60 },
  ]);
  const b = (author, year, h) => item({ tags: { author }, keys: { year }, colour: { h, s: 0.5, l: 40 } });
  const top = row('|', b('dickens', 1837, 0), b('dickens', 1838, 180), b('dickens', 1841, 90), '|');
  const middle = row(b('a', 1900, 200), b('b', 1800, 170), b('c', 1700, 140), b('d', 1600, 110), b('e', 1990, 300));
  const res = arrange(hs, [top, middle]);
  const au = of(res, 'author');
  assert.equal(au.length, 1);
  assert.equal(au[0].framed, true);
  assert.equal(au[0].points, Math.round(3 * 3 * 1.25));
  assert.deepEqual(of(res, 'year').map((h) => [h.row, h.length, h.dir]), [[1, 4, -1]]);
  assert.deepEqual(of(res, 'hue').map((h) => [h.row, h.length]), [[1, 4]]);
  assert.equal(res.total, res.rows[0] + res.rows[1]);
  assert.equal(res.total, res.harmonies.reduce((s, h) => s + h.points, 0));
});

test('the same rows always give the same harmonies', () => {
  const hs = H([{ id: 'author', kind: 'group', facet: 'author', min: 2 }, { id: 'year', kind: 'order', key: 'year', min: 3 }]);
  const make = () => { n = 0; return [row(item({ tags: { author: 'x' }, keys: { year: 1 } }), item({ tags: { author: 'x' }, keys: { year: 2 } }), item({ keys: { year: 3 } }))]; };
  assert.deepEqual(arrange(hs, make()), arrange(hs, make()));
});

test('names: templates in a language, with labels and ends', () => {
  const [g, o] = H([
    { id: 'author', kind: 'group', facet: 'author', name: { en: 'A run of {value}', it: 'Una fila di {value}' } },
    { id: 'year', kind: 'order', key: 'year', name: '{from} → {to}' },
  ]);
  const label = (f, v) => ({ dickens: 'Dickens' })[v];
  assert.equal(harmonyName(g, { value: 'dickens', length: 3 }, 'it', { label }), 'Una fila di Dickens');
  assert.equal(harmonyName(g, { value: 'dickens', length: 3 }, 'fr', { label }), 'A run of Dickens');
  assert.equal(harmonyName(o, { from: 1850, to: 1899, length: 4 }, 'en'), '1850 → 1899');
  assert.equal(textIn({ it: 'ciao' }, 'en'), 'ciao');
  const [p, st] = H([
    { id: 'country', kind: 'group', facet: 'author', name: '{value.phrase}' },
    { id: 'stair', kind: 'order', key: 'height', name: 'A staircase', name_down: 'Tall to short' },
  ]);
  const lab = (f, v, l, field) => (field === 'phrase' ? `From ${v}` : v);
  assert.equal(harmonyName(p, { value: 'France', length: 3 }, 'en', { label: lab }), 'From France');
  assert.equal(harmonyName(st, { dir: -1, from: 140, to: 100, length: 5 }, 'en'), 'Tall to short');
  assert.equal(harmonyName(st, { dir: 1, from: 100, to: 140, length: 5 }, 'en'), 'A staircase');
  const roles = [];
  harmonyName(o, { from: 1, to: 2, length: 4 }, 'en', { show: (k, x, l, role) => { roles.push(`${k}:${role}`); return x; } });
  assert.deepEqual(roles, ['year:from', 'year:to']);
});

test('bad criteria are named', () => {
  const errors = [];
  buildHarmonies([{ kind: 'nope' }, { kind: 'group' }, { kind: 'order', key: 'nokey' }, { kind: 'mirror' }], { facets, keys }, (p, m) => errors.push(`${p}: ${m}`));
  assert.deepEqual(errors, [
    'harmony.0.kind: must be one of group, order, gradient, mirror, alternate',
    'harmony.1.facet: a group harmony needs facet',
    'harmony.2.key: no key "nokey"',
    'harmony.3: a mirror harmony needs a facet or a key',
  ]);
});
