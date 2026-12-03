// The Rijksmuseum's keyless data services (CC0 metadata; public-domain images on their IIIF server).
// https://data.rijksmuseum.nl/ — the old key-based API is gone; its replacement is a search API
// (https://data.rijksmuseum.nl/search/collection, filters such as type, material, creationDate and
// imageAvailable, paged by token) that returns object URIs, and each URI resolves to a Linked Art
// JSON-LD record. We take a few hundred works through a handful of recipes aimed at what the
// Rijksmuseum is best at: Dutch and Flemish paintings and prints, Asian export porcelain, globes
// and instruments, shells and mounted naturalia. A record is kept only if it carries a
// public-domain mark and a IIIF image.
import { clean, hashOrder } from '../lib/util.mjs';
import { pool } from '../lib/http.mjs';

const SEARCH = 'https://data.rijksmuseum.nl/search/collection';

// [label, search parameters, how many objects to sample]
export const RECIPES = [
  ['paintings-15', { type: 'painting', creationDate: '15*' }, 60],
  ['paintings-16', { type: 'painting', creationDate: '16*' }, 160],
  ['paintings-17', { type: 'painting', creationDate: '17*' }, 40],
  ['still-lifes', { type: 'painting', title: 'still life' }, 70],
  ['prints-16', { type: 'print', creationDate: '16*' }, 50],
  ['drawings-16', { type: 'drawing', creationDate: '16*' }, 40],
  ['globes', { type: 'globe' }, 20],
  ['astrolabes', { type: 'astrolabe' }, 10],
  ['sundials', { type: 'sundial' }, 20],
  ['clocks', { type: 'clock' }, 20],
  ['nautilus', { title: 'nautilus' }, 20],
  ['shells', { material: 'shell' }, 60],
  ['coconut', { title: 'coconut' }, 15],
  ['porcelain', { material: 'porcelain', creationDate: '17*' }, 50],
  ['porcelain-16', { material: 'porcelain', creationDate: '16*' }, 50],
  ['japan', { description: 'Japan', creationDate: '17*' }, 30],
  ['silver', { material: 'silver', creationDate: '16*' }, 40],
  ['sculpture', { type: 'sculpture', creationDate: '15*' }, 40],
  ['coins', { type: 'coin', creationDate: '16*' }, 30],
  ['medals', { type: 'medal', creationDate: '16*' }, 30],
];

// The long set: works begun after 1750 that the Rijksmuseum marks public domain and has a picture of:
// its great nineteenth-century photographs, Japanese prints, Dutch painting and design, and the
// objects it holds from the former Dutch colonies (whose provenance it publishes).
export const RECIPES_LONG = [
  ['paintings-18', { type: 'painting', creationDate: '18*' }, 80],
  ['paintings-17', { type: 'painting', creationDate: '17*' }, 30],
  ['photos-18', { type: 'photograph', creationDate: '18*' }, 120],
  ['photos-19', { type: 'photograph', creationDate: '19*' }, 30],
  ['prints-18', { type: 'print', creationDate: '18*' }, 40],
  ['posters', { type: 'poster', creationDate: '19*' }, 30],
  ['japan', { description: 'Japan', creationDate: '18*' }, 40],
  ['hiroshige', { creator: 'Utagawa Hiroshige' }, 15],
  ['hokusai', { creator: 'Katsushika Hokusai' }, 15],
  ['indonesia', { description: 'Indonesia', creationDate: '18*' }, 60],
  ['lombok', { description: 'Lombok' }, 30],
  ['java', { description: 'Java', creationDate: '18*' }, 30],
  ['suriname', { description: 'Suriname', creationDate: '18*' }, 20],
  ['kandy', { description: 'Kandy' }, 10],
  ['furniture', { type: 'chair', creationDate: '19*' }, 20],
  ['silver', { material: 'silver', creationDate: '18*' }, 30],
  ['porcelain', { material: 'porcelain', creationDate: '18*' }, 30],
  ['globes', { type: 'globe', creationDate: '18*' }, 10],
  ['clocks', { type: 'clock', creationDate: '18*' }, 10],
  ['models', { type: 'ship model' }, 15],
];

