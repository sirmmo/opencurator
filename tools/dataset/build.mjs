#!/usr/bin/env node
// Builds the artworks dataset: a few thousand works made by 1750 (the classic set), each tagged with
// exactly one value per facet of vocabulary.json, each with a small public-domain WebP image and full
// credits; and, with --set long, the modern set: works begun after 1750, with public-domain images
// to about 1925 and as data-only records (no image) after. Every work gets a provenance.
//
//   node build.mjs [--out DIR] [--cache DIR] [--stage fetch|map|select|write|all|relabel] [--set classic|long]
//                  [--sources met,aic,wikidata,rijksmuseum] [--target 3000] [--data-target 400]
//                  [--built YYYY-MM-DD] [--new-images all|fast|none] [--fresh] [--offline]
// --out defaults to ../../../wunderkammer/data (the game's data folder next to this repository),
// --cache to $DATASET_CACHE or a folder in the system temp directory: never inside a repository.
//
// Stages (each reads the previous one's files in the cache, so any of them can be rerun alone):
//   fetch   ask each source for candidate records (every HTTP response is cached on disk)
//   map     normalise each record into the fixed vocabulary (mapping.mjs); drop the poor ones
//   select  pick a balanced, deterministic set (select.mjs), download and shrink its images
//           (images.mjs), and pick again until every chosen work has a good image
//   write   look up references and provenance (refs.mjs), then artworks.json (the classic set),
//           artworks-long.json (both sets), raw/<id>.json, export/*.csv|json, CREDITS.md,
//           stats.json, docs/data/dataset.txt and the counts in docs/pages/data.md; the set not
//           being built is read back from <out> as it is published
//   relabel (not part of all) rewrite every output from the works published in <out>, both sets, with
//           <out>/overrides.tsv applied: for new curated corrections, without the cache or the network
// The same cache gives the same output: every choice is sorted or hash-ordered, never random.
//
// Curated corrections (overrides.mjs): <out>/overrides.tsv, rows of id, field, value, was, source and
// reason, is applied over the mapping by the map stage and again by the write stage, so a rebuild
// keeps them.
//
// Builds are incremental. The select stage keeps every work of the existing <out>/artworks.json
// (unless --fresh) and only adds works up to --target; existing img/*.webp files and everything in
// the cache are reused. --new-images limits which works may need an image that is not made yet:
// all (default), fast (any source but the Met, whose API allows about one request a second), or
// none (only works whose WebP already exists).
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { httpClient } from './lib/http.mjs';
import { readJson, writeJson } from './lib/util.mjs';
import { fetchMet, fetchMetLong } from './sources/met.mjs';
import { fetchAic, fetchAicLong } from './sources/aic.mjs';
import { fetchWikidata, fetchWikidataLong } from './sources/wikidata.mjs';
import { fetchRijks, fetchRijksLong } from './sources/rijks.mjs';
import { loadVocabulary, mapRecord } from './mapping.mjs';
import { selectWorks } from './select.mjs';
import { makeImages } from './images.mjs';
import { writeOutputs } from './write.mjs';
import { loadOverrides, applyOverrides } from './overrides.mjs';
import { addReferences, addProvenance } from './refs.mjs';
import { truthy } from './sources/wikidata.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCES = { met: fetchMet, aic: fetchAic, wikidata: fetchWikidata, rijksmuseum: fetchRijks };
// The long set's fetchers: works begun after 1750 (public domain with images to about 1925, data-only after).
const SOURCES_LONG = { met: fetchMetLong, aic: fetchAicLong, wikidata: fetchWikidataLong, rijksmuseum: fetchRijksLong };
const suffix = (args) => (args.set === 'long' ? '-long' : '');

function parseArgs(argv) {
  const a = {
    out: resolve(HERE, '../../../wunderkammer/data'),
    cache: process.env.DATASET_CACHE || join(tmpdir(), 'opencurator-dataset-cache'),
    docs: resolve(HERE, '../../docs'),
    stage: 'all',
    set: 'classic',
    'data-target': 400,
    sources: Object.keys(SOURCES).join(','),
    target: 3000,
    built: '',
    'new-images': 'all',
    fresh: false,
    offline: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (k === 'offline' || k === 'fresh') a[k] = true;
    else if (k in a) a[k] = argv[++i];
    else throw new Error(`unknown option ${argv[i]}`);
  }
  a.out = resolve(a.out);
  a.cache = resolve(a.cache);
  if (a.set === 'long' && !argv.includes('--target')) a.target = 1100;
  a.target = Number(a.target);
  a['data-target'] = Number(a['data-target']);
  if (!['classic', 'long'].includes(a.set)) throw new Error('--set must be classic or long');
  a.sources = a.sources.split(',').filter(Boolean);
  if (!['all', 'fast', 'none'].includes(a['new-images'])) throw new Error('--new-images must be all, fast or none');
  return a;
}

