# The artworks dataset

OpenCurator games draw their cards from one dataset in two sets. The **classic set**: about 2,000
works of art and nature made by 1750 (the builder can grow it to 3,000 or more without reshuffling
it), each with a title, maker, date, holding museum, credit line, a small public-domain image, and
exactly one tag in each of six facets (type, culture, era, place, subject, material). The **modern
set** ([below](#the-modern-set-after-1750)): works begun after 1750, for a long campaign that runs
to the present, those made by about 1925 with public-domain images, and later works, still in
copyright, as **data-only** records with no image at all. Every work, of either set, has a
[provenance](#provenance). The builder lives in `tools/dataset/` (see its `README.md`); its output
goes to the game's `data/` folder:

| File | Contents |
| --- | --- |
| `artworks.json` | the classic set: `{ version, built, vocabulary, sources, works }`, one work per line, sorted by id, with the classic vocabulary. What a game of works made by 1750 (Wunderkammer's quick game and first campaign) loads; the modern set does not change it |
| `artworks-long.json` | both sets, the same shape, with the long vocabulary (the classic values, then the additions): for the long campaign |
| `img/<id>.webp` | one image per work that has one, about 320 px on the long side (none for data-only works) |
| `CREDITS.md` | the institutions and their licences, then one line per work |
| `stats.json` | counts per facet value and per source, reference coverage, sizes |
| `raw/<id>.json` | the source's own published record of the work, compact JSON |
| `export/wunderkammer-artworks.csv`, `.json` | the open-data export: one row per work of both sets, every field below, tags and provenance flattened |

Each work has these fields:

| Field | Example | Notes |
| --- | --- | --- |
| `id` | `met-436535`, `aic-27992`, `wd-Q12418`, `rijks-SK-A-4878` | source prefix and the source's own id |
| `title`, `maker`, `date` | `Wheat Field with Cypresses`, `Vincent van Gogh`, `ca. 1650` | as the source writes them; `maker` is `unknown` when there is none |
| `year`, `year_start`, `year_end` | `1650`, `1645`, `1655` | integers, negative for BCE; `year` is the middle of the range and sets the era; in the classic set `year_end` is never after 1750, in the modern set `year_start` is never before 1751 |
| `tags` | `{ "type": "painting", ... }` | one vocabulary id per facet |
| `medium` | `Oil on canvas` | the source's medium text, at most 120 characters |
| `museum`, `credit` | `The Metropolitan Museum of Art`, `Bequest of ...` | holding institution (for Wikidata works its collection, `P195`) and its credit line (may be empty) |
| `museum_url` | | the object's page at the holding institution when it differs from `source_url` (Wikidata's "described at URL", `P973`), else empty |
| `accession` | `1993.132` | the institution's accession or inventory number (Met `accessionNumber`, AIC `main_reference_number`, Rijksmuseum object number, Wikidata `P217`), else empty |
| `source`, `source_url` | `met`, the record's page | `met`, `aic`, `wikidata` or `rijksmuseum`; the object's page at the Met, the AIC or the Rijksmuseum, or the Wikidata item |
| `qid` | `Q18689458` | the work's Wikidata item: from the Met's CSV, or looked up by `P3634` (Met object ID), `P4610` (ARTIC artwork ID), `P217` + `P195` Rijksmuseum; else empty |
| `maker_qid`, `maker_ulan`, `maker_viaf` | `Q5582`, `500115588`, `9854560` | the maker's Wikidata item, Getty ULAN id and VIAF id, from the source (the Met's artist links, the Rijksmuseum's person links, Wikidata `P170`) or from the work's item (`P170`, then the maker's `P245` and `P214`); empty for unknown makers |
| `image`, `image_url`, `image_page` | `img/met-436535.webp` | the local file, the URL it was made from, and the image's page (the Commons file page, or the museum's object page); for a data-only work `image` is `null` and the others are empty |
| `image_licence`, `image_credit` | `CC0`, `The Metropolitan Museum of Art, Open Access (CC0)` | as the source states it: `CC0`, `Public domain` or `Public Domain Mark`; empty without an image |
| `source_place`, `source_culture`, `source_medium`, `source_type` | `Iran, Kashan`; `Persian`; `Stonepaste`; `Bowl; Ceramics` | the source's own words before normalisation (place, culture and style, medium, object name and classification) |
| `set` | `classic` | `classic` (made by 1750) or `modern` (begun after 1750) |
| `rights`, `rights_reason` | `in copyright`, `Henri Cartier-Bresson died in 2004: ...` | `public domain` for every work with an image; `in copyright` for a data-only work, with the reason it has no image |
| `provenance` | `{ "text": "...", "from": "credit line", "flags": ["excavated"], "claim": null }` | see [Provenance](#provenance); in the exports `provenance_text`, `provenance_from`, `provenance_flags` (separated by `; `), `provenance_claim`, `provenance_claim_url` |

### Raw records

`raw/<id>.json` holds the record the source publishes for the work, so that a game can show every
detail when a card is opened: the Met's object record, the AIC's artwork record, the Rijksmuseum's
Linked Art record, and for Wikidata works the item's label and the values of all its statements
(with labels for the linked items the builder looked up). Image lists, search helpers, publication
and exhibition histories and bibliographies are left out to keep the files small.

### Exports and citation

`export/wunderkammer-artworks.csv` (UTF-8, RFC 4180, header row, CRLF line ends) and
`export/wunderkammer-artworks.json` (an array of objects) hold one row per work with every field
above, the tags flattened into `tag_type`, `tag_culture`, `tag_era`, `tag_place`, `tag_subject`,
`tag_material`, plus a `citation` column. Like their sources, the dataset and the exports are
released under CC0; the images keep their own status (`image_licence`).

Download them from Wunderkammer's repository,
[CSV](https://github.com/sirmmo/wunderkammer/blob/main/data/export/wunderkammer-artworks.csv) and
[JSON](https://github.com/sirmmo/wunderkammer/blob/main/data/export/wunderkammer-artworks.json), or
from the game itself: [CSV](https://ingmmo.com/wunderkammer/data/export/wunderkammer-artworks.csv),
[JSON](https://ingmmo.com/wunderkammer/data/export/wunderkammer-artworks.json). In the game, every
work's card links to its museum's page, its Wikidata item and its image's source, and its "Open
data" section lists every field of its raw record.

To cite a work, use the `citation` line:

> *Title*, Maker, Date. Museum, accession. Data: Source (CC0), via the Wunderkammer/OpenCurator
> dataset, source URL

To cite the dataset: *Wunderkammer artworks dataset* (OpenCurator dataset builder), built on the
`built` date of `artworks.json`, from The Metropolitan Museum of Art, the Art Institute of Chicago,
Wikidata and Wikimedia Commons, and the Rijksmuseum, CC0, https://github.com/sirmmo/opencurator.

## Sources and licences

Metadata is taken only from sources that release it under CC0; images only when they are in the
public domain or under CC0. Every request names the project in its User-Agent, requests to each
host are spaced out, and everything downloaded is cached so that a rebuild does not ask again.

| Source | What we use | Licence |
| --- | --- | --- |
| The Metropolitan Museum of Art | Open Access CSV (metadata of every object), Collection API v1.1 search (which objects are photographed) and object records (image URL of the selected works only) | CC0 for data and for images of public-domain works (`isPublicDomain`) |
| Art Institute of Chicago | API search with `is_public_domain`, images from its IIIF server at 400 px | API data CC0 (except `description`, not used); public-domain images CC0 |
| Wikidata and Wikimedia Commons | SPARQL lists, entity data and labels; images from Commons | Wikidata CC0; a Commons file is used only if its licence is public domain (any PD tag) or CC0, checked through the Commons API; CC BY and CC BY-SA files are rejected |
| Rijksmuseum | keyless search API and Linked Art records (`data.rijksmuseum.nl`), images from its IIIF server | data CC0; images carry the Public Domain Mark |

The Met's old search endpoint was retired in 2026; its v1.1 search is paginated and returns only
object IDs, and the API's CDN blocks clients that fetch more than a few dozen objects a minute. The
builder therefore reads all metadata from the Open Access CSV (refreshed by the Met on GitHub) and
calls the API once per selected work, a little under one request a second.

### The Rijksmuseum check

The old Rijksmuseum API needed a key. Its replacement, the data services at
`https://data.rijksmuseum.nl/`, works without one: `https://data.rijksmuseum.nl/search/collection`
takes filters (`type`, `material`, `title`, `creationDate` such as `16*`, `imageAvailable`) and
returns object URIs, page by page; each URI (`https://id.rijksmuseum.nl/...`) returns a Linked Art
JSON-LD record with title, makers, dates, places, materials, credit line and a IIIF image link with
its rights statement. The metadata is CC0 and the images of public-domain works carry the Public
Domain Mark, so the builder uses it, modestly: about 770 candidates from a handful of searches
(Dutch and Flemish paintings and still lifes, prints, globes, astrolabes, sundials, clocks,
nautilus and coconut cups, shells, Asian export porcelain, silver, sculpture, coins and medals).
Many records give no place of making; for those, the maker's own record gives a nationality. Works
with neither are dropped, as are works dated after 1750. The search is not ranked, so the Rijksmuseum
contributes a few dozen works rather than hundreds: in most cells the Met and the AIC offer
better-documented candidates.

### Wikidata queries

Wikidata fills what the museums lack. One query at a time, each with a `LIMIT`, each item must have
an image (`P18`), an inception (`P571`, for specimens also `P575` or `P585`) by 1750 and, except for
specimens, a collection (`P195`); items held by the Met, the AIC or the Rijksmuseum are skipped, as
those come from the museums directly. The queries ask for scientific instruments (astrolabes,
globes, armillary spheres, sundials, quadrants, clocks and watches, telescopes, microscopes,
orreries), naturalia (nautilus and coconut cups, meteorites, fossils, zoological and herbarium
specimens, narwhal tusks), coins and medals, manuscripts and codices, icons, still-life paintings,
and works whose country of origin or culture is Mexico, Central America, the Aztec, Maya or Olmec
world, the Andes, West and East Africa, Southeast Asia, Korea, Byzantium and Russia, the Ottoman
Empire, Iran, the Mughal Empire or the Mamluk Sultanate. Culture evidence comes from the culture
(`P2596`), the country of origin (`P495`), the maker's citizenship (`P27` of `P170`) and the
language of the text (`P407`). About a quarter of the images found are rejected for their licence.

## The modern set (after 1750)

A long campaign, from 1750 to the present, needs the works its years made. They come from the same
four sources, through their own queries (the `--set long` build, below), mapped with the same rules
and a few more (only for works made after 1750: the classic set maps exactly as before), and
chosen with their own balance. They are of two kinds.

**With images, made by about 1925.** Works begun in 1751 or later and ended by 1930, that the
source marks public domain and has a picture of: the Met's photographed public-domain objects (per
department, with searches for the century's own stories: world's fairs and expositions, the
Centennial Exhibition, daguerreotypes, Japonisme, posters, clocks and globes, Oceania, Native
American, Russian, African, Mexican and Peruvian works), the AIC's public-domain works with an image
in ten departments, the Rijksmuseum's (paintings, its nineteenth-century photographs, prints and
posters, Japanese prints, design, silver and porcelain, ship models, and the objects from the
former Dutch colonies whose provenance it publishes), and Wikidata items with a public-domain
Commons image (photographs, posters, works shown at the world's fairs of 1851, 1855, 1867, 1876,
1893 and 1900, scientific instruments, naturalia, and works whose country of origin or culture is
in Oceania, Latin America, Russia, Africa, South, Southeast, East and West Asia or North America).

**The 70-year rule.** Besides its source's public-domain mark, a work gets an image only if its
maker, when known, died at least 70 full years before the build year (in 2026: in 1955 or
earlier): the Met's `Artist End Date`, the AIC's artist dates, or the maker's date of death on
Wikidata (`P570`, looked up for the chosen works whose source gives none). Some sources mark works
public domain under United States rules (published before 1931) whose makers died later; those are
left out, not shown without an image.

**Data-only, in copyright.** Notable works begun in 1926 or later that their source does not mark
public domain: the Met's (highlights, timeline works and works on view, from its CC0 CSV), the
AIC's (boosted or on view; its API data is CC0), and Wikidata items in the collections of modern and
contemporary art museums on every continent (MoMA, Tate, the Guggenheim, the Stedelijk, the Reina
Sofía, the Centre Pompidou, Moderna Museet, the Tretyakov and the Russian Museum, the Museo de Arte
Moderno, MALBA, MASP, Te Papa, the National Gallery of Australia, Zeitz MOCAA, the Fukuoka Asian Art
Museum and others), and photographs, posters, chairs, architectural models and installations in
any collection. Wikidata items whose copyright status (`P6216`) is public domain are left out. A
data-only work has every field but the image: `image` is `null`, the image fields are empty,
`rights` is `in copyright`, and `rights_reason` says why, from the maker's death (`Artist End
Date` in the Met's CSV, the AIC's artist dates, `P570` of the maker on Wikidata): "X died in 1973:
the work is in copyright in most countries until 1 January 2044 (70 years after the maker's
death)", or, when that is not known or the maker died long ago, that the source does not mark it
public domain. No image of a data-only work is ever requested, stored or packed, not even a
thumbnail; their raw records are kept without image links. A game shows them as an empty frame,
"Image in copyright · see it at" the museum, linked to the museum's page.

The modern set's mapping differs in a few ways. A work must begin after 1750 (so that no work is in
both sets); its date range may be at most 50 years wide (100 for African, Mesoamerican, Andean,
Southeast Asian, Oceanic and Native North American works); the new types, cultures, places,
subjects and materials below are tried first. Its balance:

| | With images | Data-only |
| --- | ---: | ---: |
| target (`--target`, `--data-target`) | 1,100 | 400 |
| floors (type, culture, place, era, subject, material) | 40, 30, 30, 40, 40, 25 | 10, 12, 12, 20, 15, 10 |
| cap per type, culture, place, era, subject, material | 15%, 8%, 20%, 40%, 25%, 20% | 15%, 8%, 25%, 50%, 30%, 30% |
| cap per (type x culture) cell | 3% | 6% |
| works per known maker | 4 | 2 |

## Provenance

Every work, of both sets, has a `provenance`: `{ text, from, flags, claim }`, for games whose
rules care how a work reached its museum (restitution, spoils of war, excavations). It is built
by `provenance.mjs` from the source's own words only.

- `text`: the source's provenance, verbatim, cut to 400 characters (the raw record keeps it whole).
  From the AIC, its `provenance_text`; from the Rijksmuseum, the provenance statement of its Linked
  Art record (AAT 300444174); from Wikidata, the item's owners (`P127`, with their years), place of
  discovery (`P189`) and significant events (`P793`). The Met publishes no provenance in its open
  data, so a Met work's text is its credit line, as is any work's whose source gives no
  provenance.
- `from`: where the text comes from: `provenance (AIC provenance_text)`, `provenance (Rijksmuseum
  provenance statement)`, `provenance (Wikidata statements P127, P189, P793)`, `credit line`, or
  empty.
- `flags`: from a fixed list, each set only when the text itself says so. They are hints for game
  rules, never findings: a work whose source says nothing has none, and no flag is ever set from a
  culture, a date or a museum alone.

| Flag | Set when the text |
| --- | --- |
| `colonial-era-acquisition` | names a colonial context: a punitive or military expedition (Benin, Bali, Lombok, Aceh, Magdala, Kumasi, Dahomey, Lhasa), a colonial administration, army or officer, a colonial territory (the Congo Free State, the Dutch East Indies, French West Africa, ...), the Summer Palace, the Boxer uprising; or ties a Benin work to 1897 (below). War booty alone is not enough |
| `wartime-displacement` | has, in one step of the provenance (between two semicolons), a seizure, confiscation, looting, forced sale or a Nazi-era agency (the ERR, the Linz Sonderauftrag, a collecting point) and a year from 1933 to 1945 |
| `excavated` | says the work was excavated or unearthed, came from a division of finds or an archaeological expedition, or from the Egypt Exploration Fund. (Wikidata's place of discovery, `P189`, is kept in the text but is not enough: manuscripts are "discovered" in monastery libraries) |
| `restituted` | says it was restituted, returned to the heirs, or repatriated |
| `unknown-gaps` | (a provenance text, not a credit line) admits a gap: "whereabouts unknown", "unknown owner", "gap in the provenance", "unknown until" |

- `claim`: `null`, or a publicly known claim or return that the work's own text ties it to, with a
  source URL: `benin-1897` (an African work whose text names Benin and 1897 or the punitive
  expedition: Nigeria and the Oba of Benin ask for the return of the objects taken in 1897;
  <https://digitalbenin.org/>), `nagpra` (a text that names the Native American Graves Protection
  and Repatriation Act; <https://www.nps.gov/subjects/nagpra/index.htm>).

The counts of each flag, per set, are in the [final counts](#final-counts) and in `stats.json`
(`provenance`).

## How works are chosen

### Dropped records

A record is dropped when:

- its title is missing or says nothing ("Fragment", "Textile fragment", "Sherd", "Bead", "Coin",
  "Painting", "Print" and the like);
- it has no date, or the date range is too wide to give an era (more than 200 years for works after
  1000, 500 before, 1000 before 1000 BCE; two and a half times that for African, American and
  Southeast Asian works, which museums date more broadly);
- it ends after 1750 (the classic set) or begins by 1750 (the modern set);
- any facet cannot be mapped with confidence (a wooden box has no type in the vocabulary; in the
  classic set a work from Oceania or North America has no culture);
- it repeats the title, maker and museum of a work already chosen;
- its image cannot be downloaded, is not an image, or is smaller than 150 px on its long side.

### Balance

The museums hold far more European paintings, prints and Greek pots than anything else. The
selection is greedy and deterministic: candidates are ranked once (a museum highlight, a known maker
and a real title come first; ties are broken by a hash of the id), and then:

0. **Kept works**: the works of the previous build are taken first, whatever the caps.
1. **Floors**: for each facet value, scarcest first, ranked candidates of that value are taken until
   it has 60 works (type, culture, place, era), 70 (subject) or 60 (material), or until its
   candidates run out.
2. **Fill**: the builder goes round the (type x culture) cells in a fixed order, one work per cell
   per round; in each cell it looks at the next ranked candidates and takes the one that most helps
   the spread of eras, subjects, materials, places and sources. It stops at the target (`--target`,
   2,000 for the current set).

Every pick must respect the caps:

| Limit | Value |
| --- | --- |
| works per type | 15% of the set |
| works per culture | 8% |
| works per place | 15% |
| works per era | 30% |
| works per subject | 20% |
| works per material | 18% |
| works per (type x culture) cell | 2% |
| works per known maker | 6 |

Only the scarcest values cannot reach their floor; the counts below show which.

## The vocabulary

The vocabulary is fixed in `tools/dataset/vocabulary.json` and copied into `artworks.json`; the games
use its ids in rules and goal cards. The tables below say what the builder maps into each value
(`mapping.mjs` has the full regular expressions; the first matching rule wins). The modern set adds
values ([below](#the-long-vocabulary)), kept apart under `long` in `vocabulary.json`: `artworks.json`
has the classic vocabulary exactly as it was, `artworks-long.json` each facet's classic values
followed by the additions.

### Type

The object's name and classification decide first, then the department, then (for vessels and
generic metal or ceramic classes) the main material.

| Id | Label | What maps here |
| --- | --- | --- |
| `painting` | Painting | paintings, panels, frescoes, hanging scrolls, handscrolls, album leaves, icons, thangkas, screens, portrait miniatures; anything in oil, tempera or distemper on canvas or panel |
| `sculpture` | Sculpture | statues, statuettes, figures and figurines, busts, heads, reliefs, plaques, stelae, masks, netsuke, seals, amulets, scarabs, tomb figures; carved ivory and shell objects |
| `drawing` | Drawing & print | drawings, prints, etchings, engravings, woodcuts, woodblock prints, mezzotints, ukiyo-e, printed maps |
| `textile` | Textile | textiles, tapestries, carpets, embroidery, lace, velvets, costume and garments, vestments, hangings, samplers (only if made of cloth) |
| `ceramic` | Ceramics & glass | pottery, porcelain, stoneware, faience, maiolica, tiles, glass and stained glass; vessels whose main material is clay or glass |
| `metalwork` | Metalwork & jewellery | silver and goldsmiths' work, jewellery, enamels, bronzes, plaquettes, liturgical metalwork, mirrors; vessels and ornaments whose main material is a metal |
| `coin` | Coin & medal | coins (denarius, tetradrachm, solidus, dinar, ducat, thaler...), medals, medallions, jetons |
| `book` | Manuscript & book | manuscripts, codices, folios and leaves, Qur'ans, Bibles, psalters, books of hours, sutras, atlases, cuneiform tablets, papyri |
| `instrument` | Musical instrument | the Met's Musical Instruments department; lutes, viols, harpsichords, flutes, drums, bells and other named instruments |
| `naturalia` | Natural specimen | shells, coconuts, ostrich eggs, coral, rhinoceros horn, bezoars, narwhal tusks, mounted or not (nautilus and coconut cups), meteorites, fossils and specimens |
| `scientific` | Scientific object | astrolabes, globes, armillary spheres, sundials, quadrants, compasses, clocks and watches, telescopes, microscopes, orreries, scales |
| `arms` | Arms & armour | the Arms and Armor department; armour, helmets, shields, swords, daggers, firearms, bows, sword fittings, saddles |

### Culture

The culture, nationality and style fields are read first, then the maker's biography, then the
place fields; within a text the earliest match wins ("English, born Netherlands" is British). Some
rules depend on the date: "Italy" before 600 is Roman, after it Italian; "Egypt" up to 640 is
Egyptian, after it Islamic; "Netherlandish" before 1585 is Flemish, after it Dutch; Mexico and Peru
after the conquest are Spanish (colonial). The Met's Islamic Art department is split by place:
Iran and Central Asia are Persian, Turkey Ottoman, India Indian, the rest Islamic. As a last resort
the object's name decides: icons are Byzantine & Orthodox, a denarius Roman, a tetradrachm Greek, a
solidus Byzantine, a dinar Islamic.

| Id | Label | What maps here |
| --- | --- | --- |
| `dutch` | Dutch | Dutch, Holland, North Netherlandish, Amsterdam, Haarlem, Delft, Utrecht, Leiden; Netherlandish from 1585 |
| `flemish` | Flemish | Flemish, Flanders, South Netherlandish, Antwerp, Brussels, Bruges, Ghent, Tournai, Mosan; Netherlandish before 1585 |
| `italian` | Italian | Italian (from 600), Florence, Venice, Siena, Milan, Naples, Rome, Urbino, Deruta, Faenza, Italian states |
| `french` | French | French, France, Paris, Limoges, Lyon, Rouen, Sèvres, Burgundy, Merovingian |
| `german` | German & Central European | German, Holy Roman Empire, Nuremberg, Augsburg, Meissen, Austria, Switzerland, Bohemia, Hungary, Poland, Scandinavia, Carolingian, Ottonian |
| `spanish` | Spanish & Portuguese | Spanish, Portuguese, Castile, Catalonia, Valencia, Hispano-Moresque, Mudéjar, Visigothic; colonial Mexico, Peru and the Philippines |
| `british` | British | British, English, Scottish, Irish, Welsh, Anglo-Saxon, London |
| `byzantine` | Byzantine & Orthodox | Byzantine, post-Byzantine, Russian, Armenian, Georgian, Serbian, Cretan; Greece from 330; icons; Syriac and Church Slavonic texts |
| `greek` | Greek | Greek, Attic, Corinthian, Cycladic, Minoan, Mycenaean, Hellenistic, Cypriot, South Italian; Greece up to 329 |
| `roman` | Roman & Etruscan | Roman, Etruscan, Italic, Villanovan, Gallo-Roman; Italy before 700; Roman coins |
| `egyptian` | Egyptian | the Egyptian departments; Egyptian, Coptic, Ptolemaic, Kushite, Nubian, up to 640 |
| `near-eastern` | Ancient Near Eastern | the Ancient West Asian department; Assyrian, Babylonian, Sumerian, Hittite, Achaemenid, Parthian, Sasanian, Phoenician, Luristan; Iran, Syria, Iraq, Anatolia before 650 |
| `islamic` | Islamic (Arab lands) | Islamic, Mamluk, Fatimid, Abbasid, Umayyad, Nasrid, Arab; Egypt, Syria, Iraq, Spain, North Africa and Yemen in the Islamic period |
| `persian` | Persian | Persian and Iranian (from 650), Safavid, Timurid, Ilkhanid, Seljuq, Bukhara, Herat, Isfahan, Central Asia |
| `ottoman` | Ottoman | Ottoman, Turkish, Iznik, Istanbul (from 1300), Constantinople from 1453 |
| `indian` | Indian & Mughal | India, Mughal, Rajput, Pahari, Deccan, Pala, Chola, Gandhara, Nepal, Tibet, Sri Lanka |
| `chinese` | Chinese | China and its dynasties (Shang to Qing), Jingdezhen, Dehua |
| `japanese` | Japanese | Japan, Edo period, Momoyama, Muromachi, Kamakura, Heian, Arita, Imari |
| `korean` | Korean | Korea, Joseon, Goryeo, Silla, Baekje |
| `southeast-asian` | Southeast Asian | Thailand, Cambodia and Khmer, Vietnam, Champa, Myanmar, Java and Indonesia, Laos, the Philippines |
| `african` | Benin & African | Benin and the Edo peoples, Yoruba, Ife, Igbo-Ukwu, Akan, Kongo, Dogon, Djenné, Sapi, Ethiopia, Ge'ez texts |
| `mesoamerican` | Aztec & Maya | Aztec, Maya, Mixtec, Zapotec, Olmec, Teotihuacan, Veracruz, West Mexico; the Isthmian cultures of Costa Rica and Panama; Mexico and Central America before 1531 |
| `andean` | Andean | Inca, Moche, Nasca, Chimú, Wari, Paracas, Chavín, Tiwanaku, and the cultures of Ecuador and Colombia; Peru and Bolivia before 1551 |

Works from Oceania, North America and the Caribbean have no culture in the vocabulary and are
dropped.

### Era

From `year`, the middle of the date range.

| Id | Label | Years |
| --- | --- | --- |
| `antiquity` | Antiquity | up to 299 |
| `late-antiquity` | Late Antiquity | 300 to 599 |
| `middle-ages` | Middle Ages | 600 to 1399 |
| `renaissance` | Renaissance | 1400 to 1599 |
| `baroque` | Baroque | 1600 to 1699 |
| `early-18th` | 18th century | 1700 to 1750 |

### Place

Where the work was made, from the country, region and city fields (the Rijksmuseum's place of
making, Wikidata's location of creation and country of origin); without one, the culture's home
region. Museums often record where an ancient object was found rather than where it was made, so
for the ancient and non-European cultures a place outside that culture's usual range counts as a
find-spot and the home region is used instead (an Egyptian statue found at Hadrian's Villa was
made in Egypt). European makers travelled, so their places are kept as recorded.

| Id | Label | What maps here | Home of |
| --- | --- | --- | --- |
| `western-europe` | Western Europe | the Low Countries, France, Britain and Ireland | dutch, flemish, french, british |
| `central-europe` | Central & Northern Europe | Germany, Austria, Switzerland, Bohemia, Poland, Hungary, Scandinavia, the Baltic, Russia | german |
| `southern-europe` | Southern Europe | Italy, Spain, Portugal, Greece, Malta, the Balkans | italian, spanish, greek, roman |
| `near-east` | Near East & Anatolia | Turkey, the Levant, Mesopotamia, Arabia, the Caucasus, Cyprus | byzantine, near-eastern, islamic, ottoman |
| `persia` | Persia & Central Asia | Iran, Afghanistan, Uzbekistan, Turkmenistan, Central Asia | persian |
| `south-asia` | South Asia | India, Pakistan, Bangladesh, Nepal, Tibet, Sri Lanka | indian |
| `southeast-asia` | Southeast Asia | Thailand, Cambodia, Vietnam, Myanmar, Laos, Indonesia, Malaysia, the Philippines | southeast-asian |
| `east-asia` | East Asia | China, Japan, Korea, Mongolia | chinese, japanese, korean |
| `north-africa` | Egypt & North Africa | Egypt, Nubia and Sudan, Libya, Tunisia, Algeria, Morocco | egyptian |
| `sub-saharan-africa` | Sub-Saharan Africa | West, Central, East and Southern Africa, Ethiopia | african |
| `mesoamerica` | Mexico & Central America | Mexico, Guatemala, Belize, Honduras, El Salvador, Nicaragua, Costa Rica, Panama | mesoamerican |
| `south-america` | South America | Peru, Bolivia, Ecuador, Colombia, Chile, Argentina, Brazil | andean |

### Subject

Arms are always about power, scientific objects about learning, naturalia about nature. For the
rest, keywords are matched in the title first, then in the source's subject terms (the Met's tags,
the AIC's subjects, Wikidata's genre and depicts), in this order: portrait, still life, religion, a
name with a regnal number (Louis XIV: power), myth, power, learning, landscape, nature; then
everyday and ornament. A print or painting titled with only a person's name is a portrait. If
nothing matches, the type decides: coins are power, books learning, instruments everyday,
textiles, ceramics and metalwork ornament; sculptures of figures are religion in the African,
American, Egyptian, Near Eastern, Indian and Southeast Asian cultures and everyday elsewhere.

| Id | Label | What maps here |
| --- | --- | --- |
| `portrait` | Portrait | portraits, self-portraits, busts and heads of named or described people, portrait medals and vessels |
| `landscape` | Landscape | landscapes, views, seascapes, rivers, mountains, towns, gardens, ruins, winter scenes |
| `myth` | Myth & legend | Greek and Roman gods and heroes, satyrs, nymphs, monsters, allegories, Ovid; the Shahnama, Khamsa and other romances; Genji and Japanese tales; dragons, phoenixes, qilin |
| `religion` | Religion | Christ, the Virgin, saints, Bible stories, liturgical objects, reliquaries; Buddhas and bodhisattvas; Hindu and Jain deities; the Qur'an; Egyptian gods, amulets, shabtis and funerary objects; ritual figures and masks |
| `everyday` | Everyday life | genre scenes, people at work and play, actors, music, games, food and drink, tableware (cups, tankards, teapots, spoons), clothing, jewellery, tools, toys |
| `nature` | Nature | animals, birds, fish, insects, flowers, trees and plants; naturalia |
| `power` | Power & war | rulers, courts, battles, hunts, soldiers, ships, heraldry, regalia; arms and armour; coins |
| `still-life` | Still life | still lifes, vanitas, flower and fruit pieces, breakfast and banquet pieces |
| `ornament` | Ornament | decorative objects with no figurative subject: patterns, vases, jars, bowls, dishes, boxes, tiles, textiles, architectural elements |
| `learning` | Learning | books, maps, globes, instruments, astronomy, calligraphy and inscriptions, scholars, architecture |

### Material

The main material is the first one named in the medium text: "Silver, partly gilt" is silver,
"Steel, gold, wood" iron, "Tin-glazed earthenware" clay; gilding is not gold. Paintings are paint
(ink on paper alone is paper, ink on silk alone silk), drawings and prints paper (or parchment on
vellum), textiles cloth, books parchment when on vellum and otherwise their first material; leather
cases and textile linings never count for other types; mounted naturalia are shell, horn and coral
whatever their mounts.

| Id | Label | What maps here |
| --- | --- | --- |
| `paint` | Paint | oil, tempera, fresco, gouache, distemper; paintings |
| `paper` | Paper & ink | paper, ink, chalk, graphite, watercolour; prints; papyrus |
| `parchment` | Parchment | parchment, vellum |
| `stone` | Stone & jade | marble, limestone, sandstone, granite, alabaster, jade, steatite, rock crystal, hardstones, gems, stucco |
| `bronze` | Bronze & copper | bronze, copper, brass, copper alloy |
| `gold` | Gold | gold, electrum, tumbaga |
| `silver` | Silver | silver, silver-gilt, billon |
| `iron` | Iron & steel | iron, steel |
| `wood` | Wood & lacquer | wood and its species, lacquer, bamboo |
| `clay` | Clay & porcelain | terracotta, earthenware, stoneware, porcelain, faience, maiolica, stonepaste |
| `glass` | Glass & enamel | glass, enamel, cloisonné, champlevé |
| `cloth` | Silk & cloth | silk, wool, cotton, linen, velvet, tapestry, embroidery, feathers, leather |
| `ivory` | Ivory & bone | ivory, bone, walrus, antler, tooth |
| `natural` | Shell, horn & coral | shell, nautilus, mother-of-pearl, coral, tortoiseshell, horn, ostrich egg, coconut, amber |

### The long vocabulary

Only what the modern set's works need. Each rule below applies only to works made after 1750.

| Facet | Id | Label | What maps here |
| --- | --- | --- | --- |
| type | `photograph` | Photograph | photographs by name or department, and photographic processes in the medium: daguerreotypes, ambrotypes, tintypes, salted paper, albumen, platinum, gelatin silver, carbon and chromogenic prints, cyanotypes, photogravures, cartes de visite, stereographs |
| type | `poster` | Poster | posters and affiches (by name, or a title that says poster on a printed medium) |
| type | `design` | Furniture & design | furniture (chairs, tables, desks, cabinets, beds), lamps and lighting, wallpaper, architectural models and maquettes, industrial design (radios, telephones, typewriters); never sword fittings |
| culture | `american` | American | the United States and Canada, their states, provinces and cities; African American |
| culture | `native-american` | Native North American | Native American and First Nations peoples by name (Lakota, Navajo, Hopi, Tlingit, Haida, Inuit, Cree, Haudenosaunee and many more), Plains, Northwest Coast, Pueblo |
| culture | `latin-american` | Latin American | from 1811, Mexico, Central America, the Caribbean and South America (before then, Spanish & Portuguese as in the classic set; Maya and Andean works keep their cultures) |
| culture | `russian` | Russian & Soviet | Russia, the Soviet Union, St Petersburg, Moscow, Ukraine, Belarus (before 1751, Byzantine & Orthodox) |
| culture | `oceanic` | Oceanic & Australian | Polynesia, Melanesia, Micronesia, New Guinea, the Pacific islands by name, Māori, Aboriginal and Torres Strait Islander, Australia and New Zealand |
| era | `enlightenment` | Enlightenment & Revolution | 1751 to 1815 |
| era | `19th-century` | 19th century | 1816 to 1879 |
| era | `turn-of-century` | Turn of the century | 1880 to 1913 |
| era | `interwar` | Wars & interwar | 1914 to 1944 |
| era | `postwar` | Postwar | 1945 to 1974 |
| era | `contemporary` | Contemporary | 1975 on |
| place | `north-america` | North America (continent `americas`) | the United States and Canada, the Arctic; home of the American and Native North American cultures |
| place | `oceania` | Oceania (continent `oceania`, new) | the Pacific islands, Australia, New Zealand; home of the Oceanic culture |
| subject | `abstraction` | Abstraction | works from 1900 whose title or subject terms say abstract, composition, improvisation, non-objective, suprematist, constructivist, colour field, minimalist |
| material | `photo` | Photographic print | every photograph (so a gelatin silver print is not silver) |
| material | `plastic` | Plastics & synthetics | plastic, acrylic sheet, Plexiglas, Lucite, polyester, polyethylene, polyurethane, PVC, vinyl, fibreglass, epoxy, Bakelite, celluloid, nylon, latex, rubber, foam, melamine, Formica, synthetic resin |

Also only after 1750: concrete, cement and terrazzo are stone; stainless, tubular and chromed
steel are iron & steel. The Caribbean is mapped to Mexico & Central America, Brazil and the
Southern Cone to South America. Two places have new neighbours (`place_edges` under `long`):
North America with Western Europe, Mexico & Central America, East Asia and Oceania; Oceania with
Southeast Asia, North America and South America. A game that uses the long vocabulary needs these
regions (and the `oceania` continent) in its own configuration.

### Curated corrections

The rules above get some works wrong. A curator who checks a work against its museum's record can
correct its tags in the game's `overrides.tsv` (Wunderkammer's `data/overrides.tsv`): one row per
work and field, with the value the rules gave, the source of the correction and its reason. The
builder applies the rows over the mapping in the map and write stages, so a rebuild keeps them, and
`--stage relabel` rewrites the outputs with them without the cache. Only tags and a work's
representative year are corrected; titles, makers and dates stay the museum's words. Wunderkammer's
first 66 rows come from the curation of its tabletop edition. The counts below include them, so a
few values sit just past the selection's caps.

## Images

Images are downloaded small where the source allows it (the Met's `primaryImageSmall`, IIIF at
400 px for the AIC and the Rijksmuseum, a 400 px Commons thumbnail), kept in the cache, and turned
by `sharp` into WebP: at most 320 px on the long side, never enlarged, transparent areas flattened
on white, quality 85 at effort 6, stepping down by 10 (to 45 at most) if a busy picture comes out
over 32 KB. An image under 150 px on its long side is rejected.

## Final counts

The tables below are written by the builder at the end of every build (`docs/data/dataset.txt`
holds the same counts as plain text).

<!-- counts:start -->
Built 2026-12-22: **3482 works**, 2000 in the classic set and 1482 in the modern set (1100 with images, 382 data-only). Sources: Art Institute of Chicago 923, The Metropolitan Museum of Art 1954, Rijksmuseum 109, Wikidata and Wikimedia Commons 496.
Images: 3100 files, 37.7 MB in total, 12.5 KB on average; artworks.json: 2.46 MB; artworks-long.json: 4.27 MB; raw records: 7.5 MB.

| Reference | Works |
| --- | ---: |
| `qid` | 1764 |
| `accession` | 3408 |
| `museum_url` | 223 |
| `maker_qid` | 1197 |
| `maker_ulan` | 1025 |
| `maker_viaf` | 1089 |

### Provenance counts

| Provenance | Classic | Modern | All |
| --- | ---: | ---: | ---: |
| the source's provenance text | 429 | 288 | 717 |
| credit line only | 1335 | 1014 | 2349 |
| flag `colonial-era-acquisition` | 1 | 1 | 2 |
| flag `wartime-displacement` | 1 | 1 | 2 |
| flag `excavated` | 1 | 0 | 1 |
| flag `restituted` | 0 | 2 | 2 |
| flag `unknown-gaps` | 3 | 6 | 9 |
| claim `benin-1897` | 1 | 1 | 2 |

### Type counts

| Value | Label | Classic | Modern, images | Modern, data-only |
| --- | ---: | ---: | ---: | ---: |
| `painting` | Painting | 285 | 165 | 60 |
| `sculpture` | Sculpture | 305 | 78 | 52 |
| `drawing` | Drawing & print | 108 | 119 | 33 |
| `textile` | Textile | 126 | 86 | 60 |
| `ceramic` | Ceramics & glass | 300 | 51 | 31 |
| `metalwork` | Metalwork & jewellery | 162 | 53 | 10 |
| `coin` | Coin & medal | 117 | 46 | 2 |
| `book` | Manuscript & book | 271 | 80 | 7 |
| `instrument` | Musical instrument | 58 | 61 | 31 |
| `naturalia` | Natural specimen | 34 | 24 | 0 |
| `scientific` | Scientific object | 78 | 41 | 0 |
| `arms` | Arms & armour | 156 | 55 | 5 |
| `photograph` | Photograph | 0 | 138 | 48 |
| `poster` | Poster | 0 | 54 | 4 |
| `design` | Furniture & design | 0 | 49 | 39 |

### Culture counts

| Value | Label | Classic | Modern, images | Modern, data-only |
| --- | ---: | ---: | ---: | ---: |
| `dutch` | Dutch | 79 | 34 | 10 |
| `flemish` | Flemish | 77 | 33 | 12 |
| `italian` | Italian | 91 | 81 | 23 |
| `french` | French | 119 | 88 | 32 |
| `german` | German & Central European | 163 | 88 | 32 |
| `spanish` | Spanish & Portuguese | 84 | 45 | 13 |
| `british` | British | 60 | 86 | 32 |
| `byzantine` | Byzantine & Orthodox | 92 | 20 | 0 |
| `greek` | Greek | 81 | 0 | 0 |
| `roman` | Roman & Etruscan | 84 | 0 | 0 |
| `egyptian` | Egyptian | 85 | 0 | 0 |
| `near-eastern` | Ancient Near Eastern | 87 | 0 | 0 |
| `islamic` | Islamic (Arab lands) | 98 | 38 | 11 |
| `persian` | Persian | 99 | 37 | 7 |
| `ottoman` | Ottoman | 78 | 35 | 2 |
| `indian` | Indian & Mughal | 98 | 41 | 15 |
| `chinese` | Chinese | 94 | 40 | 14 |
| `japanese` | Japanese | 90 | 46 | 32 |
| `korean` | Korean | 58 | 30 | 8 |
| `southeast-asian` | Southeast Asian | 70 | 37 | 2 |
| `african` | Benin & African | 61 | 41 | 32 |
| `mesoamerican` | Aztec & Maya | 70 | 1 | 0 |
| `andean` | Andean | 82 | 7 | 0 |
| `american` | American | 0 | 88 | 32 |
| `native-american` | Native North American | 0 | 37 | 9 |
| `latin-american` | Latin American | 0 | 54 | 32 |
| `russian` | Russian & Soviet | 0 | 58 | 12 |
| `oceanic` | Oceanic & Australian | 0 | 35 | 20 |

### Era counts

| Value | Label | Classic | Modern, images | Modern, data-only |
| --- | ---: | ---: | ---: | ---: |
| `antiquity` | Antiquity | 344 | 0 | 0 |
| `late-antiquity` | Late Antiquity | 141 | 0 | 0 |
| `middle-ages` | Middle Ages | 419 | 0 | 0 |
| `renaissance` | Renaissance | 457 | 0 | 0 |
| `baroque` | Baroque | 438 | 0 | 0 |
| `early-18th` | 18th century | 201 | 0 | 0 |
| `enlightenment` | Enlightenment & Revolution | 0 | 286 | 0 |
| `19th-century` | 19th century | 0 | 440 | 0 |
| `turn-of-century` | Turn of the century | 0 | 328 | 0 |
| `interwar` | Wars & interwar | 0 | 46 | 93 |
| `postwar` | Postwar | 0 | 0 | 118 |
| `contemporary` | Contemporary | 0 | 0 | 171 |

### Place counts

| Value | Label | Classic | Modern, images | Modern, data-only |
| --- | ---: | ---: | ---: | ---: |
| `western-europe` | Western Europe | 301 | 220 | 88 |
| `central-europe` | Central & Northern Europe | 205 | 153 | 43 |
| `southern-europe` | Southern Europe | 302 | 133 | 35 |
| `near-east` | Near East & Anatolia | 278 | 54 | 10 |
| `persia` | Persia & Central Asia | 145 | 40 | 7 |
| `south-asia` | South Asia | 98 | 41 | 15 |
| `southeast-asia` | Southeast Asia | 70 | 37 | 2 |
| `east-asia` | East Asia | 242 | 116 | 54 |
| `north-africa` | Egypt & North Africa | 130 | 32 | 3 |
| `sub-saharan-africa` | Sub-Saharan Africa | 61 | 42 | 32 |
| `mesoamerica` | Mexico & Central America | 81 | 32 | 9 |
| `south-america` | South America | 87 | 41 | 22 |
| `north-america` | North America | 0 | 124 | 42 |
| `oceania` | Oceania | 0 | 35 | 20 |

### Subject counts

| Value | Label | Classic | Modern, images | Modern, data-only |
| --- | ---: | ---: | ---: | ---: |
| `portrait` | Portrait | 118 | 125 | 39 |
| `landscape` | Landscape | 104 | 78 | 25 |
| `myth` | Myth & legend | 140 | 47 | 15 |
| `religion` | Religion | 398 | 97 | 25 |
| `everyday` | Everyday life | 200 | 253 | 120 |
| `nature` | Nature | 245 | 105 | 27 |
| `power` | Power & war | 323 | 147 | 23 |
| `still-life` | Still life | 69 | 40 | 14 |
| `ornament` | Ornament | 189 | 79 | 51 |
| `learning` | Learning | 214 | 114 | 23 |
| `abstraction` | Abstraction | 0 | 15 | 20 |

### Material counts

| Value | Label | Classic | Modern, images | Modern, data-only |
| --- | ---: | ---: | ---: | ---: |
| `paint` | Paint | 261 | 162 | 58 |
| `paper` | Paper & ink | 282 | 216 | 45 |
| `parchment` | Parchment | 96 | 27 | 0 |
| `stone` | Stone & jade | 115 | 31 | 9 |
| `bronze` | Bronze & copper | 193 | 56 | 15 |
| `gold` | Gold | 99 | 35 | 0 |
| `silver` | Silver | 108 | 47 | 11 |
| `iron` | Iron & steel | 115 | 41 | 19 |
| `wood` | Wood & lacquer | 65 | 108 | 55 |
| `clay` | Clay & porcelain | 308 | 49 | 29 |
| `glass` | Glass & enamel | 93 | 30 | 12 |
| `cloth` | Silk & cloth | 141 | 95 | 61 |
| `ivory` | Ivory & bone | 64 | 34 | 0 |
| `natural` | Shell, horn & coral | 60 | 31 | 1 |
| `photo` | Photographic print | 0 | 138 | 48 |
| `plastic` | Plastics & synthetics | 0 | 0 | 19 |

<!-- counts:end -->

## Rebuilding and extending

The modern set is built after the classic one, by the same builder with `--set long`; it reads the
classic set from `artworks.json` and writes both files, the images, the raw records, the exports,
the credits and the stats (a classic build likewise keeps the modern set it finds in
`artworks-long.json`):

```sh
node build.mjs --set long --out ../../../wunderkammer/data --cache /path/to/dataset-cache --target 1100 --data-target 400
node check.mjs ../../../wunderkammer/data/artworks.json   # checks artworks-long.json beside it too
node --test mapping.test.mjs provenance.test.mjs
```

From `tools/dataset/`, with Node 22:

```sh
npm install
node build.mjs --out ../../../wunderkammer/data --cache /path/to/dataset-cache --target 2000
node check.mjs ../../../wunderkammer/data/artworks.json
node --test mapping.test.mjs
```

Builds are incremental. Everything downloaded stays in the cache (API answers, the Met's CSV,
original images) and existing `img/*.webp` files are reused, so a rerun asks the network only for
what it does not have. The select stage keeps every work of the existing `artworks.json` (as long
as it still maps) and adds new works up to `--target`; the earlier works are never reshuffled. To
grow the set to 3,000:

```sh
node build.mjs --out ../../../wunderkammer/data --cache /path/to/dataset-cache --target 3000
```

`--new-images` limits which works may need a new image: `all` (the default), `fast` (any source but
the Met, whose API allows about one request a second, so a thousand new Met works take about 20
minutes) or `none` (only works whose WebP already exists). `--fresh` ignores the previous
`artworks.json` and selects from scratch. Stages can be rerun alone with
`--stage fetch|map|select|write`; the same cache and the same `--built` date give the same output.
The current set was built with `--target 2000 --new-images fast`: its Met works are those whose
images had already been downloaded when the build was cut short; the next `--target` run with
`--new-images all` adds Met works again.
