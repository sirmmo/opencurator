#!/usr/bin/env node
// Checks a built artworks.json against vocabulary.json, with no dependencies:
//
//   node check.mjs [path/to/artworks.json] [path/to/vocabulary.json]
//
// Every work must have every field, a unique id, an existing image file and raw record, a credit and
// a licence, exactly one valid value per facet, an era that matches its year, year_end <= 1750, and
// well-formed references (Q-ids, ULAN and VIAF numbers); the CSV and JSON exports must hold one row
// per work. Prints the counts per facet value and the reference coverage; exits with status 1 (and
// the first problems) if anything is wrong.
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const dataFile = resolve(process.argv[2] || join(HERE, '../../../wunderkammer/data/artworks.json'));
const vocabFile = resolve(process.argv[3] || join(HERE, 'vocabulary.json'));

const FACETS = ['type', 'culture', 'era', 'place', 'subject', 'material'];
const FIELDS = {
  id: 'string', title: 'string', maker: 'string', date: 'string', year: 'number', year_start: 'number',
  year_end: 'number', tags: 'object', medium: 'string', museum: 'string', credit: 'string', source: 'string',
  source_url: 'string', image: 'string', image_url: 'string', image_licence: 'string', image_credit: 'string',
};
// Reference fields: always present, possibly empty, and well-formed when filled.
const REFS = {
  museum_url: /^https?:\/\//, accession: /./, qid: /^Q\d+$/, maker_qid: /^Q\d+$/, maker_ulan: /^\d+$/, maker_viaf: /^\d+$/,
  image_page: /^https?:\/\//, source_place: /./, source_culture: /./, source_medium: /./, source_type: /./,
};
const SOURCES = ['met', 'aic', 'wikidata', 'rijksmuseum'];
const PREFIX = { met: 'met-', aic: 'aic-', wikidata: 'wd-Q', rijksmuseum: 'rijks-' };

const vocab = JSON.parse(readFileSync(vocabFile, 'utf8'));
const data = JSON.parse(readFileSync(dataFile, 'utf8'));
const values = Object.fromEntries(FACETS.map((f) => [f, vocab[f].map((v) => v[0])]));
const problems = [];
const bad = (w, msg) => problems.push(`${w?.id ?? '?'}: ${msg}`);

if (data.version !== 1) problems.push('version must be 1');
if (!Array.isArray(data.works)) throw new Error('works must be an array');
for (const f of FACETS) {
  if (JSON.stringify(data.vocabulary?.[f]) !== JSON.stringify(vocab[f])) problems.push(`vocabulary.${f} differs from vocabulary.json`);
}

const ids = new Set();
const counts = Object.fromEntries(FACETS.map((f) => [f, Object.fromEntries(values[f].map((v) => [v, 0]))]));
const perSource = {};
const refCount = {};
let prev = '';
for (const w of data.works) {
  for (const [k, t] of Object.entries(FIELDS)) {
    if (typeof w[k] !== t || (t === 'string' && k !== 'credit' && !w[k].trim())) bad(w, `field ${k} missing or not a ${t}`);
  }
  for (const [k, re] of Object.entries(REFS)) {
    if (typeof w[k] !== 'string') bad(w, `field ${k} missing or not a string`);
    else if (w[k] && !re.test(w[k])) bad(w, `${k} "${w[k]}" is malformed`);
    else if (w[k]) refCount[k] = (refCount[k] || 0) + 1;
  }
  try {
    JSON.parse(readFileSync(join(dirname(dataFile), 'raw', `${w.id}.json`), 'utf8'));
  } catch {
    bad(w, `raw/${w.id}.json missing or not JSON`);
  }
  if (ids.has(w.id)) bad(w, 'duplicate id');
  ids.add(w.id);
  if (w.id <= prev) bad(w, 'works are not sorted by id');
  prev = w.id;
  if (!SOURCES.includes(w.source)) bad(w, `unknown source ${w.source}`);
  else if (!w.id.startsWith(PREFIX[w.source])) bad(w, `id does not start with ${PREFIX[w.source]}`);
  perSource[w.source] = (perSource[w.source] || 0) + 1;
  if (!/^(Public domain|CC0|Public Domain Mark)$/.test(w.image_licence)) bad(w, `image licence ${w.image_licence}`);
  if (!Number.isInteger(w.year) || !Number.isInteger(w.year_start) || !Number.isInteger(w.year_end)) bad(w, 'years must be integers');
  if (w.year_end > 1750) bad(w, `year_end ${w.year_end} > 1750`);
  if (!(w.year_start <= w.year && w.year <= w.year_end)) bad(w, `year ${w.year} outside ${w.year_start}-${w.year_end}`);
  if (w.medium.length > 120) bad(w, 'medium longer than 120 characters');
  if (w.image !== `img/${w.id}.webp`) bad(w, `image path ${w.image}`);
  try {
    if (statSync(join(dirname(dataFile), w.image)).size < 1200) bad(w, 'image file too small (blank?)');
  } catch {
    bad(w, `image file missing: ${w.image}`);
  }
  const tags = w.tags || {};
  if (Object.keys(tags).sort().join() !== [...FACETS].sort().join()) bad(w, `tags must be exactly ${FACETS.join(', ')}`);
  for (const f of FACETS) {
    if (!values[f].includes(tags[f])) bad(w, `tags.${f} "${tags[f]}" not in the vocabulary`);
    else counts[f][tags[f]]++;
  }
  const era = vocab.era.find(([, , from, to]) => w.year >= from && w.year <= to)?.[0];
  if (tags.era !== era) bad(w, `era ${tags.era} does not match year ${w.year} (${era})`);
}

// The exports: one row per work, in the same order.
try {
  const exp = JSON.parse(readFileSync(join(dirname(dataFile), 'export', 'wunderkammer-artworks.json'), 'utf8'));
  if (exp.length !== data.works.length || exp.some((r, i) => r.id !== data.works[i].id)) problems.push('export JSON rows do not match the works');
  const csv = readFileSync(join(dirname(dataFile), 'export', 'wunderkammer-artworks.csv'), 'utf8');
  // Count records, not lines: quoted fields may hold line breaks.
  let records = 0, quoted = false;
  for (let i = 0; i < csv.length; i++) {
    if (csv[i] === '"') quoted = !quoted;
    else if (csv[i] === '\n' && !quoted) records++;
  }
  if (records !== data.works.length + 1) problems.push(`export CSV has ${records - 1} rows for ${data.works.length} works`);
} catch (e) {
  problems.push(`exports: ${e.message}`);
}

console.log(`${dataFile}: ${data.works.length} works (${Object.entries(perSource).map(([k, n]) => `${k} ${n}`).join(', ')})`);
for (const f of FACETS) {
  console.log(`\n${f}:`);
  for (const v of values[f]) console.log(`  ${v.padEnd(20)} ${String(counts[f][v]).padStart(5)}`);
}
console.log(`\nreferences: ${Object.keys(REFS).map((k) => `${k} ${refCount[k] || 0}`).join(', ')}`);
if (problems.length) {
  console.error(`\n${problems.length} problems:\n  ${problems.slice(0, 40).join('\n  ')}`);
  process.exit(1);
}
console.log('\nok');
