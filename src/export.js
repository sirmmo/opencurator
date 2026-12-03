// Exporting a collection: the works a museum holds, each with its open-data record (the same
// fields as the dataset builder's published export, tools/dataset/write.mjs), where it hangs, and
// the museum's name, seed, score and date; as CSV (RFC 4180, UTF-8 with a byte-order mark, so a
// spreadsheet reads it right), as JSON, and as an IIIF Presentation 3 Collection of the works'
// manifests. Everything here is plain data in and text out: a game draws its own look (a printed
// catalogue, a picture) and downloads the files.
//
//   const rows = collectionRows({ works, sources, cabinet });   // works: [{ work, room, place, status }]
//   toCsv(rows)  ·  collectionJson({ works, sources, cabinet })  ·  iiifCollection({ works, sources, cabinet, base })

/** The fields of a work's record, in the published export's order (tags become tag_type, tag_culture...). */
export const RECORD_FIELDS = ['id', 'title', 'maker', 'date', 'year', 'year_start', 'year_end', 'tags', 'medium', 'museum',
  'museum_url', 'accession', 'credit', 'source', 'source_url', 'qid', 'maker_qid', 'maker_ulan', 'maker_viaf', 'image',
  'image_url', 'image_page', 'image_licence', 'image_credit', 'source_place', 'source_culture', 'source_medium', 'source_type',
  'set', 'rights', 'rights_reason', 'provenance'];

/** The columns about the museum and the place, before each work's record. */
export const CONTEXT_COLUMNS = ['cabinet', 'cabinet_city', 'seed', 'score', 'date_exported', 'number', 'status', 'room', 'place'];

/** The source's name, from the works file's `sources`, or its key. */
const sourceName = (sources, key) => (sources && sources[key] && sources[key].name) || key || 'unknown';

/** The dataset's citation line for a work (as the published export's `citation` column). */
export const citation = (w, sources) =>
  `${w.title}, ${w.maker}, ${w.date}. ${w.museum}${w.accession ? `, ${w.accession}` : ''}. Data: ${sourceName(sources, w.source)} (CC0), via the Wunderkammer/OpenCurator dataset, ${w.source_url}`;

/**
 * A work's flat record, as the published export has it: every field, tags as tag_<facet> (`tags`:
 * the facets to give, in order; the game's own facets, not those derived from them), the citation.
 */
export function recordRow(w, sources, tags = Object.keys(w.tags || {})) {
  const row = {};
  for (const f of RECORD_FIELDS) {
    if (f === 'tags') for (const k of tags) row[`tag_${k}`] = w.tags?.[k] ?? '';
    else if (f === 'provenance') {
      // As the published export: provenance_text, _from, _flags ("; "), _claim and _claim_url.
      const p = w.provenance || {};
      row.provenance_text = p.text || '';
      row.provenance_from = p.from || '';
      row.provenance_flags = (p.flags || []).join('; ');
      row.provenance_claim = p.claim ? `${p.claim.status}: ${p.claim.text}` : '';
      row.provenance_claim_url = p.claim?.url || '';
    } else row[f] = w[f] ?? '';
  }
  row.citation = citation(w, sources);
  return row;
}

/** The game's own facets (not those derived from another), the tags an export gives. */
export const ownFacets = (world) => world.facets.filter((f) => !f.from).map((f) => f.id);

/**
 * The rows of a museum's export, one per work: the museum (`cabinet`: { name, city, seed, score,
 * date }), the work's number, its status (hung, stored, lent...), its room and place, then its record.
 * `works`: [{ work (the work, with its fields), room, place, status }].
 */
export function collectionRows({ works, sources = {}, cabinet, tags }) {
  return works.map((x, i) => ({
    cabinet: cabinet.name, cabinet_city: cabinet.city || '', seed: cabinet.seed ?? '', score: cabinet.score ?? '', date_exported: cabinet.date || '',
    number: i + 1, status: x.status || 'hung', room: x.room ?? '', place: x.place ?? '',
    ...recordRow(x.work, sources, tags),
  }));
}

