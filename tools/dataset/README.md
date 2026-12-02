# OpenCurator dataset builder

Builds the artworks dataset used by OpenCurator games (first of them Wunderkammer): about 2,000
works made by 1750 (extensible to 3,000 or more), each with exactly one tag per facet of [`vocabulary.json`](vocabulary.json)
(type, culture, era, place, subject, material), a small public-domain WebP image, and full credits.
Metadata comes only from CC0 sources, images only from public-domain or CC0 files.

The full description (sources, licences, mapping tables, balance targets, final counts) is in
[`docs/pages/data.md`](../../docs/pages/data.md).

## Running it

The builder needs Node 22 and `sharp` (pinned in `package.json`):

```sh
npm install
node build.mjs --out ../../../wunderkammer/data --cache /path/to/dataset-cache --target 2000
node check.mjs ../../../wunderkammer/data/artworks.json   # validate the output
node --test mapping.test.mjs                              # mapping unit tests
```

On a host whose Node is older, run the same commands in Docker:

```sh
docker run --rm -u $(id -u):$(id -g) -v /srv/games:/srv/games -v /path/to/cache:/path/to/cache \
  -w /srv/games/opencurator/tools/dataset node:22-slim \
  node --max-old-space-size=6144 build.mjs --cache /path/to/cache --out /srv/games/wunderkammer/data
```

Options:

| Option | Default | Meaning |
| --- | --- | --- |
| `--out DIR` | `../../../wunderkammer/data` | where `artworks.json`, `img/`, `CREDITS.md` and `stats.json` go |
| `--cache DIR` | `$DATASET_CACHE`, else a folder in the system temp directory | every downloaded response and image; never put it in a repository |
| `--stage S` | `all` | `fetch`, `map`, `select` or `write` (see below) |
| `--sources LIST` | `met,aic,wikidata,rijksmuseum` | sources for the fetch stage |
| `--target N` | `3000` | number of works to select (works of the previous build are kept and counted) |
| `--new-images M` | `all` | which works may need a new image: `all`, `fast` (not the Met, whose API is slow) or `none` (only works whose WebP exists) |
| `--fresh` | off | ignore the previous `artworks.json` and select from scratch |
| `--built DATE` | today (or `SOURCE_DATE_EPOCH`) | the `built` date written into the outputs |
| `--offline` | off | fail on any cache miss instead of using the network |

The first run downloads everything (the Met's 340 MB Open Access CSV, a few thousand API pages,
then a few thousand small images) and takes about an hour, most of it spent waiting politely on the
Met's API. Later runs read the cache and take a minute or two. With the same cache (and the same
`--built` date) the output is byte-for-byte the same.

## Extending the set

Builds are incremental: the cache keeps every API answer and original image, `img/*.webp` files are
reused, and the select stage keeps every work of the existing `artworks.json` (if it still maps),
adding new ones up to `--target`. To grow the current 2,000 works to 3,000:

```sh
node build.mjs --out ../../../wunderkammer/data --cache /path/to/dataset-cache --target 3000
```

or, in Docker on this server:

```sh
docker run --rm -u $(id -u):$(id -g) -v /srv/games:/srv/games -v /path/to/cache:/path/to/cache \
  -w /srv/games/opencurator/tools/dataset node:22-slim \
  node --max-old-space-size=6144 build.mjs --cache /path/to/cache --out /srv/games/wunderkammer/data --target 3000
```

New Met works need one API request each at about one a second (a thousand take some 20 minutes);
`--new-images fast` adds works from the other sources only, `--new-images none` only works whose
image is already made. A run that hits network trouble stops with a message; rerun the same command
and it resumes from the cache.

## Outputs

`artworks.json` (the game's data), `img/<id>.webp`, `raw/<id>.json` (each work's source record),
`export/wunderkammer-artworks.csv` and `.json` (CC0 open-data export, one row per work, tags
flattened, with a citation line), `CREDITS.md` and `stats.json`. Every field is described in
[`docs/pages/data.md`](../../docs/pages/data.md), with the suggested citation for works and for
the dataset.

## How it works

1. **fetch** (`sources/*.mjs`): each source returns candidate records in one common shape: the
   output fields plus loose `hints` (object names, culture and place words, subject terms,
   materials) that only the mapping reads. Every HTTP response goes through `lib/http.mjs`, which
   caches it on disk, keeps a minimum gap per host, sends a descriptive User-Agent, and retries
   403/429/5xx with back-off.
   - `met.mjs`: the Met's Open Access CSV gives the metadata; the API's v1.1 search ("has images",
     dated by 1750, per department, place or keyword) says which objects are photographed; only
     selected works are looked up one by one for their image URL.
   - `aic.mjs`: the Art Institute of Chicago's search API, one filtered query per department,
     paged by id (the API serves at most 1,000 results per query).
   - `wikidata.mjs`: SPARQL lists of items in classes the museums lack (instruments, naturalia,
     coins, manuscripts, icons, still lifes) or from under-represented regions; statements and
     labels from the Wikidata API; licences and thumbnails from the Commons API. Only public
     domain and CC0 files pass.
   - `rijks.mjs`: the Rijksmuseum's keyless search API and Linked Art records.
2. **map** (`mapping.mjs`): ordered tables of regular expressions turn each record into one value
   per facet, or a reason to drop it (poor title, no or vague date, made after 1750, a facet that
   cannot be mapped with confidence). The reasons are counted in the cache (`work/dropped.json`).
3. **select** (`select.mjs`, `images.mjs`): a deterministic greedy pick with per-value floors and
   caps (see the docs), then the images are fetched and shrunk to WebP; works whose image fails are
   remembered and the pick is redone without them.
4. **write** (`refs.mjs`, `write.mjs`): references are completed (Wikidata items of museum objects
   by `P3634`, `P4610` and `P217`, makers by `P170`, their ULAN `P245` and VIAF `P214`; the AIC's
   full records for accession numbers), then `artworks.json` (one work per line), `raw/`, `export/`,
   `CREDITS.md`, `stats.json`, `docs/data/dataset.txt` and the counts tables in `docs/pages/data.md`.

## Files

| File | What it does |
| --- | --- |
| `build.mjs` | command line and stages |
| `vocabulary.json` | the fixed tag vocabulary (shared with the games) |
| `mapping.mjs` | source words to vocabulary ids |
| `select.mjs` | balanced selection |
| `images.mjs` | image download and WebP conversion |
| `refs.mjs` | references (Wikidata, ULAN, VIAF, accession numbers) and raw records |
| `write.mjs` | output files |
| `sources/*.mjs` | one module per source |
| `lib/http.mjs`, `lib/util.mjs` | cached polite HTTP, hashing, small helpers |
| `check.mjs` | validates a built `artworks.json` (no dependencies) |
| `mapping.test.mjs` | unit tests for the mapping (`node --test`) |
