// Curated corrections: rows a curator checked against the museum's record, applied over what the
// mapping rules made. They live with the game's data, in <out>/overrides.tsv (Wunderkammer's
// data/overrides.tsv), so that every rebuild keeps them: the map stage applies them to the mapped
// works (so the select stage balances on the corrected tags) and the write stage applies them again
// to every work it writes, of both sets.
//
// The file is tab-separated, with a header row: id, field, value, was, source, reason. Lines that
// start with # are comments. `field` is a facet (type, culture, era, place, subject, material) or
// `year` (the representative year, which sets the era; it must stay within year_start..year_end).
// `value` must be in the work's vocabulary. `was` is the value the mapping gave when the row was
// written: when the mapping changes and no longer gives it, the row is reported, so a curator can
// see whether it is still needed. `source` and `reason` say where the correction came from and why.
// Titles, makers and dates are not overridden: the dataset keeps the museums' own words.
import { readFile } from 'node:fs/promises';

export const OVERRIDE_FIELDS = ['type', 'culture', 'era', 'place', 'subject', 'material', 'year'];
const HEAD = ['id', 'field', 'value', 'was', 'source', 'reason'];

/** The rows of an overrides file, or [] when there is none. Throws on a malformed row. */
export async function loadOverrides(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  if (!lines.length) return [];
  const head = lines.shift().split('\t');
  if (head.join() !== HEAD.join()) throw new Error(`${file}: the header must be ${HEAD.join(', ')}`);
  const seen = new Set();
  return lines.map((line, i) => {
    const cells = line.split('\t');
    const row = Object.fromEntries(HEAD.map((h, j) => [h, (cells[j] || '').trim()]));
    if (!row.id || !OVERRIDE_FIELDS.includes(row.field) || !row.value || !row.source || !row.reason) {
      throw new Error(`${file}, row ${i + 2}: needs an id, a field (${OVERRIDE_FIELDS.join(', ')}), a value, a source and a reason`);
    }
    if (row.field === 'year' && !/^-?\d+$/.test(row.value)) throw new Error(`${file}, row ${i + 2}: a year must be an integer`);
    const key = `${row.id} ${row.field}`;
    if (seen.has(key)) throw new Error(`${file}, row ${i + 2}: a second row for ${key}`);
    seen.add(key);
    return row;
  });
}

/**
 * Applies the rows to the works in place (works whose id has no row are left alone, and rows for
 * works not in the list are ignored). `vocabFor(work)` gives the vocabulary of the work's set (see
 * loadVocabulary). Returns { applied, stale }: the number of values changed, and the rows whose
 * `was` no longer matches what the work had (the mapping changed under them).
 */
export function applyOverrides(works, rows, vocabFor, log = () => {}) {
  const byId = new Map();
  for (const r of rows) byId.set(r.id, [...(byId.get(r.id) || []), r]);
  let applied = 0;
  const stale = [];
  for (const w of works) {
    const mine = byId.get(w.id);
    if (!mine) continue;
    const vocab = vocabFor(w);
    for (const r of mine) {
      const value = r.field === 'year' ? Number(r.value) : r.value;
      const current = r.field === 'year' ? w.year : w.tags[r.field];
      if (current === value) continue; // already applied (the write stage re-applies the map stage's rows)
      if (String(current) !== r.was) stale.push({ ...r, current });
      if (r.field === 'year') {
        if (!(w.year_start <= value && value <= w.year_end)) throw new Error(`override ${w.id} year ${value}: outside ${w.year_start}..${w.year_end}`);
        w.year = value;
        if (!mine.some((x) => x.field === 'era')) w.tags = { ...w.tags, era: vocab.eras.find((e) => value >= e.from && value <= e.to)?.id };
      } else {
        if (!vocab.facets[r.field].includes(value)) throw new Error(`override ${w.id} ${r.field}: "${value}" is not in the vocabulary`);
        w.tags = { ...w.tags, [r.field]: value };
      }
      applied++;
    }
  }
  for (const s of stale) log(`  override ${s.id} ${s.field}: written over "${s.was}", but the mapping now gives "${s.current}"; still needed?`);
  return { applied, stale };
}