/** RFC 4180: a field with a comma, quote or line break is quoted, quotes doubled. */
export const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Rows as CSV: a header, CRLF line ends, and (by default) a UTF-8 byte-order mark for spreadsheets. */
export function toCsv(rows, { columns = null, bom = true } = {}) {
  const cols = columns || [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const text = [cols.map(csvCell).join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n';
  return bom ? `﻿${text}` : text;
}

/** The export as JSON: the museum, then its works, each with where it hangs and its full record. */
export function collectionJson({ works, sources = {}, cabinet, tags, generator = 'OpenCurator' }) {
  return {
    cabinet: { ...cabinet },
    generator,
    licence: 'The works\' data: CC0 1.0, from their sources (see each record\'s source and image_licence).',
    citation: `${cabinet.name}${cabinet.city ? `, ${cabinet.city}` : ''}: ${works.length} works${cabinet.score !== undefined && cabinet.score !== null ? `, ${cabinet.score} points` : ''}${cabinet.seed ? `, seed ${cabinet.seed}` : ''}${cabinet.date ? `, ${cabinet.date}` : ''}. Data via the Wunderkammer/OpenCurator dataset (CC0).`,
    works: works.map((x, i) => ({ number: i + 1, status: x.status || 'hung', room: x.room ?? null, place: x.place ?? null, ...recordRow(x.work, sources, tags) })),
  };
}

// ------------------------------------------------------------------------------------- IIIF

/** Where a work's image comes from, for IIIF: an image service (AIC, the Rijksmuseum's Micrio), Commons' full file, or none. */
export function imageSource(w) {
  const u = String(w.image_url || '');
  let m = /^(https:\/\/www\.artic\.edu\/iiif\/2\/[^/]+)\//.exec(u);
  if (m) return { kind: 'service', service: m[1], version: 2, full: `${m[1]}/full/843,/0/default.jpg`, format: 'image/jpeg' };
  m = /^(https:\/\/iiif\.micr\.io\/[^/]+)\//.exec(u);
  if (m) return { kind: 'service', service: m[1], version: 3, full: `${m[1]}/full/max/0/default.jpg`, format: 'image/jpeg' };
  m = /^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\/thumb\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)\//.exec(u);
  if (m) return { kind: 'image', full: `https://upload.wikimedia.org/wikipedia/commons/${m[1]}/${m[2]}/${m[3]}`, format: formatOf(m[3]) };
  m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)$/.exec(u);
  if (m) return { kind: 'image', full: u, format: formatOf(m[3]) };
  return { kind: 'none' };
}
const formatOf = (name) => {
  const e = (/\.(\w+)$/.exec(name) || [])[1]?.toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', tif: 'image/tiff', tiff: 'image/tiff', gif: 'image/gif', webp: 'image/webp' }[e] || 'image/jpeg';
};

/** The rights URI IIIF wants (Creative Commons): CC0, or the Public Domain Mark. */
export const rightsOf = (w) => (/cc0/i.test(w.image_licence || '') ? 'http://creativecommons.org/publicdomain/zero/1.0/' : 'http://creativecommons.org/publicdomain/mark/1.0/');

const lang = (s) => ({ en: [String(s)] });
const meta = (k, v) => ({ label: lang(k), value: lang(v) });
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const a = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;
export const slug = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'collection';

/** The page where the work is shown at its museum (its museum's own page, or its source's; not a Wikidata item). */
export const objectPage = (w) => w.museum_url || (w.source !== 'wikidata' ? w.source_url : '') || '';

/**
 * A work's IIIF Presentation 3 manifest: one canvas painted with its image (with the image service,
 * where the source has one), its label, its links back and its rights; or null if its image has
 * no IIIF service and no full file to point at. `size`: { width, height } of the canvas (the image's
 * shape; 1000 × 1000 if unknown).
 */
