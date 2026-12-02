// The outputs: artworks.json (the game's data, one work per line), raw/<id>.json (each work's source
// record), export/wunderkammer-artworks.csv and .json (the open-data export), CREDITS.md (who made
// and who holds every work, and under which licence its image is used), stats.json (counts, sizes), the
// plain-text summary docs/data/dataset.txt, and the counts tables inside docs/pages/data.md
// (between the <!-- counts:start --> and <!-- counts:end --> markers). Image files of works that are
// no longer selected are removed. Nothing here depends on the clock except the "built" date, which
// is today's date unless --built (or SOURCE_DATE_EPOCH) fixes it.
import { readdir, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { facetCounts } from './select.mjs';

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
  'image_url', 'image_page', 'image_licence', 'image_credit', 'source_place', 'source_culture', 'source_medium', 'source_type'];

/** The suggested citation line for a work. */
export const citation = (w) =>
  `${w.title}, ${w.maker}, ${w.date}. ${w.museum}${w.accession ? `, ${w.accession}` : ''}. Data: ${SOURCES[w.source].name} (CC0), via the Wunderkammer/OpenCurator dataset, ${w.source_url}`;

/** RFC 4180: quote every field that holds a comma, quote or line break. */
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** The flat export row of a work: tags become tag_type, tag_culture, ... */
export function exportRow(w) {
  const row = {};
  for (const f of FIELDS) {
    if (f === 'tags') for (const [k, v] of Object.entries(w.tags)) row[`tag_${k}`] = v;
    else row[f] = w[f];
  }
  row.citation = citation(w);
  return row;
}

/** The published form of a work: exactly the documented fields, in a fixed order. */
export function publish(w) {
  const out = {};
  for (const f of FIELDS) {
    if (f === 'image') out.image = `img/${w.id}.webp`;
    else if (f === 'tags') out.tags = { type: w.tags.type, culture: w.tags.culture, era: w.tags.era, place: w.tags.place, subject: w.tags.subject, material: w.tags.material };
    else out[f] = w[f] ?? '';
  }
  return out;
}

