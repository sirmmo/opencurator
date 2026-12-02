// The campaign's own blocks, in the family of Lilienstern's .lil and OpenColumns' .col scripts:
// `event` (what happens in a turn: history, the world, a museum's fortunes) and `decision` (a
// choice an event offers a museum, made by the player or, for a computer museum or an unanswered
// question, by the computer: the highest `weight` among those whose conditions hold). GlassBox's
// own blocks (unitRule, mapRule, agentRule) may sit in the same files; src/glassbox.js compiles
// those and hands these back. The language is documented on the docs' Campaign page.
//
//   event egyptian-campaign          # its name: also its card's id in the texts file
//       year 1798                    # a dated event: fires once, in the turn holding that year
//       after rosetta-found          # only once that event has fired (keeps chains in order)
//       scope world                  # world (once a turn) or museum (for each museum)
//       group war                    # in a group, only the first event that fires (per museum)
//       once                         # at most once a campaign
//       if year atLeast 1790         # conditions, in order; `chance p` draws only when reached
//       chance 0.5
//       do close north-africa 2      # effects, in order
//       do map Movement.egyptomania add 2
//       do raise egyptian-campaign   # its card goes on the timeline
//   end
//
//   decision return-it
//       for request                  # the kind of question it answers (an event's `do request`)
//       label Return it              # the button's words
//       do return                    # (accept [provenance], buy <share of value> [provenance], contest)
//       do reputation add 6
//       weight 1                     # for the computer: a constant...
//       weight reputation -0.01      # ...and so much for every point of a quantity
//       default                      # what happens when nobody answers
//   end
import { GlassBoxError, isCmp, parseNumber } from './glassbox.js';

export class ScriptError extends GlassBoxError {}

export const CMP_WORDS = ['atLeast', 'atMost', 'greater', 'less', 'is'];

/** Quantities a condition (or a weight) can read; `museum` ones need a museum (scope museum). */
export const QUANTITIES = {
  year: { museum: false, doc: 'the first year of the turn' },
  turn: { museum: false, doc: 'the turn (0 for the first)' },
  turnsLeft: { museum: false, doc: 'turns left after this one' },
  public: { museum: false, doc: 'the public\'s appetite for museums (the world\'s `Public` resource, 1 at the start)' },
  prices: { museum: false, doc: 'the art market\'s prices (the world\'s `Prices` resource, 1 at the start)' },
  money: { museum: true, doc: 'the museum\'s money' },
  reputation: { museum: true, doc: 'its reputation (0-100)' },
  visitors: { museum: true, doc: 'its visitors last turn' },
  quality: { museum: true, doc: 'its quality last turn' },
  wings: { museum: true, doc: 'its wings (1 at the start)' },
  works: { museum: true, doc: 'the works it holds: hung, stored and on loan' },
  exhibited: { museum: true, doc: 'the works hung' },
  stored: { museum: true, doc: 'the works in its storeroom' },
  loans: { museum: true, doc: 'its works out on loan' },
  expeditions: { museum: true, doc: 'its expeditions under way' },
  spoils: { museum: true, doc: 'the works it holds taken as spoils' },
  contested: { museum: true, doc: 'the works it kept after a request for their return' },
  sold: { museum: true, doc: 'the works it has sold' },
  returned: { museum: true, doc: 'the works it has returned' },
};

const MUSEUM_STATS = ['money', 'reputation'];
const WORLD_STATS = ['public', 'prices'];
const OPS = ['add', 'set', 'mul'];

/** A filter of works: words `facet=value|value` (every facet must hold), and `spoils`, `contested`. */
function filterOf(words, l, world, err) {
  const out = { tags: {}, prov: null };
  for (const x of words) {
    if (x === 'spoils' || x === 'contested' || x === 'any') { if (x !== 'any') out.prov = x; continue; }
    const m = /^([a-z0-9-]+)=(.+)$/.exec(x);
    if (!m) throw err(l, `expected facet=value, found ${JSON.stringify(x)}`);
    const f = world.facetById.get(m[1]);
    if (!f) throw err(l, `there is no facet ${JSON.stringify(m[1])}`);
    const vs = m[2].split('|');
    for (const v of vs) if (!f.index.has(v)) throw err(l, `${JSON.stringify(v)} is not a value of ${m[1]}`);
    out.tags[m[1]] = vs;
  }
  return out;
}

