// The Metropolitan Museum of Art (CC0 metadata, public-domain images).
// The Met offers its data twice: the Open Access CSV (https://github.com/metmuseum/openaccess,
// every object, CC0, but no image links) and the Collection API (https://metmuseum.github.io/,
// one request per object, with image links). The API's CDN blocks clients that ask more than a
// few dozen objects a minute, so we lean on the CSV: it gives the metadata of every candidate, the
// API's v1.1 search (paginated, "has images", dated by 1750) gives pools of object IDs that have
// photographs (one pool per "recipe": a department, a place or a keyword), and only the works the
// selection actually keeps are looked up one by one (resolveImage) for their image URL.
import { clean } from '../lib/util.mjs';

const CSV = 'https://media.githubusercontent.com/media/metmuseum/openaccess/master/MetObjects.csv';
const API = 'https://collectionapi.metmuseum.org/public/collection/v1';
const SEARCH = 'https://collectionapi.metmuseum.org/public/collection/v1.1/search';

// [label, search parameters]. Departments: 3 Ancient West Asian,
// 4 Arms and Armor, 5 Africa/Oceania/Americas, 6 Asian, 7 Cloisters, 8 Costume Institute,
// 9 Drawings and Prints, 10 Egyptian, 11 European Paintings, 12 European Sculpture and Decorative
// Arts, 13 Greek and Roman, 14 Islamic, 15 Robert Lehman, 17 Medieval, 18 Musical Instruments.
export const RECIPES = [
  ['west-asian', { departmentId: 3 }],
  ['arms', { departmentId: 4 }],
  ['africa', { departmentId: 5, q: 'Africa' }],
  ['benin', { q: 'Benin' }],
  ['nigeria', { departmentId: 5, geoLocation: 'Nigeria' }],
  ['mali', { departmentId: 5, geoLocation: 'Mali' }],
  ['ethiopia', { q: 'Ethiopia' }],
  ['sierra-leone', { departmentId: 5, q: 'Sapi' }],
  ['mexico', { departmentId: 5, geoLocation: 'Mexico' }],
  ['maya', { q: 'Maya' }],
  ['aztec', { q: 'Aztec' }],
  ['guatemala', { departmentId: 5, geoLocation: 'Guatemala' }],
  ['costa-rica', { departmentId: 5, geoLocation: 'Costa Rica' }],
  ['panama', { departmentId: 5, geoLocation: 'Panama' }],
  ['peru', { departmentId: 5, geoLocation: 'Peru' }],
  ['bolivia', { departmentId: 5, geoLocation: 'Bolivia' }],
  ['colombia', { departmentId: 5, geoLocation: 'Colombia' }],
  ['ecuador', { departmentId: 5, geoLocation: 'Ecuador' }],
  ['china', { departmentId: 6, geoLocation: 'China' }],
  ['japan', { departmentId: 6, geoLocation: 'Japan' }],
  ['korea', { departmentId: 6, geoLocation: 'Korea' }],
  ['india', { departmentId: 6, geoLocation: 'India' }],
  ['nepal', { departmentId: 6, geoLocation: 'Nepal' }],
  ['tibet', { departmentId: 6, geoLocation: 'Tibet' }],
  ['thailand', { departmentId: 6, geoLocation: 'Thailand' }],
  ['cambodia', { departmentId: 6, geoLocation: 'Cambodia' }],
  ['indonesia', { departmentId: 6, geoLocation: 'Indonesia' }],
  ['vietnam', { departmentId: 6, geoLocation: 'Vietnam' }],
  ['myanmar', { departmentId: 6, geoLocation: 'Myanmar' }],
  ['cloisters', { departmentId: 7 }],
  ['costume', { departmentId: 8 }],
  ['prints', { departmentId: 9 }],
  ['egypt', { departmentId: 10 }],
  ['eur-paintings', { departmentId: 11 }],
  ['esda', { departmentId: 12 }],
  ['greek-roman', { departmentId: 13 }],
  ['islamic', { departmentId: 14 }],
  ['iran', { departmentId: 14, geoLocation: 'Iran' }],
  ['turkey', { departmentId: 14, geoLocation: 'Turkey' }],
  ['islamic-india', { departmentId: 14, geoLocation: 'India' }],
  ['lehman', { departmentId: 15 }],
  ['medieval', { departmentId: 17 }],
  ['byzantine', { q: 'Byzantine' }],
  ['instruments', { departmentId: 18 }],
  ['coins', { q: 'coin' }],
  ['medals', { q: 'medal' }],
  ['science', { q: 'astrolabe' }],
  ['globes', { q: 'globe' }],
  ['sundials', { q: 'sundial' }],
  ['clocks', { q: 'clock' }],
  ['watches', { q: 'watch' }],
  ['instruments-sci', { q: 'scientific instrument' }],
  ['compass', { q: 'compass' }],
  ['nautilus', { q: 'nautilus' }],
  ['coconut', { q: 'coconut' }],
  ['ostrich', { q: 'ostrich egg' }],
  ['shell', { q: 'shell cup' }],
  ['coral', { q: 'coral' }],
  ['horn', { q: 'rhinoceros horn' }],
  ['bezoar', { q: 'bezoar' }],
  ['narwhal', { q: 'narwhal' }],
  ['mother-of-pearl', { q: 'mother-of-pearl' }],
  ['manuscripts', { q: 'manuscript' }],
  ['maps', { q: 'map' }],
];