const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const AAT = (n) => `http://vocab.getty.edu/aat/${n}`;
const ENGLISH = AAT(300388277);
const asList = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const isA = (node, n) => asList(node?.classified_as).some((c) => c.id === AAT(n) || c.id === `https://vocab.getty.edu/aat/${n}`);
const english = (node) => asList(node?.language).some((l) => l.id === ENGLISH);
const enNotation = (node) => asList(node?.notation).find((n) => n['@language'] === 'en')?.['@value'] || '';

/** Every node under x with the given key, depth first. */
function collect(x, key, out = []) {
  if (Array.isArray(x)) x.forEach((y) => collect(y, key, out));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      if (k === key) out.push(...asList(v));
      collect(v, key, out);
    }
  }
  return out;
}

/** Up to `limit` object URIs from a search, following the page tokens. */
async function searchUris(http, params, limit) {
  const uris = [];
  let url = `${SEARCH}?${qs({ ...params, imageAvailable: 'true' })}`;
  while (url && uris.length < limit) {
    const r = await http.get(url, 'json', { headers: { Accept: 'application/ld+json' } });
    uris.push(...(r?.orderedItems || []).map((x) => x.id));
    url = r?.next?.id || null;
  }
  return uris;
}

const year = (iso) => {
  const m = /^(-?\d+)-/.exec(iso || '');
  return m ? Number(m[1]) : null;
};

/** Turns a Linked Art record into the builder's common record (or null if unusable). */
export function toRecord(o) {
  if (!o) return null;
  const ids = asList(o.identified_by);
  const number = ids.find((i) => i.type === 'Identifier' && isA(i, 300312355))?.content;
  const names = ids.filter((i) => i.type === 'Name');
  const title = (names.find(english) || names[0])?.content;
  // Image: a IIIF access point under subject_of with a public-domain mark.
  let image = null, pd = false;
  for (const s of asList(o.subject_of)) {
    for (const d of asList(s.digitally_carried_by)) {
      const ap = asList(d.access_point).map((a) => a.id).find((u) => /iiif/.test(u));
      if (ap) {
        image = ap;
        pd = asList(d.referred_to_by).some((r) => /publicdomain\/(mark|zero)/.test(r.content || ''));
      }
    }
  }
  if (!number || !title || !image || !pd) return null;
  const prod = o.produced_by || {};
  const ts = prod.timespan || asList(prod.part).map((p) => p.timespan).find(Boolean) || {};
  const dateName = asList(ts.identified_by).find(english)?.content || asList(ts.identified_by)[0]?.content;
  const texts = asList(o.referred_to_by);
  const enText = (n) => texts.find((t) => isA(t, n) && english(t))?.content || '';
  const makerTexts = collect(prod, 'referred_to_by').filter((t) => english(t) && isA(t, 300435416)).map((t) => t.content);
  let maker = (makerTexts[0] || '').replace(/^[^:]*:\s*/, '').replace(/\s*\(.*\)\s*$/, '').trim();
  if (/^(anonymous|anoniem|unknown)$/i.test(maker)) maker = '';
  const places = collect(prod, 'took_place_at').map(enNotation).filter(Boolean);
  const kinds = asList(o.classified_as).map(enNotation).filter(Boolean);
  const materials = asList(o.made_of).map(enNotation).filter(Boolean);
  const description = texts.filter((t) => english(t) && isA(t, 300435452)).map((t) => t.content).join(' ');
  // The first maker's links to Wikidata, ULAN and VIAF, as the record gives them.
  const maker1 = [...collect(prod, 'carried_out_by')].find((p) => p?.type === 'Person');
  const eq = asList(maker1?.equivalent).map((e) => e.id);
  const pick = (re) => (eq.map((u) => re.exec(u)).find(Boolean) || [])[1] || '';
  // The provenance statement (AAT 300444174), in English when there is one.
  const prov = texts.filter((t) => isA(t, 300444174));
  const provenance = (prov.find(english) || prov[0])?.content || '';
  const page = collect(o.subject_of, 'access_point').map((a) => a.id).find((u) => /rijksmuseum\.nl\/.*collectie|collection/.test(u));
  return {
    id: `rijks-${number}`,
    source: 'rijksmuseum',
    title: clean(title, 200),
    maker: clean(maker, 120) || 'unknown',
    date: clean(dateName, 80),
    year_start: year(ts.begin_of_the_begin),
    year_end: year(ts.end_of_the_end),
    medium: clean(enText(300435429), 120) || clean(materials.join(', '), 120),
    museum: 'Rijksmuseum',
    credit: clean(enText(300026687), 200),
    source_url: page || `https://www.rijksmuseum.nl/en/collection/${number}`,
    image_url: image.replace(/\/full\/[^/]+\/0\/default\.jpg$/, '/full/400,/0/default.jpg'),
    image_licence: 'Public Domain Mark',
    image_credit: 'Rijksmuseum, Amsterdam (public domain)',
    rights: 'public domain',
    rights_reason: '',
    provenance_text: clean(provenance, 4000),
    image_page: page || `https://www.rijksmuseum.nl/en/collection/${number}`,
    hints: {
      kind: kinds,
      dept: '',
      culture: [],
      artistBio: '',
      place: places,
      subject: [description.slice(0, 400)].filter(Boolean),
      material: materials,
      makers: [...new Set([...collect(prod, 'carried_out_by'), ...collect(prod, 'assigned')].filter((a) => a?.type === 'Person').map((a) => a.id))],
    },
    refs: {
      uri: o.id,
      accession: number,
      maker_qid: pick(/wikidata\.org\/entity\/(Q\d+)/),
      maker_ulan: pick(/ulan\/(\d+)/),
      maker_viaf: pick(/viaf\.org\/viaf\/(\d+)/),
    },
    score: 0,
  };
}

