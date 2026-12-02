#!/usr/bin/env node
// Builds the artworks dataset: a few thousand works made by 1750, each tagged with exactly one value
// per facet of vocabulary.json, each with a small public-domain WebP image and full credits.
//
//   node build.mjs [--out DIR] [--cache DIR] [--stage fetch|map|select|write|all]
//                  [--sources met,aic,wikidata,rijksmuseum] [--target 3000] [--built YYYY-MM-DD]
//                  [--new-images all|fast|none] [--fresh] [--offline]
// --out defaults to ../../../wunderkammer/data (the game's data folder next to this repository),
// --cache to $DATASET_CACHE or a folder in the system temp directory: never inside a repository.
//
// Stages (each reads the previous one's files in the cache, so any of them can be rerun alone):
//   fetch   ask each source for candidate records (every HTTP response is cached on disk)
//   map     normalise each record into the fixed vocabulary (mapping.mjs); drop the poor ones
//   select  pick a balanced, deterministic set (select.mjs), download and shrink its images
//           (images.mjs), and pick again until every chosen work has a good image
//   write   look up references (refs.mjs), then artworks.json, raw/<id>.json, export/*.csv|json,
//           CREDITS.md, stats.json, docs/data/dataset.txt and the counts in docs/pages/data.md
// The same cache gives the same output: every choice is sorted or hash-ordered, never random.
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
import { fetchMet } from './sources/met.mjs';
import { fetchAic } from './sources/aic.mjs';
import { fetchWikidata } from './sources/wikidata.mjs';
import { fetchRijks } from './sources/rijks.mjs';
import { loadVocabulary, mapRecord } from './mapping.mjs';
import { selectWorks } from './select.mjs';
import { makeImages } from './images.mjs';
import { writeOutputs } from './write.mjs';
import { addReferences } from './refs.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCES = { met: fetchMet, aic: fetchAic, wikidata: fetchWikidata, rijksmuseum: fetchRijks };

function parseArgs(argv) {
  const a = {
    out: resolve(HERE, '../../../wunderkammer/data'),
    cache: process.env.DATASET_CACHE || join(tmpdir(), 'opencurator-dataset-cache'),
    docs: resolve(HERE, '../../docs'),
    stage: 'all',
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
  a.target = Number(a.target);
  a.sources = a.sources.split(',').filter(Boolean);
  if (!['all', 'fast', 'none'].includes(a['new-images'])) throw new Error('--new-images must be all, fast or none');
  return a;
}

const log = (...m) => console.log(...m);

async function stageFetch(args, http) {
  for (const name of args.sources) {
    const t = Date.now();
    log(`fetch ${name}`);
    const recs = await SOURCES[name](http, log);
    recs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    await writeJson(join(args.cache, 'candidates', `${name}.json`), recs);
    log(`fetch ${name}: ${recs.length} candidates in ${((Date.now() - t) / 1000).toFixed(0)} s ${JSON.stringify(http.stats())}`);
  }
}

async function stageMap(args, vocab) {
  const mapped = [], reasons = {};
  for (const name of Object.keys(SOURCES)) {
    const recs = await readJson(join(args.cache, 'candidates', `${name}.json`), []);
    let kept = 0;
    for (const rec of recs) {
      const r = mapRecord(rec, vocab);
      if (r.work) mapped.push(r.work), kept++;
      else reasons[`${name}: ${r.reason}`] = (reasons[`${name}: ${r.reason}`] || 0) + 1;
    }
    log(`map ${name}: ${kept} of ${recs.length} mapped`);
  }
  const sorted = Object.entries(reasons).sort((a, b) => b[1] - a[1]);
  for (const [k, n] of sorted) log(`  dropped ${n}: ${k}`);
  mapped.sort((a, b) => (a.id < b.id ? -1 : 1));
  await writeJson(join(args.cache, 'work', 'mapped.json'), mapped);
  await writeJson(join(args.cache, 'work', 'dropped.json'), Object.fromEntries(sorted), true);
}

async function stageSelect(args, vocab, http) {
  const mapped = await readJson(join(args.cache, 'work', 'mapped.json'));
  const bad = new Set(await readJson(join(args.cache, 'work', 'bad-images.json'), []));
  // The previous build's works stay (unless --fresh), if they still map.
  const previous = args.fresh ? [] : (await readJson(join(args.out, 'artworks.json'), { works: [] })).works.map((w) => w.id);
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
  const pool = mapped.filter((w) => !bad.has(w.id) && (allowed(w) || keep.includes(w.id)));
  log(`select: ${pool.length} candidates (${made.size} images already made, new images: ${mode})`);
  let selected;
  for (let round = 1; round <= 12; round++) {
    selected = selectWorks(pool.filter((w) => !bad.has(w.id)), vocab, { target: args.target, keep });
    log(`select round ${round}: ${selected.length} works`);
    const { failed, transient } = await makeImages(selected, { http, outDir: args.out, log });
    if (transient.length) throw new Error(`${transient.length} images hit network trouble; rerun the select stage (the cache keeps what was fetched)`);
    if (!failed.length) break;
    for (const id of failed) bad.add(id);
    await writeJson(join(args.cache, 'work', 'bad-images.json'), [...bad].sort(), true);
    log(`  ${failed.length} images failed; picking again`);
  }
  await writeJson(join(args.cache, 'work', 'selected.json'), selected);
}

async function stageWrite(args, vocab, http) {
  // The selection, refreshed from the current mapping (which may have gained fields since).
  const mapped = new Map((await readJson(join(args.cache, 'work', 'mapped.json'))).map((w) => [w.id, w]));
  const chosen = await readJson(join(args.cache, 'work', 'selected.json'));
  const selected = [];
  for (const w of chosen) {
    const m = mapped.get(w.id);
    if (m) selected.push({ ...m, image_url: w.image_url || m.image_url });
    else log(`  write: ${w.id} no longer maps; left out`);
  }
  const candidates = new Map();
  for (const name of Object.keys(SOURCES)) {
    for (const r of await readJson(join(args.cache, 'candidates', `${name}.json`), [])) candidates.set(r.id, r);
  }
  const { raw } = await addReferences(selected, candidates, { http, log });
  await writeOutputs(selected, vocab, { out: args.out, docs: args.docs, built: args.built, raw, log });
}

async function main() {
  const args = parseArgs(process.argv);
  const vocab = await loadVocabulary(join(HERE, 'vocabulary.json'));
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
