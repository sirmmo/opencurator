// Unit tests for provenance.mjs: flags only from the source's own words, claims with a source.
// Run with: node --test provenance.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { provenanceOf, FLAGS } from './provenance.mjs';

const work = (o = {}) => ({ id: 'aic-1', source: 'aic', title: 'x', credit: '', tags: { culture: 'french' }, source_culture: '', source_place: '', ...o });

test('no text, no flags; the credit line stands in when there is no provenance', () => {
  assert.deepEqual(provenanceOf(work(), {}), { text: '', from: '', flags: [], claim: null });
  const p = provenanceOf(work({ source: 'met', credit: 'Museum Excavations, 1911-12; Rogers Fund' }), {});
  assert.equal(p.from, 'credit line');
  assert.deepEqual(p.flags, ['excavated']);
});

test('wartime displacement needs a Nazi-era seizure near a year from 1933 to 1945', () => {
  const t = 'Confiscated by the Revolutionary Tribunal, Paris, 1794; returned 1796. Sold to the museum, 1939.';
  assert.deepEqual(provenanceOf(work(), { provenance_text: t }).flags, []);
  const u = 'Baron Alphonse Mayer von Rothschild, Vienna; confiscated by the Nazis, 1938; recovered by Allied troops, 1945; restituted to his widow, 1947.';
  assert.deepEqual(provenanceOf(work(), { provenance_text: u }).flags, ['wartime-displacement', 'restituted']);
});

test('Benin 1897: colonial-era acquisition, with the claim and its source', () => {
  const t = 'By descent to Oba Ovonramwen, Benin City, before 1897; probably taken during the British military raid.';
  const p = provenanceOf(work({ tags: { culture: 'african' } }), { provenance_text: t });
  assert.deepEqual(p.flags, ['colonial-era-acquisition']);
  assert.equal(p.claim.id, 'benin-1897');
  assert.match(p.claim.url, /^https:\/\//);
});

test('long texts are cut, flags are from the fixed list', () => {
  const p = provenanceOf(work(), { provenance_text: 'Collection of A; '.repeat(60) + 'whereabouts unknown until 1950' });
  assert.ok(p.text.length <= 400 && p.text.endsWith('…'));
  assert.deepEqual(p.flags, ['unknown-gaps']);
  for (const f of p.flags) assert.ok(FLAGS.includes(f));
});
