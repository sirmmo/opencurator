// The curated corrections: read from a TSV, applied over the mapping, again without effect, and
// refused when a value is not in the vocabulary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadVocabulary } from './mapping.mjs';
import { loadOverrides, applyOverrides } from './overrides.mjs';

const vocab = await loadVocabulary(join(dirname(fileURLToPath(import.meta.url)), 'vocabulary.json'));
const work = () => ({ id: 'met-1', year: 1572, year_start: 1515, year_end: 1628, tags: { type: 'book', culture: 'indian', era: 'renaissance', place: 'south-asia', subject: 'nature', material: 'paper' } });

test('rows are read, applied once, and the era follows a corrected year', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'overrides-'));
  const file = join(dir, 'overrides.tsv');
  await writeFile(file, '# a comment\nid\tfield\tvalue\twas\tsource\treason\nmet-1\tsubject\tportrait\tnature\tcheck\tthe record\nmet-1\tyear\t1628\t1572\tcheck\tthe recto\n');
  const rows = await loadOverrides(file);
  assert.equal(rows.length, 2);
  const w = work();
  assert.deepEqual(applyOverrides([w], rows, () => vocab), { applied: 2, stale: [] });
  assert.equal(w.tags.subject, 'portrait');
  assert.equal(w.year, 1628);
  assert.equal(w.tags.era, 'baroque');
  assert.equal(applyOverrides([w], rows, () => vocab).applied, 0, 'applying again changes nothing');
  assert.deepEqual(await loadOverrides(join(dir, 'none.tsv')), []);
});

test('a stale row is reported; a value outside the vocabulary or a year outside the dates is refused', () => {
  const row = (field, value, was) => ({ id: 'met-1', field, value, was, source: 's', reason: 'r' });
  const w = work();
  assert.equal(applyOverrides([w], [row('subject', 'portrait', 'myth')], () => vocab).stale.length, 1);
  assert.throws(() => applyOverrides([work()], [row('subject', 'poetry', 'nature')], () => vocab), /not in the vocabulary/);
  assert.throws(() => applyOverrides([work()], [row('year', '1700', '1572')], () => vocab), /outside/);
});
