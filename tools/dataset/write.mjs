// The outputs: artworks.json (the classic set, works made by 1750: what the quick game deals, one
// work per line), artworks-long.json (both sets, the classic and the modern, with the long
// vocabulary: for a long campaign to the present), raw/<id>.json (each work's source
// record), export/wunderkammer-artworks.csv and .json (the open-data export), CREDITS.md (who made
// and who holds every work, and under which licence its image is used), stats.json (counts, sizes), the
// plain-text summary docs/data/dataset.txt, and the counts tables inside docs/pages/data.md
// (between the <!-- counts:start --> and <!-- counts:end --> markers). Image files of works that are
// no longer selected are removed. Nothing here depends on the clock except the "built" date, which
// is today's date unless --built (or SOURCE_DATE_EPOCH) fixes it.
import { readdir, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { facetCounts } from './select.mjs';
import { FLAGS } from './provenance.mjs';

export const SOURCES = {
  met: {
    name: 'The Metropolitan Museum of Art',
    url: 'https://www.metmuseum.org/about-the-met/policies-and-documents/open-access',
    licence: 'Open Access: data and images of public-domain works released under CC0 1.0',
  },
  aic: {
    name: 'Art Institute of Chicago',
    url: 'https://www.artic.edu/open-access/open-access-images',
    licence: 'API data CC0 1.0; images of public-domain works released under CC0 1.0',
  },
  wikidata: {
    name: 'Wikidata and Wikimedia Commons',
    url: 'https://www.wikidata.org/',
    licence: 'Wikidata data CC0 1.0; images only from Commons files marked public domain or CC0',
  },
  rijksmuseum: {
    name: 'Rijksmuseum',
    url: 'https://data.rijksmuseum.nl/',
    licence: 'Data CC0 1.0; images of public-domain works carry the Public Domain Mark 1.0',
  },
};

export const FIELDS = ['id', 'title', 'maker', 'date', 'year', 'year_start', 'year_end', 'tags', 'medium', 'museum',
  'museum_url', 'accession', 'credit', 'source', 'source_url', 'qid', 'maker_qid', 'maker_ulan', 'maker_viaf', 'image',
  'image_url', 'image_page', 'image_licence', 'image_credit', 'source_place', 'source_culture', 'source_medium', 'source_type',
  'set', 'rights', 'rights_reason', 'provenance'];

/** The sets: classic (made by 1750, artworks.json) and modern (begun after 1750, artworks-long.json only). */
export const SETS = ['classic', 'modern'];

/** The suggested citation line for a work. */
export const citation = (w) =>
  `${w.title}, ${w.maker}, ${w.date}. ${w.museum}${w.accession ? `, ${w.accession}` : ''}. Data: ${SOURCES[w.source].name} (CC0), via the Wunderkammer/OpenCurator dataset, ${w.source_url}`;

/** RFC 4180: quote every field that holds a comma, quote or line break. */
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** The flat export row of a work: tags become tag_type, tag_culture, ...; provenance becomes
 *  provenance_text, provenance_from, provenance_flags (separated by "; "), provenance_claim and
 *  provenance_claim_url. */
export function exportRow(w) {
  const row = {};
  for (const f of FIELDS) {
    if (f === 'tags') for (const [k, v] of Object.entries(w.tags)) row[`tag_${k}`] = v;
    else if (f === 'provenance') {
      const p = w.provenance || {};
      row.provenance_text = p.text || '';
      row.provenance_from = p.from || '';
      row.provenance_flags = (p.flags || []).join('; ');
      row.provenance_claim = p.claim ? `${p.claim.status}: ${p.claim.text}` : '';
      row.provenance_claim_url = p.claim?.url || '';
    } else row[f] = w[f] ?? '';
  }
  row.citation = citation(w);
  return row;
}

/** The published form of a work: exactly the documented fields, in a fixed order. A data-only work
 *  (in copyright) has `image: null` and empty image fields. */
export function publish(w) {
  const out = {};
  const dataOnly = (w.rights || 'public domain') === 'in copyright';
  for (const f of FIELDS) {
    if (f === 'image') out.image = dataOnly ? null : `img/${w.id}.webp`;
    else if (dataOnly && /^image_/.test(f)) out[f] = '';
    else if (f === 'set') out.set = w.set || 'classic';
    else if (f === 'rights') out.rights = w.rights || 'public domain';
    else if (f === 'provenance') out.provenance = w.provenance || { text: '', from: '', flags: [], claim: null };
    else if (f === 'tags') out.tags = { type: w.tags.type, culture: w.tags.culture, era: w.tags.era, place: w.tags.place, subject: w.tags.subject, material: w.tags.material };
    else out[f] = w[f] ?? '';
  }
  return out;
}

const md = (s) => String(s).replace(/([\\`*_[\]|<>])/g, '\\$1');

function table(head, rows) {
  return [`| ${head.join(' | ')} |`, `| ${head.map((h, i) => (i ? '---:' : '---')).join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

/** Counts of a list of works: per facet value (in vocabulary order), source, image, flags. */
function summary(works, vocab) {
  const perSource = {};
  for (const w of works) perSource[w.source] = (perSource[w.source] || 0) + 1;
  const flags = Object.fromEntries(FLAGS.map((f) => [f, 0]));
  for (const w of works) for (const f of w.provenance.flags) flags[f]++;
  return {
    works: works.length,
    with_image: works.filter((w) => w.image).length,
    data_only: works.filter((w) => !w.image).length,
    per_source: perSource,
    counts: facetCounts(works, vocab),
    provenance: {
      with_provenance_text: works.filter((w) => w.provenance.from.startsWith('provenance')).length,
      with_credit_line_only: works.filter((w) => w.provenance.from === 'credit line').length,
      flags,
      claims: works.filter((w) => w.provenance.claim).reduce((a, w) => ({ ...a, [w.provenance.claim.id]: (a[w.provenance.claim.id] || 0) + 1 }), {}),
    },
  };
}

/** The works file: `{ version, built, vocabulary, sources, works }`, one work per line. */
function worksFile(works, vocab, date) {
  const { _doc, ...vocabulary } = vocab.raw;
  const perSource = {};
  for (const w of works) perSource[w.source] = (perSource[w.source] || 0) + 1;
  const sources = Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, { ...v, works: perSource[k] || 0 }]));
  const head = JSON.stringify({ version: 1, built: date, vocabulary, sources }).slice(0, -1);
  return `${head},"works":[\n${works.map((w) => JSON.stringify(w)).join(',\n')}\n]}\n`;
}

/**
 * Writes everything from all the works, both sets. `vocabs` is { classic, long }: artworks.json
 * holds the classic works with the classic vocabulary (unchanged from before the long set, so the
 * quick game deals exactly as it did); artworks-long.json holds every work with the long one.
 */
export async function writeOutputs(selected, vocabs, { out, docs, built, raw = {}, log }) {
  const date = built || (process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000) : new Date()).toISOString().slice(0, 10);
  const works = [...selected].sort((a, b) => (a.id < b.id ? -1 : 1)).map(publish);
  const classic = works.filter((w) => w.set === 'classic');
  const vocab = vocabs.long;
  await mkdir(out, { recursive: true });

  // Images: drop leftovers, measure the rest. Data-only works have none.
  const imgDir = join(out, 'img');
  const withImage = works.filter((w) => w.image);
  const keep = new Set(withImage.map((w) => `${w.id}.webp`));
  let imageBytes = 0, missing = 0;
  for (const f of await readdir(imgDir).catch(() => [])) {
    if (!keep.has(f)) await rm(join(imgDir, f));
  }
  for (const w of withImage) {
    try {
      imageBytes += (await stat(join(out, w.image))).size;
    } catch {
      missing++;
    }
  }
  if (missing) throw new Error(`${missing} selected works have no image file; rerun the select stage`);

  // Raw records, one compact file per work; leftovers removed.
  const rawDir = join(out, 'raw');
  await mkdir(rawDir, { recursive: true });
  const rawKeep = new Set(works.map((w) => `${w.id}.json`));
  for (const f of await readdir(rawDir)) if (!rawKeep.has(f)) await rm(join(rawDir, f));
  let rawBytes = 0;
  for (const w of works) {
    const text = JSON.stringify(raw[w.id] ?? {}) + '\n';
    rawBytes += Buffer.byteLength(text);
    await writeFile(join(rawDir, `${w.id}.json`), text);
  }

  // Open-data exports: CSV and JSON, one row per work, both sets.
  const rows = works.map(exportRow);
  const cols = Object.keys(rows[0] || {});
  await mkdir(join(out, 'export'), { recursive: true });
  await writeFile(join(out, 'export', 'wunderkammer-artworks.csv'), [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n');
  await writeFile(join(out, 'export', 'wunderkammer-artworks.json'), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);

  // The works files.
  const json = worksFile(classic, vocabs.classic, date);
  await writeFile(join(out, 'artworks.json'), json);
  const jsonLong = worksFile(works, vocab, date);
  await writeFile(join(out, 'artworks-long.json'), jsonLong);

  // Stats: everything, then each set.
  const all = summary(works, vocab);
  const stats = {
    built: date,
    works: works.length,
    with_image: all.with_image,
    data_only: all.data_only,
    per_source: all.per_source,
    counts: all.counts,
    images: { files: withImage.length, bytes: imageBytes, average_kb: Math.round((imageBytes / withImage.length / 1024) * 10) / 10 },
    artworks_json_bytes: Buffer.byteLength(json),
    artworks_long_json_bytes: Buffer.byteLength(jsonLong),
    raw_bytes: rawBytes,
    references: Object.fromEntries(['qid', 'accession', 'museum_url', 'maker_qid', 'maker_ulan', 'maker_viaf'].map((f) => [f, works.filter((w) => w[f]).length])),
    makers_known: works.filter((w) => w.maker !== 'unknown').length,
    provenance: all.provenance,
    sets: Object.fromEntries(SETS.map((set) => [set, summary(works.filter((w) => w.set === set), set === 'classic' ? vocabs.classic : vocab)])),
  };
  await writeFile(join(out, 'stats.json'), JSON.stringify(stats, null, 1) + '\n');

  // CREDITS.md
  const lines = [
    '# Credits',
    '',
    'Wunderkammer shows works of art and nature from public collections: the classic set, made before 1751',
    '(the quick game and the first campaign), and the modern set, begun after 1750 (the long campaign).',
    'Their descriptions come from open-access collections under CC0. Every image used here is in the',
    'public domain or released under CC0; works still in copyright are shown without any image, with a',
    'link to the museum\'s own page. The game\'s dataset was built with the OpenCurator dataset builder',
    '(`tools/dataset/` in [OpenCurator](https://github.com/sirmmo/opencurator)); the tags (type, culture,',
    'era, place, subject, material) and the provenance flags are the builder\'s own simplification, not',
    'the museums\'.',
    '',
    '- **The Metropolitan Museum of Art**, New York, Open Access. Data and images of public-domain works',
    '  are released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); the data of',
    '  other works is CC0 too, and their images are not used.',
    '  <https://www.metmuseum.org/about-the-met/policies-and-documents/open-access>',
    '- **Art Institute of Chicago**, API and open-access images. Data is CC0 1.0 (except the `description`',
    '  field, which is not used here); images of public-domain works are released under CC0.',
    '  <https://www.artic.edu/open-access/open-access-images>',
    '- **Wikidata** contributors: data under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).',
    '  **Wikimedia Commons** contributors: only files whose licence is public domain or CC0 are used;',
    '  each is credited below with a link to its file page. <https://www.wikidata.org/>, <https://commons.wikimedia.org/>',
    '- **Rijksmuseum**, Amsterdam, data services: data under CC0 1.0; images of public-domain works carry',
    '  the Public Domain Mark. <https://data.rijksmuseum.nl/>',
    '',
    'One line per work: title, maker, date, holding museum and accession number, source record,',
    'Wikidata item, image credit and licence (or, for a work in copyright, why it has no image). To cite',
    'a work, use:',
    '',
    '> *Title*, Maker, Date. Museum, accession number. Data: Source (CC0), via the Wunderkammer/OpenCurator dataset, record URL',
    '',
  ];
  for (const set of SETS) {
    const inSet = works.filter((w) => w.set === set);
    if (!inSet.length) continue;
    lines.push(set === 'classic' ? `# The classic set: made by 1750 (${inSet.length})` : `# The modern set: begun after 1750 (${inSet.length})`, '');
    for (const [key, src] of Object.entries(SOURCES)) {
      const list = inSet.filter((w) => w.source === key);
      if (!list.length) continue;
      lines.push(`## ${src.name} (${list.length})`, '');
      for (const w of list) {
        const img = !w.image ? `no image (${md(w.rights)}: ${md(w.rights_reason)})` : `${w.image_page ? `[${md(w.image_credit)}](${w.image_page})` : md(w.image_credit)}, ${md(w.image_licence)}`;
        const qid = w.qid ? ` [${w.qid}](https://www.wikidata.org/wiki/${w.qid}).` : '';
        const page = w.museum_url ? ` [At the museum](${w.museum_url}).` : '';
        lines.push(`- *${md(w.title)}*, ${md(w.maker)}, ${md(w.date)}. ${md(w.museum)}${w.accession ? `, ${md(w.accession)}` : ''}. [Record](${w.source_url}).${page}${qid} Image: ${img}.`);
      }
      lines.push('');
    }
  }
  await writeFile(join(out, 'CREDITS.md'), lines.join('\n'));

  // Plain-text summary for the docs, and the counts tables inside data.md.
  const label = (f, v) => vocab.labels[f][v];
  const per = (set) => stats.sets[set];
  const txt = [
    `OpenCurator artworks dataset, built ${date}`,
    `${works.length} works (classic ${per('classic').works}, modern ${per('modern').works}); ${all.with_image} with an image, ${all.data_only} data-only (in copyright); ${stats.makers_known} with a known maker`,
    `sources: ${Object.entries(all.per_source).map(([k, n]) => `${k} ${n}`).join(', ')}`,
    `images: ${withImage.length} WebP files, ${(imageBytes / 1048576).toFixed(1)} MB, average ${stats.images.average_kb} KB`,
    `artworks.json: ${(stats.artworks_json_bytes / 1048576).toFixed(2)} MB; artworks-long.json: ${(stats.artworks_long_json_bytes / 1048576).toFixed(2)} MB; raw records: ${(rawBytes / 1048576).toFixed(1)} MB`,
    `references: ${Object.entries(stats.references).map(([k, n]) => `${k} ${n}`).join(', ')}`,
    `provenance: ${all.provenance.with_provenance_text} with the source's provenance text, ${all.provenance.with_credit_line_only} with a credit line only; flags ${Object.entries(all.provenance.flags).map(([k, n]) => `${k} ${n}`).join(', ')}; claims ${Object.entries(all.provenance.claims).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`,
    '',
    `${'facet value'.padEnd(26)} ${'classic'.padStart(7)} ${'modern'.padStart(7)} ${'images'.padStart(7)} ${'data'.padStart(5)}  label`,
  ];
  const modern = works.filter((w) => w.set === 'modern');
  const count = (list, f, v) => list.filter((w) => w.tags[f] === v).length;
  for (const f of vocab.names) {
    txt.push(`${f}:`);
    for (const v of vocab.facets[f]) {
      txt.push(`  ${v.padEnd(24)} ${String(count(classic, f, v)).padStart(7)} ${String(count(modern, f, v)).padStart(7)} ${String(count(modern.filter((w) => w.image), f, v)).padStart(7)} ${String(count(modern.filter((w) => !w.image), f, v)).padStart(5)}  ${label(f, v)}`);
    }
    txt.push('');
  }
  await mkdir(join(docs, 'data'), { recursive: true });
  await writeFile(join(docs, 'data', 'dataset.txt'), txt.join('\n'));

  const block = [
    '<!-- counts:start -->',
    `Built ${date}: **${works.length} works**, ${classic.length} in the classic set and ${modern.length} in the modern set (${modern.filter((w) => w.image).length} with images, ${modern.filter((w) => !w.image).length} data-only). Sources: ${Object.entries(all.per_source).map(([k, n]) => `${SOURCES[k].name} ${n}`).join(', ')}.`,
    `Images: ${withImage.length} files, ${(imageBytes / 1048576).toFixed(1)} MB in total, ${stats.images.average_kb} KB on average; artworks.json: ${(stats.artworks_json_bytes / 1048576).toFixed(2)} MB; artworks-long.json: ${(stats.artworks_long_json_bytes / 1048576).toFixed(2)} MB; raw records: ${(rawBytes / 1048576).toFixed(1)} MB.`,
    '',
    table(['Reference', 'Works'], Object.entries(stats.references).map(([k, n]) => [`\`${k}\``, n])),
    '',
    '### Provenance counts',
    '',
    table(['Provenance', 'Classic', 'Modern', 'All'], [
      ['the source\'s provenance text', per('classic').provenance.with_provenance_text, per('modern').provenance.with_provenance_text, all.provenance.with_provenance_text],
      ['credit line only', per('classic').provenance.with_credit_line_only, per('modern').provenance.with_credit_line_only, all.provenance.with_credit_line_only],
      ...FLAGS.map((f) => [`flag \`${f}\``, per('classic').provenance.flags[f], per('modern').provenance.flags[f], all.provenance.flags[f]]),
      ...Object.keys(all.provenance.claims).sort().map((c) => [`claim \`${c}\``, per('classic').provenance.claims[c] || 0, per('modern').provenance.claims[c] || 0, all.provenance.claims[c]]),
    ]),
    '',
  ];
  for (const f of vocab.names) {
    block.push(`### ${f[0].toUpperCase() + f.slice(1)} counts`, '');
    block.push(table(['Value', 'Label', 'Classic', 'Modern, images', 'Modern, data-only'], vocab.facets[f].map((v) => [`\`${v}\``, label(f, v), count(classic, f, v), count(modern.filter((w) => w.image), f, v), count(modern.filter((w) => !w.image), f, v)])), '');
  }
  block.push('<!-- counts:end -->');
  const page = join(docs, 'pages', 'data.md');
  try {
    const text = await readFile(page, 'utf8');
    const re = /<!-- counts:start -->[\s\S]*<!-- counts:end -->/;
    if (re.test(text)) await writeFile(page, text.replace(re, block.join('\n')));
    else log(`  ${page} has no counts markers; left alone`);
  } catch {
    log(`  ${page} not found; counts not written there`);
  }
  log(`write: ${works.length} works (${classic.length} classic, ${modern.length} modern, ${all.data_only} data-only), images ${(imageBytes / 1048576).toFixed(1)} MB (avg ${stats.images.average_kb} KB), artworks.json ${(stats.artworks_json_bytes / 1048576).toFixed(2)} MB, artworks-long.json ${(stats.artworks_long_json_bytes / 1048576).toFixed(2)} MB`);
  return stats;
}
