// From the sources' own words to the fixed vocabulary. Every source record arrives with the same
// loose `hints` (kind: object names and classifications; culture: culture, nationality, style;
// place: country, region, city; subject: tags, depicts, genre; material: material labels) plus its
// title, medium, department and dates. The tables below turn those into exactly one value per
// facet (type, culture, era, place, subject, material) of vocabulary.json, or into a reason to
// drop the record. They are plain ordered lists of [vocabulary id, regular expression]: the first
// rule that matches wins, so specific rules come before general ones. Text is lower-cased and
// stripped of accents before matching. docs/pages/data.md describes the same tables in prose.
import { readFile } from 'node:fs/promises';
import { provenanceOf } from './provenance.mjs';

/** The first year of the long set: works made after the classic set's 1750. */
export const LONG_FROM = 1751;

/**
 * Reads vocabulary.json into { facets: {facet: [ids]}, labels, eras, raw, set }. With set 'long',
 * each facet's values are the classic ones followed by the additions under "long" (and so are the
 * place edges); with 'classic' (the default) the additions are left out, so the classic vocabulary
 * stays exactly as it was.
 */
export async function loadVocabulary(file, set = 'classic') {
  const { long = {}, ...base } = JSON.parse(await readFile(file, 'utf8'));
  const raw = { ...base };
  if (set === 'long') for (const [k, v] of Object.entries(long)) if (k !== '_doc') raw[k] = [...(base[k] || []), ...v];
  const names = ['type', 'culture', 'era', 'place', 'subject', 'material'];
  const facets = Object.fromEntries(names.map((f) => [f, raw[f].map((v) => v[0])]));
  const labels = Object.fromEntries(names.map((f) => [f, Object.fromEntries(raw[f].map((v) => [v[0], v[1]]))]));
  return { facets, labels, eras: raw.era.map(([id, , from, to]) => ({ id, from, to })), raw, names, set };
}

/** Lower case, no accents, single spaces. */
export const norm = (s) =>
  String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const first = (rules, text, year) => {
  for (const [id, re, from = -Infinity, to = Infinity] of rules) if (year >= from && year <= to && re.test(text)) return id;
  return null;
};

/** Like first(), but the rule whose match starts earliest in the text wins ("English, born
 *  Netherlands" is English); rule order only breaks ties. */
const earliest = (rules, text, year) => {
  let best = null, at = Infinity;
  for (const [id, re, from = -Infinity, to = Infinity] of rules) {
    if (year < from || year > to) continue;
    const m = re.exec(text);
    if (m && m.index < at) (best = id), (at = m.index);
  }
  return best;
};

// ---------------------------------------------------------------------------------------------
// Era: from the representative year, with the ranges in vocabulary.json.

export function eraOf(year, vocab) {
  return vocab.eras.find((e) => year >= e.from && year <= e.to)?.id ?? null;
}

// ---------------------------------------------------------------------------------------------
// Type: first the object's name/classification (kind), then the department, then the medium.

const VESSEL = /\b(vases?|jars?|bowls?|cups?|dish(es)?|plates?|platters?|ewers?|jugs?|pitchers?|bottles?|flasks?|beakers?|goblets?|tankards?|basins?|box(es)?|caskets?|trays?|vessels?|containers?|teapots?|tea bowl|tea caddy|incense burner|censers?|lamps?|candlesticks?|salt ?cellars?|spoons?|forks?|ladles?|tureens?|chargers?|sauceboats?|pots?|cauldrons?|buckets?|situla|ritual vessel|ding|gui|hu|zun|jue|gu|you|lei|fang ?yi|amphora|amphoriskos|kylix|krater|lekythos|hydria|oinochoe|pyxis|aryballos|alabastron|skyphos|kantharos|stamnos|pelike|psykter|rhyton|loutrophoros|lebes|dinos|phiale|askos|kyathos|olpe|chous|lid|cover|stand|bowl and cover|mug|cruet|saucer|tazza|albarello|drug jar|vasque|ewer and basin|ink ?stone|water dropper|brush ?pot|brush washer|snuff bottle|inkwell|pen box|pen ?case|mirror|comb|fan|spittoon|kendi|jarlet|ampulla|pilgrim flask|coffee ?pot|chocolate ?pot|caster|sugar bowl|porringer|cann|dram cup|wine cup|wine jar|storage jar|cosmetic|unguentarium|kohl|toilet box)\b/;