/** Whether a work passes a filter's tags. */
export const passes = (w, f) => !f || Object.entries(f.tags).every(([k, vs]) => vs.includes(w.tags[k]));

function cmpNum(w, i, l, err) {
  if (!isCmp(w[i])) throw err(l, `${w.slice(0, i).join(' ')}: expected ${CMP_WORDS.join(', ')}, found ${JSON.stringify(w[i])}`);
  const v = parseNumber(w[i + 1]);
  if (v === null || !Number.isFinite(v)) throw err(l, `expected a number after ${JSON.stringify(w.slice(0, i + 1).join(' '))}`);
  return { cmp: w[i], value: v };
}

const place = (world, id, l, err) => {
  if (!world.placeIndex.has(id)) throw err(l, `there is no region ${JSON.stringify(id)} (the [[place]]s are ${world.places.map((p) => p.id).join(', ')})`);
  return id;
};

/** `at <region>` and `radius <n>` at the end of a map statement. */
function where(w, from, l, world, err) {
  const out = { at: null, radius: 0 };
  for (let i = from; i < w.length; i++) {
    if (w[i] === 'at') { out.at = place(world, w[i + 1], l, err); i++; } else if (w[i] === 'radius') {
      const r = parseNumber(w[i + 1]);
      if (r === null) throw err(l, 'radius needs a number');
      out.radius = Math.max(0, Math.trunc(r)); i++;
    } else throw err(l, `unexpected ${JSON.stringify(w[i])}`);
  }
  return out;
}

/** One condition (the words after `if`). */
function cond(w, l, world, gb, err) {
  const src = `if ${w.join(' ')}`;
  const q = w[0];
  if (q === 'chance') {
    const p = parseNumber(w[1]);
    if (p === null) throw err(l, 'chance needs a probability');
    return { t: 'chance', p: Math.min(1, Math.max(0, p)), src };
  }
  if (QUANTITIES[q]) return { t: 'q', q, ...cmpNum(w, 1, l, err), museum: QUANTITIES[q].museum, src };
  if (q === 'map') {
    if (!w[1]) throw err(l, 'map needs a map');
    gb.declareMap(w[1]);
    const c = cmpNum(w, 2, l, err);
    return { t: 'map', map: w[1], ...c, ...where(w, 4, l, world, err), src };
  }
  if (q === 'closed' || q === 'open') return { t: q, place: place(world, w[1], l, err), src };
  if (q === 'fired' || q === 'notFired') {
    if (!w[1]) throw err(l, `${q} needs an event`);
    return { t: q, event: w[1], src, no: l.no };
  }
  if (q === 'timeline') {
    if (!['history', 'random'].includes(w[1])) throw err(l, 'expected `timeline history` or `timeline random`');
    return { t: 'timeline', mode: w[1], src };
  }
  if (q === 'holds') {
    const i = w.findIndex((x, k) => k > 0 && isCmp(x));
    if (i < 0) throw err(l, 'expected `holds <filter> <cmp> n`');
    return { t: 'holds', filter: filterOf(w.slice(1, i), l, world, err), ...cmpNum(w, i, l, err), museum: true, src };
  }
  if (q === 'afford') {
    const k = parseNumber(w[1]);
    if (k === null) throw err(l, 'expected `afford <share of the works\' value>`');
    return { t: 'afford', k, museum: true, src };
  }
  if (q === 'rival') return { t: 'rival', museum: true, src };
  if (q === 'player') return { t: 'player', museum: true, src };
  throw err(l, `unknown condition ${JSON.stringify(w.join(' '))}`);
}

