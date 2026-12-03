// The Art Institute of Chicago API (CC0 metadata; public-domain images through their IIIF server).
// https://api.artic.edu/docs/ — the search endpoint takes an Elasticsearch query, so one filtered
// query (public domain, has an image, ends by 1750) per department, paged 100 at a time, gives
// every candidate with all the fields we need: no per-object requests. The API asks clients to
// identify themselves with an AIC-User-Agent header; the IIIF image server needs it too.
import { clean } from '../lib/util.mjs';
import { USER_AGENT } from '../lib/http.mjs';
import { copyrightReason } from './met.mjs';

const SEARCH = 'https://api.artic.edu/api/v1/artworks/search';
export const AIC_HEADERS = { 'AIC-User-Agent': USER_AGENT, 'Content-Type': 'application/json' };

const FIELDS = [
  'id', 'title', 'artist_display', 'artist_title', 'date_display', 'date_start', 'date_end',
  'place_of_origin', 'medium_display', 'classification_title', 'classification_titles',
  'artwork_type_title', 'department_title', 'credit_line', 'image_id', 'style_title', 'style_titles',
  'subject_titles', 'material_titles', 'technique_titles', 'theme_titles', 'is_boosted',
  'is_public_domain', 'thumbnail', 'provenance_text', 'is_on_view',
].join(',');

const DEPARTMENTS = [
  'Prints and Drawings', 'Arts of Asia', 'Textiles', 'Arts of Greece, Rome, and Byzantium',
  'Applied Arts of Europe', 'Arts of the Americas', 'Arts of Africa', 'Painting and Sculpture of Europe',
];

function query(dept, afterId) {
  return {
    bool: {
      filter: [
        { range: { id: { gt: afterId } } },
        { term: { is_public_domain: true } },
        { range: { date_end: { lte: 1750 } } },
        { exists: { field: 'image_id' } },
        { term: { 'department_title.keyword': dept } },
      ],
    },
  };
}

/** Turns an AIC artwork into the builder's common record (or null if unusable). With `dataOnly`,
 *  a work the AIC does not mark public domain: its record, with no image. */
export function toRecord(a, dataOnly = false) {
  if (!a) return null;
  if (!dataOnly && (!a.is_public_domain || !a.image_id)) return null;
  if (dataOnly && a.is_public_domain) return null;
  const lines = String(a.artist_display || '').split('\n').map((s) => s.trim()).filter(Boolean);
  const tw = a.thumbnail?.width || 0, th = a.thumbnail?.height || 0;
  return {
    id: `aic-${a.id}`,
    source: 'aic',
    title: clean(a.title, 200),
    // artist_title is sometimes a culture ("Edo", "Moche", "English"); a person's second line has dates.
    maker: (a.artist_title && lines.slice(1).some((l) => /\d{3}|active|born|died/i.test(l)) && clean(a.artist_title, 120)) || 'unknown',
    date: clean(a.date_display, 80),
    year_start: Number.isFinite(a.date_start) ? a.date_start : null,
    year_end: Number.isFinite(a.date_end) ? a.date_end : null,
    medium: clean(a.medium_display, 120),
    museum: 'Art Institute of Chicago',
    credit: clean(a.credit_line, 200),
    source_url: `https://www.artic.edu/artworks/${a.id}`,
    // 400 px wide, or the full width of narrower images (the IIIF server refuses to upscale).
    image_url: dataOnly ? null : `https://www.artic.edu/iiif/2/${a.image_id}/full/${Math.min(400, tw || 400)},/0/default.jpg`,
    image_licence: dataOnly ? '' : 'CC0',
    image_credit: dataOnly ? '' : 'Art Institute of Chicago, Open Access (CC0)',
    image_page: dataOnly ? '' : `https://www.artic.edu/artworks/${a.id}`,
    rights: dataOnly ? 'in copyright' : 'public domain',
    // The maker's year of death from "Nationality, 1881–1973" (a living maker, "born 1950": 9999).
    maker_died: a.artist_title ? Number((/[–-]\s*(\d{4})\s*$/.exec(lines[1] || '') || [])[1]) || (/\bborn\b/i.test(lines[1] || '') ? 9999 : null) : null,
    rights_reason: dataOnly ? copyrightReason(clean(a.artist_title, 120), (/[–-]\s*(\d{4})\s*$/.exec(lines[1] || '') || [])[1], a.date_start, 'the Art Institute of Chicago') : '',
    provenance_text: clean(a.provenance_text, 4000),
    hints: {
      kind: [a.artwork_type_title, a.classification_title, ...(a.classification_titles || [])].filter(Boolean),
      dept: a.department_title || '',
      // artist_display is "Name\nNationality, dates" for known makers, and "Culture\nPlace" for
      // anonymous works; both halves are useful culture evidence.
      // (Style titles such as "Arts of Africa" or "african Art" name a department, not a culture.)
      culture: [a.style_title, ...(a.style_titles || []), ...(a.artist_title ? lines.slice(1) : lines)]
        .filter((t) => t && !/^arts? of |\bart$|^ancient$|^pre-columbian$/i.test(t)),
      artistBio: lines.slice(1).join(' '),
      place: [a.place_of_origin, ...(a.artist_title ? [] : lines)].filter(Boolean),
      subject: [...(a.subject_titles || []), ...(a.theme_titles || [])],
      material: a.material_titles || [],
    },
    score: (a.is_boosted ? 3 : 0) + ((a.theme_titles || []).includes('Essentials') ? 1 : 0),
    imageSize: Math.max(tw, th),
  };
}

