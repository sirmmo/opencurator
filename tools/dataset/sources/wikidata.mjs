// Wikidata (CC0 data) with images from Wikimedia Commons, used to fill the gaps the two museum APIs
// leave: scientific instruments, mounted naturalia and natural specimens, coins, manuscripts,
// icons, and works from the Americas, Africa, Southeast Asia, Korea, Persia and the Ottoman world.
//
// Three steps, all cached: (1) a few modest SPARQL queries, one at a time, list item IDs (each
// item must have an image, a date by 1750, and, except for specimens, a holding collection; items
// held by the Met, the AIC or the Rijksmuseum are skipped, as those come from the museums
// themselves); (2) the Wikidata API returns each item's statements, and the labels of everything
// they point at, 50 at a time; (3) the Commons API returns each image file's licence and a 400 px
// thumbnail. Only files whose licence is public domain or CC0 are kept: Commons photographs of
// three-dimensional objects are often CC BY-SA, and those works are dropped.
import { clean } from '../lib/util.mjs';
import { copyrightReason } from './met.mjs';

const SPARQL = 'https://query.wikidata.org/sparql';
const WD_API = 'https://www.wikidata.org/w/api.php';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

// Collections whose works we take from their own open-access APIs instead.
const SKIP_COLLECTIONS = ['Q160236', 'Q239303', 'Q190804']; // Met, AIC, Rijksmuseum

// [label, SPARQL pattern binding ?item, limit, needs a collection?, date properties]
export const RECIPES = [
  ['scientific', 'VALUES ?class { wd:Q164992 wd:Q1425895 wd:Q21944833 wd:Q133792 wd:Q328720 wd:Q80793 wd:Q841280 wd:Q376 wd:Q178794 wd:Q4213 wd:Q196538 wd:Q1759299 wd:Q3099911 } ?item wdt:P31 ?class .', 700, true],
  ['naturalia', 'VALUES ?class { wd:Q1972093 wd:Q5139844 wd:Q60186 wd:Q2114846 wd:Q40614 wd:Q61726742 wd:Q107389603 } ?item wdt:P31 ?class .', 600, false, 'wdt:P571|wdt:P575|wdt:P585'],
  ['coins', 'VALUES ?class { wd:Q41207 wd:Q131647 } ?item wdt:P31 ?class .', 1500, true],
  ['manuscripts', 'VALUES ?class { wd:Q48498 wd:Q87167 wd:Q213924 wd:Q597695 } ?item wdt:P31 ?class .', 1500, true],
  ['icons', '?item wdt:P31 wd:Q132137 .', 600, true],
  ['still-lifes', '?item wdt:P31 wd:Q3305213 ; wdt:P136 wd:Q170571 .', 300, true],
  ['mesoamerica', 'VALUES ?c { wd:Q96 wd:Q774 wd:Q783 wd:Q12542 wd:Q28567 wd:Q135364 } ?item wdt:P495|wdt:P2596 ?c .', 600, true],
  ['andes', 'VALUES ?c { wd:Q419 wd:Q750 wd:Q736 wd:Q739 wd:Q28573 wd:Q208188 wd:Q210570 wd:Q901198 } ?item wdt:P495|wdt:P2596 ?c .', 600, true],
  ['africa', 'VALUES ?c { wd:Q1033 wd:Q115 wd:Q117 wd:Q912 wd:Q974 wd:Q1009 wd:Q1044 wd:Q171203 wd:Q207521 wd:Q796583 wd:Q1287326 } ?item wdt:P495|wdt:P2596 ?c .', 600, true],
  ['southeast-asia', 'VALUES ?c { wd:Q869 wd:Q424 wd:Q252 wd:Q881 wd:Q836 wd:Q819 wd:Q928 wd:Q201705 } ?item wdt:P495|wdt:P2596 ?c .', 600, true],
  ['korea', 'VALUES ?c { wd:Q884 wd:Q28179 wd:Q18097 wd:Q28208 } ?item wdt:P495|wdt:P2596 ?c .', 500, true],
  ['orthodox', 'VALUES ?c { wd:Q12544 wd:Q159 wd:Q186096 wd:Q399 wd:Q230 } ?item wdt:P495|wdt:P2596 ?c .', 600, true],
  ['ottoman', 'VALUES ?c { wd:Q12560 wd:Q43 } ?item wdt:P495|wdt:P2596 ?c .', 400, true],
  ['persia', 'VALUES ?c { wd:Q794 wd:Q18234383 } ?item wdt:P495|wdt:P2596 ?c .', 400, true],
  ['mughal', '?item wdt:P495|wdt:P2596 wd:Q33296 .', 300, true],
  ['mamluk', '?item wdt:P495|wdt:P2596 wd:Q282428 .', 200, true],
];