export function workManifest(w, { id, sources = {}, size = null, place = null } = {}) {
  const src = imageSource(w);
  if (src.kind === 'none') return null;
  const width = Math.max(1, Math.round(size?.width || 1000));
  const height = Math.max(1, Math.round(size?.height || 1000));
  const canvas = `${id}/canvas/1`;
  const body = { id: src.full, type: 'Image', format: src.format };
  if (src.kind === 'service') {
    body.service = [src.version === 2
      ? { '@id': src.service, '@type': 'ImageService2', profile: 'http://iiif.io/api/image/2/level2.json' }
      : { id: src.service, type: 'ImageService3', profile: 'level2' }];
  }
  const metadata = [
    meta('Maker', w.maker === 'unknown' ? 'Maker unknown' : w.maker),
    meta('Date', w.date),
    w.medium && meta('Medium', w.medium),
    meta('Museum', w.museum),
    w.accession && meta('Accession', w.accession),
    w.credit && meta('Credit', w.credit),
    place && meta('In the cabinet', place),
    w.qid && { label: lang('Wikidata'), value: lang(a(`https://www.wikidata.org/wiki/${w.qid}`, w.qid)) },
    meta('Image', `${w.image_credit} (${w.image_licence})`),
    meta('Citation', citation(w, sources)),
  ].filter(Boolean);
  const m = {
    id, type: 'Manifest', label: lang(w.title), metadata,
    summary: lang(`${w.maker === 'unknown' ? 'Maker unknown' : w.maker}, ${w.date}. ${w.museum}${w.accession ? `, ${w.accession}` : ''}.`),
    requiredStatement: { label: lang('Attribution'), value: lang(w.image_credit || sourceName(sources, w.source)) },
    rights: rightsOf(w),
    thumbnail: [{ id: w.image_url, type: 'Image', format: formatOf(w.image_url) }],
    items: [{
      id: canvas, type: 'Canvas', label: lang(w.title), width, height,
      items: [{ id: `${canvas}/page`, type: 'AnnotationPage', items: [{ id: `${canvas}/page/image`, type: 'Annotation', motivation: 'painting', body, target: canvas }] }],
    }],
  };
  const page = objectPage(w);
  if (page) m.homepage = [{ id: page, type: 'Text', label: lang(`See it at ${w.museum && w.museum !== 'unknown' ? w.museum : 'the museum'}`), format: 'text/html' }];
  if (w.qid) m.seeAlso = [{ id: `https://www.wikidata.org/wiki/Special:EntityData/${w.qid}.json`, type: 'Dataset', label: lang(`Wikidata ${w.qid}`), format: 'application/json' }];
  return m;
}

/**
 * The museum as an IIIF Presentation 3 Collection named after it: a manifest for each work whose
 * source has IIIF (or a full image to point at), embedded so that the one file holds them all; the
 * works without, listed in the collection's metadata with links to their pages. `base`: the URI the
 * ids are made under (they identify; they are not published there unless the file is). `sizes`:
 * work id -> { width, height }, the images' shapes.
 */
export function iiifCollection({ works, sources = {}, cabinet, base = 'https://example.org/iiif/', sizes = {} }) {
  const root = `${base.replace(/\/?$/, '/')}${slug(cabinet.name)}${cabinet.seed ? `-${slug(cabinet.seed)}` : ''}`;
  const items = [];
  const without = [];
  for (const [i, x] of works.entries()) {
    const w = x.work;
    const where = [x.room, x.place !== undefined && x.place !== null && x.place !== '' ? `place ${x.place}` : null, x.status && x.status !== 'hung' ? x.status : null].filter(Boolean).join(', ');
    const m = workManifest(w, { id: `${root}/${encodeURIComponent(w.id)}/manifest`, sources, size: sizes[w.id], place: `No. ${i + 1}${where ? `: ${where}` : ''}` });
    if (m) items.push(m);
    else without.push({ label: lang(`No. ${i + 1}: ${w.title}`), value: lang([objectPage(w) && a(objectPage(w), `See it at ${w.museum}`), w.qid && a(`https://www.wikidata.org/wiki/${w.qid}`, `Wikidata ${w.qid}`), w.image_page && a(w.image_page, 'The image')].filter(Boolean).join(' · ') || w.museum) });
  }
  const metadata = [
    cabinet.city && meta('City', cabinet.city),
    cabinet.score !== undefined && cabinet.score !== null && meta('Score', `${cabinet.score} points`),
    cabinet.seed && meta('Seed', cabinet.seed),
    cabinet.date && meta('Date', cabinet.date),
    meta('Works', `${works.length}: ${items.length} with IIIF manifests${without.length ? `, ${without.length} without an IIIF image (listed below)` : ''}`),
    ...without,
  ].filter(Boolean);
  return {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: `${root}/collection`, type: 'Collection', label: lang(cabinet.name),
    summary: lang(`${cabinet.name}${cabinet.city ? `, ${cabinet.city}` : ''}: ${works.length} works${cabinet.date ? `, ${cabinet.date}` : ''}.`),
    metadata,
    requiredStatement: { label: lang('Attribution'), value: lang('Data CC0 from the works\' sources, via the Wunderkammer/OpenCurator dataset; each image\'s credit is in its manifest.') },
    items,
  };
}

/**
 * What is wrong with a IIIF Presentation 3 Collection or Manifest, by the specification's MUSTs
 * for the parts used here (ids, types, labels as language maps, canvases with sizes, painting
 * annotations targeting their canvas, rights from Creative Commons or RightsStatements). [] if nothing.
 */