// The long set (works begun after 1750): photographed public-domain works made by about 1925, per
// department and for the nineteenth century's own stories (world's fairs, early photography,
// Japonisme, posters). Department 1 is the American Wing, 19 Photographs, 21 Modern Art.
export const RECIPES_LONG = [
  ['american-wing', { departmentId: 1 }],
  ['arms', { departmentId: 4 }],
  ['aaoa', { departmentId: 5 }],
  ['oceania', { departmentId: 5, q: 'Oceania' }],
  ['papua', { departmentId: 5, geoLocation: 'Papua New Guinea' }],
  ['native-american', { departmentId: 1, q: 'Native American' }],
  ['africa', { departmentId: 5, q: 'Africa' }],
  ['mexico', { geoLocation: 'Mexico' }],
  ['peru', { geoLocation: 'Peru' }],
  ['asian', { departmentId: 6 }],
  ['japan', { departmentId: 6, geoLocation: 'Japan' }],
  ['china', { departmentId: 6, geoLocation: 'China' }],
  ['korea', { departmentId: 6, geoLocation: 'Korea' }],
  ['india', { departmentId: 6, geoLocation: 'India' }],
  ['southeast-asia', { departmentId: 6, geoLocation: 'Indonesia' }],
  ['costume', { departmentId: 8 }],
  ['prints', { departmentId: 9 }],
  ['eur-paintings', { departmentId: 11 }],
  ['esda', { departmentId: 12 }],
  ['islamic', { departmentId: 14 }],
  ['iran', { departmentId: 14, geoLocation: 'Iran' }],
  ['lehman', { departmentId: 15 }],
  ['instruments', { departmentId: 18 }],
  ['photographs', { departmentId: 19 }],
  ['modern', { departmentId: 21 }],
  ['posters', { q: 'poster' }],
  ['exposition', { q: 'Exposition' }],
  ['worlds-fair', { q: "World's Fair" }],
  ['centennial', { q: 'Centennial Exhibition' }],
  ['daguerreotype', { q: 'daguerreotype' }],
  ['japonisme', { q: 'Japonisme' }],
  ['clocks', { q: 'clock' }],
  ['globes', { q: 'globe' }],
  ['scientific', { q: 'scientific instrument' }],
  ['russia', { q: 'Russian' }],
];
export const LONG_IMAGES_TO = 1930; // the latest end date of a public-domain work with an image
export const LONG_DATA_FROM = 1926; // data-only works (in copyright) begin then or later

const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

/** All IDs a search returns, page by page (pages hold at most 500; a pool stops at 5,000). */
async function searchIds(http, params, [dateBegin, dateEnd] = [-8000, 1750]) {
  const ids = [];
  for (let offset = 0; offset < 5000; offset += 500) {
    const url = `${SEARCH}?${qs({ ...params, hasImages: 'true', dateBegin, dateEnd, limit: 500, offset })}`;
    const r = await http.get(url);
    const page = r?.objectIDs || [];
    ids.push(...page);
    if (page.length < 500 || ids.length >= (r?.total ?? 0)) break;
  }
  return ids;
}