const log = (...m) => console.log(...m);

async function stageFetch(args, http) {
  const fetchers = args.set === 'long' ? SOURCES_LONG : SOURCES;
  for (const name of args.sources) {
    const t = Date.now();
    log(`fetch ${name}${suffix(args)}`);
    const recs = await fetchers[name](http, log);
    recs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    await writeJson(join(args.cache, 'candidates', `${name}${suffix(args)}.json`), recs);
    log(`fetch ${name}: ${recs.length} candidates in ${((Date.now() - t) / 1000).toFixed(0)} s ${JSON.stringify(http.stats())}`);
  }
}

async function stageMap(args, vocab) {
  const mapped = [], reasons = {};
  for (const name of Object.keys(SOURCES)) {
    const recs = await readJson(join(args.cache, 'candidates', `${name}${suffix(args)}.json`), []);
    let kept = 0;
    for (const rec of recs) {
      const r = mapRecord(rec, vocab);
      if (r.work) mapped.push(r.work), kept++;
      else reasons[`${name}: ${r.reason}`] = (reasons[`${name}: ${r.reason}`] || 0) + 1;
    }
    log(`map ${name}${suffix(args)}: ${kept} of ${recs.length} mapped`);
  }
  const sorted = Object.entries(reasons).sort((a, b) => b[1] - a[1]);
  for (const [k, n] of sorted) log(`  dropped ${n}: ${k}`);
  mapped.sort((a, b) => (a.id < b.id ? -1 : 1));
  const { applied } = applyOverrides(mapped, await loadOverrides(join(args.out, 'overrides.tsv')), () => vocab, log);
  if (applied) log(`map: ${applied} curated corrections applied (overrides.tsv)`);
  await writeJson(join(args.cache, 'work', `mapped${suffix(args)}.json`), mapped);
  await writeJson(join(args.cache, 'work', `dropped${suffix(args)}.json`), Object.fromEntries(sorted), true);
}

// The 70-year rule (the long set): a work gets an image only if, besides its source marking it public
// domain, its maker (when known) died at least 70 full years before this year. Some sources mark
// works public domain under United States rules (published before 1931) whose makers died later.
const THIS_YEAR = (process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000) : new Date()).getUTCFullYear();
const tooRecent = (died) => Number.isFinite(died) && died > THIS_YEAR - 71;

/** The chosen works whose maker's death, looked up on Wikidata (P570), is too recent. */
async function recentMakers(http, works, candidates) {
  const todo = works.filter((w) => !Number.isFinite(w.maker_died) && (w.refs?.maker_qid || candidates?.get(w.id)?.refs?.maker_qid));
  const qidOf = (w) => w.refs?.maker_qid || candidates.get(w.id).refs.maker_qid;
  const facts = await truthy(http, todo.map(qidOf), ['P570']);
  return todo.filter((w) => tooRecent(Number((/^(\d{4})/.exec(facts[qidOf(w)]?.P570?.[0] || '') || [])[1]))).map((w) => w.id);
}

/** Picks works with images (and remakes the pick until every image is good). */
async function pickWithImages(args, vocab, http, pool, keep, opts) {
  const bad = new Set(await readJson(join(args.cache, 'work', 'bad-images.json'), []));
  const veto = new Set(); // works left out by opts.vet (not bad images: not remembered)
  let selected;
  for (let round = 1; round <= 12; round++) {
    selected = selectWorks(pool.filter((w) => !bad.has(w.id) && !veto.has(w.id)), vocab, { ...opts, keep: keep.filter((id) => !veto.has(id)) });
    log(`select round ${round}: ${selected.length} works`);
    if (opts.vet) {
      const out = await opts.vet(selected);
      if (out.length) {
        out.forEach((id) => veto.add(id));
        log(`  ${out.length} works whose maker died less than 70 years ago; picking again`);
        continue;
      }
    }
    const { failed, transient } = await makeImages(selected, { http, outDir: args.out, log });
    if (transient.length) throw new Error(`${transient.length} images hit network trouble; rerun the select stage (the cache keeps what was fetched)`);
    if (!failed.length) break;
    for (const id of failed) bad.add(id);
    await writeJson(join(args.cache, 'work', 'bad-images.json'), [...bad].sort(), true);
    log(`  ${failed.length} images failed; picking again`);
  }
  return selected;
}