/** One effect (the words after `do`). */
function effect(w, l, world, gb, err, kind) {
  const src = `do ${w.join(' ')}`;
  const n = (i) => {
    const v = parseNumber(w[i]);
    if (v === null || !Number.isFinite(v)) throw err(l, `expected a number after ${JSON.stringify(`do ${w.slice(0, i).join(' ')}`)}`);
    return v;
  };
  const v = w[0];
  if (MUSEUM_STATS.includes(v) || WORLD_STATS.includes(v)) {
    if (!OPS.includes(w[1])) throw err(l, `do ${v}: expected add, set or mul, found ${JSON.stringify(w[1])}`);
    return { t: 'stat', stat: v, op: w[1], value: n(2), museum: MUSEUM_STATS.includes(v) ? 'any' : false, src };
  }
  if (v === 'map') {
    if (!w[1] || !OPS.includes(w[2])) throw err(l, `do map ${w[1] || ''}: expected \`do map <map> add|set|mul n [at <region>] [radius r]\``);
    gb.declareMap(w[1]);
    return { t: 'map', map: w[1], op: w[2], value: n(3), ...where(w, 4, l, world, err), src };
  }
  if (v === 'close') return { t: 'close', place: place(world, w[1], l, err), turns: Math.max(1, Math.round(n(2))), src };
  if (v === 'open') return { t: 'open', place: place(world, w[1], l, err), src };
  if (v === 'risk') {
    if (w[2] !== 'add') throw err(l, 'expected `do risk <region> add n`');
    return { t: 'map', map: 'Risk', op: 'add', value: n(3), at: place(world, w[1], l, err), radius: 0, src };
  }
  if (v === 'lot') return { t: 'lot', filter: filterOf(w.slice(1), l, world, err), src };
  if (v === 'gift') return { t: 'gift', n: Math.max(1, Math.round(n(1))), filter: filterOf(w.slice(2), l, world, err), museum: true, src };
  if (v === 'offer') {
    if (!w[1]) throw err(l, 'expected `do offer <kind> <n> [filter]`');
    return { t: 'offer', kind: w[1], n: Math.max(1, Math.round(n(2))), filter: filterOf(w.slice(3), l, world, err), museum: true, src };
  }
  if (v === 'request') return { t: 'request', filter: filterOf(w.slice(1), l, world, err), museum: true, src };
  if (v === 'accept') {
    if (kind !== 'decision') throw err(l, 'only a decision can `do accept`');
    const prov = w[1] || 'gift';
    if (!['bought', 'gift', 'spoils', 'excavated', 'commissioned'].includes(prov)) throw err(l, `do accept: no provenance ${JSON.stringify(prov)}`);
    return { t: 'accept', prov, museum: true, src };
  }
  if (v === 'buy') {
    if (kind !== 'decision') throw err(l, 'only a decision can `do buy`');
    const prov = w[2] || 'bought';
    if (!['bought', 'gift', 'spoils', 'excavated', 'commissioned'].includes(prov)) throw err(l, `do buy: no provenance ${JSON.stringify(prov)}`);
    return { t: 'buy', k: n(1), prov, museum: true, src };
  }
  if (v === 'return' || v === 'contest') {
    if (kind !== 'decision') throw err(l, `only a decision can \`do ${v}\``);
    return { t: v, museum: true, src };
  }
  if (v === 'raise') {
    if (!w[1]) throw err(l, 'raise needs an event id');
    return { t: 'raise', id: w[1], src, no: l.no };
  }
  if (v === 'log') return { t: 'log', metric: w[1], n: w[2] === undefined ? 1 : n(2), src };
  throw err(l, `unknown effect ${JSON.stringify(w.join(' '))}`);
}

/**
 * Compiles event and decision blocks. `world` is the loaded world (regions and facets, for
 * checks); `gb` the campaign's GlassBox rules (maps named in conditions and effects are declared).
 */