const SPECIAL = /[",\r\n]/g;

/** A minimal RFC 4180 CSV reader: calls onRow(fields) for each record after the header. */
export function parseCsv(text, onRow) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  let row = [], field = '', header = null;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      for (;;) {
        const k = text.indexOf('"', j);
        if (k < 0) { field += text.slice(j); i = n; break; }
        field += text.slice(j, k);
        if (text[k + 1] === '"') { field += '"'; j = k + 2; } else { i = k + 1; break; }
      }
      continue;
    }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') {
      row.push(field); field = '';
      if (!header) header = row; else onRow(row, header);
      row = []; i++; continue;
    }
    SPECIAL.lastIndex = i;
    const end = SPECIAL.exec(text) ? SPECIAL.lastIndex - 1 : n;
    field += text.slice(i, end);
    i = end;
  }
  if (field || row.length) { row.push(field); if (header) onRow(row, header); }
}

const first = (s) => String(s || '').split('|')[0].trim();
const qidOf = (u) => (/\/(Q\d+)\s*$/.exec(String(u || '').split('|')[0].trim()) || [])[1] || '';
const int = (s) => (/^-?\d+$/.test(String(s).trim()) ? Number(s) : null);

/** Turns a CSV row (as an object keyed by the header) into the builder's common record. With
 *  `dataOnly`, a work the Met does not mark public domain: its record, with no image. */
export function toRecord(o, dataOnly = false) {
  const id = o['Object ID'];
  // The artist of a late print or book can be an ancient author (Apuleius, "Algerian"): when the
  // artist's dates end a century before the object, their nationality says nothing about it.
  const bio = first(o['Artist Display Bio']);
  const lived = (bio.match(/\b\d{3,4}\b/g) || []).map(Number);
  const author = lived.length && Math.max(...lived) < (int(o['Object Begin Date']) ?? 0) - 100;
  const url = `https://www.metmuseum.org/art/collection/search/${id}`;
  return {
    id: `met-${id}`,
    source: 'met',
    // Untitled objects go by their object name; "中文|English" titles keep the English part.
    title: clean(String(o.Title || o['Object Name']).split('|').pop(), 200),
    maker: clean(first(o['Artist Display Name']), 120) || 'unknown',
    date: clean(o['Object Date'], 80),
    year_start: int(o['Object Begin Date']),
    year_end: int(o['Object End Date']),
    medium: clean(o.Medium, 120),
    museum: 'The Metropolitan Museum of Art',
    credit: clean(o['Credit Line'], 200),
    source_url: url,
    image_url: null, // filled in by resolveImage for the works that are selected
    image_licence: dataOnly ? '' : 'CC0',
    image_credit: dataOnly ? '' : 'The Metropolitan Museum of Art, Open Access (CC0)',
    image_page: dataOnly ? '' : url,
    rights: dataOnly ? 'in copyright' : 'public domain',
    // The maker's year of death (9999 for living makers in the Met's data), for the 70-year rule.
    maker_died: int((/\d{4}/.exec(first(o['Artist End Date'])) || [])[0] ?? '') ?? null,
    rights_reason: dataOnly ? copyrightReason(clean(first(o['Artist Display Name']), 120), first(o['Artist End Date']), int(o['Object Begin Date']), 'The Met') : '',
    hints: {
      kind: [o['Object Name'], o.Classification].filter(Boolean),
      dept: o.Department || '',
      culture: [o.Culture, author ? '' : first(o['Artist Nationality']), o.Period, o.Dynasty].filter(Boolean),
      artistBio: author ? '' : bio,
      place: [o.Country, o.Region, o.Subregion, o.State, o.City, o.Locale].filter(Boolean),
      subject: String(o.Tags || '').split('|').filter(Boolean),
      material: [],
    },
    // Real-world references (see write.mjs for how the missing ones are looked up).
    refs: {
      accession: o['Object Number'] || '',
      qid: qidOf(o['Object Wikidata URL']),
      maker_qid: qidOf(o['Artist Wikidata URL']),
      maker_ulan: (/(\d{6,})\s*$/.exec(first(o['Artist ULAN URL'])) || [])[1] || '',
    },
    score: (o['Is Highlight'] === 'True' ? 3 : 0) + (o['Is Timeline Work'] === 'True' ? 1 : 0) + (o['Gallery Number'] ? 1 : 0),
  };
}