// The long set's balance (see select.mjs for the classic one): its own floors and caps, a smaller
// share per maker, and for data-only works a share per maker of two.
const LONG_IMAGES = {
  floor: { type: 40, culture: 30, place: 30, era: 40, subject: 40, material: 25 },
  cap: { type: 0.15, culture: 0.08, place: 0.2, era: 0.4, subject: 0.25, material: 0.2 },
  cellCap: 0.03,
  makerCap: 4,
  // The century of photography and of the poster: more of them than the plain floor would give.
  floorFor: { 'type:photograph': 130, 'type:poster': 50, 'material:plastic': 0 },
};
const LONG_DATA = {
  floor: { type: 10, culture: 12, place: 12, era: 20, subject: 15, material: 10 },
  cap: { type: 0.15, culture: 0.08, place: 0.25, era: 0.5, subject: 0.3, material: 0.3 },
  cellCap: 0.06,
  makerCap: 2,
};

async function stageSelect(args, vocab, http) {
  const mapped = await readJson(join(args.cache, 'work', `mapped${suffix(args)}.json`));
  const bad = new Set(await readJson(join(args.cache, 'work', 'bad-images.json'), []));
  // The previous build's works stay (unless --fresh), if they still map.
  const prevFile = args.set === 'long' ? 'artworks-long.json' : 'artworks.json';
  const prevWorks = args.fresh ? [] : (await readJson(join(args.out, prevFile), { works: [] })).works.filter((w) => args.set !== 'long' || w.set === 'modern');
  const previous = prevWorks.map((w) => w.id);
  const known = new Set(mapped.map((w) => w.id));
  const keep = previous.filter((id) => known.has(id) && !bad.has(id));
  if (previous.length) log(`select: keeping ${keep.length} of ${previous.length} works from the previous build`);
  // Which works may still need an image made.
  let made = new Set();
  try {
    made = new Set(readdirSync(join(args.out, 'img')).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)));
  } catch {}
  const mode = args['new-images'];
  const allowed = (w) => made.has(w.id) || mode === 'all' || (mode === 'fast' && w.source !== 'met');
  if (args.set !== 'long') {
    const pool = mapped.filter((w) => !bad.has(w.id) && (allowed(w) || keep.includes(w.id)));
    log(`select: ${pool.length} candidates (${made.size} images already made, new images: ${mode})`);
    const selected = await pickWithImages(args, vocab, http, pool, keep, { target: args.target });
    await writeJson(join(args.cache, 'work', 'selected.json'), selected);
    return;
  }
  // The long set: works with public-domain images, then data-only works (never an image).
  const withImage = mapped.filter((w) => w.rights === 'public domain' && !tooRecent(w.maker_died) && !bad.has(w.id) && (allowed(w) || keep.includes(w.id)));
  log(`select: ${mapped.filter((w) => w.rights === 'public domain' && tooRecent(w.maker_died)).length} public-domain works left out by the 70-year rule`);
  const candidates = new Map();
  for (const name of Object.keys(SOURCES)) for (const r of await readJson(join(args.cache, 'candidates', `${name}-long.json`), [])) candidates.set(r.id, r);
  const vet = (list) => recentMakers(http, list, candidates);
  // A data-only work whose maker died over 70 years ago and that was made by 1930 is most likely in
  // the public domain everywhere: it is not shown as in copyright (nor given an image: its source
  // does not mark it public domain).
  const dataOnly = mapped.filter((w) => w.rights === 'in copyright' && !(Number.isFinite(w.maker_died) && !tooRecent(w.maker_died) && w.year_end <= 1930));
  log(`select: ${withImage.length} candidates with images, ${dataOnly.length} data-only (${made.size} images already made, new images: ${mode})`);
  const pd = await pickWithImages(args, vocab, http, withImage, keep, { ...LONG_IMAGES, target: args.target, vet });
  const data = selectWorks(dataOnly, vocab, { ...LONG_DATA, target: args['data-target'], keep });
  log(`select: ${pd.length} works with images, ${data.length} data-only`);
  await writeJson(join(args.cache, 'work', 'selected-long.json'), [...pd, ...data]);
}