export function compileBlocks(blocks, file, world, gb) {
  const events = [];
  const decisions = [];
  for (const b of blocks) {
    const err = (l, m) => new ScriptError(file, l ? l.no : b.no, m);
    const block = { kind: b.kind, name: b.name, file, no: b.no, label: b.name.replace(/[-_]/g, ' '), conds: [], effects: [], weights: [] };
    if (b.kind === 'event') Object.assign(block, { year: null, after: null, scope: 'world', group: null, once: false });
    else Object.assign(block, { for: null, default: false });
    for (const l of b.lines) {
      const w = l.words;
      const num = (i) => {
        const v = parseNumber(w[i]);
        if (v === null || !Number.isFinite(v)) throw err(l, `expected a number after ${JSON.stringify(w.slice(0, i).join(' '))}`);
        return v;
      };
      const eventOnly = () => { if (b.kind !== 'event') throw err(l, `a decision has no \`${w[0]}\``); };
      switch (w[0]) {
        case 'label': block.label = w.slice(1).join(' '); break;
        case 'year': eventOnly(); block.year = Math.round(num(1)); block.once = true; break;
        case 'after': eventOnly(); if (!w[1]) throw err(l, 'after needs an event'); block.after = w[1]; break;
        case 'scope':
          eventOnly();
          if (!['world', 'museum'].includes(w[1])) throw err(l, `scope: expected world or museum, found ${JSON.stringify(w[1])}`);
          block.scope = w[1];
          break;
        case 'group': eventOnly(); if (!w[1]) throw err(l, 'group needs a name'); block.group = w[1]; break;
        case 'once': eventOnly(); block.once = true; break;
        case 'for':
          if (b.kind !== 'decision') throw err(l, 'only decisions have `for`');
          if (!w[1]) throw err(l, 'for needs the kind of question');
          block.for = w[1];
          break;
        case 'default': if (b.kind !== 'decision') throw err(l, 'only decisions have `default`'); block.default = true; break;
        case 'if': block.conds.push(cond(w.slice(1), l, world, gb, err)); break;
        case 'chance': block.conds.push({ t: 'chance', p: Math.min(1, Math.max(0, num(1))), src: w.join(' ') }); break;
        case 'do': block.effects.push(effect(w.slice(1), l, world, gb, err, b.kind)); break;
        case 'log': if (!w[1]) throw err(l, 'log needs a metric'); block.effects.push({ t: 'log', metric: w[1], n: w[2] === undefined ? 1 : num(2) }); break;
        case 'weight': {
          if (b.kind !== 'decision') throw err(l, 'only decisions have weights');
          if (w.length === 2) block.weights.push({ k: num(1) });
          else if (QUANTITIES[w[1]] && w.length === 3) block.weights.push({ q: w[1], k: num(2) });
          else throw err(l, `unknown weight ${JSON.stringify(w.slice(1).join(' '))}`);
          break;
        }
        default: throw err(l, `${b.kind} ${b.name}: unknown statement ${JSON.stringify(w[0])}`);
      }
    }
    if (b.kind === 'event') {
      const needsMuseum = [...block.conds, ...block.effects].find((x) => x.museum === true);
      if (needsMuseum && block.scope !== 'museum') throw new ScriptError(file, b.no, `event ${b.name} has scope world, but \`${needsMuseum.src}\` needs a museum: add \`scope museum\``);
      events.push(block);
    } else {
      if (!block.for) throw new ScriptError(file, b.no, `decision ${b.name} needs \`for <kind>\` (the question it answers)`);
      decisions.push(block);
    }
  }
  return { events, decisions };
}

/** Checks the names blocks refer to, once every file is compiled. */
export function checkBlocks({ events, decisions }, texts) {
  const errors = [];
  const ids = new Set(events.map((e) => e.name));
  const seen = new Set();
  for (const e of events) {
    if (seen.has(e.name)) errors.push(`${e.file}:${e.no}: event ${e.name} twice`);
    seen.add(e.name);
    if (e.after && !ids.has(e.after)) errors.push(`${e.file}:${e.no}: event ${e.name}: after ${e.after}: there is no such event`);
    for (const c of e.conds) if ((c.t === 'fired' || c.t === 'notFired') && !ids.has(c.event)) errors.push(`${e.file}:${c.no}: there is no event ${JSON.stringify(c.event)}`);
  }
  const kinds = new Set(decisions.map((d) => d.for));
  for (const k of kinds) if (!decisions.some((d) => d.for === k && d.default)) errors.push(`decisions for ${k}: one of them must be the \`default\``);
  for (const b of [...events, ...decisions]) {
    for (const x of b.effects) {
      if (x.t === 'raise' && texts && !texts[x.id]) errors.push(`${b.file}:${x.no}: raise ${x.id}: no text for it in the texts file`);
      if ((x.t === 'offer' && !kinds.has(x.kind)) || (x.t === 'request' && !kinds.has('request'))) errors.push(`${b.file}:${b.no}: ${x.src}: no decision is \`for ${x.t === 'request' ? 'request' : x.kind}\``);
    }
  }
  return errors;
}
