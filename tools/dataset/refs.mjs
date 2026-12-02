// Real-world references and raw records for the selected works: the holding institution's
// accession number, the work's Wikidata item, its maker's Wikidata item, ULAN and VIAF ids, and the
// source's own published record (written to data/raw/<id>.json). The sources give part of this
// directly (the Met's CSV has object and artist Wikidata and ULAN links, the Rijksmuseum's records
// link makers to Wikidata, ULAN and VIAF, Wikidata items carry everything); the rest is looked up,
// in batches and through the cache:
//   - Wikidata items of Met, AIC and Rijksmuseum objects, by P3634 (Met object ID), P4610 (ARTIC
//     artwork ID) and P217 (inventory number) with P195 = Rijksmuseum, a few hundred per query;
//   - makers (P170) of works that have an item, then the makers' ULAN (P245) and VIAF (P214) ids;
//   - each AIC work's full API record (it holds the accession number), one request each.
import { AIC_HEADERS } from './sources/aic.mjs';

const SPARQL = 'https://query.wikidata.org/sparql';
const WD_API = 'https://www.wikidata.org/w/api.php';
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// Fields dropped from raw records: image lists, search helpers, long histories and bibliographies.
const RAW_DROP = new Set(['additionalImages', 'publication_history', 'exhibition_history', 'suggest_autocomplete_all',
  'suggest_autocomplete_boosted', 'search_query', 'color', 'thumbnail', 'alt_image_ids', 'document_ids', 'sound_ids',
  'video_ids', 'text_ids', 'section_ids', 'section_titles', 'site_ids', 'assigned_by', 'attributed_by', 'modified_by',
  'member_of', 'timestamp', 'last_updated_source', 'last_updated', 'fiscal_year', 'fiscal_year_deaccession']);
const trim = (x) =>
  Array.isArray(x) ? x.map(trim)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k, v]) => !RAW_DROP.has(k) && v != null && v !== '').map(([k, v]) => [k, trim(v)]))
      : x;

async function sparqlMap(http, values, pattern) {
  const out = {};
  for (const part of chunks([...values].sort(), 300)) {
    const q = `SELECT ?item ?id WHERE { VALUES ?id { ${part.map((v) => JSON.stringify(v)).join(' ')} } ${pattern} }`;
    const r = await http.get(SPARQL, 'json', {
      method: 'POST',
      body: `query=${encodeURIComponent(q)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
    });
    for (const b of r?.results?.bindings || []) out[b.id.value] ??= b.item.value.split('/').pop();
  }
  return out;
}

async function claims(http, qids) {
  const out = {};
  for (const part of chunks([...new Set(qids)].sort(), 50)) {
    const r = await http.get(`${WD_API}?action=wbgetentities&ids=${part.join('|')}&props=claims&format=json`);
    for (const [k, v] of Object.entries(r?.entities || {})) out[k] = v.claims || {};
  }
  return out;
}
const claimValue = (c, p) => {
  const st = (c?.[p] || []).filter((s) => s.rank !== 'deprecated');
  const best = st.find((s) => s.rank === 'preferred') || st[0];
  const v = best?.mainsnak?.datavalue?.value;
  return v?.id || (typeof v === 'string' ? v : '');
};

/**
 * Adds museum_url, accession, qid, maker_qid, maker_ulan, maker_viaf to each work (in place) and
 * returns { raw: { id: record } }. `candidates` maps ids to the source records (refs, raw).
 */
export async function addReferences(works, candidates, { http, log }) {
  for (const w of works) {
    const r = candidates.get(w.id)?.refs || {};
    Object.assign(w, {
      museum_url: r.museum_url && r.museum_url !== w.source_url ? r.museum_url : '',
      accession: r.accession || '',
      qid: r.qid || '',
      maker_qid: w.maker === 'unknown' ? '' : r.maker_qid || '',
      maker_ulan: w.maker === 'unknown' ? '' : r.maker_ulan || '',
      maker_viaf: w.maker === 'unknown' ? '' : r.maker_viaf || '',
    });
  }

  // Raw records, and the AIC's accession numbers.
  const raw = {};
  let n = 0;
  for (const w of works) {
    if (w.source === 'met') {
      raw[w.id] = await http.get(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${w.id.slice(4)}`);
    } else if (w.source === 'aic') {
      const r = await http.get(`https://api.artic.edu/api/v1/artworks/${w.id.slice(4)}`, 'json', { headers: AIC_HEADERS });
      raw[w.id] = r?.data;
      if (r?.data?.main_reference_number) w.accession = r.data.main_reference_number;
    } else if (w.source === 'rijksmuseum') {
      const uri = candidates.get(w.id)?.refs?.uri;
      raw[w.id] = uri ? await http.get(uri, 'json', { headers: { Accept: 'application/ld+json' } }) : null;
    } else {
      raw[w.id] = candidates.get(w.id)?.raw;
    }
    raw[w.id] = trim(raw[w.id] || {});
    if (++n % 250 === 0) log(`  references: ${n}/${works.length} raw records`);
  }

  // Wikidata items for museum objects.
  const lookups = [
    ['met', 'wdt:P3634', (w) => w.id.slice(4)],
    ['aic', 'wdt:P4610', (w) => w.id.slice(4)],
    ['rijksmuseum', 'wdt:P217 ?id ; wdt:P195 wd:Q190804', (w) => w.accession],
  ];
  for (const [source, prop, key] of lookups) {
    const todo = works.filter((w) => w.source === source && !w.qid && key(w));
    const pattern = prop.includes(' ?id') ? `?item ${prop} .` : `?item ${prop} ?id .`;
    const found = await sparqlMap(http, todo.map(key), pattern);
    for (const w of todo) if (found[key(w)]) w.qid = found[key(w)];
    log(`  references: ${Object.keys(found).length} Wikidata items found for ${todo.length} ${source} works`);
  }

  // Makers from the works' items, then the makers' authority ids.
  const withItem = works.filter((w) => w.qid);
  const itemClaims = await claims(http, withItem.map((w) => w.qid));
  for (const w of withItem) {
    const c = itemClaims[w.qid];
    const maker = claimValue(c, 'P170');
    if (!w.maker_qid && w.maker !== 'unknown' && maker && maker !== 'Q4233718') w.maker_qid = maker;
    if (!w.accession && w.source === 'wikidata') w.accession = claimValue(c, 'P217');
  }
  const makerClaims = await claims(http, works.filter((w) => w.maker_qid && (!w.maker_ulan || !w.maker_viaf)).map((w) => w.maker_qid));
  for (const w of works) {
    const c = makerClaims[w.maker_qid];
    if (!c) continue;
    w.maker_ulan ||= claimValue(c, 'P245');
    w.maker_viaf ||= claimValue(c, 'P214');
  }
  return { raw };
}
