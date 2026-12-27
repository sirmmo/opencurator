// The arrangement scorer: what a row of items, put in order by a player, has in it. A game in the
// shelf mode (src/shelf.js) asks it of every shelf after every move, so nothing here knows about
// books: an item has tags (a facet holds one value or several), keys (numbers or texts that can be
// put in order), a size and maybe a colour; a row is a list of items and separators.
//
// The player chooses the order and the groupings; the scorer only recognises them. It looks, in
// every run of items between two separators (a "segment"), for each of the game's criteria
// ([[harmony]] in game.toml), of five kinds:
//
//   group      side by side, sharing a value of a facet (an author, a subject, a language)
//   order      a key rising or falling at every step (the year, the title, the size)
//   gradient   a colour moving steadily one way (hue round the wheel, or light to dark)
//   mirror     the same values read from either end (a facet's, or a key's within a tolerance)
//   alternate  two values taking turns, ABAB
//
// and returns each "harmony" found, with where it is, what it is about, how clean it is and its
// points. Points grow with length (a triangle: each item past the minimum adds one more than the
// last), times the criterion's weight, times its quality (an even gradient, an order without ties),
// times a tag's rarity for groups (a run of the commonest language counts for little), plus a
// share when a separator frames it on its own; a group on a tag that `common` of the collection or
// more carries does not count at all. The same rows always give the same harmonies.

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

export const HARMONY_KINDS = {
  group: { needs: ['facet'], doc: 'side by side, sharing a value of `facet`' },
  order: { needs: ['key'], doc: '`key` rising (or falling) at every step' },
  gradient: { needs: [], doc: 'the colour moving one way: `channel` hue (round the wheel) or light, each step at most `step`, `span` in all' },
  mirror: { needs: [], doc: 'the same `facet` values (or `key`, within `tolerance`) read from either end' },
  alternate: { needs: ['facet'], doc: 'two values of `facet` taking turns' },
};

/** A text in a language: a plain string, or { en, it, ... } (falling back to English, then the first). */
export function textIn(x, lang = 'en') {
  if (x === null || x === undefined) return '';
  if (!isObj(x)) return String(x);
  return x[lang] ?? x.en ?? Object.values(x)[0] ?? '';
}

/** The points for a run of `len` when the criterion asks for `min`: 1, 3, 6, 10, ... */
export const lengthPoints = (len, min) => (len < min ? 0 : ((len - min + 1) * (len - min + 2)) / 2);

const tagsOf = (item, facet) => {
  const v = item.tags?.[facet];
  return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
};
const one = (item, facet) => tagsOf(item, facet)[0] ?? null;
const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : a < b ? -1 : a > b ? 1 : 0);

/** The segments of a row: maximal runs of items between separators, with their positions. */
export function segments(row) {
  const out = [];
  let cur = null;
  row.forEach((slot, at) => {
    if (slot && slot.item) {
      if (!cur) { cur = { start: at, items: [], left: at === 0 ? 'end' : 'sep' }; out.push(cur); }
      cur.items.push(slot.item);
    } else {
      if (cur) cur.right = 'sep';
      cur = null;
    }
  });
  if (cur) cur.right = 'end';
  return out;
}

// --- finding runs in a segment's items: each returns [{ i, j, ...data }] with j exclusive ------

function groupRuns(items, h) {
  const out = [];
  const values = new Set();
  for (const it of items) for (const v of tagsOf(it, h.facet)) values.add(v);
  for (const v of [...values].sort()) {
    let i = 0;
    while (i < items.length) {
      if (!tagsOf(items[i], h.facet).includes(v)) { i++; continue; }
      let j = i + 1;
      while (j < items.length && tagsOf(items[j], h.facet).includes(v)) j++;
      if (j - i >= h.min) out.push({ i, j, value: v, quality: 1 });
      i = j;
    }
  }
  return out;
}