// The long set: public-domain works with an image begun after 1750 and ended by about 1925, per
// department; and notable works begun in 1926 or later (boosted, or on view) that the AIC does
// not mark public domain, as data-only records.
const DEPARTMENTS_LONG = [
  'Prints and Drawings', 'Arts of Asia', 'Photography and Media', 'Textiles', 'Applied Arts of Europe',
  'Arts of the Americas', 'Painting and Sculpture of Europe', 'Architecture and Design', 'Arts of Africa', 'Modern Art',
];

function queryLong(dept, afterId, dataOnly, extra) {
  const filter = [{ range: { id: { gt: afterId } } }];
  if (dataOnly) filter.push({ term: { is_public_domain: false } }, { range: { date_start: { gte: 1926 } } }, extra);
  else {
    filter.push({ term: { is_public_domain: true } }, { range: { date_start: { gte: 1751 } } }, { range: { date_end: { lte: 1930 } } },
      { exists: { field: 'image_id' } }, { term: { 'department_title.keyword': dept } });
  }
  return { bool: { filter } };
}

async function pages(http, query, dataOnly, max = Infinity) {
  const out = [];
  let after = 0;
  while (out.length < max) {
    const body = JSON.stringify({ query: query(after), fields: FIELDS, limit: 100, page: 1, sort: [{ id: 'asc' }] });
    const r = await http.get(SEARCH, 'json', { method: 'POST', body, headers: AIC_HEADERS });
    const data = r?.data || [];
    for (const a of data) {
      const rec = toRecord(a, dataOnly);
      if (rec) out.push(rec);
    }
    if (data.length < 100) break;
    after = data[data.length - 1].id;
  }
  return out;
}

export async function fetchAicLong(http, log) {
  const out = [];
  for (const dept of DEPARTMENTS_LONG) {
    const recs = await pages(http, (after) => queryLong(dept, after, false), false);
    out.push(...recs);
    log(`  aic ${dept}: ${recs.length}`);
  }
  const seen = new Set(out.map((r) => r.id));
  for (const [label, extra] of [['boosted', { term: { is_boosted: true } }], ['on view', { term: { is_on_view: true } }]]) {
    const recs = (await pages(http, (after) => queryLong(null, after, true, extra), true, 3000)).filter((r) => !seen.has(r.id));
    recs.forEach((r) => seen.add(r.id));
    out.push(...recs);
    log(`  aic data-only (${label}): ${recs.length}`);
  }
  return out;
}

/** Fetches the AIC's candidate records (cached). */
export async function fetchAic(http, log) {
  const out = [];
  for (const dept of DEPARTMENTS) {
    // The API serves at most 1,000 results per query, so page by key instead: always page 1,
    // sorted by id, of the works whose id is above the last one seen.
    let n = 0, after = 0;
    for (;;) {
      const body = JSON.stringify({ query: query(dept, after), fields: FIELDS, limit: 100, page: 1, sort: [{ id: 'asc' }] });
      const r = await http.get(SEARCH, 'json', { method: 'POST', body, headers: AIC_HEADERS });
      const data = r?.data || [];
      for (const a of data) {
        const rec = toRecord(a);
        if (rec) out.push(rec), n++;
      }
      if (data.length < 100) break;
      after = data[data.length - 1].id;
    }
    log(`  aic ${dept}: ${n}`);
  }
  return out;
}
