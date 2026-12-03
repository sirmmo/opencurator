// Provenance: a small structured field for every work, from the source's own words, for games
// whose rules care how a work reached its museum (restitution, spoils, excavations).
//
//   provenance = { text, from, flags, claim }
//
// - text: the source's provenance, verbatim, cut to PROVENANCE_MAX characters (the raw record keeps
//   it whole): the AIC's `provenance_text`, the Rijksmuseum's provenance statement (Linked Art,
//   AAT 300444174), or Wikidata's statements on owners (P127), place of discovery (P189) and
//   significant events (P793). The Met publishes no provenance in its open data, so a Met work's
//   text is its credit line, and so is any work's whose source gives no provenance; `from` says
//   which it is.
// - flags: a fixed list (FLAGS), each set only when the source's own text says so, by the rules
//   below; a work whose text says nothing has none. They are hints for game rules, never a finding.
// - claim: for works whose source text ties them to a publicly known restitution claim or return
//   (CLAIMS), the claim, with a source URL; else null.
// Nothing here guesses: no flag is set from a culture, a date or a museum alone.

export const PROVENANCE_MAX = 400;

export const FLAGS = ['colonial-era-acquisition', 'wartime-displacement', 'excavated', 'restituted', 'unknown-gaps'];

// Words that show the work, or its kind, was dug up.
const EXCAVATED = /\b(excavat\w*|division of finds|unearthed|archaeological (dig|expedition|mission)|egypt exploration (fund|society)|egyptian research account|british school of archaeology in egypt)\b/i;

// A seizure, forced sale or Nazi-era agency, and a year from 1933 to 1945, in the same step of the
// provenance (the text between two semicolons): "confiscated by the Revolutionary Tribunal, 1794"
// is not one, "confiscated by the Nazis, 1938" is.
const WARTIME = /\b(confiscat\w*|seized|seizure|looted|looting|plunder\w*|forced sale|under duress|nazi\w*|national socialis\w*|einsatzstab|reichsleiter|sonderauftrag|f(u|ü)hrermuseum|collecting point|monuments men|aryani[sz]\w*|g(o|ö)ring|goering|gestapo|reichskammer|dorotheum)\b/i;
const WAR_YEARS = /\b19(3[3-9]|4[0-5])\b/;
function wartime(text) {
  return text.split(/;|\.\s+(?=[A-Z])/).some((step) => WARTIME.test(step) && WAR_YEARS.test(step));
}

// A return to the former owners or to the country of origin.
const RESTITUTED = /\b(restituted|restitution (to|of)|returned to the (heirs|family|rightful)|restored to the heirs|repatriated|repatriation)\b/i;

// A colonial context named in the text: a punitive or military expedition, a colonial office or
// territory. (War booty alone is not enough: the Ottoman spoils of Vienna were not colonial.)
const COLONIAL = /\b(punitive expedition|benin expedition|expedition (to|against) (benin|bali|lombok|aceh|atjeh|magdala|kumasi|ashanti|asante|dahomey|abomey|tibet|lhasa)|colonial (administrat\w*|officer|official|army|government|service|troops|expedition|exhibition)|congo free state|belgian congo|french (west|equatorial) africa|german (east|south[- ]?west) africa|dutch east indies|netherlands[- ](east )?indies|nederlandsch[- ]indi\w*|ned\.? ?indi\w*|british (raj|east africa|west africa|north borneo|guiana|somaliland)|gold coast colony|lombok (expedition|treasure|war)|bali expedition|aceh war|atjeh war|magdala|abyssinian expedition|ashanti war|anglo-ashanti|summer palace|yuanmingyuan|boxer (rebellion|uprising)|seized by (the )?(british|french|dutch|belgian|german|italian) (forces|troops|army|navy)|knil|koninklijk nederlandsch-indisch leger|(british|french|dutch|belgian|german|italian) (military|naval) (raid|expedition|occupation))\b/i;