function orderRuns(items, h) {
  const out = [];
  const key = (it) => it.keys?.[h.key];
  for (const dir of [1, -1]) {
    let i = 0;
    while (i < items.length - 1) {
      if (key(items[i]) === undefined || key(items[i]) === null) { i++; continue; }
      let j = i + 1; let ties = 0;
      while (j < items.length) {
        const a = key(items[j - 1]); const b = key(items[j]);
        if (b === undefined || b === null) break;
        const d = cmp(b, a) * dir;
        if (d > 0 || (d === 0 && h.ties)) { if (d === 0) ties++; j++; } else break;
      }
      const len = j - i;
      // A run of all the same value is a group, not an order; ties count against the run.
      if (len - ties >= h.min && cmp(key(items[j - 1]), key(items[i])) !== 0) {
        out.push({ i, j, dir, from: key(items[i]), to: key(items[j - 1]), quality: 1 - 0.5 * (ties / (len - 1)), ties });
      }
      i = Math.max(i + 1, j - 1);
    }
  }
  return dedupeSpans(out);
}

const hueDiff = (a, b) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d <= -180) d += 360; return d; };

function gradientRuns(items, h) {
  const out = [];
  const ch = h.channel;
  const col = (it) => it[h.colour] || null;
  const usable = (c) => c && (ch !== 'hue' || (c.s ?? 1) >= h.saturation);
  const diff = (a, b) => (ch === 'hue' ? hueDiff(a.h, b.h) : (b.l - a.l));
  let i = 0;
  while (i < items.length - 1) {
    if (!usable(col(items[i]))) { i++; continue; }
    let j = i + 1; let sign = 0; let total = 0; const steps = [];
    while (j < items.length) {
      const a = col(items[j - 1]); const b = col(items[j]);
      if (!usable(b)) break;
      const d = diff(a, b);
      if (Math.abs(d) > h.step) break;
      const s = Math.abs(d) < h.flat ? 0 : Math.sign(d);
      if (s && sign && s !== sign) break;
      if (s) sign = s;
      total += d; steps.push(Math.abs(d)); j++;
    }
    const len = j - i;
    if (len >= h.min && Math.abs(total) >= h.span) {
      const mean = steps.reduce((x, y) => x + y, 0) / steps.length;
      const sd = Math.sqrt(steps.reduce((x, y) => x + (y - mean) ** 2, 0) / steps.length);
      const flat = steps.filter((s) => s < h.flat).length;
      const quality = Math.max(0.5, 1 - 0.5 * (mean ? sd / mean : 1) - 0.25 * (flat / steps.length));
      out.push({ i, j, dir: sign, from: col(items[i]), to: col(items[j - 1]), span: Math.round(Math.abs(total)), quality: round2(quality) });
    }
    i = Math.max(i + 1, j - 1);
  }
  return out;
}

function mirrorRuns(items, h) {
  const val = h.key ? (it) => it.keys?.[h.key] : (it) => one(it, h.facet);
  const same = h.key ? (a, b) => a !== undefined && b !== undefined && Math.abs(a - b) <= h.tolerance : (a, b) => a !== null && a === b;
  const found = [];
  const n = items.length;
  for (let c = 0; c < 2 * n - 1; c++) {
    let i = Math.floor(c / 2); let j = i + (c % 2);
    if (i !== j && !same(val(items[i]), val(items[j]))) continue;
    while (i - 1 >= 0 && j + 1 < n && same(val(items[i - 1]), val(items[j + 1]))) { i--; j++; }
    const len = j - i + 1;
    if (len < h.min) continue;
    const vs = items.slice(i, j + 1).map(val);
    const distinct = h.key ? Math.max(...vs) - Math.min(...vs) > h.tolerance : new Set(vs).size > 1;
    if (distinct) found.push({ i, j: j + 1, quality: 1 });
  }
  // Only the widest: a mirror inside a longer one is part of it.
  return found.filter((a) => !found.some((b) => b !== a && b.i <= a.i && b.j >= a.j && b.j - b.i > a.j - a.i));
}