const md = (s) => String(s).replace(/([\\`*_[\]|<>])/g, '\\$1');

function table(head, rows) {
  return [`| ${head.join(' | ')} |`, `| ${head.map((h, i) => (i ? '---:' : '---')).join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

export async function writeOutputs(selected, vocab, { out, docs, built, raw = {}, log }) {
  const date = built || (process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000) : new Date()).toISOString().slice(0, 10);
  const works = [...selected].sort((a, b) => (a.id < b.id ? -1 : 1)).map(publish);
  await mkdir(out, { recursive: true });

  // Images: drop leftovers, measure the rest.
  const imgDir = join(out, 'img');
  const keep = new Set(works.map((w) => `${w.id}.webp`));
  let imageBytes = 0, missing = 0;
  for (const f of await readdir(imgDir).catch(() => [])) {
    if (!keep.has(f)) await rm(join(imgDir, f));
  }
  for (const w of works) {
    try {
      imageBytes += (await stat(join(out, w.image))).size;
    } catch {
      missing++;
    }
  }
  if (missing) throw new Error(`${missing} selected works have no image file; rerun the select stage`);

  // Per-source details.
  const perSource = {};
  for (const w of works) perSource[w.source] = (perSource[w.source] || 0) + 1;
  const sources = Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, { ...v, works: perSource[k] || 0 }]));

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

  // Open-data exports: CSV and JSON, one row per work.
  const rows = works.map(exportRow);
  const cols = Object.keys(rows[0] || {});
  await mkdir(join(out, 'export'), { recursive: true });
  await writeFile(join(out, 'export', 'wunderkammer-artworks.csv'), [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n');
  await writeFile(join(out, 'export', 'wunderkammer-artworks.json'), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);

  // artworks.json, one work per line.
  const { _doc, ...vocabulary } = vocab.raw;
  const head = JSON.stringify({ version: 1, built: date, vocabulary, sources }).slice(0, -1);
  const json = `${head},"works":[\n${works.map((w) => JSON.stringify(w)).join(',\n')}\n]}\n`;
  await writeFile(join(out, 'artworks.json'), json);

  // Stats.
  const counts = facetCounts(works, vocab);
  const stats = {
    built: date,
    works: works.length,
    per_source: perSource,
    counts,
    images: { files: works.length, bytes: imageBytes, average_kb: Math.round((imageBytes / works.length / 1024) * 10) / 10 },
    artworks_json_bytes: Buffer.byteLength(json),
    raw_bytes: rawBytes,
    references: Object.fromEntries(['qid', 'accession', 'museum_url', 'maker_qid', 'maker_ulan', 'maker_viaf'].map((f) => [f, works.filter((w) => w[f]).length])),
    makers_known: works.filter((w) => w.maker !== 'unknown').length,
  };
  await writeFile(join(out, 'stats.json'), JSON.stringify(stats, null, 1) + '\n');

  // CREDITS.md
  const lines = [
    '# Credits',
    '',
    'Wunderkammer shows works of art and nature made before 1751. Their descriptions and images come from',
    'open-access collections; every image used here is in the public domain or released under CC0.',
    'The game\'s dataset was built with the OpenCurator dataset builder (`tools/dataset/` in',
    '[OpenCurator](https://github.com/sirmmo/opencurator)); the tags (type, culture, era, place, subject,',
    'material) are the builder\'s own simplification, not the museums\'.',
    '',
    '- **The Metropolitan Museum of Art**, New York, Open Access. Data and images of public-domain works',
    '  are released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).',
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
    'Wikidata item, image credit and licence. To cite a work, use:',
    '',
    '> *Title*, Maker, Date. Museum, accession number. Data: Source (CC0), via the Wunderkammer/OpenCurator dataset, record URL',
    '',
  ];
  for (const [key, src] of Object.entries(SOURCES)) {
    const list = works.filter((w) => w.source === key);
    if (!list.length) continue;
    lines.push(`## ${src.name} (${list.length})`, '');
    for (const w of list) {
      const img = w.image_page ? `[${md(w.image_credit)}](${w.image_page})` : md(w.image_credit);
      const qid = w.qid ? ` [${w.qid}](https://www.wikidata.org/wiki/${w.qid}).` : '';
      lines.push(`- *${md(w.title)}*, ${md(w.maker)}, ${md(w.date)}. ${md(w.museum)}${w.accession ? `, ${md(w.accession)}` : ''}. [Record](${w.source_url}).${qid} Image: ${img}, ${md(w.image_licence)}.`);
    }
    lines.push('');
  }
  await writeFile(join(out, 'CREDITS.md'), lines.join('\n'));

  // Plain-text summary for the docs, and the counts tables inside data.md.
  const label = (f, v) => vocab.labels[f][v];
  const txt = [
    `OpenCurator artworks dataset, built ${date}`,
    `${works.length} works; ${stats.makers_known} with a known maker`,
    `sources: ${Object.entries(perSource).map(([k, n]) => `${k} ${n}`).join(', ')}`,
    `images: ${works.length} WebP files, ${(imageBytes / 1048576).toFixed(1)} MB, average ${stats.images.average_kb} KB`,
    `artworks.json: ${(stats.artworks_json_bytes / 1048576).toFixed(2)} MB; raw records: ${(rawBytes / 1048576).toFixed(1)} MB`,
    `references: ${Object.entries(stats.references).map(([k, n]) => `${k} ${n}`).join(', ')}`,
    '',
  ];
  for (const f of vocab.names) {
    txt.push(`${f}:`);
    for (const v of vocab.facets[f]) txt.push(`  ${v.padEnd(20)} ${String(counts[f][v]).padStart(5)}  ${label(f, v)}`);
    txt.push('');
  }
  await mkdir(join(docs, 'data'), { recursive: true });
  await writeFile(join(docs, 'data', 'dataset.txt'), txt.join('\n'));

  const block = [
    '<!-- counts:start -->',
    `Built ${date}: **${works.length} works** (${Object.entries(perSource).map(([k, n]) => `${SOURCES[k].name} ${n}`).join(', ')}).`,
    `Images: ${(imageBytes / 1048576).toFixed(1)} MB in total, ${stats.images.average_kb} KB on average; artworks.json: ${(stats.artworks_json_bytes / 1048576).toFixed(2)} MB; raw records: ${(rawBytes / 1048576).toFixed(1)} MB.`,
    '',
    table(['Reference', 'Works'], Object.entries(stats.references).map(([k, n]) => [`\`${k}\``, n])),
    '',
  ];
  for (const f of vocab.names) {
    block.push(`### ${f[0].toUpperCase() + f.slice(1)} counts`, '');
    block.push(table(['Value', 'Label', 'Works'], vocab.facets[f].map((v) => [`\`${v}\``, label(f, v), counts[f][v]])), '');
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
  log(`write: ${works.length} works, images ${(imageBytes / 1048576).toFixed(1)} MB (avg ${stats.images.average_kb} KB), artworks.json ${(stats.artworks_json_bytes / 1048576).toFixed(2)} MB`);
  return stats;
}