// Gaps the text itself admits.
const GAPS = /\b(provenance (gap|unknown|incomplete|is incomplete)|gaps? in (the )?provenance|whereabouts (are |were |is |was )?unknown|unknown (owner|owners|collection|collector|dealer|private collection|provenance|whereabouts)|ownership (is |was )?unknown|unknown until|until \d{4}, unknown|not known before)\b/i;

// Publicly known claims and returns, tied to a work only when its own text names the event.
export const CLAIMS = [
  {
    id: 'benin-1897',
    test: (w, t) => w.tags.culture === 'african' && /\bbenin\b/i.test(`${t} ${w.title} ${w.source_culture} ${w.source_place}`) && /\b(1897|punitive expedition|benin expedition)\b/i.test(t),
    claim: {
      status: 'claimed',
      text: 'The source ties this work to Benin City in 1897, when British forces sacked the city and took its royal treasures. Nigeria and the Oba of Benin ask for the return of the objects taken then; Digital Benin lists them, museum by museum.',
      url: 'https://digitalbenin.org/',
    },
  },
  {
    id: 'nagpra',
    test: (w, t) => /\bNAGPRA\b|native american graves protection/i.test(t),
    claim: {
      status: 'subject to NAGPRA',
      text: 'The source says the work falls under the Native American Graves Protection and Repatriation Act (1990), under which US museums consult tribes and return such objects.',
      url: 'https://www.nps.gov/subjects/nagpra/index.htm',
    },
  },
];

const short = (s) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length <= PROVENANCE_MAX ? t : t.slice(0, PROVENANCE_MAX - 1).replace(/\s+\S*$/, '') + '…';
};

/** The source's own provenance text for a work, from its raw record (or the candidate's text). */
export function sourceProvenance(w, raw = {}, candidateText = '') {
  if (w.source === 'aic' && raw.provenance_text) return { text: raw.provenance_text, from: 'provenance (AIC provenance_text)' };
  if (w.source === 'rijksmuseum') {
    const t = candidateText || rijksProvenance(raw);
    if (t) return { text: t, from: 'provenance (Rijksmuseum provenance statement)' };
  }
  if (w.source === 'wikidata' && candidateText) return { text: candidateText, from: 'provenance (Wikidata statements P127, P189, P793)' };
  if (candidateText) return { text: candidateText, from: 'provenance' };
  if (w.credit) return { text: w.credit, from: 'credit line' };
  return { text: '', from: '' };
}

/** The Rijksmuseum's provenance statement in a Linked Art record, English first. */
function rijksProvenance(raw) {
  const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
  const isProv = (t) => list(t.classified_as).some((c) => /aat\/300444174$/.test(c.id || ''));
  const en = (t) => list(t.language).some((l) => /aat\/300388277$/.test(l.id || ''));
  const xs = list(raw.referred_to_by).filter(isProv);
  return (xs.find(en) || xs[0])?.content || '';
}

/** The provenance field of a work. */
export function provenanceOf(w, raw = {}, candidateText = '') {
  const { text: full, from } = sourceProvenance(w, raw, candidateText);
  const flags = new Set();
  const isProvenance = from.startsWith('provenance');
  // (Wikidata's "location of discovery" is not enough: manuscripts are "discovered" in libraries.)
  if (EXCAVATED.test(full)) flags.add('excavated');
  if (wartime(full)) flags.add('wartime-displacement');
  if (RESTITUTED.test(full)) flags.add('restituted');
  if (COLONIAL.test(full)) flags.add('colonial-era-acquisition');
  if (isProvenance && GAPS.test(full)) flags.add('unknown-gaps');
  let claim = null;
  for (const c of CLAIMS) {
    if (c.test(w, full)) {
      claim = { id: c.id, ...c.claim };
      break;
    }
  }
  if (claim && claim.id === 'benin-1897') flags.add('colonial-era-acquisition');
  return { text: short(full), from, flags: FLAGS.filter((f) => flags.has(f)), claim };
}