function alternateRuns(items, h) {
  const out = [];
  const val = (it) => one(it, h.facet);
  let i = 0;
  while (i < items.length - 1) {
    const a = val(items[i]); const b = val(items[i + 1]);
    if (a === null || b === null || a === b) { i++; continue; }
    let j = i + 2;
    while (j < items.length && val(items[j]) === val(items[j - 2])) j++;
    if (j - i >= h.min) out.push({ i, j, values: [a, b], quality: 1 });
    i = j - 1;
  }
  return out;
}

const round2 = (x) => Math.round(x * 100) / 100;
function dedupeSpans(runs) {
  const seen = new Set();
  return runs.filter((r) => { const k = `${r.i}:${r.j}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

const FINDERS = { group: groupRuns, order: orderRuns, gradient: gradientRuns, mirror: mirrorRuns, alternate: alternateRuns };

/**
 * The criteria from game.toml's [[harmony]] tables, checked. `facets` and `keys` are the game's
 * ({ id: ... } maps); `bad(path, message)` collects errors.
 */
export function buildHarmonies(list, { facets = new Map(), keys = new Map(), colour = 'colour' } = {}, bad = () => {}) {
  return list.map((h, n) => {
    const p = `harmony.${n}`;
    const kind = HARMONY_KINDS[h.kind];
    if (!kind) { bad(`${p}.kind`, `must be one of ${Object.keys(HARMONY_KINDS).join(', ')}`); return null; }
    for (const k of kind.needs) if (h[k] === undefined) bad(`${p}.${k}`, `a ${h.kind} harmony needs ${k}`);
    if (h.kind === 'mirror' && h.facet === undefined && h.key === undefined) bad(p, 'a mirror harmony needs a facet or a key');
    if (h.facet !== undefined && !facets.has(h.facet)) bad(`${p}.facet`, `no facet ${JSON.stringify(h.facet)}`);
    if (h.key !== undefined && !keys.has(h.key)) bad(`${p}.key`, `no key ${JSON.stringify(h.key)}`);
    const id = h.id || `${h.kind}-${h.facet || h.key || h.channel || n + 1}`;
    const defaults = {
      group: { min: 2 }, order: { min: 4 }, gradient: { min: 4 }, mirror: { min: 5 }, alternate: { min: 4 },
    }[h.kind];
    const out = {
      id, kind: h.kind, facet: h.facet ?? null, key: h.key ?? null,
      min: h.min ?? defaults.min, weight: h.weight ?? 1,
      name: h.name ?? id, nameUp: h.name_up ?? null, nameDown: h.name_down ?? null, text: h.text ?? '',
      rarity: h.rarity ?? (h.kind === 'group'), ties: h.ties ?? false,
      channel: h.channel ?? 'hue', step: h.step ?? (h.channel === 'light' ? 16 : 45), span: h.span ?? (h.channel === 'light' ? 24 : 60),
      flat: h.flat ?? 3, saturation: h.saturation ?? 0.12, colour: h.colour ?? colour, tolerance: h.tolerance ?? 0,
      frame: h.frame ?? 0.25, enabled: h.enabled !== false, common: h.common ?? 1,
    };
    if (!Number.isInteger(out.min) || out.min < 2) bad(`${p}.min`, 'must be a whole number >= 2');
    if (typeof out.weight !== 'number' || out.weight < 0) bad(`${p}.weight`, 'must be a number >= 0');
    if (!['hue', 'light'].includes(out.channel)) bad(`${p}.channel`, 'must be hue or light');
    if (typeof out.common !== 'number' || out.common <= 0 || out.common > 1) bad(`${p}.common`, 'must be a share above 0, up to 1');
    return out;
  }).filter(Boolean);
}

/**
 * How common each tag is in a collection: { facet: { value: share } }, the share of items that
 * carry it. Groups on a rare tag count fully; on one most items carry, for little.
 */
export function tagShares(items, facetIds) {
  const out = {};
  for (const f of facetIds) {
    const n = new Map();
    for (const it of items) for (const v of new Set(tagsOf(it, f))) n.set(v, (n.get(v) || 0) + 1);
    out[f] = Object.fromEntries([...n].map(([v, c]) => [v, c / Math.max(1, items.length)]));
  }
  return out;
}
const rarityOf = (share) => Math.max(0.15, 1 - share);

/**
 * Every harmony in `rows` (each a list of slots: { item } with the item's data, or a separator
 * { sep }, or null). `opts.shares` from tagShares; `opts.only` limits to some criteria's ids.
 * Returns { total, rows: [row totals], harmonies: [...] }.
 */
export function arrange(harmonies, rows, opts = {}) {
  const shares = opts.shares || {};
  const out = { total: 0, rows: rows.map(() => 0), harmonies: [] };
  rows.forEach((row, r) => {
    for (const seg of segments(row)) {
      for (const h of harmonies) {
        if (!h.enabled || (opts.only && !opts.only.includes(h.id))) continue;
        for (const run of FINDERS[h.kind](seg.items, h)) {
          // A group on a tag at least `common` of the collection carries is no harmony at all.
          if (h.kind === 'group' && (shares[h.facet]?.[run.value] ?? 0) >= h.common) continue;
          const len = run.j - run.i;
          const framed = run.i === 0 && run.j === seg.items.length && (seg.left === 'sep' || seg.right === 'sep');
          const rarity = h.kind === 'group' && h.rarity ? rarityOf(shares[h.facet]?.[run.value] ?? 0) : 1;
          const raw = lengthPoints(len, h.min) * h.weight * run.quality * rarity * (framed ? 1 + h.frame : 1);
          const points = raw > 0 ? Math.max(1, Math.round(raw)) : 0;
          const items = seg.items.slice(run.i, run.j).map((it) => it.id);
          const { i, j, ...data } = run;
          out.harmonies.push({
            key: harmonyKey(h, run), criterion: h.id, kind: h.kind, row: r, start: seg.start + i, end: seg.start + j,
            length: len, items, ...data, rarity: round2(rarity), framed, points,
          });
          out.rows[r] += points;
          out.total += points;
        }
      }
    }
  });
  return out;
}

/**
 * What a harmony is, independent of where it stands: its criterion and value, for a notebook that
 * lists each kind of harmony once ("a run of Dickens", "the years in order", "blue to green").
 */
export function harmonyKey(h, run) {
  if (h.kind === 'group') return `${h.id}:${run.value}`;
  if (h.kind === 'alternate') return `${h.id}:${run.values.slice().sort().join('+')}`;
  if (h.kind === 'gradient') return `${h.id}:${run.dir > 0 ? 'up' : 'down'}`;
  return h.id;
}

/**
 * A harmony's name in a language, from its criterion's template (`name`, or `name_up` / `name_down`
 * for a run going up or down): {value} (a group's tag, as the game labels it; {value.phrase} for
 * another field of the tag's vocabulary entry), {a} and {b} (an alternation's two), {from} and {to}
 * (an order's or gradient's ends, as `show(kind, x, lang, 'from' | 'to')` says), {n} (how many).
 * `label(facet, value, lang, field)` labels tags.
 */
export function harmonyName(crit, hm, lang, { label = (f, v) => v, show = (k, x) => String(x) } = {}) {
  const tpl = (hm.dir > 0 && crit.nameUp) || (hm.dir < 0 && crit.nameDown) || crit.name;
  const t = textIn(tpl, lang);
  const kind = crit.kind === 'gradient' ? `colour.${crit.channel}` : crit.key;
  const vals = {
    a: hm.values ? label(crit.facet, hm.values[0], lang) : '',
    b: hm.values ? label(crit.facet, hm.values[1], lang) : '',
    from: hm.from !== undefined ? show(kind, hm.from, lang, 'from') : '',
    to: hm.to !== undefined ? show(kind, hm.to, lang, 'to') : '',
    n: String(hm.length),
  };
  return t.replace(/\{(value(?:\.[a-z_]+)?|a|b|from|to|n)\}/g, (_, k) => {
    if (k.startsWith('value')) return hm.value !== undefined ? label(crit.facet, hm.value, lang, k.split('.')[1] || 'label') : '';
    return vals[k];
  });
}
