#!/usr/bin/env node
// Checks a built artworks.json (and artworks-long.json beside it) against vocabulary.json, with no
// dependencies:
//
//   node check.mjs [path/to/artworks.json] [path/to/vocabulary.json]
//
// Every work must have every field, a unique id, a raw record, exactly one valid value per facet, an
// era that matches its year, well-formed references (Q-ids, ULAN and VIAF numbers) and a provenance
// (text, from, flags from the fixed list, a claim with a URL or null). A work of the classic set is
// made by 1750 and has an image file, a credit and a licence; one of the modern set begins after
// 1750, and either has a public-domain image or none at all (`image: null`, rights "in copyright",
// and a reason). artworks.json holds the classic set with the classic vocabulary; artworks-long.json
// both sets with the long vocabulary. The CSV and JSON exports must hold one row per work of the
// long file. Prints the counts per facet value and the reference coverage; exits with status 1 (and
// the first problems) if anything is wrong.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const dataFile = resolve(process.argv[2] || join(HERE, '../../../wunderkammer/data/artworks.json'));
const vocabFile = resolve(process.argv[3] || join(HERE, 'vocabulary.json'));

const FACETS = ['type', 'culture', 'era', 'place', 'subject', 'material'];
const FIELDS = {
  id: 'string', title: 'string', maker: 'string', date: 'string', year: 'number', year_start: 'number',
  year_end: 'number', tags: 'object', medium: 'string', museum: 'string', credit: 'string', source: 'string',
  source_url: 'string', set: 'string', rights: 'string', provenance: 'object',
};
const IMAGE_FIELDS = { image: 'string', image_url: 'string', image_licence: 'string', image_credit: 'string' };
// Reference fields: always present, possibly empty, and well-formed when filled.
const REFS = {
  museum_url: /^https?:\/\//, accession: /./, qid: /^Q\d+$/, maker_qid: /^Q\d+$/, maker_ulan: /^\d+$/, maker_viaf: /^\d+$/,
  image_page: /^https?:\/\//, source_place: /./, source_culture: /./, source_medium: /./, source_type: /./,
};
const SOURCES = ['met', 'aic', 'wikidata', 'rijksmuseum'];
const PREFIX = { met: 'met-', aic: 'aic-', wikidata: 'wd-Q', rijksmuseum: 'rijks-' };

const { long: additions = {}, ...vocab } = JSON.parse(readFileSync(vocabFile, 'utf8'));
const longVocab = Object.fromEntries(FACETS.map((f) => [f, [...vocab[f], ...(additions[f] || [])]]));
const classicDoc = JSON.parse(readFileSync(dataFile, 'utf8'));
const longFile = join(dirname(dataFile), 'artworks-long.json');
let longDoc = null;
try {
  longDoc = JSON.parse(readFileSync(longFile, 'utf8'));
} catch {}
const data = longDoc || classicDoc;
const values = Object.fromEntries(FACETS.map((f) => [f, (longDoc ? longVocab : vocab)[f].map((v) => v[0])]));
const eras = (longDoc ? longVocab : vocab).era;
const problems = [];
const bad = (w, msg) => problems.push(`${w?.id ?? '?'}: ${msg}`);
const FLAGS = ['colonial-era-acquisition', 'wartime-displacement', 'excavated', 'restituted', 'unknown-gaps'];

for (const [name, doc, v] of [['artworks.json', classicDoc, vocab], ...(longDoc ? [['artworks-long.json', longDoc, longVocab]] : [])]) {
  if (doc.version !== 1) problems.push(`${name}: version must be 1`);
  if (!Array.isArray(doc.works)) throw new Error(`${name}: works must be an array`);
  for (const f of FACETS) {
    if (JSON.stringify(doc.vocabulary?.[f]) !== JSON.stringify(v[f])) problems.push(`${name}: vocabulary.${f} differs from vocabulary.json`);
  }
}
if (classicDoc.works.some((w) => (w.set || 'classic') !== 'classic')) problems.push('artworks.json holds works that are not of the classic set');
if (longDoc) {
  const inLong = new Map(longDoc.works.map((w) => [w.id, JSON.stringify(w)]));
  for (const w of classicDoc.works) if (inLong.get(w.id) !== JSON.stringify(w)) bad(w, 'differs between artworks.json and artworks-long.json');
  if (longDoc.works.filter((w) => w.set === 'classic').length !== classicDoc.works.length) problems.push('artworks-long.json and artworks.json hold different classic sets');
}

