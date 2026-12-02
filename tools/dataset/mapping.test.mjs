// Unit tests for mapping.mjs: representative records from each source, mapped into the vocabulary.
// Run with: node --test mapping.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadVocabulary, mapRecord, mapCulture, mapMaterial, mapType, eraOf } from './mapping.mjs';
import { yearRange, isFreeLicence } from './sources/wikidata.mjs';

const vocab = await loadVocabulary(join(dirname(fileURLToPath(import.meta.url)), 'vocabulary.json'));

/** A source record with sensible defaults; `hints` fields override. */
const rec = (o) => ({
  id: 'test-1', source: 'met', maker: 'unknown', date: String(o.year_start ?? ''), medium: '', museum: 'M', credit: '',
  source_url: 'u', image_url: 'i', image_licence: 'CC0', image_credit: 'c', image_page: '', score: 0,
  ...o,
  hints: { kind: [], dept: '', culture: [], artistBio: '', place: [], subject: [], material: [], ...o.hints },
});
const tags = (o) => {
  const r = mapRecord(rec(o), vocab);
  assert.ok(r.work, `dropped: ${r.reason}`);
  return r.work.tags;
};

test('Dutch oil landscape (Met, European Paintings)', () => {
  assert.deepEqual(tags({
    title: 'Wooded Landscape with a Waterfall', maker: 'Jacob van Ruisdael', year_start: 1660, year_end: 1665, medium: 'Oil on canvas',
    hints: { kind: ['Painting', 'Paintings'], dept: 'European Paintings', culture: ['Dutch'] },
  }), { type: 'painting', culture: 'dutch', era: 'baroque', place: 'western-europe', subject: 'landscape', material: 'paint' });
});

test('"Netherlandish" before 1585 is Flemish, after it Dutch', () => {
  const r = (y) => mapCulture(rec({ title: 'x', year_start: y, year_end: y, hints: { culture: ['Netherlandish'] } }), y);
  assert.equal(r(1480), 'flemish');
  assert.equal(r(1640), 'dutch');
});

test('Attic red-figure kylix (Met, Greek and Roman Art)', () => {
  assert.deepEqual(tags({
    title: 'Terracotta kylix (drinking cup) with Herakles', year_start: -490, year_end: -480, medium: 'Terracotta; red-figure',
    hints: { kind: ['Kylix', 'Vases'], dept: 'Greek and Roman Art', culture: ['Greek, Attic'] },
  }), { type: 'ceramic', culture: 'greek', era: 'antiquity', place: 'southern-europe', subject: 'myth', material: 'clay' });
});

test('Iranian lustre bowl (Met, Islamic Art) is Persian', () => {
  assert.deepEqual(tags({
    title: 'Bowl with Horsemen', year_start: 1200, year_end: 1220, medium: 'Stonepaste; overglaze painted (lustre)',
    hints: { kind: ['Bowl', 'Ceramics'], dept: 'Islamic Art', place: ['Iran', 'Kashan'] },
  }), { type: 'ceramic', culture: 'persian', era: 'middle-ages', place: 'persia', subject: 'power', material: 'clay' });
});

test('Japanese hanging scroll in ink on paper', () => {
  const t = tags({
    title: 'Crows on a Plum Branch', year_start: 1700, year_end: 1720, medium: 'Hanging scroll; ink on paper',
    hints: { kind: ['Hanging scroll', 'Paintings'], dept: 'Asian Art', culture: ['Japan'], subject: [] },
  });
  assert.deepEqual(t, { type: 'painting', culture: 'japanese', era: 'early-18th', place: 'east-asia', subject: 'nature', material: 'paper' });
});

test('Benin plaque (AIC style and place) is an African sculpture in brass', () => {
  assert.deepEqual(tags({
    source: 'aic', title: 'Plaque with Warrior Chief and Attendants', year_start: 1550, year_end: 1650, medium: 'Brass',
    hints: { kind: ['Plaque', 'sculpture'], dept: 'Arts of Africa', culture: ['Edo', 'Edo peoples'], place: ['Benin Kingdom', 'Nigeria'] },
  }), { type: 'sculpture', culture: 'african', era: 'baroque', place: 'sub-saharan-africa', subject: 'power', material: 'bronze' });
});

test('Moche stirrup-spout bottle', () => {
  const t = tags({
    title: 'Stirrup Spout Bottle with Deer', year_start: 200, year_end: 500, medium: 'Ceramic, pigment',
    hints: { kind: ['Bottle', 'Ceramics-Containers'], dept: 'Arts of Africa, Oceania, and the Americas', culture: ['Moche'], place: ['Peru'] },
  });
  assert.equal(t.type, 'ceramic');
  assert.equal(t.culture, 'andean');
  assert.equal(t.place, 'south-america');
  assert.equal(t.era, 'late-antiquity');
  assert.equal(t.subject, 'nature');
});

test('A German nautilus cup is mounted naturalia', () => {
  assert.deepEqual(tags({
    title: 'Nautilus Cup', maker: 'Elias Geyer', year_start: 1600, year_end: 1610, medium: 'Nautilus shell, silver, gilded',
    hints: { kind: ['Cup', 'Metalwork-Silver'], dept: 'European Sculpture and Decorative Arts', culture: ['German, Leipzig'] },
  }), { type: 'naturalia', culture: 'german', era: 'baroque', place: 'central-europe', subject: 'nature', material: 'natural' });
});