const TYPE_KIND = [
  ['naturalia', /\b(nautilus|coconut|ostrich egg|bezoar|coco[- ]de[- ]mer|seychelles nut|narwhal|fossils?|meteorites?|specimens?|minerals?|herbarium|turbo shell|shell cup|coral branch)\b/],
  ['scientific', /\b(astrolabes?|globes?|armillary|sundials?|dials?|quadrants?|sextants?|octants?|compass(es)?|telescopes?|microscopes?|orrery|nocturnal|clocks?|watch(es)?|timepieces?|horolog\w*|scientific|surveying|calculating|slide rule|sector|planisphere|torquetum|theodolite|hourglass|equatorium|measuring instrument|astronomical|navigational|level|scales? and weights|balance)\b/],
  ['metalwork', /^plaquettes?\b/],
  ['coin', /\b(coins?|medals?|medallions?|tetradrachm|didrachm|drachm|drachma|denarius|aureus|solidus|stater|dinar|dirham|obol|sestertius|tremissis|follis|ducat|florin|thaler|taler|jetons?|mohur|rupee|tanka|cash coin|numismatic\w*)\b/],
  ['arms', /\b(armou?r|helmets?|swords?|daggers?|guns?|pistols?|muskets?|rifles?|arquebus|harquebus|crossbows?|shields?|halberds?|partisan|glaive|spears?|lances?|pikes?|axe|war hammer|maces?|cuirass|breastplate|backplate|gauntlets?|greaves?|vambrace|pauldron|gorget|tassets?|burgonet|morion|sallet|armet|bascinet|chanfron|shaffron|saddle|stirrups?|spurs?|bows?|arrows?|arrowheads?|quiver|katana|tachi|wakizashi|tanto|tsuba|kozuka|kogai|menuki|fuchi|kashira|sword guard|sword fittings?|scabbard|sheath|powder flask|priming flask|powder horn|kris|keris|shamshir|yatagan|kard|jambiya|khanjar|tulwar|talwar|mail|brigandine|cannon|firearms?|wheellock|flintlock|matchlock|edged weapons?|weapons?|arms|rondel|poniard|stiletto|rapier|falchion|scimitar|sabre|saber|cinquedea|buckler|targe|chamfron)\b/],
  ['instrument', /\b(musical instruments?|chordophone|aerophone|idiophone|membranophone|lutes?|guitars?|violins?|viola|viols?|violoncello|cello|harpsichords?|virginals?|spinet|clavichord|pianoforte|organ|flutes?|recorders?|oboe|shawm|bassoon|clarinet|cornett?o?|trumpets?|sackbut|trombone|serpent|bagpipes?|drums?|tambourine|harps?|zithers?|koto|qin|guqin|pipa|biwa|shamisen|sitar|vina|veena|sarangi|rebab|kamancheh|oud|cittern|mandolin|mandora|theorbo|hurdy-gurdy|lyre|kithara|sistrum|rattle|whistle|ocarina|gong|chimes?|clappers?|castanets?|cymbals?|sheng|panpipes?|syrinx|slit gong|kettledrum|horn \(aerophone\)|hand ?bells?|bells?(?![- ]?(krater|shaped|beaker|salpinx)))\b/],
  ['book', /\b(manuscripts?|codex|codices|books?|folio|leaf from|page from|leaves from|bifolium|psalter|book of hours|missal|gospels?|qur'?an|koran|bible|antiphonary|antiphonal|gradual|breviary|sutra|illuminated|illumination|incunabul\w*|treatise|atlas|choir ?book|cutting from|text page|calligraph\w* (page|album)|cuneiform( tablet| cylinder| cone| prism)?|clay[- ]tablets?\w*|papyrus|papyri|ostrakon|ostracon|writing tablet)\b/],
  ['textile', /\b(textiles?|tapestry|tapestries|carpets?|rugs?|embroider\w*|needlework|lace|lacework|velvet|brocade|damask|costumes?|robes?|kimono|kosode|uchikake|kesa|garments?|tunics?|mantles?|cope|chasuble|dalmatic|vestments?|samplers?|quilts?|coverlets?|hanging(?! scroll)|cushion cover|sash|shawls?|turbans?|caps?|hats?|gloves?|shoes?|purses?|bags?|woven|weaving|tablet weaving|kerchief|apron|bodice|dress|jacket|coat|waistcoat|stockings?|veil|banners?|cloth|fabric|bedcover|panel \(textile\)|loom width|ikat|batik|chintz|palampore|rumal|patka|furnishing fabric|border)\b/],
  ['painting', /\b(paintings?|panel painting|frescoe?s?|portrait miniatures?|miniature paintings?|miniature portraits?|hanging scroll|handscroll|hand scroll|album leaf|fan painting|icons?|thangka|tangka|altarpieces?|triptych|diptych|polyptych|predella|folding screens?|byobu|screen|oil sketch|portrait miniature|painted panel)\b/],
  ['drawing', /\b(drawings?|prints?|etchings?|engravings?|woodcuts?|woodblock|mezzotint|aquatint|lithograph|ukiyo-e|chiaroscuro woodcut|sketch(es)?|ornament print|book illustration|broadside|maps?|surimono|nishiki-e|stencil|counterproof)\b/],
  ['sculpture', /\b(sculptures?|statues?|statuettes?|figures?|figurines?|busts?|reliefs?|plaques?|stelae?|steles?|heads?|torsos?|carvings?|netsuke|okimono|masks?|effig(y|ies)|idols?|ushabti|shabti|shawabti|sarcophag\w*|capitals?|corbels?|crucifix|reliquary bust|groups?|cameos?|intaglios?|seals?|amulets?|scarabs?|portrait head|funerary model|model of|tomb figure|sphinx|lion|horse|deity|bodhisattva|buddha|retable|altar frontal|architectural element|finial)\b/],
];

const TYPE_DEPT = [
  ['arms', /arms and armor/],
  ['instrument', /musical instruments/],
  ['drawing', /drawings and prints|prints and drawings/],
  ['textile', /^textiles$|costume institute/],
  ['painting', /european paintings|painting and sculpture of europe/],
  ['book', /libraries|ryerson/],
];

const CERAMIC_CLASS = /\b(ceramics?|porcelain|stoneware|earthenware|faience|maiolica|majolica|pottery|vases|glass|glassware|tiles?|delftware|celadon|lusterware|lustreware|terracotta vessel)\b/;
const METAL_CLASS = /\b(metal-\w+|metal|ornaments?|weights?|ritual staff|staff|metalwork|gold and silver|goldsmith\w*|silver|jewelry|jewellery|jewel|rings?|brooch(es)?|pendants?|necklaces?|earrings?|ear ornaments?|nose ornaments?|bracelets?|armlets?|anklets?|fibula|buckles?|hairpins?|clasps?|chains?|torque|torc|diadem|crowns?|tiara|enamels?|chalice|ciborium|monstrance|reliquar(y|ies)|censer|thurible|aquamanile|salver|bronzes?|brass|copper|pewter|ironwork|locks?|keys?|belt|girdle)\b/;

// A natural object, named as such: the specimen is the point (a shell cup, not a shell inlay).
const NATURAL_ANY = /\b(shells?|nautilus|coconut|ostrich|eggs?|coral|horn|bezoar|tusk|conch|cowrie|bivalvia|gastropoda|mother-of-pearl|seychelles|coco de mer|meteorite|fossil)\b/;
const CARVING = /\b(inlays?|plaques?|pendants?|ornaments?|beads?|buttons?|amulets?|discs?|disks?|figures?|figurines?|carved|reliefs?|cameos?|earflares?|necklaces?|bracelets?|rings?)\b/;
const NATURALIA_MEDIUM = /\b(rhinoceros horn|nautilus|coconut|ostrich egg|coral|bezoar|narwhal|turbo shell|turban shell|conch|seychelles nut|coco de mer)\b/;
const NATURALIA_TITLE = /\b(nautilus|coconut|ostrich|egg|bezoar|coral|shell|shells|seychelles|coco[- ]de[- ]mer|narwhal|tusk|horn cup|rhinoceros horn|turban shell|turbo|conch|cowrie|pearl oyster)\b/;

// ---------------------------------------------------------------------------------------------
// Material: the main material is the first material named in the medium text ("Silver, partly
// gilt" is silver, "Steel, gold, wood" is iron), with the type deciding a few cases outright.

const MATERIAL_WORDS = [
  ['parchment', /\b(parchment|vellum)\b/],
  ['paint', /\b(oil|oils|tempera|fresco|gouache|distemper|encaustic|acrylic|oil paint)\b/],
  ['paper', /\b(paper|ink|woodblock print|engraving|etching|graphite|chalk|charcoal|pen and|watercolou?r|bistre|metalpoint|silverpoint)\b/],
  ['stone', /\b(marble|limestone|sandstone|granite|basalt|alabaster|jade|nephrite|jadeite|serpentine|serpentinite|steatite|soapstone|schist|phyllite|diorite|granodiorite|quartz|quartzite|rock crystal|chalcedony|agate|carnelian|jasper|lapis lazuli|lapis|obsidian|greywacke|graywacke|calcite|travertine|porphyry|gneiss|stone|hardstone|onyx|amethyst|garnet|emerald|ruby|sapphire|turquoise|malachite|chlorite|anhydrite|gypsum|tuff|andesite|flint|chert|hematite|haematite|slate|breccia|dolerite|gabbro|marl|stucco|plaster|lignite|jet)\b/],
  ['bronze', /\b(bronze|copper|brass|leaded bronze|copper alloy|cupreous|latten|gilt-bronze)\b/],
  ['gold', /\b(gold|electrum|tumbaga)\b/],
  ['silver', /\b(silver|billon|silver-gilt)\b/],
  ['iron', /\b(iron|steel|wrought iron|cast iron)\b/],
  ['wood', /\b(wood|wooden|oak|walnut|boxwood|limewood|lime|linden|pine|poplar|cedar|ebony|mahogany|pearwood|fruitwood|beech|cypress|cherry|teak|lacquer|lacquered|bamboo|cane|rattan|maple|spruce|fir|rosewood|palisander|kingwood|satinwood|tulipwood|larch|juniper|sycamore|hornbeam|sandalwood|chestnut|elm|willow|birch|yew|olivewood|hinoki|cryptomeria|katsura)\b/],
  ['clay', /\b(terracotta|terra cotta|earthenware|stoneware|porcelain|faience|clay|ceramic|maiolica|majolica|tin-glazed|soft-paste|hard-paste|pottery|fritware|stonepaste|frit|celadon|biscuit|delftware|redware|creamware|slip|slipware|glazed|unglazed)\b/],
  ['glass', /\b(glass|enamel|enamels|enameled|enamelled|cloisonne|champleve|plique)\b/],
  ['cloth', /\b(silk|silks|wool|woolen|woollen|cotton|linen|velvet|satin|damask|brocade|taffeta|felt|hemp|ramie|bast|bark cloth|tapa|tapestry|embroider\w*|camelid|alpaca|feathers?|leather|canvas|textile|thread|yarn|flax)\b/],
  ['ivory', /\b(ivory|bone|bones|walrus|antler|tusk|tooth|teeth|whalebone|hippopotamus)\b/],
  ['natural', /\b(shell|shells|nautilus|mother-of-pearl|mother of pearl|nacre|pearls?|coral|tortoiseshell|turtle shell|horn|rhinoceros horn|ostrich egg|egg|coconut|amber|bezoar|seychelles nut|coco de mer|gourd|calabash|meteorite|fossil)\b/],
];

// After 1750 (the long set) a few more words, and two more materials: photographic prints are
// their own (see mapMaterial), and plastics. These rules never apply to the classic set.
const MATERIAL_WORDS_LONG = [
  ['plastic', /\b(plastics?|acrylic sheet|plexiglas\w*|perspex|lucite|polyester|polyethylene|polypropylene|polyurethane|polystyrene|polycarbonate|polyvinyl\w*|pvc|vinyl|fiberglass|fibreglass|fiber-reinforced|epoxy|bakelite|celluloid|nylon|latex|rubber|foam|melamine|formica|synthetic resin|resin)\b/],
  ['stone', /\b(concrete|cement|terrazzo)\b/],
  ['iron', /\b(stainless steel|tubular steel|chrome-plated steel|chromed steel)\b/],
];

/** The material named first in a text, or null; `long` adds the rules of the long set. */
function pickMaterial(t, long = false) {
  let best = null, at = Infinity;
  for (const [id, re] of long ? [...MATERIAL_WORDS_LONG, ...MATERIAL_WORDS] : MATERIAL_WORDS) {
    const m = re.exec(t);
    if (m && m.index < at) (best = id), (at = m.index);
  }
  return best;
}

/** The main material from medium and material hints; `type` settles a few cases. `year` (the
 *  work's representative year) turns on the long set's rules after 1750. */
export function mapMaterial(rec, type, year = -Infinity) {
  const long = year >= LONG_FROM;
  if (type === 'photograph') return 'photo';
  if (type === 'poster') return 'paper';
  const medium = norm(rec.medium);
  const extra = norm((rec.hints?.material || []).join(', '));
  const text = medium || extra;
  const has = (id) => MATERIAL_WORDS.find((m) => m[0] === id)[1].test(text);
  if (type === 'painting') {
    if (/\bink on paper\b/.test(text)) return 'paper';
    if (/\bink on silk\b/.test(text)) return 'cloth';
    return 'paint';
  }
  if (type === 'drawing') return has('parchment') ? 'parchment' : 'paper';
  if (type === 'book') {
    if (has('parchment')) return 'parchment';
    const b = pickMaterial(text, long);
    return !b || b === 'paint' ? 'paper' : b; // a silk sutra cover is cloth, a tablet clay
  }
  if (type === 'textile') return 'cloth';
  const pick = (t) => pickMaterial(t, long);
  // "Canvas" and "panel" only mean paint/wood on paintings; elsewhere ignore paint words.
  let m = pick(text) || pick(extra);
  if (m === 'paint' || m === 'paper') {
    const rest = pick(text.replace(MATERIAL_WORDS.find((x) => x[0] === m)[1], ' '));
    if (rest && type !== 'drawing' && type !== 'book') m = rest;
  }
  // Leather cases and textile linings are not what a watch or an armour is made of.
  if (m === 'cloth' && type) {
    const rest = pick(text.replace(MATERIAL_WORDS.find((x) => x[0] === 'cloth')[1], ' ').replace(/\b(leather|canvas|textile|silk|velvet)\w*/g, ' '));
    if (rest && rest !== 'paint' && rest !== 'paper') m = rest;
  }
  if (type === 'naturalia' && (!m || m === 'silver' || m === 'gold' || m === 'bronze')) {
    // Mounted naturalia: the shell, nut or egg is the point, not the mount.
    if (/nautilus|shell|coconut|egg|coral|horn|bezoar|nut\b/.test(norm(rec.title) + ' ' + text)) return 'natural';
  }
  return m;
}

// The long set's own types: photographs (by name, department or process), posters, and furniture
// and design. They are tried first, and only for works made after 1750.
const PHOTO_KIND = /\b(photographs?|photography|photographic|daguerreotypes?|ambrotypes?|tintypes?|ferrotypes?|calotypes?|cyanotypes?|carte[- ]de[- ]visite|cartes de visite|cabinet cards?|stereographs?|stereoviews?|stereo ?cards?|autochromes?|photogravures?|photo albums?)\b/;
const PHOTO_MEDIUM = /^(albumen|salted paper|gelatin silver|gelatin dry plate|platinum|palladium|daguerreotype|ambrotype|tintype|calotype|cyanotype|collodion|autochrome|chromogenic|dye transfer|inkjet print|pigment print|silver dye bleach|woodburytype|carbon print|gum bichromate|photogravure|waxed paper negative|glass negative|gelatin silver print|photograph)\b/;
const POSTER = /\b(posters?|affiches?|plakat)\b/;
const DESIGN_KIND = /\b(furniture|chairs?|armchairs?|side chairs?|rocking chairs?|stools?|sofas?|settees?|couch|tables?|desks?|secretary|bookcases?|cabinets?|wardrobes?|chests? of drawers|commodes?|bureaus?|beds?|lamps?|lighting|chandeliers?|lighting fixtures?|wallpapers?|architectural models?|architecture model|maquettes?|industrial design|product design|radios?|telephones?|typewriters?|televisions?|appliances?|automobiles?|bicycles?|design objects?)\b/;

function longType(rec, kind, dept, title, medium) {
  if (PHOTO_KIND.test(kind) || PHOTO_MEDIUM.test(medium) || (/\bphotograph/.test(dept) && !/\b(video|film|digital video)\b/.test(kind + ' ' + medium))) return 'photograph';
  if (POSTER.test(kind) || (POSTER.test(title) && /\b(lithograph|offset|screenprint|print|paper)\b/.test(medium))) return 'poster';
  if (DESIGN_KIND.test(kind) && !/\b(paintings?|drawings?|prints?|photographs?|sword|arms|armou?r)\b/.test(kind)) return 'design';
  return null;
}

/** The type, or null. `year` (the representative year) turns on the long set's types after 1750. */
export function mapType(rec, year = -Infinity) {
  const kind = norm((rec.hints?.kind || []).join(' | '));
  const dept = norm(rec.hints?.dept);
  const title = norm(rec.title);
  const medium = norm(rec.medium);
  if (year >= LONG_FROM) {
    const t = longType(rec, kind, dept, title, medium);
    if (t) return t;
  }
  // Naturalia, mounted or not: a shell, nut, egg, horn or coral named in the title and present in
  // the medium (a silver egg cup or a terracotta jar painted with nautiluses is not one), or a
  // rhinoceros horn, nautilus, coconut, ostrich egg or coral object that is not a small carving.
  const flat = /\b(prints?|drawings?|paintings?|engravings?|etchings?|textiles?|manuscripts?|books?|folio)\b/.test(kind);
  const stuff = medium + ' ' + norm((rec.hints?.material || []).join(' '));
  if (!flat && NATURALIA_TITLE.test(title) && NATURAL_ANY.test(stuff)) return 'naturalia';
  if (!flat && pickMaterial(medium) === 'natural' && NATURALIA_MEDIUM.test(medium) && !CARVING.test(title)) return 'naturalia';
  // Oil, tempera or distemper on canvas or panel is a painting, whatever the object is called.
  if (/^(oil|tempera|distemper)\b.*\bon (canvas|wood|panel|copper|slate|linen|poplar|oak)\b/.test(medium)) return 'painting';
  // The name decides (naturalia .. sculpture), except that a "garment" carved in stone is no textile.
  const main = pickMaterial(medium);
  for (const [id, re] of TYPE_KIND) {
    if (!re.test(kind)) continue;
    if (id === 'textile' && main && !['cloth', 'paper'].includes(main)) continue;
    if (id === 'painting' && main && ['stone', 'bronze', 'gold', 'silver', 'iron', 'clay', 'ivory'].includes(main)) continue;
    return id;
  }
  let t;
  t = first(TYPE_DEPT, dept, 0);
  if (t) return t;
  if (CERAMIC_CLASS.test(kind) && !/bronze|silver|gold/.test(kind)) {
    const m = mapMaterial(rec, null, year);
    if (m === 'clay' || m === 'glass' || !m) return 'ceramic';
  }
  if (METAL_CLASS.test(kind) || VESSEL.test(kind) || CERAMIC_CLASS.test(kind)) {
    const m = mapMaterial(rec, null, year);
    if (m === 'clay' || m === 'glass') return 'ceramic';
    if (['bronze', 'gold', 'silver', 'iron'].includes(m)) return 'metalwork';
    if (m === 'natural' && (NATURALIA_TITLE.test(title) || (NATURALIA_MEDIUM.test(medium) && !CARVING.test(title)))) return 'naturalia';
    if (m === 'ivory' || m === 'natural') return 'sculpture'; // carved ivory and shell: saltcellars, caskets, inlays
    return null; // wood and stone vessels: no fitting type
  }
  // Last resort: the medium alone.
  if (/^(oil|tempera|fresco|distemper)\b|^(ink and )?colou?rs? on (silk|paper)|^ink on (silk|paper)|opaque watercolou?r/.test(medium) && !/print|book|manuscript/.test(kind)) return 'painting';
  if (/^(etching|engraving|woodcut|mezzotint|aquatint|woodblock print|pen and|black chalk|red chalk|graphite)/.test(medium)) return 'drawing';
  if (/^(marble|limestone|sandstone|granite|alabaster|terracotta)\b/.test(medium) && /\b(figure|head|relief|statue|bust|god|goddess|king|buddha)\b/.test(title)) return 'sculpture';
  return null;
}

// ---------------------------------------------------------------------------------------------
// Culture. Rules with a year range apply only to works dated inside it (so "Italy" before 600 is
// Roman, after it Italian). The culture-like hints are tried first, then the place hints.

const C_CLASSIC = [
  ['german', /\bholy roman\b/],
  ['byzantine', /\b(georgian)\b/, -Infinity, 1713],
  ['byzantine', /\b(byzantine|post-byzantine|russian|russia|muscov\w*|novgorod|pskov|armenian|armenia|serbian|bulgarian|cretan|orthodox|slavonic|syriac|moldavian|wallachian|ruthenian)\b/],
  ['egyptian', /\b(coptic|egyptian|egypt|ptolemaic|pharaonic|kushite|napatan|meroitic|nubian|nubia|fayum)\b/, -Infinity, 640],
  ['islamic', /\b(islamic|mamluk|fatimid|abbasid|umayyad|ayyubid|nasrid|almohad|almoravid|zirid|marinid|hafsid|moorish|ghaznavid|ghurid|artuqid|zangid|rasulid|tulunid|arab|arabic|arabian|yemeni|yemen|syrian|syria|iraqi|iraq|moroccan|morocco|tunisian|tunisia|algerian|algeria|maghreb\w*|hispano-islamic|andalus\w*|egyptian|egypt|cairo|damascus|baghdad|aleppo|mosul|raqqa|levant\w*|north african?)\b/, 641],
  ['persian', /\b(safavid|timurid|ilkhanid|jalayirid|injuid|muzaffarid|qajar|zand|afsharid|samanid|buyid|seljuq|seljuk|saljuq|khwarazm\w*|bukhara|samarqand|samarkand|herat|isfahan|tabriz|shiraz|kashan|nishapur|uzbek\w*|shaybanid|sogdian|sogdiana|khorasan|khurasan|transoxiana|afghan\w*|uzbekistan|turkmenistan|tajik\w*)\b/],
  ['persian', /\b(persian|persia|iran|iranian)\b/, 650],
  ['ottoman', /\b(ottoman|turkish|turkey|iznik|istanbul|bursa|turkman|turkmen|anatolia|anatolian)\b/, 1300],
  ['ottoman', /\bconstantinople\b/, 1453],
  ['near-eastern', /\b(assyrian|babylonian|sumerian|akkadian|mesopotamia|mesopotamian|elamite|proto-elamite|hittite|urartian|urartu|achaemenid|parthian|sasanian|sassanian|phoenician|canaanite|luristan|bactria|bactrian|south arabian|sabaean|qatabanian|nabataean|palmyrene|syro-hittite|neo-hittite|hurrian|mitanni|kassite|old babylonian|neo-assyrian|neo-babylonian|ur iii|early dynastic|uruk|jemdet nasr|ubaid|halaf|amlash|marlik|hasanlu|dilmun|levantine|israelite|aramaean|ancient near east\w*|scythian|median|ziwiye|iran|iranian|persian|persia|anatolia|anatolian|syria|syrian|iraq|levant|arabia|arabian|yemen|jordan|israel|palestine|lebanon|turkey|caucasus)\b/, -Infinity, 649],
  ['egyptian', /\b(egyptian|egypt|thebes|memphis|saqqara|giza|amarna|abydos|lahun|lisht|deir el-bahri|hierakonpolis)\b/, -Infinity, 640],
  ['greek', /\b(greek|greece|attic|athens|athenian|corinthian|corinth|boeotian|boeotia|laconian|sparta|euboean|east greek|ionian|ionia|cycladic|minoan|mycenaean|helladic|hellenistic|cypriot|cypro-\w+|cyprus|south italian|apulian|apulia|lucanian|campanian|paestan|siceliot|sicilian|sicily|tarentine|taranto|macedonian|thracian|rhodian|rhodes|crete|cretan|magna graecia|chalcidian)\b/, -Infinity, 329],
  ['roman', /\b(roman(?!esque|ian| catholic)|etruscan|etruria|italic|villanovan|faliscan|praenestine|gallo-roman|romano-\w+|daunian|messapic|latial|pompeii|herculaneum|rome|italy|italian|campania|trier|roman empire|palmyra|gaul|britannia|carthage|north african?)\b/, -Infinity, 699],
  ['byzantine', /\b(greece|greek|constantinople|crete|cyprus|thessaloniki|mount athos|balkans?|macedonia)\b/, 330],
  ['indian', /\b(sanskrit|pali|india|indian|mughal|rajput|rajasthan\w*|pahari|deccan\w*|bijapur|golconda|ahmednagar|bengal|bengali|gujarat\w*|kashmir\w*|pala|chola|gandhara\w*|kushan|gupta|maurya\w*|shunga|satavahana|vijayanagara|hoysala|chandella|orissa|odisha|tamil nadu|tamil|kerala|karnataka|andhra|madhya pradesh|uttar pradesh|bihar|punjab|nepal|nepalese|newar|tibet|tibetan|himalaya\w*|sri lanka\w*|sinhal\w*|kandy|ceylon|pakistan|bangladesh|bhutan\w*|jain|mathura|amaravati|bundi|mewar|malwa|basohli|guler|kangra|lucknow|delhi|agra|lahore|hyderabad|mysore|tanjore|thanjavur|madurai|surat|kutch|sindh|swat)\b/],
  ['chinese', /\b(china|chinese|ming|qing|song|tang|han|yuan|zhou|shang|liao|jin dynasty|northern wei|six dynasties|sui|warring states|eastern zhou|western zhou|northern qi|northern zhou|southern song|northern song|five dynasties|jingdezhen|dehua|longquan|yixing|cizhou|ding ware|jun ware|guangzhou|canton|beijing|suzhou|hangzhou|nanjing|fujian|jiangxi|zhejiang|henan|shaanxi|shanxi|hebei|gansu|sichuan|yunnan|inner mongolia|hong kong|macau)\b/],
  ['japanese', /\b(japan|japanese|edo period|edo \(japanese|middle edo|early edo|late edo|momoyama|muromachi|kamakura|heian|nara period|nara|kofun|jomon|yayoi|asuka|nanbokucho|ryukyu|arita|imari|kakiemon|nabeshima|kutani|seto|mino|kyoto|osaka|tokyo|hizen|satsuma|bizen|shigaraki|karatsu|hagi)\b/],
  ['korean', /\b(korea|korean|joseon|choson|chosun|goryeo|koryo|silla|unified silla|baekje|paekche|gaya|kaya|goguryeo|koguryo)\b/],
  ['southeast-asian', /\b(thai|thailand|siam|siamese|ayutthaya|sukhothai|lan na|cambodia|cambodian|khmer|angkor\w*|vietnam|vietnamese|viet|annam|champa|cham|burma|burmese|myanmar|pagan|bagan|pyu|indonesia|indonesian|java|javanese|central java|east java|bali|balinese|sumatra\w*|borneo|sulawesi|majapahit|srivijaya|laos|lao|philippines?|philippine|filipino|malay\w*|dvaravati|dong son|mon-dvaravati|prei kmeng|bayon|baphuon|kampong|mandalay|southeast asia\w*)\b/],
  ['african', /\b(ge'?ez|amharic|benin|edo \(african|edo peoples?|bini|yoruba|ife|igbo|igbo-ukwu|nok|akan|asante|ashanti|kongo|dogon|bamana|bambara|djenne|djenne-djeno|inland niger delta|mali|sapi|sapi-portuguese|sherbro|bullom|temne|bura|sao|luba|kuba|chokwe|fon|dahomey|ethiopia|ethiopian|kerma|great zimbabwe|mapungubwe|swahili|lower niger|owo|esie|tellem|koma|tada|igala|jukun|cameroon|nigeria|nigerian|ghana|ghanaian|sierra leone|guinea|ivory coast|cote d'ivoire|congo|congolese|angola|gabon|zimbabwe|mozambique|tanzania|kenya|madagascar|somalia|eritrea|(?<!north )african|(?<!north )africa|sub-saharan|west africa|central africa|east africa|niger|burkina faso|senegal|gambia|liberia|togo|chad)\b/],
  ['mesoamerican', /\b(nahuatl|aztec|mexica|maya|mayan|mixtec|zapotec|olmec|teotihuacan|toltec|huastec|totonac|veracruz|remojadas|colima|nayarit|jalisco|west mexico|western mexico|mezcala|guerrero|chupicuaro|tlatilco|tarascan|purepecha|mesoamerica\w*|isthmian|cocle|veraguas|chiriqui|diquis|nicoya|chorotega|guanacaste|atlantic watershed|central america\w*|gran cocle|tlaxcala|oaxaca|puebla|yucatan|campeche|chiapas|tabasco|michoacan|mezcala|zacatecas|morelos)\b/],
  ['mesoamerican', /\b(mexico|mexican|guatemala\w*|honduras|honduran|el salvador|belize|costa rica\w*|panama\w*|nicaragua\w*)\b/, -Infinity, 1530],
  ['andean', /\b(quechua|aymara|andean|andes|inca|inka|moche|mochica|nasca|nazca|chimu|wari|huari|paracas|chavin|chancay|tiwanaku|tiahuanaco|recuay|vicus|lambayeque|sican|cupisnique|ica|tairona|muisca|quimbaya|calima|tolima|zenu|sinu|narino|capuli|carchi|jama-coaque|la tolita|tumaco|valdivia|chorrera|bahia|manteno|milagro|diaguita|aguada|chimu-inca|ica-chincha|chincha|nasca-wari|wari-tiwanaku|cuzco|cusco|peruvian north coast|peruvian south coast|moche valley|nazca valley)\b/],
  ['andean', /\b(peru|peruvian|bolivia\w*|ecuador\w*|colombia\w*|chile\w*|argentina|south america\w*)\b/, -Infinity, 1550],
  ['spanish', /\b(mexico|mexican|guatemala\w*|peru|peruvian|bolivia\w*|ecuador\w*|colombia\w*|new spain|viceroyalty|spanish colonial|philippines)\b/, 1531],
  ['flemish', /\b(netherlandish|netherlands|low countries)\b/, 600, 1584],
  ['dutch', /\b(dutch|holland|north netherlandish|northern netherlandish|northern netherlands|amsterdam|haarlem|delft|utrecht|leiden|the hague|rotterdam|dordrecht|frisian|friesland|groningen|zeeland|middelburg|alkmaar|deventer|zwolle|hoorn|enkhuizen|netherlandish|netherlands|low countries|nijmegen|gouda|flushing|vlissingen)\b/, 1585],
  ['flemish', /\b(flemish|flanders|south netherlandish|southern netherlandish|southern netherlands|antwerp|brussels|bruges|brugge|ghent|gent|mechelen|malines|tournai|brabant|brabantine|belgian|belgium|liege|mosan|meuse|hainaut|oudenaarde|enghien|leuven|louvain|lille|arras|spanish netherlands)\b/],
  ['dutch', /\b(dutch|holland|north netherlandish|northern netherlands|amsterdam|haarlem|delft|utrecht|leiden|the hague|rotterdam|dordrecht|frisian|friesland|zeeland|middelburg)\b/],
  ['italian', /\b(italian|italy|florentine|florence|venetian|venice|venezia|milan|milanese|sienese|siena|neapolitan|naples|bolognese|bologna|genoese|genoa|urbino|lombard|lombardy|tuscan|tuscany|umbrian|umbria|ferrarese|ferrara|paduan|padua|sicilian|sicily|deruta|faenza|castel durante|montelupo|gubbio|piedmont\w*|turin|verona|veronese|mantua|mantuan|parma|modena|emilian|emilia|ligurian|liguria|rome|roman school|apulia|sardinia|calabria|marche|cremona|brescia|bergamo|vicenza|lucca|pisa|pisan|arezzo|perugia|orvieto|langobardic|lombardic|ravenna|papal states|savoy|duchy of savoy|kingdom of sardinia|republic of lucca)\b/, 600],
  ['french', /\b(french|france|paris|parisian|limoges|lyon|rouen|sevres|nevers|moustiers|saint-cloud|chantilly|vincennes|burgundian|burgundy|normandy|norman|lorraine|champagne|tours|avignon|provence|languedoc|toulouse|merovingian|frankish|saint-porchaire|chartres|reims|amiens|bourges|troyes|nancy|strasbourg|alsace|aquitaine|picardy|brittany|marseille|bordeaux)\b/, 450],
  ['german', /\b(german|germany|nuremberg|nurnberg|augsburg|cologne|koln|meissen|dresden|saxony|saxon|bavaria|bavarian|munich|franconia\w*|swabia\w*|ulm|frankfurt|hamburg|berlin|brandenburg|prussia\w*|silesia\w*|westphalia\w*|rhenish|rhineland|upper rhine|lower rhine|middle rhine|austrian|austria|vienna|tyrol|tyrolean|innsbruck|salzburg|swiss|switzerland|zurich|basel|bern|bohemian|bohemia|prague|czech|moravia\w*|hungarian|hungary|polish|poland|danish|denmark|copenhagen|swedish|sweden|stockholm|norwegian|norway|scandinavia\w*|finnish|finland|baltic|livonia|lithuania\w*|central europe\w*|northern europe\w*|ottonian|carolingian|lubeck|danzig|gdansk|konigsberg|breslau|leipzig|hanover|brunswick|mainz|trier|regensburg|passau|wurzburg|bamberg|constance|freiburg|aachen|hildesheim|magdeburg|erfurt|kassel|stuttgart|heidelberg|mecklenburg|pomerania|thuringia|hesse|holstein|schleswig|frankfurt an der oder|potsdam|kalkar|kleve|cleves|emmerich|xanten|wesel)\b/, 450],
  ['spanish', /\b(spanish|spain|portugal|portuguese|castile|castilian|catalan|catalonia|aragon|aragonese|valencia|valencian|seville|sevillian|toledo|hispano-moresque|hispano|mudejar|visigothic|lisbon|asturian|navarre|leon|majorca|mallorca|talavera|manises|paterna|madrid|granada|cordoba|burgos|salamanca|barcelona|goa|macau|portuguese india)\b/],
  ['british', /\b(british|english|england|scottish|scotland|irish|ireland|welsh|wales|london|anglo-saxon|anglo-norman|insular|staffordshire|chelsea|worcester|lambeth|bristol|norwich|york|oxford|cambridge|edinburgh|dublin|great britain|united kingdom)\b/, 450],
  ['roman', /\b(france|french|gaul|britain|england|germany|german|trier|cologne|spain|hispania)\b/, -Infinity, 449],
];

// The long set's cultures, for works made after 1750 only: they come before the rules above, and
// win a tie (the rule whose match starts earliest in the text still wins: "Native American" is not
// "American", "Latin American" not "American", "New Mexico" not Mexico). Mexico, the Caribbean and
// South America are Latin American after independence (from 1811); before it, Spanish & Portuguese
// as in the classic set. Russian works are Russian & Soviet, no longer Byzantine & Orthodox.
const C_LONG = [
  ['native-american', /\b(native american|american indian|first nations|indigenous (north )?american|lakota|dakota|sioux|cheyenne|crow \(|crow peoples?|blackfeet|blackfoot|plains|navajo|dine|hopi|zuni|pueblo|acoma|apache|tlingit|haida|kwakwaka'?wakw|kwakiutl|tsimshian|nuu-chah-nulth|nuxalk|bella coola|northwest coast|inuit|inupiaq|yupik|yup'ik|aleut|unangan|cree|ojibwe?|ojibwa|chippewa|anishinaabe|iroquois|haudenosaunee|seneca|mohawk|onondaga|tuscarora|cherokee|seminole|choctaw|chickasaw|creek \(|muscogee|kiowa|comanche|osage|pawnee|arapaho|shoshone|nez perce|yakama|pomo|washoe|chumash|mi'?kmaq|micmac|wabanaki|penobscot|passamaquoddy|menominee|potawatomi|winnebago|ho-chunk|meskwaki|mesquakie|sauk|lenape|delaware \(|shawnee|huron|wendat|metis|cahuilla|yokuts|maidu|hupa|karuk|yurok|tohono o'?odham|pima|akimel|mojave|havasupai|ute|paiute|assiniboine|mandan|hidatsa|arikara|omaha|ponca|otoe|missouria|kansa|caddo|wichita|athabaskan|gwich'?in|dene)\b/, 1751],
  ['oceanic', /\b(oceania|oceanic|pacific islands?|polynesia\w*|melanesia\w*|micronesia\w*|maori|new zealand|aotearoa|hawaii\w*|samoa\w*|tonga\w*|fiji\w*|tahiti\w*|society islands|austral islands|marquesas|cook islands|easter island|rapa nui|new guinea|papua\w*|sepik|asmat|abelam|iatmul|solomon islands|vanuatu|new hebrides|new caledonia\w*|kanak|new ireland|new britain|admiralty islands|torres strait|aborigin\w*|australia\w*|caroline islands|marshall islands|kiribati|gilbert islands|tuvalu|nauru|palau|belau|yap|chuuk|truk|tokelau|niue|bismarck archipelago|massim|trobriand)\b/, 1751],
  ['latin-american', /\b(latin american?|latinx?|hispanic american|mexico|mexican|puebla|oaxaca|guadalajara|jalisco|michoacan|guanajuato|veracruz|chiapas|yucatan|guatemala\w*|honduras|honduran|el salvador|salvadoran|belize|costa rica\w*|panama\w*|nicaragua\w*|cuba\w*|havana|haiti\w*|dominican republic|puerto ric\w*|jamaica\w*|trinidad|caribbean|antilles|brazil\w*|rio de janeiro|sao paulo|bahia|argentin\w*|buenos aires|chile\w*|santiago de chile|peru|peruvian|lima|cuzco|cusco|bolivia\w*|ecuador\w*|quito|colombia\w*|bogota|venezuela\w*|caracas|uruguay\w*|montevideo|paraguay\w*|south america\w*|central america\w*)\b/, 1811],
  ['russian', /\b(russian|russia|soviet|ussr|u\.s\.s\.r\.|st\.? petersburg|saint petersburg|petrograd|leningrad|moscow|ukrain\w*|kiev|kyiv|belarus\w*|byelorussia\w*|imperial russia)\b/, 1751],
  ['american', /\b(african[- ]americans?|american|united states|u\.s\.a?\.?|usa|new york|brooklyn|boston|philadelphia|chicago|baltimore|new england|massachusetts|connecticut|rhode island|new hampshire|vermont|maine|pennsylvania|new jersey|delaware|maryland|virginia|carolina|georgia, us|kentucky|tennessee|ohio|cincinnati|indiana|illinois|michigan|detroit|wisconsin|minnesota|iowa|missouri|st\.? louis|louisiana|new orleans|texas|california|san francisco|los angeles|oregon|washington, d\.?c\.?|new mexico|arizona|colorado|utah|nevada|alaska|canadian|canada|quebec|montreal|toronto|ontario|nova scotia|british columbia)\b/, 1751],
];

// Last resort, from the object's name and title.
const BY_KIND = [
  ['byzantine', /\b(icons?|iconostasis)\b/, 330],
  ['roman', /\b(denarius|denarii|denar|aureus|sestertius|antoninianus|quinarius|dupondius|as of|as ric|republican|imperial roman|emperor of rome|emperior of rome|roman emperor|empress of rome|caesar)\b/, -300, 500],
  ['greek', /\b(tetradrachm|didrachm|drachm|drachma|stater|obol|hemidrachm|decadrachm|hekte)\b/, -700, 100],
  ['byzantine', /\b(solidus|follis|histamenon|nomisma|hyperpyron|miliaresion|tremissis)\b/, 330, 1453],
  ['islamic', /\b(dinar|dirham|fals|fulus)\b/, 650],
  ['persian', /\b(shahnam\w*|shahnameh|khamsa of nizami|divan of hafiz)\b/],
  ['indian', /\b(mohur|rupee)\b/, 1500],
];

// Oceania, North America and the Caribbean have no culture in the vocabulary; keep them out of
// 'african' or 'mesoamerican' ("New Mexico" is not Mexico).
const NO_CULTURE = /\b(new guinea|papua|oceania|polynesia\w*|melanesia\w*|micronesia\w*|australia\w*|new zealand|hawaii\w*|maori|solomon islands|vanuatu|fiji|taino|caribbean|new mexico|arizona|colorado|utah|nevada|texas|california|pueblo|anasazi|hohokam|mogollon|mississippian|hopewell|adena|native north american|north america|united states|canada|alaska|inuit|aleut)\b/;

const ISLAMIC_PLACE = [
  ['persian', /\b(iran|persia|afghanistan|uzbekistan|turkmenistan|central asia|tajikistan|khorasan|transoxiana|bukhara|samarqand|herat|isfahan|tabriz|shiraz|kashan|nishapur)\b/],
  ['ottoman', /\b(turkey|anatolia|istanbul|iznik|bursa|ottoman|balkans|hungary|greece|bosnia)\b/],
  ['indian', /\b(india|pakistan|deccan|bengal|kashmir|bijapur|golconda|delhi|agra|lahore)\b/],
  ['islamic', /\b(egypt|syria|iraq|spain|morocco|tunisia|algeria|yemen|arabia|sicily|jerusalem|lebanon|jordan|palestine|libya|levant|mesopotamia|andalusia|granada|cairo|damascus)\b/],
];

/** The culture, or null. `year` is the representative year. */
export function mapCulture(rec, year) {
  const h = rec.hints || {};
  const dept = norm(h.dept);
  // After 1750 the long set's cultures come first; Oceania and North America have one there; and a
  // revival style ("Greek Revival", "Egyptian Revival") names a taste, not a culture.
  const long = year >= LONG_FROM;
  const unstyle = (t) => (long ? t.replace(/\b[a-z-]+ revival\b/g, ' ') : t);
  const cult = (h.culture || []).map(norm).map(unstyle);
  const places = (h.place || []).map(norm);
  const all = [...cult, norm(h.artistBio)].join(' | ');
  const C = long ? [...C_LONG, ...C_CLASSIC] : C_CLASSIC;
  if (!long && NO_CULTURE.test(all + ' | ' + places.join(' | '))) return null;
  if (/egyptian art/.test(dept) && !/\b(roman|greek|coptic|byzantine|islamic|meroitic|nubian|kushite)\b/.test(all)) return year <= 640 ? 'egyptian' : null;
  if (/ancient west asian|ancient near eastern/.test(dept) && !long) return 'near-eastern';
  if (/islamic art/.test(dept) && year >= 622) {
    if (/\b(armenian|georgian|byzantine|coptic|syriac|ethiopian)\b/.test(all)) return earliest(C, all, year);
    for (const p of [...places, ...cult]) {
      const c = first(ISLAMIC_PLACE, p, year);
      if (c) return c;
    }
    return 'islamic';
  }
  for (const text of [...cult, norm(h.artistBio), ...places]) {
    if (!text) continue;
    const c = earliest(C, text, year);
    if (c) return c;
  }
  // The object itself: icons are Orthodox, and coin denominations name their mint's world.
  const kt = norm([...(h.kind || []), rec.title].join(' | '));
  const k = first(BY_KIND, kt, year);
  if (k) return k;
  // The Arts of Greece, Rome, and Byzantium (AIC) and Greek and Roman Art (Met) departments.
  if (/greek and roman|greece, rome/.test(dept)) return year < 330 ? null : 'byzantine';
  return null;
}

// ---------------------------------------------------------------------------------------------
// Place: where the work was made, from the place hints; else the culture's home region.

const P = [
  ['western-europe', /\b(netherlands|holland|dutch|flanders|flemish|belgium|france|french|paris|england|english|britain|british|united kingdom|scotland|ireland|wales|london|amsterdam|haarlem|delft|utrecht|leiden|antwerp|brussels|bruges|ghent|mechelen|tournai|lyon|limoges|rouen|sevres|nevers|burgundy|normandy|lorraine|liege|mosan|gaul|lille|arras|hague|rotterdam|dordrecht|middelburg|alkmaar|strasbourg|alsace|avignon|tours|chantilly|vincennes|saint-cloud|marseille|bordeaux|toulouse|oxford|york|bristol|norwich|edinburgh|dublin|staffordshire|chelsea|worcester|lambeth|brabant|zeeland|friesland|deventer|gouda|nijmegen|hainaut|enghien|oudenaarde|valenciennes)\b/],
  ['central-europe', /\b(germany|german|austria|vienna|switzerland|swiss|bohemia|prague|czech|poland|polish|hungary|hungarian|denmark|danish|sweden|swedish|norway|norwegian|finland|russia|russian|muscovy|novgorod|ukraine|belarus|lithuania|latvia|estonia|livonia|baltic|nuremberg|nurnberg|augsburg|cologne|meissen|dresden|saxony|bavaria|munich|franconia|swabia|ulm|frankfurt|hamburg|berlin|brandenburg|prussia|silesia|westphalia|rhine\w*|tyrol|innsbruck|salzburg|zurich|basel|bern|moravia|copenhagen|stockholm|lubeck|danzig|gdansk|breslau|leipzig|mainz|trier|regensburg|hildesheim|aachen|magdeburg|schleswig|holstein|potsdam|kassel|brunswick|hanover|stuttgart|central europe|scandinavia\w*|northern europe|transylvania|slovakia|slovenia)\b/],
  ['southern-europe', /\b(italy|italian|rome|florence|venice|milan|siena|naples|bologna|genoa|urbino|lombardy|tuscany|umbria|ferrara|padua|sicily|deruta|faenza|gubbio|verona|mantua|parma|modena|turin|piedmont|liguria|sardinia|calabria|apulia|campania|etruria|pompeii|herculaneum|ravenna|cremona|spain|spanish|portugal|portuguese|castile|catalonia|aragon|valencia|seville|toledo|lisbon|madrid|granada|cordoba|barcelona|talavera|manises|greece|greek|athens|attica|corinth|boeotia|sparta|laconia|crete|cyclades|rhodes|macedonia|thessaly|thessalia|euboea|magna graecia|taranto|malta|balkans?|serbia|bulgaria|croatia|dalmatia|albania|bosnia|romania|mediterranean|mount athos|thessaloniki|aegean)\b/],
  ['near-east', /\b(turkey|anatolia|istanbul|constantinople|iznik|bursa|smyrna|syria|damascus|aleppo|lebanon|israel|palestine|jerusalem|jordan|iraq|mesopotamia|baghdad|mosul|nineveh|nimrud|babylon|ur|uruk|assur|arabia|arabian|saudi|yemen|oman|bahrain|kuwait|levant|armenia|georgia|caucasus|azerbaijan|cyprus|phoenicia|canaan|palmyra|byzantine empire|ottoman empire|near east|middle east|west asia|western asia|asia minor|hatra|dura-europos|raqqa|nippur|lagash|mari|ebla|ugarit|sidon|tyre|antioch|ephesus|troy|caesarea|amman|petra)\b/],
  ['persia', /\b(iran|persia|persian|afghanistan|uzbekistan|turkmenistan|tajikistan|kazakhstan|kyrgyzstan|central asia|bactria|sogdiana|khorasan|transoxiana|bukhara|samarqand|samarkand|herat|isfahan|tabriz|shiraz|kashan|nishapur|luristan|susa|persepolis|hasanlu|amlash|marlik|ziwiye|elam|gilan|mazandaran|kerman|yazd|qazvin|mashhad|kabul|balkh|merv|khwarazm)\b/],
  ['south-asia', /\b(india|indian|pakistan|bangladesh|nepal|tibet|bhutan|sri lanka|ceylon|kashmir|bengal|deccan|rajasthan|gujarat|punjab|gandhara|mathura|orissa|odisha|tamil nadu|kerala|karnataka|andhra|madhya pradesh|uttar pradesh|bihar|himalaya\w*|delhi|agra|lahore|bijapur|golconda|hyderabad|mysore|tanjore|thanjavur|madurai|kandy|swat|sindh|mughal)\b/],
  ['southeast-asia', /\b(thailand|siam|cambodia|vietnam|annam|champa|burma|myanmar|laos|indonesia|java|bali|sumatra|borneo|sulawesi|malaysia|malay\w*|philippines|singapore|angkor|ayutthaya|sukhothai|pagan|bagan|southeast asia)\b/],
  ['east-asia', /\b(china|chinese|japan|japanese|korea|korean|mongolia|taiwan|tibet autonomous|beijing|jingdezhen|dehua|longquan|yixing|guangzhou|canton|suzhou|hangzhou|nanjing|fujian|jiangxi|zhejiang|henan|shaanxi|shanxi|hebei|gansu|sichuan|yunnan|inner mongolia|kyoto|edo|tokyo|osaka|nara|arita|hizen|seto|mino|kutani|satsuma|ryukyu|okinawa|hong kong|macau|east asia)\b/],
  ['north-africa', /\b(egypt|egyptian|cairo|thebes|memphis|saqqara|giza|amarna|abydos|fayum|alexandria|upper egypt|lower egypt|nile|libya|tunisia|carthage|algeria|morocco|maghreb|north africa|cyrenaica|nubia|sudan|kerma|meroe|napata)\b/],
  ['sub-saharan-africa', /\b(nigeria|benin|ghana|mali|niger|burkina|senegal|gambia|guinea|sierra leone|liberia|ivory coast|cote d'ivoire|togo|cameroon|chad|gabon|congo|angola|zambia|zimbabwe|mozambique|malawi|tanzania|kenya|uganda|ethiopia|eritrea|somalia|madagascar|south africa|botswana|namibia|west africa|central africa|east africa|southern africa|sub-saharan africa|africa|inland niger delta|djenne|ife|igbo-ukwu|great zimbabwe|kongo|dahomey)\b/],
  ['mesoamerica', /\b(mexico|guatemala|belize|honduras|el salvador|nicaragua|costa rica|panama|mesoamerica|central america|yucatan|oaxaca|veracruz|colima|nayarit|jalisco|guerrero|chiapas|campeche|tabasco|puebla|michoacan|morelos|tlaxcala|zacatecas|west mexico|western mexico|guanacaste|nicoya|cocle|veraguas|chiriqui|diquis)\b/],
  ['south-america', /\b(peru|bolivia|ecuador|colombia|chile|argentina|brazil|venezuela|paraguay|uruguay|guyana|suriname|south america|andes|andean|cuzco|cusco|lima|nazca|nasca|moche|ica|chimu|lambayeque|tiwanaku|potosi|quito|bogota)\b/],
];

// The long set's regions, for works made after 1750: tried before the rules above.
const P_LONG = [
  ['oceania', /\b(oceania|pacific islands?|polynesia\w*|melanesia\w*|micronesia\w*|new zealand|aotearoa|hawaii\w*|honolulu|samoa|tonga|fiji|tahiti|society islands|marquesas|cook islands|easter island|rapa nui|new guinea|papua\w*|sepik|solomon islands|vanuatu|new hebrides|new caledonia|new ireland|new britain|admiralty islands|torres strait|australia\w*|sydney|melbourne|caroline islands|marshall islands|kiribati|tuvalu|nauru|palau|yap|chuuk|bismarck archipelago|trobriand)\b/],
  ['north-america', /\b(united states|u\.s\.a?\.?|usa|america|new york|brooklyn|boston|philadelphia|chicago|baltimore|new england|massachusetts|connecticut|rhode island|new hampshire|vermont|pennsylvania|new jersey|maryland|virginia|carolina|kentucky|tennessee|ohio|cincinnati|indiana|illinois|michigan|detroit|wisconsin|minnesota|iowa|missouri|st\.? louis|louisiana|new orleans|texas|california|san francisco|los angeles|oregon|washington, d\.?c\.?|new mexico|arizona|colorado|utah|nevada|montana|wyoming|dakota|nebraska|kansas|oklahoma|idaho|alaska|canada|quebec|montreal|toronto|ontario|nova scotia|british columbia|alberta|manitoba|saskatchewan|labrador|newfoundland|great plains|northwest coast|arctic)\b/],
  ['mesoamerica', /\b(cuba|havana|haiti|dominican republic|puerto rico|jamaica|caribbean|antilles|trinidad)\b/],
  ['south-america', /\b(brazil|rio de janeiro|sao paulo|bahia|buenos aires|montevideo|caracas|santiago de chile)\b/],
];

export const CULTURE_HOME = {
  dutch: 'western-europe', flemish: 'western-europe', french: 'western-europe', british: 'western-europe',
  german: 'central-europe', italian: 'southern-europe', spanish: 'southern-europe', greek: 'southern-europe',
  roman: 'southern-europe', byzantine: 'near-east', egyptian: 'north-africa', 'near-eastern': 'near-east',
  islamic: 'near-east', persian: 'persia', ottoman: 'near-east', indian: 'south-asia', chinese: 'east-asia',
  japanese: 'east-asia', korean: 'east-asia', 'southeast-asian': 'southeast-asia', african: 'sub-saharan-africa',
  mesoamerican: 'mesoamerica', andean: 'south-america',
  // The long set's cultures.
  american: 'north-america', 'native-american': 'north-america', 'latin-american': 'south-america',
  russian: 'central-europe', oceanic: 'oceania',
};

// Where works of a culture can have been made. Museums often record where an ancient object was
// found (an Egyptian statue dug up at Hadrian's Villa), not where it was made; a place outside
// this list is taken for a find-spot and replaced by the culture's home. European makers
// travelled, so their cultures are not restricted.
const CULTURE_PLACES = {
  egyptian: ['north-africa'],
  'near-eastern': ['near-east', 'persia'],
  greek: ['southern-europe', 'near-east', 'north-africa'],
  roman: ['southern-europe', 'western-europe', 'central-europe', 'near-east', 'north-africa'],
  byzantine: ['near-east', 'southern-europe', 'central-europe', 'north-africa'],
  islamic: ['near-east', 'north-africa', 'southern-europe', 'persia'],
  persian: ['persia', 'near-east', 'south-asia'],
  ottoman: ['near-east', 'southern-europe', 'north-africa'],
  indian: ['south-asia'],
  chinese: ['east-asia'],
  japanese: ['east-asia'],
  korean: ['east-asia'],
  'southeast-asian': ['southeast-asia'],
  african: ['sub-saharan-africa'],
  mesoamerican: ['mesoamerica'],
  andean: ['south-america'],
  'native-american': ['north-america'],
  oceanic: ['oceania'],
};

export function mapPlace(rec, culture, year = -Infinity) {
  const rules = year >= LONG_FROM ? [...P_LONG, ...P] : P;
  for (const p of rec.hints?.place || []) {
    const id = earliest(rules, norm(p), 0);
    if (!id) continue;
    return !CULTURE_PLACES[culture] || CULTURE_PLACES[culture].includes(id) ? id : CULTURE_HOME[culture];
  }
  return CULTURE_HOME[culture] ?? null;
}

// ---------------------------------------------------------------------------------------------
// Subject: the type settles a few; else keywords in the title, then in the subject hints (tags,
// depicts, genre), then in the object name; else a default by type.

const S = [
  ['still-life', /\b(still[- ]life|still lifes|vanitas|nature morte|breakfast piece|banquet piece|flower piece|bouquet|flowers in a (vase|glass)|fruit piece|game piece|trompe[- ]l'oeil)\b/],
  ['portrait', /\b(portraits?|self-portrait|likeness|bust of (?!saint|st\b|the virgin|christ)|head of (a|an|the) (man|woman|youth|boy|girl|young|old|bearded|ruler|king|queen|prince|official|noble|lady)|effigy of|portrait medal|tronie)\b/],
  ['religion', /\b(virgin|madonna|mary magdalene|christ|jesus|saints?|st\.? |sant[ao]? |san |apostles?|evangelist|annunciation|crucifixion|crucifix|nativity|adoration|holy family|holy|angels?|archangel|pieta|resurrection|ascension|baptism|deposition|entombment|lamentation|last supper|passion|calvary|pentecost|trinity|god the father|moses|abraham|isaac|jacob|joseph|david|solomon|judith|esther|samson|elijah|daniel|jonah|noah|adam and eve|prodigal son|biblical|bible|psalter|gospels?|book of hours|missal|breviary|antiphon\w*|altar\w*|reliquar\w*|chalice|ciborium|monstrance|pyx|paten|icon|buddha|buddhist|bodhisattva|avalokiteshvara|guanyin|kannon|amida|amitabha|maitreya|manjushri|vairocana|shakyamuni|arhat|luohan|rakan|tara|mandala|thangka|stupa|sutra|shiva|vishnu|krishna|rama|hanuman|ganesha|ganesh|parvati|durga|devi|lakshmi|brahma|surya|garuda|nandi|lingam|jina|tirthankara|jain|lama|deity|deities|qur'?an|koran|mihrab|mosque|prayer|osiris|isis|horus|anubis|amun|ptah|hathor|bastet|sekhmet|thoth|bes|ushabti|shabti|shawabti|amulets?|scarabs?|talisman|memorial|funerary|tomb|coffin|sarcophagus|mummy|book of the dead|offering|votive|ritual|temple|shrine|church|cathedral|monastery|priest|monk|nun|pope|bishop|cardinal|martyr|sermon|hymn|psalm|prophet|sibyl|kami|shinto|daoist|taoist|confucian|immortal|xiwangmu|ancestor|ancestral|reliquary|stela|stele|diablerie|eve|adam|paradise|creation of|expulsion|works of mercy|rebecca|rebekah|eleazar|joachim|tobias|tobit|susanna|hagar|ruth|gideon|joshua|saul|bathsheba|herod|salome|lazarus|magdalen\w*|pilate|judas|john the baptist|ecce homo|flight into egypt|visitation|presentation in the temple|circumcision|transfiguration|good samaritan|parable|miracle|sacrifice|cain|abel|tower of babel|apocalypse|last judgment|hell|purgatory|devil|demons?|temptation|goddess(es)?|gods|vajrasattva|prajnaparamita|lokapala|guardian king|yakshi|yaksha|yakshini|mahavidya|brahmani|matrika|meditation|celestial|bon|tsakali|initiation|masks?|hevajra|vajra|mahakala|yidam|dakini|tlaloc|quetzalcoatl|xipe|chac|maize god|deity figure|power figure|nkisi|ikenga|shango|orisha|processional cross|altar cross|true cross|crosier|rosary|god|agony in the garden|gethsemane|noli me tangere|emmaus|magi|shepherds|prodigal|christ's|mocking|flagellation|ecce)\b/],
  ['myth', /\b(zeus|jupiter|hera|juno|athena|athene|minerva|apollo|artemis|diana|aphrodite|venus|eros|cupids?|amor|putti|putto|dionysos|dionysus|bacchus|bacchic|bacchant\w*|bacchanal\w*|hermaphrodit\w*|salmacis|pyramus|thisbe|daphne|galatea|polyphemus|acis|niobe|latona|marsyas|midas|arachne|phaethon|phaeton|icarus|daedalus|prometheus|pandora|chimeras|griffons?|monogatari|hermes|mercury|herakles|hercules|heracles|poseidon|neptune|ares|mars|hades|pluto|persephone|proserpina|demeter|ceres|hephaistos|vulcan|satyrs?|maenads?|nymphs?|centaurs?|medusa|gorgon\w*|sphinx|sirens?|amazons?|troy|trojan|achilles|odysseus|ulysses|perseus|theseus|minotaur|orpheus|\bpan\b|tritons?|nereids?|muses?|psyche|leda|europa|ganymede|narcissus|actaeon|silenus|griffins?|dragons?|phoenix|qilin|unicorns?|chimera|pegasus|cyclops|titans?|giants|metamorphos\w*|ovid|allegor\w*|personification|mytholog\w*|legend\w*|fable|tale of|genji|ise monogatari|heike|monkey king|shahnam\w*|shahnameh|rustam|rostam|faridun|zal|bahram gur|layla|majnun|khamsa|iskandar|alexander romance|yusuf and zulaykha|hamzanama|ramayana|mahabharata|jataka|krishna lila|gita govinda|hero|heroes|nike|victory figure|harpy|hydra|jason|argonauts|bellerophon|adonis|endymion|danae|io|callisto|diana and|venus and|triumph of|judgment of paris|helen|aeneas|dido|romulus|lucretia|cleopatra|zodiac sign|fortuna|fame|vanity|virtue|vice|history of|story of|scenes from the life|sennin|kirin|baku|tengu|oni|shishi|komainu)\b/],
  ['power', /\b(king|kings|queen|emperor|empress|sultan|shah|caliph|khan|pharaoh|prince|princess|duke|duchess|elector|doge|maharaja|maharana|raja|rana|nawab|shogun|daimyo|samurai|oba|regalia|crown|throne|sceptre|scepter|battle|battles|siege|war|warfare|army|soldiers?|warriors?|knights?|armou?r|sword|helmet|shield|cannon|coat of arms|heraldic|heraldry|armorial|arms of|victory|triumphal|conquest|ruler|rulers|court|tribute|coronation|horsem(a|e)n|cavalry|general|admiral|hunt|hunting|hunters?|falconry|tournament|joust|parade|procession|audience|treaty|embassy|ambassador|fortress|fortification|naval|ship|warship|fleet|medal commemorating|commemorating|accession|reign|imperial|royal|nobleman|chieftain|chief|leader|guard|standard|standards)\b/],
  ['learning', /\b(maps?|atlas|globes?|astrolabes?|astronom\w*|astrolog\w*|geometr\w*|mathemat\w*|anatom\w*|treatise|herbal|scholars?|philosophers?|calligraph\w*|inscription|inscribed|writing|scribe|alphabet|grammar|dictionary|encyclopedia|chronicle|history|science|scientific|sundials?|clocks?|watch|compass|quadrant|armillary|orrery|telescope|microscope|calendar|almanac|zodiac|planet\w*|stars|constellation|cosmolog\w*|medicine|medical|alchem\w*|architecture|architectural|perspective|lesson|elevation|section of|plan of|ground plan|school|teacher|students?|library|books?|manuscript|poem|poetry|poet|literati|scholar's|ink ?stone|brush ?pot|seal|inkwell|pen box|writing box|writing desk|letter|letters|epigram|colophon|copybook|sutra copy)\b/],
  ['landscape', /\b(landscapes?|view of|views of|vista|river|rivers|mountains?|lake|harbou?r|port|seascape|sea|seashore|coast|coastal|beach|village|town|city|cityscape|townscape|veduta|vedute|winter|snow|waterfall|moonlight|moon|sunset|sunrise|pastoral|ruins|bridge|road|forest|woods|garden|gardens|park|valley|hills|dunes|countryside|canal|shore|island|cliff|rocks|panorama|topograph\w*|scenery|travel|journey|pavilion|palace|castle|chateau|villa|tower|church interior|street|square|piazza|market place|camp|cottage|farm|farmhouse|barn|house|houses|mill|windmill|storm|tempest|shipwreck|clouds)\b/],
  ['nature', /\b(birds?|flowers?|floral|plants?|trees?|bamboo|lotus|peon(y|ies)|plum|prunus|chrysanthemums?|orchids?|roses?|tulips?|lil(y|ies)|iris|grapes?|vine|fruit|fruits|branch|blossoms?|animals?|horses?|lions?|tigers?|deer|stag|dogs?|cats?|fish|fishes|carp|cranes?|eagles?|owls?|insects?|butterfl(y|ies)|dragonfl(y|ies)|monkeys?|elephants?|bulls?|cows?|cattle|oxen|ox|goats?|rams?|sheep|boars?|pigs?|bears?|snakes?|serpents?|frogs?|toads?|rabbits?|hares?|ducks?|geese|goose|swans?|peacocks?|roosters?|cocks?|hens?|parrots?|camels?|leopards?|jaguars?|panthers?|foxes|fox|wolves|wolf|hounds?|doves?|pigeons?|herons?|egrets?|hawks?|falcons?|swallows?|sparrows?|quails?|pheasants?|bees?|spiders?|crabs?|lobsters?|shrimp|turtles?|tortoises?|lizards?|crocodiles?|hippopotam\w*|rhinoceros|giraffes?|zebras?|bats?|mice|mouse|rats?|squirrels?|shells?|seashells?|coral|fossils?|meteorites?|minerals?|specimens?|naturalia|nautilus|coconut|ostrich|bezoar|narwhal|botanical|botany|zoolog\w*|natural history|herbarium|wildlife|game birds|beasts?|bestiary|creatures?|mushrooms?|fungi|gourds?|pomegranates?|melons?|vegetables?|cabbage|radish|eggplant|persimmons?|wisteria|pine|cypress|willow|maple|cherry blossoms?|grasses|reeds|weeds)\b/],
  ['everyday', /\b(genre|tavern|inn|hacha|yoke|palma|ballgame|ball game|artists?|studio|painters?|actors?|actress|kabuki|theatre|theater|comedy|comedians?|masquerade|mascarade|ballet|ragamala|ragini|raga|rag|attendants?|grooms?|officials?|youths?|servants?|nudes?|male|female|model of|models|examining|connoisseurs?|market|peasants?|kitchen|merchants?|games?|playing|play|children|child|boys?|girls?|dancers?|dancing|dance|music|musicians?|musical|singing|singers?|feast|banquet|cooks?|cooking|drinking|drinkers|smokers?|smoking|wedding|courtesans?|beaut(y|ies)|women|woman|men|man|lady|ladies|gentlem(a|e)n|family|interior|reading|toilette|bath|bathing|washing|working|workers?|labou?rers?|craftsm(a|e)n|shop|street scene|fair|carnival|festival|picnic|skating|fishing|fishermen|farming|harvest|ploughing|shepherds?|milkmaid|beggars?|soldiers at rest|card players|chess|dice|backgammon|toys?|dolls?|daily life|domestic|household|tableware|cups?|beakers?|goblets?|tankards?|mugs?|jugs?|pitchers?|teapots?|tea bowls?|tea caddy|tea ceremony|coffee|chocolate|wine|beer|spoons?|forks?|knives|knife|salt ?cellars?|tureens?|combs?|mirrors?|fans?|shoes?|hats?|caps?|gloves?|purses?|bags?|dress|robes?|kimono|kosode|costumes?|garments?|clothing|tunics?|jackets?|coats?|aprons?|sashes|belts?|buckles?|buttons?|jewelry|jewellery|rings?|brooch(es)?|earrings?|necklaces?|bracelets?|pendants?|hairpins?|cosmetics?|chairs?|tables?|cabinets?|chests?|lamps?|candlesticks?|lanterns?|keys?|locks?|tools?|weights?|spindle|loom|needle|thimble|scissors|snuff|pipes?|tobacco|incense|perfume|letters|writing|lovers?|couple|conversation|courtship|party|visit|meal|dinner|breakfast|supper|sleeping|sleep|travellers?|travelers?|pilgrims?|figures? in|scene|scenes|everyday|daily|people|crowd|workshop|boat|boats|fishing boat|sailing|ferry|horse riding|rider|cart|wagon|sledge)\b/],
  ['ornament', /\b(ornament|ornaments|ornamental|decorative|decoration|pattern|patterns|patterned|design|designs|arabesque|scroll\w*|geometric|abstract|motifs?|border|borders|frieze|rosettes?|palmettes?|interlace|tiles?|panel|panels|grotesques?|cartouches?|capitals?|columns?|lintels?|shafts?|corbels?|keystones?|cornices?|portals?|doorways?|windows?|arch|tympanum|voussoirs?|balustrades?|finials?|plaques?|mouldings?|moldings?|textile|textiles|fragment|fabric|velvet|brocade|damask|lace|embroider\w*|carpet|rug|tapestry|vases?|jars?|bowls?|basins?|box(es)?|caskets?|cabinets?|trays?|vessels?|dish(es)?|plates?|platters?|chargers?|lid|cover|stand|bottles?|flasks?|ewers?|jardiniere|cistern|urn)\b/],
];

const PERSON_NAME = /^(?!(The|A|An|Two|Three|Four|Five|Six|Some|Several|Young|Old|Study|Studies|View|Landscape|Scene|Head|Saint|St)\b)(Portrait of )?[A-Z][\p{L}'.-]+(,? (de|van|von|du|da|di|del|della|der|den|le|la|ten|ter|y|of|the|[IVX]+|[A-Z]\.|[A-Z][\p{L}'.-]+)){1,5}( \([^)]*\d[^)]*\))?(,.{0,60})?$/u;

/** The text followed by its words in singular form, so that "Seascapes" also reads "seascape". */
function withSingulars(t) {
  const sing = t.replace(/\b(\w{3,}?)(ies|ses|s)\b/g, (m, stem, end) => (end === 'ies' ? stem + 'y' : end === 'ses' ? stem + 's' : /s$/.test(stem) ? m : stem));
  return sing === t ? t : `${t} || ${sing}`;
}

// Title-case words that show a title is not a person's name ("Standing Male Figure").
const NOT_A_NAME = /\b(figures?|seated|standing|kneeling|striding|reclining|heads?|bust|male|female|man|woman|men|women|boy|girl|child|landscape|mountains?|river|summer|winter|spring|autumn|study|scene|view|official|attendant|guardian|deity|god|goddess|saint|vase|bowl|plate|cup|dish|panel|fragment|ornament|design|pattern|plate|title|frontispiece|page|leaf|folio|map|plan|allegory|emblem|triumph)\b/i;

const TYPE_DEFAULT_SUBJECT = {
  naturalia: 'nature', scientific: 'learning', arms: 'power', coin: 'power', book: 'learning',
  instrument: 'everyday', textile: 'ornament', ceramic: 'ornament', metalwork: 'ornament',
  // The long set's types.
  design: 'everyday', poster: 'everyday', photograph: 'everyday',
};

// Abstraction (the long set, works made from 1900): named so in the title or the subject terms.
const ABSTRACT = /\b(abstract\w*|abstraction|non-objective|suprematis\w*|constructivis\w*|neoplasti\w*|composition (no\.?|number|with|in)|counter-composition|improvisation|colou?r field|concrete art|op art|minimalis\w*|geometric abstraction|black square|white on white)\b/;

export function mapSubject(rec, type, culture, year = -Infinity) {
  if (year >= 1900 && (ABSTRACT.test(norm(rec.title)) || ABSTRACT.test(norm((rec.hints?.subject || []).join(' | '))))) return 'abstraction';
  if (type === 'naturalia') return 'nature';
  if (type === 'scientific') return 'learning';
  if (type === 'arms') return 'power';
  const title = withSingulars(norm(rec.title));
  const hints = withSingulars(norm((rec.hints?.subject || []).join(' | ')));
  const kind = norm((rec.hints?.kind || []).join(' | '));
  // On utilitarian types, the "decorative" fallbacks should not beat what the object depicts.
  if (type === 'instrument') return first(S.slice(1, 4), title, 0) || 'everyday';
  if (/^(Head|Bust|Portrait|Likeness) of [A-Z]/.test(rec.title) && !/^\w+ of (Saint|St\b|Christ|the Virgin|a |an |the )/.test(rec.title)) return 'portrait';
  // Portrait, still life and religion first; then a ruler named with a regnal number; then the rest.
  const s0 = first(S.slice(0, 3), title, 0);
  if (s0) return s0;
  // A print, painting or bust titled with nothing but a person's name is a portrait.
  if ((type === 'drawing' || type === 'painting' || (type === 'sculpture' && /\b(bust|head|portrait)\b/.test(kind))) &&
      PERSON_NAME.test(rec.title.trim()) && !NOT_A_NAME.test(rec.title)) return 'portrait';
  if (/\b[A-Z][a-z]+ (I{1,3}|IV|V|VI{0,3}|IX|X{1,2}|XI{1,3}|XIV|XV|XVI)\b/.test(rec.title)) return 'power';
  const s = first(S.slice(3, 8), title, 0) || first(S.slice(0, 8), hints, 0);
  if (s) return s;
  if (type === 'coin') return 'power';
  if (type === 'book') return /\b(qur'?an|koran|bible|gospel|psalter|hours|missal|breviary|antiphon\w*|gradual|sutra|prayer)\b/.test(title + ' ' + kind) ? 'religion' : 'learning';
  // Figures with no other subject: ritual figures in cultures whose figurines are mostly ritual or
  // funerary, everyday ones elsewhere.
  if (type === 'sculpture' && /\b(figures?|figurines?|statuettes?|idols?|heads?|busts?)\b/.test(title + ' ' + kind)) {
    return ['african', 'mesoamerican', 'andean', 'egyptian', 'near-eastern', 'southeast-asian', 'indian'].includes(culture) ? 'religion' : 'everyday';
  }
  const e = first(S.slice(8), title, 0) || first(S.slice(8), kind, 0) || first(S.slice(8), hints, 0);
  if (e) return e;
  return TYPE_DEFAULT_SUBJECT[type] ?? null;
}

// ---------------------------------------------------------------------------------------------
// The whole record.

const POOR_TITLE = /^(fragments?|textile fragments?|fragment of (a )?textile|fragment of a (vessel|bowl|jar|vase)|vessel fragment|sherds?|potsherds?|untitled|object|objects|piece|pieces|beads?|buttons?|nails?|tacks?|rivets?|pins?|weights?|coin|token|seal impression|tile fragment|textile|textiles|border fragment|band|unknown|no title|\[?untitled\]?|ohne titel|sans titre|lace|fragment|painting|paintings|drawing|drawings|print|prints|sculpture|matted painting|mural)$/;

// Some sources put a culture where the maker goes ("Ancient Egyptian", "Moche artist(s)").
const MAKER_IS_CULTURE = /^(ancient\b|unknown|anonymous|anon\.|.*\bartist\(s\)$|.*\b(culture|peoples?|school|workshop of unknown)$|[\p{L} -]+ (art|artist|artists)$)/iu;

/** Title/maker/date quality, used to prefer the better-documented works. */
export function quality(rec) {
  const t = norm(rec.title);
  let q = rec.score || 0;
  if (rec.maker && rec.maker !== 'unknown') q += 2;
  const words = t.split(' ').filter(Boolean).length;
  if (words >= 3) q += 1;
  if (words <= 1) q -= 2;
  if (/^(fragment|piece|part|sherd)/.test(t)) q -= 2;
  if (rec.imageSize && rec.imageSize < 600) q -= 1;
  return q;
}

/** Maps one source record to a work with tags, or explains why it was dropped. */
export function mapRecord(rec, vocab) {
  const title = (rec.title || '').trim();
  if (!title || POOR_TITLE.test(norm(title))) return { reason: 'poor title' };
  let a = rec.year_start, b = rec.year_end;
  if (!Number.isFinite(a) && !Number.isFinite(b)) return { reason: 'no date' };
  if (!Number.isFinite(a)) a = b;
  if (!Number.isFinite(b)) b = a;
  if (a > b) [a, b] = [b, a];
  // The classic set: made by 1750. The long set: begun after 1750 (so that no work is in both).
  const long = vocab.set === 'long';
  if (!long && b > 1750) return { reason: 'made after 1750' };
  if (long && a < LONG_FROM) return { reason: 'made by 1750' };
  // Images only of works ended by 1930; later ones come as data-only works, from their own lists.
  if (long && rec.rights !== 'in copyright' && b > 1930) return { reason: 'public domain, but ended after 1930' };
  const year = Math.round((a + b) / 2);
  if (!rec.date) return { reason: 'no date text' };
  if (!(rec.medium || '').trim()) return { reason: 'no medium' };
  // Trust the date text over the numbers when it names a later time ("19th century", "1820").
  if (!long && /\b(19|20|21)th\b|\b(175[1-9]|17[6-9]\d|1[89]\d\d|20\d\d)s?\b/i.test(rec.date.replace(/\b\d{3,4}\s*(BCE|B\.C\.|BC)\b/gi, '')) &&
      !/\bA\.?H\.?\b/.test(rec.date)) return { reason: 'made after 1750' };
  const culture = mapCulture(rec, year);
  if (!culture) return { reason: 'culture unmapped' };
  // Dates wider than this are too vague to place in an era; works from cultures without written
  // records (African, American, Southeast Asian) are conventionally dated more broadly. The long
  // set's ages are shorter: 50 years at most (twice that for those cultures, and for Oceania's and
  // Native North America's).
  const broad = ['african', 'mesoamerican', 'andean', 'southeast-asian', 'oceanic', 'native-american'].includes(culture) ? (long ? 2 : 2.5) : 1;
  if (b - a > broad * (long ? 50 : year < -1000 ? 1000 : year < 1000 ? 500 : 200)) return { reason: 'date too vague' };
  const type = mapType(rec, year);
  if (!type) return { reason: 'type unmapped' };
  const place = mapPlace(rec, culture, year);
  if (!place) return { reason: 'place unmapped' };
  const era = eraOf(year, vocab);
  if (!era) return { reason: 'era unmapped' };
  const subject = mapSubject(rec, type, culture, year);
  if (!subject) return { reason: 'subject unmapped' };
  const material = mapMaterial(rec, type, year);
  if (!material) return { reason: 'material unmapped' };
  const tags = { type, culture, era, place, subject, material };
  for (const f of vocab.names) if (!vocab.facets[f].includes(tags[f])) return { reason: `bad ${f} ${tags[f]}` };
  const { hints, score, imageSize, raw, ...rest } = rec;
  const maker = MAKER_IS_CULTURE.test(rec.maker || '') ? 'unknown' : rec.maker || 'unknown';
  // The source's own words, kept next to the normalised tags.
  const sourceText = {
    source_place: [...new Set(hints?.place || [])].join(', ').slice(0, 200),
    source_culture: [...new Set(hints?.culture || [])].join('; ').slice(0, 200),
    source_medium: rec.medium || '',
    source_type: [...new Set(hints?.kind || [])].join('; ').slice(0, 200),
  };
  const work = { ...rest, title, maker, year, year_start: a, year_end: b, tags, ...sourceText };
  let q = quality({ ...work, score, imageSize });
  // The long set prefers works whose source tells their provenance (+1), and more those whose
  // provenance tells one of the stories the flags mark (+3): the museums' own nineteenth century.
  if (long && rec.provenance_text) {
    const p = provenanceOf(work, {}, rec.provenance_text);
    q += 1 + (p.flags.length || p.claim ? 3 : 0);
  }
  return { work: { ...work, quality: q } };
}