export function iiifProblems(doc) {
  const out = [];
  const uri = (x) => typeof x === 'string' && /^https?:\/\/\S+$/.test(x);
  const langMap = (x, path) => {
    if (!x || typeof x !== 'object' || Array.isArray(x) || !Object.keys(x).length) { out.push(`${path}: not a language map`); return; }
    for (const [k, v] of Object.entries(x)) if (!Array.isArray(v) || !v.every((s) => typeof s === 'string')) out.push(`${path}.${k}: not a list of strings`);
  };
  const metaOk = (ms, path) => {
    if (ms === undefined) return;
    if (!Array.isArray(ms)) { out.push(`${path}: not a list`); return; }
    ms.forEach((m, i) => { langMap(m.label, `${path}[${i}].label`); langMap(m.value, `${path}[${i}].value`); });
  };
  const resource = (r, path, type) => {
    if (!r || typeof r !== 'object') { out.push(`${path}: missing`); return false; }
    if (!uri(r.id)) out.push(`${path}.id: not an HTTP(S) URI`);
    if (type && r.type !== type) out.push(`${path}.type: ${JSON.stringify(r.type)}, not ${type}`);
    return true;
  };
  const manifest = (m, path) => {
    if (!resource(m, path, 'Manifest')) return;
    langMap(m.label, `${path}.label`);
    metaOk(m.metadata, `${path}.metadata`);
    if (m.summary) langMap(m.summary, `${path}.summary`);
    if (m.requiredStatement) { langMap(m.requiredStatement.label, `${path}.requiredStatement.label`); langMap(m.requiredStatement.value, `${path}.requiredStatement.value`); }
    if (m.rights && !/^https?:\/\/(creativecommons\.org|rightsstatements\.org)\//.test(m.rights)) out.push(`${path}.rights: not a Creative Commons or RightsStatements URI`);
    if (!Array.isArray(m.items) || !m.items.length) { out.push(`${path}.items: a manifest needs a canvas`); return; }
    m.items.forEach((c, i) => {
      const cp = `${path}.items[${i}]`;
      if (!resource(c, cp, 'Canvas')) return;
      if (!(Number.isInteger(c.width) && c.width > 0 && Number.isInteger(c.height) && c.height > 0)) out.push(`${cp}: a canvas needs a width and a height`);
      for (const [j, pg] of (c.items || []).entries()) {
        if (!resource(pg, `${cp}.items[${j}]`, 'AnnotationPage')) continue;
        for (const [k, an] of (pg.items || []).entries()) {
          const ap = `${cp}.items[${j}].items[${k}]`;
          if (!resource(an, ap, 'Annotation')) continue;
          if (an.motivation !== 'painting') out.push(`${ap}.motivation: not painting`);
          if (an.target !== c.id) out.push(`${ap}.target: not its canvas`);
          if (resource(an.body, `${ap}.body`, 'Image') && !/^image\//.test(an.body.format || '')) out.push(`${ap}.body.format: not an image type`);
          for (const s of an.body?.service || []) if (!(uri(s.id) && s.type === 'ImageService3') && !(uri(s['@id']) && s['@type'] === 'ImageService2')) out.push(`${ap}.body.service: neither ImageService3 nor ImageService2`);
        }
      }
    });
    for (const k of ['homepage', 'seeAlso', 'thumbnail']) for (const [i, r] of (m[k] || []).entries()) if (!uri(r.id) || typeof r.type !== 'string') out.push(`${path}.${k}[${i}]: needs an id and a type`);
  };
  if (doc['@context'] !== 'http://iiif.io/api/presentation/3/context.json' && !(Array.isArray(doc['@context']) && doc['@context'].at(-1) === 'http://iiif.io/api/presentation/3/context.json')) out.push('@context: not Presentation 3');
  if (doc.type === 'Collection') {
    resource(doc, 'collection', 'Collection');
    langMap(doc.label, 'collection.label');
    metaOk(doc.metadata, 'collection.metadata');
    if (!Array.isArray(doc.items)) out.push('collection.items: missing');
    else doc.items.forEach((m, i) => manifest(m, `items[${i}]`));
    const ids = [doc.id, ...(doc.items || []).flatMap((m) => [m.id, ...(m.items || []).map((c) => c.id)])];
    if (new Set(ids).size !== ids.length) out.push('ids: not unique');
  } else manifest(doc, 'manifest');
  return out;
}

/** A file name for an export: the museum's name and the date, as a slug. */
export const exportName = (cabinet, ext) => `${slug(cabinet.name)}${cabinet.date ? `-${slug(cabinet.date)}` : ''}.${ext}`;