function sparqlFor([, pattern, limit, needsCollection, dateProps = 'wdt:P571']) {
  return `SELECT DISTINCT ?item ?links WHERE {
  ${pattern}
  ?item wdt:P18 ?img ; ${dateProps} ?t .
  FILTER(YEAR(?t) <= 1750)
  ${needsCollection ? '?item wdt:P195 ?coll .' : ''}
  ${SKIP_COLLECTIONS.map((q) => `MINUS { ?item wdt:P195 wd:${q} }`).join(' ')}
  ?item wikibase:sitelinks ?links .
} ORDER BY DESC(?links) ?item LIMIT ${limit}`;
}

const qid = (uri) => uri.split('/').pop();
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** Values of a property's statements (best rank first), as raw datavalue values. */
function values(entity, prop) {
  const st = entity.claims?.[prop] || [];
  const pref = st.filter((s) => s.rank === 'preferred');
  return (pref.length ? pref : st.filter((s) => s.rank !== 'deprecated'))
    .map((s) => ({ v: s.mainsnak?.datavalue?.value, q: s.qualifiers || {} }))
    .filter((x) => x.v != null);
}
const ids = (entity, prop) => values(entity, prop).map((x) => x.v.id).filter(Boolean);

/** A Wikidata time value -> [start, end] years, or null when vaguer than a century. */
export function yearRange(time, precision) {
  const m = /^([+-])(\d+)-/.exec(time || '');
  if (!m) return null;
  const y = (m[1] === '-' ? -1 : 1) * Number(m[2]);
  if (precision >= 9) return [y, y];
  if (precision === 8) return [y, y + 9];
  if (precision === 7) {
    // A century: Wikidata stores e.g. 1650 or 1700 for "17th century".
    const c = Math.ceil(Math.abs(y) / 100) || 1;
    return y >= 0 ? [(c - 1) * 100 + 1, c * 100] : [-c * 100, -(c - 1) * 100 - 1];
  }
  return null;
}

function dateOf(entity) {
  for (const prop of ['P571', 'P575', 'P585']) {
    for (const { v, q } of values(entity, prop)) {
      let r = yearRange(v.time, v.precision);
      const lo = q.P1319?.[0]?.datavalue?.value, hi = q.P1326?.[0]?.datavalue?.value;
      if (lo && hi) {
        const a = yearRange(lo.time, Math.max(9, lo.precision)), b = yearRange(hi.time, Math.max(9, hi.precision));
        if (a && b) r = [a[0], b[1]];
      }
      if (r) return { range: r, prop, precision: v.precision };
    }
  }
  return null;
}

function dateText([a, b], precision) {
  const fmt = (y) => (y < 0 ? `${-y} BCE` : String(y));
  if (a === b) return fmt(a);
  if (precision === 7 && b - a === 99) {
    const c = a >= 0 ? Math.ceil(b / 100) : Math.ceil(-a / 100);
    const suf = c % 10 === 1 && c !== 11 ? 'st' : c % 10 === 2 && c !== 12 ? 'nd' : c % 10 === 3 && c !== 13 ? 'rd' : 'th';
    return `${c}${suf} century${a < 0 ? ' BCE' : ''}`;
  }
  if (precision === 8 && b - a === 9) return `${a}s`;
  return `${fmt(a)}–${fmt(b)}`;
}

