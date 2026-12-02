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

/** Fetches the Wikidata candidates (cached). */
export async function fetchWikidata(http, log) {
  // 1. Item lists.
  const order = new Map(); // qid -> sitelink count
  for (const r of RECIPES) {
    const url = `${SPARQL}?query=${encodeURIComponent(sparqlFor(r))}&format=json`;
    const res = await http.get(url, 'json', { headers: { Accept: 'application/sparql-results+json' } });
    const rows = res?.results?.bindings || [];
    for (const b of rows) order.set(qid(b.item.value), Number(b.links?.value || 0));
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
  const citizenship = {}, authority = {};
  for (const part of chunks(creators, 50)) {
    const r = await http.get(`${WD_API}?action=wbgetentities&ids=${part.join('|')}&props=claims&format=json`);
    for (const [k, v] of Object.entries(r?.entities || {})) {
      citizenship[k] = ids(v, 'P27');
      authority[k] = { ulan: String(values(v, 'P245')[0]?.v || ''), viaf: String(values(v, 'P214')[0]?.v || '') };
    }
  }
  const refProps = ['P31', 'P170', 'P195', 'P495', 'P1071', 'P2596', 'P186', 'P136', 'P180', 'P276', 'P407'];
  const refs = new Set(Object.values(citizenship).flat());
  for (const e of Object.values(entities)) for (const p of refProps) for (const id of ids(e, p)) refs.add(id);
  const labels = {};
  for (const part of chunks([...refs].sort(), 50)) {
    const r = await http.get(`${WD_API}?action=wbgetentities&ids=${part.join('|')}&props=labels&languages=en|mul&format=json`);
    for (const [k, v] of Object.entries(r?.entities || {})) labels[k] = v.labels?.en?.value || v.labels?.mul?.value || '';
  }
  const lab = (e, p) => ids(e, p).map((id) => labels[id]).filter(Boolean);
  log(`  wikidata: ${Object.keys(entities).length} items, ${refs.size} linked labels`);

  // 3. Image licences and thumbnails from Commons.
  const files = new Map(); // item -> file name
  for (const q of items) {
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
  let unfree = 0;
  for (const q of items) {
    const e = entities[q];
    const file = files.get(q);
    const ii = file && info[file];
    if (!e || !ii) continue;
    const meta = ii.extmetadata || {};
    if (!isFreeLicence(meta.LicenseShortName?.value, meta.License?.value)) { unfree++; continue; }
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
    out.push({
      id: `wd-${q}`,
      source: 'wikidata',
      title,
      maker: clean(makers[0], 120) || 'unknown',
      date: dateText(d.range, d.precision),
      year_start: d.range[0],
      year_end: d.range[1],
      medium: clean(materials.join(', ').replace(/^./, (c) => c.toUpperCase()), 120),
      museum: clean(lab(e, 'P195')[0], 120) || 'unknown',
      credit: '',
      source_url: `https://www.wikidata.org/wiki/${q}`,
      image_url: String(ii.thumburl || ii.url).replace(/\?.*$/, ''),
      image_licence: isCc0 ? 'CC0' : 'Public domain',
      image_credit: `Wikimedia Commons: ${fileTitle} (${isCc0 ? 'CC0' : 'public domain'})`,
      image_page: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(fileTitle.replace(/ /g, '_'))}`,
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
      score: Math.min(4, Math.floor((order.get(q) || 0) / 3)),
      imageSize: Math.max(ii.width || 0, ii.height || 0),
    });
  }
  log(`  wikidata: ${out.length} records (${unfree} dropped for a non-free image licence)`);
  return out;
}