/** The cache's selection of a set, refreshed from the current mapping, with its source records. */
async function selection(args, set) {
  const sfx = set === 'long' ? '-long' : '';
  const mapped = new Map((await readJson(join(args.cache, 'work', `mapped${sfx}.json`))).map((w) => [w.id, w]));
  const chosen = await readJson(join(args.cache, 'work', `selected${sfx}.json`));
  const selected = [];
  for (const w of chosen) {
    const m = mapped.get(w.id);
    if (m) selected.push({ ...m, image_url: w.image_url || m.image_url });
    else log(`  write: ${w.id} no longer maps; left out`);
  }
  const candidates = new Map();
  for (const name of Object.keys(SOURCES)) {
    for (const r of await readJson(join(args.cache, 'candidates', `${name}${sfx}.json`), [])) candidates.set(r.id, r);
  }
  return { selected, candidates };
}

/** The works already published in <out>: those of `file` whose set is `set`, with their raw records. */
async function published(args, file, set) {
  const doc = await readJson(join(args.out, file), { works: [] });
  const works = doc.works.filter((w) => (w.set || 'classic') === set);
  const raw = {};
  for (const w of works) raw[w.id] = await readJson(join(args.out, 'raw', `${w.id}.json`), {});
  return { works, raw };
}

const loadVocabs = async () => ({ classic: await loadVocabulary(join(HERE, 'vocabulary.json'), 'classic'), long: await loadVocabulary(join(HERE, 'vocabulary.json'), 'long') });

/** Applies <out>/overrides.tsv to works of both sets, each with its set's vocabulary. */
async function curate(args, works, vocabs) {
  const { applied } = applyOverrides(works, await loadOverrides(join(args.out, 'overrides.tsv')), (w) => (w.set === 'modern' ? vocabs.long : vocabs.classic), log);
  if (applied) log(`write: ${applied} curated corrections applied (overrides.tsv)`);
}

async function stageWrite(args, vocab, http) {
  // Both sets are always written together: the one being built from the cache, the other as it is
  // published in <out> (the classic set in artworks.json, the modern one in artworks-long.json).
  const vocabs = await loadVocabs();
  const { selected, candidates } = await selection(args, args.set);
  const { raw } = await addReferences(selected, candidates, { http, log });
  for (const w of selected) w.set = args.set === 'long' ? 'modern' : 'classic';
  const other = args.set === 'long' ? await published(args, 'artworks.json', 'classic') : await published(args, 'artworks-long.json', 'modern');
  if (args.set === 'long' && !other.works.length) throw new Error(`no classic works in ${args.out}/artworks.json: build the classic set first`);
  const works = [...selected, ...other.works];
  Object.assign(raw, other.raw);
  const texts = new Map([...candidates.values()].map((r) => [r.id, r.provenance_text || '']));
  await addProvenance(works, raw, texts, { http, log });
  await curate(args, works, vocabs);
  await writeOutputs(works, vocabs, { out: args.out, docs: args.docs, built: args.built, raw, log });
}

/** Rewrites every output from the published works of both sets, with the overrides applied. */
async function stageRelabel(args) {
  const vocabs = await loadVocabs();
  const classic = await published(args, 'artworks.json', 'classic');
  const modern = await published(args, 'artworks-long.json', 'modern');
  const works = [...classic.works, ...modern.works];
  await curate(args, works, vocabs);
  await writeOutputs(works, vocabs, { out: args.out, docs: args.docs, built: args.built, raw: { ...classic.raw, ...modern.raw }, log });
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.stage === 'relabel') return stageRelabel(args);
  const vocab = await loadVocabulary(join(HERE, 'vocabulary.json'), args.set);
  const http = httpClient(join(args.cache), { offline: args.offline, log });
  const all = args.stage === 'all';
  if (all || args.stage === 'fetch') await stageFetch(args, http);
  if (all || args.stage === 'map') await stageMap(args, vocab);
  if (all || args.stage === 'select') await stageSelect(args, vocab, http);
  if (all || args.stage === 'write') await stageWrite(args, vocab, http);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