/** True for a Commons licence we accept: public domain (any PD-* tag) or CC0. */
export function isFreeLicence(shortName, licence) {
  const s = `${shortName || ''} ${licence || ''}`.toLowerCase();
  if (/cc[- ]?by|gfdl|gpl|fal\b|copyright|non-commercial/.test(s)) return false;
  return /public domain|\bpd\b|\bpd-|cc0|cc-zero|cc-pd/.test(s);
}

// ------------------------------------------------------------------------------------- long set
// Works begun after 1750. Two kinds of lists: public-domain works with a free Commons image, made
// 1751-1925 (photographs, posters, the regions and kinds the museums' APIs hold few of, works shown
// at the world's fairs); and data-only works begun in 1926 or later, in a public collection, with
// no image at all (none is ever asked for): notable paintings, sculptures, photographs, posters,
// design and installations, and works by makers from every continent.

const LONG_PLACES = {
  oceania: 'wd:Q664 wd:Q408 wd:Q691 wd:Q712 wd:Q683 wd:Q678 wd:Q685 wd:Q686 wd:Q782',
  'latin-america': 'wd:Q96 wd:Q155 wd:Q414 wd:Q298 wd:Q419 wd:Q739 wd:Q241 wd:Q717 wd:Q77 wd:Q736 wd:Q750 wd:Q774 wd:Q790',
  russia: 'wd:Q159 wd:Q34266 wd:Q15180 wd:Q212',
  africa: 'wd:Q1033 wd:Q117 wd:Q1041 wd:Q258 wd:Q114 wd:Q974 wd:Q115 wd:Q1036 wd:Q924 wd:Q1032 wd:Q1009 wd:Q912 wd:Q1008 wd:Q916',
  'south-asia': 'wd:Q668 wd:Q129286 wd:Q843 wd:Q902 wd:Q837 wd:Q854',
  'southeast-asia': 'wd:Q252 wd:Q869 wd:Q881 wd:Q836 wd:Q928 wd:Q833 wd:Q1045 wd:Q424',
  'east-asia': 'wd:Q17 wd:Q148 wd:Q884 wd:Q29520 wd:Q12063',
  'west-asia': 'wd:Q794 wd:Q12560 wd:Q43 wd:Q79 wd:Q858 wd:Q796',
  'north-america': 'wd:Q30 wd:Q16',
};

// Modern and contemporary art museums, by region: [their items, how many works to list].
const MODERN_COLLECTIONS = {
  'europe-us': ['wd:Q188740 wd:Q430682 wd:Q201469 wd:Q924335 wd:Q460889 wd:Q1895953 wd:Q178065 wd:Q1274511 wd:Q1132918 wd:Q1633361 wd:Q32659772 wd:Q194626 wd:Q703640 wd:Q639791 wd:Q1192305 wd:Q2983474 wd:Q2338135', 300],
  russia: ['wd:Q183334 wd:Q211043', 80],
  'latin-america': ['wd:Q3032842 wd:Q1808336 wd:Q82941 wd:Q2095209', 120],
  oceania: ['wd:Q915603 wd:Q795228 wd:Q705551', 120],
  africa: ['wd:Q28003638 wd:Q76627198', 80],
  asia: ['wd:Q3330163 wd:Q1649688', 80],
};

