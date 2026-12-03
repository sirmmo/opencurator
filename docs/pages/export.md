# Exporting a collection

`src/export.js` turns a museum's works into files: a spreadsheet, data, and an IIIF collection. It
takes plain data (the works, with their fields as the works file has them, and where each hangs)
and gives text, so a game draws its own look around it (Wunderkammer adds a printed catalogue and a
picture of the plan) and saves the files its own way.

```js
import { collectionRows, toCsv, collectionJson, iiifCollection, iiifProblems, ownFacets, exportName } from './vendor/opencurator/src/export.js';

const cabinet = { name: 'The Green Vault', city: 'Dresden', seed: 'cabinet-1748', score: 187, date: '2026-12-03' };
const works = st.museums[0].cells.flatMap((id, i) => (id ? [{ work: engine.work(id), room: roomName(i), place: i + 1, status: 'hung' }] : []));
const sources = engine.game.sources;            // the works file's sources: names, licences, links
const tags = ownFacets(engine.world);           // the game's own facets (not those derived from them)

toCsv(collectionRows({ works, sources, cabinet, tags }));   // CSV: a BOM, a header, CRLF, RFC 4180 quoting
collectionJson({ works, sources, cabinet, tags });          // { cabinet, citation, works: [...] }
iiifCollection({ works, sources, cabinet, base: 'https://example.org/iiif/', sizes });
exportName(cabinet, 'csv');                                 // the-green-vault-2026-12-03.csv
```

## The rows

One row per work: the museum (`cabinet`, `cabinet_city`, `seed`, `score`, `date_exported`), the
work's `number`, its `status` (hung, stored, lent...), its `room` and `place`, then its full record
with exactly the columns of the dataset builder's published export (`RECORD_FIELDS`: `id`, `title`,
`maker`, `date`, the years, `tag_<facet>` for each tag, `medium`, `museum`, `museum_url`,
`accession`, `credit`, `source`, `source_url`, `qid`, the maker's Wikidata, ULAN and VIAF ids, the
image's file, URL, page, licence and credit, the source's own place, culture, medium and type), and
the `citation` line the dataset gives each work. The CSV is UTF-8 with a byte-order mark, so a
spreadsheet reads accented names right, and every field with a comma, a quote or a line break is
quoted.

## IIIF

`iiifCollection` makes an [IIIF Presentation 3](https://iiif.io/api/presentation/3.0/) Collection
named after the museum, with a Manifest for each work whose image can be shown in a IIIF viewer:

| The image | The manifest's canvas is painted with |
|---|---|
| the Art Institute of Chicago's IIIF (`www.artic.edu/iiif/2/...`) | its image, with the `ImageService2` |
| the Rijksmuseum's (Micrio, `iiif.micr.io/...`) | its image, with the `ImageService3` |
| a Wikimedia Commons file (which serves no IIIF) | the full file |
| anything else (the Met's images) | no manifest: the work is listed in the collection's `metadata`, with links to its page, Wikidata and image |

Each manifest has the work's label, a summary, metadata (maker, date, medium, museum, accession,
credit, where it hangs, Wikidata, the image's credit, the citation), the image's `rights` (CC0 or the
Public Domain Mark), a `homepage` at its museum, `seeAlso` its Wikidata entity, and a thumbnail. The
manifests are embedded in the collection, so one file holds them all; their ids are made under
`base` (they name the manifests; publish the file there to make them resolve). `sizes` gives each
canvas the image's shape. `iiifProblems(doc)` checks a collection or a manifest against the
specification's MUSTs for the parts used (ids, types, language maps, canvases with sizes, painting
annotations on their canvas, image services, rights) and lists what is wrong. Mirador opens the
manifests; the AIC's images come from its servers, which a browser reaches (a headless one behind a
bot check may not).