/**
 * Why a work is shown without its image: its maker's death (the public domain comes 70 years after
 * it in most countries), else its date and the source's own marking.
 */
export function copyrightReason(maker, died, year, source) {
  const d = (/\b(1[89]\d\d|20\d\d)\b/.exec(String(died || '')) || [])[1];
  const now = (process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000) : new Date()).getUTCFullYear();
  if (maker && maker !== 'unknown' && d && Number(d) + 70 >= now) {
    return `${maker} died in ${d}: the work is in copyright in most countries until 1 January ${Number(d) + 71} (70 years after the maker's death); ${source} does not mark it public domain`;
  }
  if (maker && maker !== 'unknown' && d && Number(d) >= 1850) {
    return `${source} does not mark it public domain: its maker died in ${d}, but a work made or published after 1930 can stay in copyright in the United States for 95 years`;
  }
  return `made in ${year ?? 'the 20th century'}, it may still be in copyright; ${source} does not mark it public domain`;
}

/** Fetches the Met's candidate records: CSV rows that are public domain, by 1750, and photographed. */
export async function fetchMet(http, log) {
  const withImages = new Set();
  for (const [label, params] of RECIPES) {
    const ids = await searchIds(http, params);
    ids.forEach((id) => withImages.add(String(id)));
    log(`  met ${label}: ${ids.length} photographed objects`);
  }
  const csv = (await http.get(CSV, 'bin')).toString('utf8');
  const out = [];
  let rows = 0;
  parseCsv(csv, (row, header) => {
    rows++;
    const o = {};
    header.forEach((h, k) => (o[h] = row[k] ?? ''));
    if (o['Is Public Domain'] !== 'True' || !withImages.has(o['Object ID'])) return;
    const end = int(o['Object End Date']);
    if (end == null || end > 1750) return;
    out.push(toRecord(o));
  });
  log(`  met: ${rows} CSV rows, ${withImages.size} photographed IDs, ${out.length} candidates`);
  return out;
}

/**
 * The long set's candidates: CSV rows begun after 1750 that are public domain, photographed and
 * made by about 1925; and notable works begun in 1926 or later that the Met does not mark public
 * domain (a museum highlight, on the Met's timeline, or on view), as data-only records.
 */
export async function fetchMetLong(http, log) {
  const withImages = new Set();
  for (const [label, params] of RECIPES_LONG) {
    const ids = await searchIds(http, params, [1751, LONG_IMAGES_TO]);
    ids.forEach((id) => withImages.add(String(id)));
    log(`  met ${label}: ${ids.length} photographed objects`);
  }
  const csv = (await http.get(CSV, 'bin')).toString('utf8');
  const out = [];
  let rows = 0, pd = 0, data = 0;
  parseCsv(csv, (row, header) => {
    rows++;
    const o = {};
    header.forEach((h, k) => (o[h] = row[k] ?? ''));
    const begin = int(o['Object Begin Date']), end = int(o['Object End Date']);
    if (begin == null || end == null || begin < 1751) return;
    if (o['Is Public Domain'] === 'True') {
      if (end > LONG_IMAGES_TO || !withImages.has(o['Object ID'])) return;
      out.push(toRecord(o)), pd++;
    } else if (begin >= LONG_DATA_FROM && (o['Is Highlight'] === 'True' || o['Is Timeline Work'] === 'True' || o['Gallery Number'])) {
      out.push(toRecord(o, true)), data++;
    }
  });
  log(`  met: ${rows} CSV rows, ${withImages.size} photographed IDs, ${pd} public-domain and ${data} data-only candidates`);
  return out;
}

/** Looks up a selected work's image (one API request, cached). Returns the URL or null. */
export async function resolveImage(work, http) {
  const o = await http.get(`${API}/objects/${work.id.slice(4)}`);
  return o && o.isPublicDomain && o.primaryImageSmall ? o.primaryImageSmall : null;
}