// [label, pattern binding ?item, limit, needs a collection?, kind: 'pd' (image, 1751-1925) or 'data' (no image, 1926-)]
export const RECIPES_LONG = [
  ['photographs', '?item wdt:P31 wd:Q125191 .', 400, true, 'pd'],
  ['posters', '?item wdt:P31 wd:Q429785 .', 250, true, 'pd'],
  ['worlds-fairs', 'VALUES ?fair { wd:Q273095 wd:Q1114964 wd:Q1345539 wd:Q753646 wd:Q285406 wd:Q984109 } ?item wdt:P608 ?fair .', 300, true, 'pd'],
  ['scientific', 'VALUES ?class { wd:Q164992 wd:Q1425895 wd:Q21944833 wd:Q133792 wd:Q328720 wd:Q80793 wd:Q841280 wd:Q376 wd:Q178794 wd:Q4213 wd:Q196538 wd:Q1759299 wd:Q3099911 } ?item wdt:P31 ?class .', 300, true, 'pd'],
  ['naturalia', 'VALUES ?class { wd:Q1972093 wd:Q5139844 wd:Q60186 wd:Q2114846 wd:Q40614 wd:Q61726742 wd:Q107389603 } ?item wdt:P31 ?class .', 300, false, 'pd'],
  ...Object.entries(LONG_PLACES).map(([k, v]) => [k, `VALUES ?c { ${v} } ?item wdt:P495|wdt:P2596 ?c .`, 400, true, 'pd']),
  // Makers' citizenship (P27 of P170) only where the country of origin is rarely given; for larger
  // countries these joins time out.
  ...['oceania', 'latin-america', 'russia', 'africa'].map((k) => [`${k}-makers`, `VALUES ?c { ${LONG_PLACES[k]} } ?item wdt:P31 ?class ; wdt:P170 ?maker . VALUES ?class { wd:Q3305213 wd:Q860861 wd:Q125191 } ?maker wdt:P27 ?c .`, 250, true, 'pd']),
  // Data-only works: the holdings of modern and contemporary art museums on every continent (a
  // query bound to collections is quick; one over every painting since 1926 is not), and the
  // smaller classes of photographs, posters, design and installations.
  ...Object.entries(MODERN_COLLECTIONS).map(([k, [v, n]]) => [`${k}-data`, `VALUES ?coll { ${v} } ?item wdt:P195 ?coll .`, n, false, 'data']),
  ['photographs-data', '?item wdt:P31 wd:Q125191 .', 120, true, 'data'],
  ['posters-data', '?item wdt:P31 wd:Q429785 .', 100, true, 'data'],
  ['design-data', 'VALUES ?class { wd:Q15026 wd:Q1352349 } ?item wdt:P31 ?class .', 100, true, 'data'],
  ['installations-data', '?item wdt:P31 wd:Q20437094 .', 80, true, 'data'],
];

function sparqlLong([, pattern, limit, needsCollection, kind]) {
  const pd = kind === 'pd';
  return `SELECT DISTINCT ?item ?links WHERE {
  ${pattern}
  ${pd ? '?item wdt:P18 ?img .' : ''}
  ?item wdt:P571 ?t .
  FILTER(YEAR(?t) >= ${pd ? 1751 : 1926} && YEAR(?t) <= ${pd ? 1925 : 2030})
  ${needsCollection ? '?item wdt:P195 ?coll .' : ''}
  ${SKIP_COLLECTIONS.map((q) => `MINUS { ?item wdt:P195 wd:${q} }`).join(' ')}
  ?item wikibase:sitelinks ?links .
} ORDER BY DESC(?links) ?item LIMIT ${limit}`;
}

/**
 * The best-ranked ("truthy") values of a few properties for many items, by SPARQL, 200 items a
 * query: { Q: { P: [values, sorted] } }, items as Q-ids, dates as ISO text, strings as they are.
 */