/** Fetches the Rijksmuseum's candidate records (cached): the classic recipes, or the long set's. */
export async function fetchRijks(http, log, recipes = RECIPES) {
  const chosen = new Set();
  for (const [label, params, take] of recipes) {
    const uris = await searchUris(http, params, Math.max(300, take * 3));
    let added = 0;
    for (const u of hashOrder(uris)) {
      if (added >= take) break;
      if (!chosen.has(u)) chosen.add(u), added++;
    }
    log(`  rijksmuseum ${label}: ${uris.length} found, +${added}`);
  }
  const list = [...chosen].sort();
  const recs = await pool(list, 2, (u) =>
    http.get(u, 'json', { headers: { Accept: 'application/ld+json' } }).then(toRecord, (e) => (log(`  rijksmuseum ${u}: ${e.message}`), null)),
  );
  // Works without a place of making: ask the maker's record for a nationality (two small,
  // cached hops: the person, then the nationality term), which then stands for the culture.
  const term = async (id) => {
    const t = await http.get(id, 'json', { headers: { Accept: 'application/ld+json' } }).catch(() => null);
    const names = asList(t?.identified_by).filter((n) => n.type === 'Name');
    return (names.find(english) || names[0])?.content || '';
  };
  for (const r of recs) {
    if (!r || r.hints.place.length || !r.hints.makers.length) continue;
    const person = await http.get(r.hints.makers[0], 'json', { headers: { Accept: 'application/ld+json' } }).catch(() => null);
    for (const c of asList(person?.classified_as)) {
      if (asList(c.classified_as).some((x) => /300379842$/.test(x.id))) r.hints.culture.push(await term(c.id));
    }
  }
  return recs.filter(Boolean);
}

export const fetchRijksLong = (http, log) => fetchRijks(http, log, RECIPES_LONG);
