// Picking a balanced set from tens of thousands of mapped candidates. The museums hold far more
// European paintings, prints and Greek pots than anything else; a game needs the opposite: every
// type, culture, place and era well represented, so that sets and combinations are interesting.
//
// The selection is greedy and deterministic. Candidates are ranked once (better-documented works
// first: a known maker, a real title, a museum highlight; ties broken by a hash of the id). Then:
//   1. floors: for each facet value, scarcest first, take ranked candidates of that value until it
//      has FLOOR works (or the candidates run out);
//   2. fill: go round the (type x culture) cells in a fixed order, one work per cell per round,
//      choosing in each cell, among its next few ranked candidates, the one that most helps the
//      spread of eras, subjects, materials, places and sources, until the target is reached.
// Works listed in `keep` (the works of the previous build) are taken first, unconditionally, so that
// a rerun with a larger target only adds works: the set grows, it is never reshuffled.
// Every other pick must respect the caps: share of the set per type, culture, place, era, subject and
// material, per (type x culture) cell, and per maker, and must not duplicate a title+maker+museum.

import { hash01 } from './lib/util.mjs';

export const DEFAULTS = {
  target: 3000,
  floor: { type: 60, culture: 60, place: 60, era: 60, subject: 70, material: 60 },
  cap: { type: 0.15, culture: 0.08, place: 0.15, era: 0.3, subject: 0.2, material: 0.18 },
  cellCap: 0.02, // per (type x culture)
  makerCap: 6,
};

const dedupeKey = (w) => `${w.title.toLowerCase().replace(/\W+/g, ' ').trim()}|${w.maker.toLowerCase()}|${w.museum.toLowerCase()}`;

export function selectWorks(works, vocab, opts = {}) {
  const o = { ...DEFAULTS, ...opts, floor: { ...DEFAULTS.floor, ...opts.floor }, cap: { ...DEFAULTS.cap, ...opts.cap } };
  const T = o.target;
  const facets = vocab.names;
  const ranked = [...works].sort((a, b) => b.quality - a.quality || hash01(a.id) - hash01(b.id));
  const count = Object.fromEntries(facets.map((f) => [f, {}]));
  const cells = {}, makers = {}, seen = new Set(), chosen = new Set(), out = [];
  const cellOf = (w) => `${w.tags.type}|${w.tags.culture}`;

  const fits = (w) => {
    if (chosen.has(w.id) || seen.has(dedupeKey(w))) return false;
    for (const f of facets) if ((count[f][w.tags[f]] || 0) >= o.cap[f] * T) return false;
    if ((cells[cellOf(w)] || 0) >= o.cellCap * T) return false;
    if (w.maker !== 'unknown' && (makers[w.maker] || 0) >= o.makerCap) return false;
    return true;
  };
  const take = (w) => {
    chosen.add(w.id);
    seen.add(dedupeKey(w));
    for (const f of facets) count[f][w.tags[f]] = (count[f][w.tags[f]] || 0) + 1;
    cells[cellOf(w)] = (cells[cellOf(w)] || 0) + 1;
    if (w.maker !== 'unknown') makers[w.maker] = (makers[w.maker] || 0) + 1;
    out.push(w);
  };

  // 0. The works already chosen by an earlier build.
  const keep = new Set(o.keep || []);
  for (const w of ranked) if (keep.has(w.id) && !seen.has(dedupeKey(w))) take(w);

  // 1. Floors, scarcest values first.
  const supply = [];
  for (const f of facets) {
    for (const v of vocab.facets[f]) supply.push([f, v, ranked.filter((w) => w.tags[f] === v)]);
  }
  supply.sort((a, b) => a[2].length - b[2].length || (a[0] + a[1] < b[0] + b[1] ? -1 : 1));
  // A value may have its own floor (`floorFor`, e.g. { 'type:photograph': 120 }).
  const floorOf = (f, v) => o.floorFor?.[`${f}:${v}`] ?? o.floor[f];
  for (const [f, v, list] of supply) {
    for (const w of list) {
      if ((count[f][v] || 0) >= floorOf(f, v)) break;
      if (fits(w)) take(w);
    }
  }

  // 2. Fill round-robin over (type x culture) cells.
  const byCell = new Map();
  for (const w of ranked) {
    const k = cellOf(w);
    if (!byCell.has(k)) byCell.set(k, []);
    byCell.get(k).push(w);
  }
  const keys = [...byCell.keys()].sort();
  const pos = Object.fromEntries(keys.map((k) => [k, 0]));
  // How much a work would help the spread of the facets the cells do not already balance, and of
  // the sources (the Met alone could fill most cells; other collections make better credits).
  const bySource = {};
  for (const w of out) bySource[w.source] = (bySource[w.source] || 0) + 1;
  const spread = (w) =>
    -((count.era[w.tags.era] || 0) + (count.subject[w.tags.subject] || 0) + (count.material[w.tags.material] || 0) +
      (count.place[w.tags.place] || 0) + 3 * (bySource[w.source] || 0)) / T;
  let progress = true;
  while (out.length < T && progress) {
    progress = false;
    for (const k of keys) {
      if (out.length >= T) break;
      const list = byCell.get(k);
      // Look a little ahead in the cell's ranking and take the candidate that best helps the spread.
      let best = null, bestScore = -Infinity, seenFit = 0;
      for (let i = pos[k]; i < list.length && seenFit < 24; i++) {
        const w = list[i];
        if (!fits(w)) {
          if (i === pos[k]) pos[k]++;
          continue;
        }
        seenFit++;
        const s = w.quality * 0.25 + spread(w) * 20;
        if (s > bestScore) (best = w), (bestScore = s);
      }
      if (best) take(best), (bySource[best.source] = (bySource[best.source] || 0) + 1), (progress = true);
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Counts per facet value, in vocabulary order. */
export function facetCounts(works, vocab) {
  const c = {};
  for (const f of vocab.names) {
    c[f] = Object.fromEntries(vocab.facets[f].map((v) => [v, 0]));
    for (const w of works) c[f][w.tags[f]]++;
  }
  return c;
}