export async function truthy(http, qids, props) {
  const out = {};
  const list = [...new Set(qids)].filter((q) => /^Q\d+$/.test(q)).sort();
  for (const part of chunks(list, 200)) {
    const q = `SELECT ?x ?p ?v WHERE { VALUES ?x { ${part.map((x) => `wd:${x}`).join(' ')} } VALUES ?p { ${props.map((p) => `wdt:${p}`).join(' ')} } ?x ?p ?v . }`;
    const r = await http.get(SPARQL, 'json', {
      method: 'POST',
      body: `query=${encodeURIComponent(q)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
    });
    for (const b of r?.results?.bindings || []) {
      // "Unknown value" statements come back as blank nodes (…/.well-known/genid/…): not a value.
      if (b.v.type === 'bnode' || /\/\.well-known\/genid\//.test(b.v.value)) continue;
      const x = qid(b.x.value), p = b.p.value.split('/').pop();
      const v = b.v.type === 'uri' && /\/entity\/Q\d+$/.test(b.v.value) ? qid(b.v.value) : b.v.value;
      ((out[x] ||= {})[p] ||= []).push(v);
    }
  }
  for (const x of Object.values(out)) for (const p of Object.keys(x)) x[p] = [...new Set(x[p])].sort();
  return out;
}

/**
 * English (else multilingual) labels of many items: one SPARQL query per 400 (the query service
 * answers these in a moment, where the API's anonymous rate limit allows a few requests a minute).
 */
export async function labelsOf(http, qids) {
  const labels = {};
  for (const part of chunks([...new Set(qids)].filter((q) => /^Q\d+$/.test(q)).sort(), 400)) {
    const q = `SELECT ?x ?en ?mul WHERE { VALUES ?x { ${part.map((x) => `wd:${x}`).join(' ')} } OPTIONAL { ?x rdfs:label ?en FILTER(LANG(?en) = "en") } OPTIONAL { ?x rdfs:label ?mul FILTER(LANG(?mul) = "mul") } }`;
    const r = await http.get(SPARQL, 'json', {
      method: 'POST',
      body: `query=${encodeURIComponent(q)}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
    });
    for (const b of r?.results?.bindings || []) {
      const k = qid(b.x.value);
      labels[k] ||= b.en?.value || b.mul?.value || '';
    }
  }
  return labels;
}

const qyear = (q, p) => (/^[+-](\d+)-/.exec(q[p]?.[0]?.datavalue?.value?.time || '') || [])[1] || '';

/** "owned by: A (1850-1897); location of discovery: B; significant event: C (1897)", or ''. */
export function provenanceText(e, labels) {
  const parts = [];
  const say = (p, name) => {
    const xs = values(e, p).map(({ v, q }) => {
      const l = v?.id ? labels[v.id] : '';
      if (!l) return '';
      const a = qyear(q, 'P580') || qyear(q, 'P585'), b = qyear(q, 'P582');
      return a || b ? `${l} (${a}${b && b !== a ? `-${b}` : ''})` : l;
    }).filter(Boolean);
    if (xs.length) parts.push(`${name}: ${xs.join('; ')}`);
  };
  say('P127', 'owned by');
  say('P189', 'location of discovery');
  say('P793', 'significant event');
  return parts.join('. ');
}

/** Fetches the Wikidata candidates (cached). */
export async function fetchWikidata(http, log) {
  return fetchItems(http, log, RECIPES.map((r) => [r, sparqlFor(r), 'pd']));
}

/** The long set's Wikidata candidates: public-domain works with images, then data-only works. */
export async function fetchWikidataLong(http, log) {
  return fetchItems(http, log, RECIPES_LONG.map((r) => [r, sparqlLong(r), r[4]]));
}

// Copyright status (P6216) values.
const PUBLIC_DOMAIN = 'Q19652';