const ids = new Set();
const counts = Object.fromEntries(FACETS.map((f) => [f, Object.fromEntries(values[f].map((v) => [v, 0]))]));
const perSource = {};
const refCount = {};
let prev = '';
for (const w of data.works) {
  const dataOnly = w.image === null;
  for (const [k, t] of Object.entries({ ...FIELDS, ...(dataOnly ? {} : IMAGE_FIELDS) })) {
    if (typeof w[k] !== t || (t === 'string' && k !== 'credit' && !w[k].trim())) bad(w, `field ${k} missing or not a ${t}`);
  }
  if (!['classic', 'modern'].includes(w.set)) bad(w, `set ${w.set}`);
  if (dataOnly) {
    if (w.set !== 'modern') bad(w, 'only modern works may come without an image');
    if (w.rights !== 'in copyright' || !String(w.rights_reason || '').trim()) bad(w, 'a work without an image needs rights "in copyright" and a reason');
    for (const k of ['image_url', 'image_page', 'image_licence', 'image_credit']) if (w[k] !== '') bad(w, `${k} must be empty without an image`);
  } else if (w.rights !== 'public domain') bad(w, `rights ${w.rights} with an image`);
  const p = w.provenance || {};
  if (typeof p.text !== 'string' || typeof p.from !== 'string' || !Array.isArray(p.flags)) bad(w, 'provenance needs text, from and flags');
  else if (p.flags.some((f) => !FLAGS.includes(f))) bad(w, `provenance flags ${p.flags}`);
  if (p.claim !== null && !(p.claim && p.claim.id && p.claim.status && p.claim.text && /^https:\/\//.test(p.claim.url || ''))) bad(w, 'provenance claim must be null or have an id, status, text and https URL');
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
  if (!dataOnly && !/^(Public domain|CC0|Public Domain Mark)$/.test(w.image_licence)) bad(w, `image licence ${w.image_licence}`);
  if (!Number.isInteger(w.year) || !Number.isInteger(w.year_start) || !Number.isInteger(w.year_end)) bad(w, 'years must be integers');
  if (w.set === 'classic' && w.year_end > 1750) bad(w, `year_end ${w.year_end} > 1750 in the classic set`);
  if (w.set === 'modern' && w.year_start <= 1750) bad(w, `year_start ${w.year_start} <= 1750 in the modern set`);
  if (!(w.year_start <= w.year && w.year <= w.year_end)) bad(w, `year ${w.year} outside ${w.year_start}-${w.year_end}`);
  if (w.medium.length > 120) bad(w, 'medium longer than 120 characters');
  if (!dataOnly) {
    if (w.image !== `img/${w.id}.webp`) bad(w, `image path ${w.image}`);
    try {
      if (statSync(join(dirname(dataFile), w.image)).size < 1200) bad(w, 'image file too small (blank?)');
    } catch {
      bad(w, `image file missing: ${w.image}`);
    }
  } else if (existsSync(join(dirname(dataFile), 'img', `${w.id}.webp`))) bad(w, 'a data-only work has an image file');
  const tags = w.tags || {};
  if (Object.keys(tags).sort().join() !== [...FACETS].sort().join()) bad(w, `tags must be exactly ${FACETS.join(', ')}`);
  for (const f of FACETS) {
    if (!values[f].includes(tags[f])) bad(w, `tags.${f} "${tags[f]}" not in the vocabulary`);
    else counts[f][tags[f]]++;
  }
  const era = eras.find(([, , from, to]) => w.year >= from && w.year <= to)?.[0];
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