test('Astrolabe (Wikidata) is a scientific object of learning', () => {
  const t = tags({
    source: 'wikidata', title: 'Planispheric astrolabe', year_start: 1540, year_end: 1540, medium: 'Brass',
    hints: { kind: ['astrolabe'], culture: ['Holy Roman Empire'], material: ['brass'] },
  });
  assert.deepEqual(t, { type: 'scientific', culture: 'german', era: 'renaissance', place: 'central-europe', subject: 'learning', material: 'bronze' });
});

test('Roman denarius with an emperor', () => {
  assert.deepEqual(tags({
    source: 'wikidata', title: 'Denarius of Septimius Severus, Emperor of Rome, from Rome', year_start: 195, year_end: 195, medium: 'Silver',
    hints: { kind: ['coin'], place: ['Rome'] },
  }), { type: 'coin', culture: 'roman', era: 'antiquity', place: 'southern-europe', subject: 'power', material: 'silver' });
});

test('Field armour from Nuremberg', () => {
  assert.deepEqual(tags({
    title: 'Field Armor', year_start: 1550, year_end: 1560, medium: 'Steel, gold, leather',
    hints: { kind: ['Armor', 'Armor for Man'], dept: 'Arms and Armor', culture: ['German, Nuremberg'] },
  }), { type: 'arms', culture: 'german', era: 'renaissance', place: 'central-europe', subject: 'power', material: 'iron' });
});

test('Main material is the first one named, and gilding is not gold', () => {
  const m = (medium, type = null) => mapMaterial(rec({ title: 'x', medium }), type);
  assert.equal(m('Silver, partly gilt'), 'silver');
  assert.equal(m('Gilt bronze'), 'bronze');
  assert.equal(m('Tin-glazed earthenware'), 'clay');
  assert.equal(m('Ivory, traces of paint'), 'ivory');
  assert.equal(m('Pen and brown ink, on vellum', 'drawing'), 'parchment');
});

test('Types from object names, departments and vessels by material', () => {
  const t = (kind, medium = '', dept = '') => mapType(rec({ title: 'x', medium, hints: { kind, dept } }));
  assert.equal(t(['Folio from an illustrated manuscript', 'Codices']), 'book');
  assert.equal(t(['Medal', 'Medals and Plaquettes']), 'coin');
  assert.equal(t(['Plaquette', 'Medals and Plaquettes']), 'metalwork');
  assert.equal(t(['Ewer'], 'Brass, inlaid with silver'), 'metalwork');
  assert.equal(t(['Ewer'], 'Porcelain painted in underglaze blue'), 'ceramic');
  assert.equal(t(['Lute'], 'Spruce, ebony', 'Musical Instruments'), 'instrument');
  assert.equal(t(['Bowl'], 'Wood, lacquer'), null);
});

test('Drops: poor titles, works after 1750, vague dates, Oceania', () => {
  const reason = (o) => mapRecord(rec({ medium: 'Silk', hints: { kind: ['Textile'], culture: ['Italian'] }, ...o }), vocab).reason;
  assert.equal(reason({ title: 'Textile Fragment', year_start: 1500, year_end: 1500 }), 'poor title');
  assert.equal(reason({ title: 'Velvet panel', year_start: 1740, year_end: 1760 }), 'made after 1750');
  assert.equal(reason({ title: 'Velvet panel', year_start: 1300, year_end: 1700 }), 'date too vague');
  assert.equal(reason({ title: 'Figure', year_start: 1700, year_end: 1700, hints: { kind: ['Figure'], culture: ['Papua New Guinea'] } }), 'culture unmapped');
});

test('Eras follow vocabulary.json', () => {
  assert.equal(eraOf(-3000, vocab), 'antiquity');
  assert.equal(eraOf(299, vocab), 'antiquity');
  assert.equal(eraOf(300, vocab), 'late-antiquity');
  assert.equal(eraOf(1399, vocab), 'middle-ages');
  assert.equal(eraOf(1600, vocab), 'baroque');
  assert.equal(eraOf(1750, vocab), 'early-18th');
});

test('Wikidata dates and Commons licences', () => {
  assert.deepEqual(yearRange('+1650-00-00T00:00:00Z', 7), [1601, 1700]);
  assert.deepEqual(yearRange('-0500-00-00T00:00:00Z', 7), [-500, -401]);
  assert.deepEqual(yearRange('+1655-00-00T00:00:00Z', 8), [1655, 1664]);
  assert.equal(yearRange('+1000-00-00T00:00:00Z', 6), null);
  assert.equal(isFreeLicence('Public domain', 'pd'), true);
  assert.equal(isFreeLicence('CC0', 'cc0'), true);
  assert.equal(isFreeLicence('CC BY-SA 4.0', 'cc-by-sa-4.0'), false);
  assert.equal(isFreeLicence('CC BY 3.0', 'cc-by-3.0'), false);
});