async function fetchItems(http, log, lists) {
  // 1. Item lists. An item listed as public domain (with an image) is never also a data-only one.
  const order = new Map(); // qid -> sitelink count
  const kindOf = new Map(); // qid -> 'pd' | 'data'
  for (const [r, query, kind] of lists) {
    const url = `${SPARQL}?query=${encodeURIComponent(query)}&format=json`;
    const res = await http.get(url, 'json', { headers: { Accept: 'application/sparql-results+json' } });
    const rows = res?.results?.bindings || [];
    for (const b of rows) {
      const q = qid(b.item.value);
      order.set(q, Number(b.links?.value || 0));
      if (kindOf.get(q) !== 'pd') kindOf.set(q, kind);
    }
    log(`  wikidata ${r[0]}: ${rows.length} items`);
  }
  const items = [...order.keys()].sort();

  // 2. Statements, then the labels of everything they point at.
  const entities = {};
  for (const part of chunks(items, 50)) {
    const r = await http.get(`${WD_API}?action=wbgetentities&ids=${part.join('|')}&props=labels|claims&languages=en|mul&format=json`);
    Object.assign(entities, r?.entities || {});
  }
  // The makers' citizenship (P27) is the best culture evidence for signed works without one.
  const creators = [...new Set(Object.values(entities).flatMap((e) => ids(e, 'P170')))].filter((q) => q !== 'Q4233718').sort();
  const citizenship = {}, authority = {}, died = {};
  const facts = await truthy(http, creators, ['P27', 'P245', 'P214', 'P570']);
  for (const k of creators) {
    const f = facts[k] || {};
    citizenship[k] = f.P27 || [];
    authority[k] = { ulan: f.P245?.[0] || '', viaf: f.P214?.[0] || '' };
    died[k] = (/^[+-]?(\d{4})-/.exec(f.P570?.[0] || '') || [])[1] || '';
  }
  const refProps = ['P31', 'P170', 'P195', 'P495', 'P1071', 'P2596', 'P186', 'P136', 'P180', 'P276', 'P407', 'P127', 'P189', 'P793', 'P608', 'P6216'];
  const refs = new Set(Object.values(citizenship).flat());
  for (const e of Object.values(entities)) for (const p of refProps) for (const id of ids(e, p)) refs.add(id);
  const labels = await labelsOf(http, refs);
  const lab = (e, p) => ids(e, p).map((id) => labels[id]).filter(Boolean);
  log(`  wikidata: ${Object.keys(entities).length} items, ${refs.size} linked labels`);

  // 3. Image licences and thumbnails from Commons.
  // Only public-domain candidates' files are looked up: a data-only work's image is never asked for.
  const files = new Map(); // item -> file name
  for (const q of items) {
    if (kindOf.get(q) !== 'pd') continue;
    const f = values(entities[q] || {}, 'P18')[0]?.v;
    if (typeof f === 'string') files.set(q, f);
  }
  const info = {};
  for (const part of chunks([...new Set(files.values())].sort(), 50)) {
    const titles = part.map((f) => `File:${f}`).join('|');
    // POST: fifty long file names do not fit in a URL.
    const body = `action=query&prop=imageinfo&iiprop=extmetadata|url|size&iiurlwidth=400&iiextmetadatafilter=LicenseShortName|License|UsageTerms&format=json&formatversion=2&titles=${encodeURIComponent(titles)}`;
    const r = await http.get(COMMONS_API, 'json', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    const norm = new Map((r?.query?.normalized || []).map((n) => [n.to, n.from]));
    for (const p of r?.query?.pages || []) {
      const ii = p.imageinfo?.[0];
      if (!ii) continue;
      const from = (norm.get(p.title) || p.title).replace(/^File:/, '');
      info[from] = ii;
    }
  }

  // 4. Records.
  const out = [];
  let unfree = 0, pdData = 0;
  for (const q of items) {
    const e = entities[q];
    if (!e) continue;
    const dataOnly = kindOf.get(q) === 'data';
    const file = files.get(q);
    const ii = dataOnly ? {} : file && info[file];
    if (!ii) continue;
    const meta = ii.extmetadata || {};
    if (!dataOnly && !isFreeLicence(meta.LicenseShortName?.value, meta.License?.value)) { unfree++; continue; }
    // A work Wikidata itself says is in the public domain is not shown as in copyright.
    if (dataOnly && ids(e, 'P6216').includes(PUBLIC_DOMAIN)) { pdData++; continue; }
    const d = dateOf(e);
    if (!d) continue;
    // Some collections put the museum and inventory number in the label; the card does not need them.
    const title = clean(values(e, 'P1476').find((x) => x.v.language === 'en')?.v.text || e.labels?.en?.value || e.labels?.mul?.value, 200)
      .replace(/,\s*[^,]*(Gallery|Museum|Collection|Library)[^,]*,\s*inv(entory)?\.?\s.*$/i, '');
    const makerQ = ids(e, 'P170').find((id) => id !== 'Q4233718') || '';
    const makers = ids(e, 'P170').filter((id) => id !== 'Q4233718').map((id) => labels[id]).filter(Boolean);
    const materials = lab(e, 'P186');
    const isCc0 = /cc0|cc-zero/i.test(`${meta.LicenseShortName?.value} ${meta.License?.value}`);
    const fileTitle = `File:${file}`;
    const museumName = clean(lab(e, 'P195')[0], 120) || 'unknown';
    out.push({
      id: `wd-${q}`,
      source: 'wikidata',
      title,
      maker: clean(makers[0], 120) || 'unknown',
      date: dateText(d.range, d.precision),
      year_start: d.range[0],
      year_end: d.range[1],
      medium: clean(materials.join(', ').replace(/^./, (c) => c.toUpperCase()), 120),
      museum: museumName,
      credit: '',
      source_url: `https://www.wikidata.org/wiki/${q}`,
      image_url: dataOnly ? null : String(ii.thumburl || ii.url).replace(/\?.*$/, ''),
      image_licence: dataOnly ? '' : isCc0 ? 'CC0' : 'Public domain',
      image_credit: dataOnly ? '' : `Wikimedia Commons: ${fileTitle} (${isCc0 ? 'CC0' : 'public domain'})`,
      image_page: dataOnly ? '' : ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(fileTitle.replace(/ /g, '_'))}`,
      rights: dataOnly ? 'in copyright' : 'public domain',
      maker_died: Number(died[makerQ]) || null,
      rights_reason: dataOnly ? copyrightReason(clean(makers[0], 120), died[makerQ], d.range[0], 'Wikidata') : '',
      hints: {
        kind: lab(e, 'P31'),
        dept: '',
        // Culture evidence, strongest first: culture, country of origin, the maker's citizenship,
        // the language of the text (manuscripts).
        culture: [...lab(e, 'P2596'), ...lab(e, 'P495'),
          ...ids(e, 'P170').flatMap((c) => citizenship[c] || []).map((id) => labels[id]).filter(Boolean), ...lab(e, 'P407')],
        artistBio: '',
        place: [...lab(e, 'P1071'), ...lab(e, 'P495'), ...lab(e, 'P2596')],
        subject: [...lab(e, 'P136'), ...lab(e, 'P180')],
        material: materials,
        dateProp: d.prop,
      },
      refs: {
        qid: q,
        accession: String(values(e, 'P217')[0]?.v || ''),
        museum_url: String(values(e, 'P973')[0]?.v || ''),
        maker_qid: makerQ,
        maker_ulan: authority[makerQ]?.ulan || '',
        maker_viaf: authority[makerQ]?.viaf || '',
      },
      // A compact copy of the item: its label and every statement's values, with labels.
      raw: {
        id: q,
        label: e.labels?.en?.value || e.labels?.mul?.value || '',
        claims: Object.fromEntries(Object.entries(e.claims || {}).map(([p]) => [p, values(e, p).map(({ v }) =>
          v?.id ? { id: v.id, label: labels[v.id] || undefined } : v?.time ? { time: v.time, precision: v.precision } : v?.text ?? v?.amount ?? v)])),
      },
      // Provenance in Wikidata's own statements: owners (P127) with their years, where it was
      // found (P189), and significant events (P793) such as a looting or a return.
      provenance_text: provenanceText(e, labels),
      score: Math.min(4, Math.floor((order.get(q) || 0) / 3)),
      imageSize: Math.max(ii.width || 0, ii.height || 0),
    });
  }
  log(`  wikidata: ${out.length} records (${unfree} dropped for a non-free image licence, ${pdData} data-only ones marked public domain)`);
  return out;
}
