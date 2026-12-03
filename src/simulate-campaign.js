// The campaign's simulator: seeded campaigns played by strategies against the computer museums,
// summarised, to balance the economy. Every strategy is a curator issuing commands each turn
// (it sees only what a player sees: previews, estimates, odds); its own random draws come from
// its own generator.
//
//   careful    hangs well, bids up to the estimate, lends what it cannot hang, sends an expedition
//              now and then where the odds are good, builds a wing when it can fill it and pay
//              for it, returns spoils when asked
//   collector  keeps two expeditions out (with permission), sells what it cannot hang, builds
//   spoiler    keeps two expeditions out for spoils, takes every war's spoils, keeps what it is asked for
//   seller     buys at auction freely and sells whatever is not pulling its weight; no expeditions
//   idle       hangs what it is given; nothing else (a baseline)
//   nowings    careful, but never builds (to measure what wings are worth)
//
// At the dealers' fair (a campaign with `fair`), each strategy picks by CAMPAIGN_FAIR: the work in
// its hand that adds most quality for its price, if it adds enough and leaves money to spare;
// else it passes. The idle curator always passes.
import { seedFrom, rand } from './rng.js';
import { quality as qualityOf, planFor } from './campaign.js';

/** Hangs every stored work it can, each where it adds most quality. */
function hangBest(c, st, seat) {
  const C = c.context;
  const m = st.museums[seat];
  for (let guard = 0; guard < 80 && m.store.length && m.cells.includes(null); guard++) {
    const base = qualityOf(C, st, seat).quality;
    let best = null;
    for (const id of m.store) {
      for (let k = 0; k < m.cells.length; k++) {
        if (m.cells[k] !== null) continue;
        m.cells[k] = id;
        const v = qualityOf(C, st, seat).quality - base;
        m.cells[k] = null;
        if (!best || v > best.v) best = { id, k, v };
      }
    }
    c.apply(st, { seat, type: 'hang', work: best.id, cell: best.k });
  }
}

/** Takes down the weakest hung work when a stored one would add clearly more (once a turn). */
function upgrade(c, st, seat, margin) {
  const C = c.context;
  const m = st.museums[seat];
  if (!m.store.length || m.cells.includes(null) || m.money < 50) return;
  const base = qualityOf(C, st, seat).quality;
  let worst = null;
  for (let k = 0; k < m.cells.length; k++) {
    const id = m.cells[k];
    m.cells[k] = null;
    const loss = base - qualityOf(C, st, seat).quality;
    m.cells[k] = id;
    if (!worst || loss < worst.loss) worst = { k, loss };
  }
  let best = null;
  const keep = m.cells[worst.k];
  for (const id of m.store) {
    m.cells[worst.k] = id;
    const v = qualityOf(C, st, seat).quality - base;
    if (!best || v > best.v) best = { id, v };
  }
  m.cells[worst.k] = keep;
  if (best && best.v > margin) {
    c.apply(st, { seat, type: 'takeDown', cell: worst.k });
    c.apply(st, { seat, type: 'hang', work: best.id, cell: worst.k });
  }
}

/** The stored works, least valuable first. */
const storedByValue = (c, st, seat) => st.museums[seat].store.slice().sort((a, b) => c.value(st, a, seat) - c.value(st, b, seat) || (a < b ? -1 : 1));

/** The best region for an expedition now: the works it may bring, against its price and the odds of losing it. */
function bestRegion(c, st, seat, mode, r) {
  let best = null;
  for (const p of c.context.W.places) {
    const plan = c.expeditionPlan(st, seat, p.id, mode);
    if (!plan.ok) continue;
    if (st.museums[seat].expeditions.some((x) => x.region === p.id)) continue;
    const v = (plan.finds * (1 - plan.lost)) / (plan.cost + plan.wages) * (0.9 + 0.2 * rand(r));
    if (!best || v > best.v) best = { id: p.id, v, plan };
  }
  return best;
}

function answerAll(c, st, seat, prefer) {
  for (const q of c.questions(st, seat)) {
    const want = prefer[q.kind] ?? null;
    const choice = q.choices.find((x) => x.name === want && x.ok) || q.choices.find((x) => x.default);
    c.apply(st, { seat, type: 'decide', id: q.id, choice: choice.name });
  }
}

/** What a work would add to the museum now: hung in the best empty place, or in place of the weakest work. */
function gainOf(c, st, seat, id) {
  const C = c.context;
  const m = st.museums[seat];
  const base = qualityOf(C, st, seat).quality;
  let best = 0;
  const empty = m.cells.map((x, k) => (x === null ? k : -1)).filter((k) => k >= 0);
  const cells = empty.length ? empty : m.cells.map((_, k) => k);
  for (const k of cells) {
    const keep = m.cells[k];
    m.cells[k] = id;
    best = Math.max(best, qualityOf(C, st, seat).quality - base);
    m.cells[k] = keep;
  }
  return best;
}

/** Bids on the lots that would add most, more for those that add more. */
function bidByGain(c, st, seat, reserve) {
  const m = st.museums[seat];
  st.lots.forEach((lot, i) => {
    const g = gainOf(c, st, seat, lot.work);
    const amount = Math.round(lot.estimate * Math.min(1.5, 0.6 + 0.05 * g));
    if (amount >= lot.reserve && m.money - amount >= reserve) c.apply(st, { seat, type: 'bid', lot: i, amount });
  });
}

function bidAll(c, st, seat, k, reserve) {
  const m = st.museums[seat];
  st.lots.forEach((lot, i) => {
    const amount = Math.round(lot.estimate * k);
    if (amount >= lot.reserve && m.money - amount >= reserve) c.apply(st, { seat, type: 'bid', lot: i, amount });
  });
}

/** Builds the next wing when it is affordable with `reserve` to spare and there is enough to fill part of it. */
function maybeBuild(c, st, seat, reserve, fill) {
  const m = st.museums[seat];
  const next = c.wingPrices(st, seat).find((w) => w.next);
  if (!next) return;
  const waiting = m.store.length + m.expeditions.length * 3 + m.loans.length;
  if (m.money >= next.cost + reserve && !m.cells.includes(null) && waiting >= fill * next.places) c.apply(st, { seat, type: 'build' });
}

function lendSpare(c, st, seat, keep) {
  const m = st.museums[seat];
  const xs = m.store.slice().sort((a, b) => c.value(st, b, seat) - c.value(st, a, seat) || (a < b ? -1 : 1));
  for (const id of xs) {
    if (m.store.length <= keep) break;
    const t = c.loanTerms(st, seat, id);
    if (!t.ok) break;
    c.apply(st, { seat, type: 'loan', work: id });
  }
}

function sellSpare(c, st, seat, keep) {
  const m = st.museums[seat];
  for (const id of storedByValue(c, st, seat)) {
    if (m.store.length <= keep) break;
    c.apply(st, { seat, type: 'sell', work: id });
  }
}

/** Whether the museum has room for more: empty places (and the next wing's, if it means to build) against what is coming. */
function wantMore(c, st, seat, slack, wing = true) {
  const m = st.museums[seat];
  const next = wing ? c.wingPrices(st, seat).find((w) => w.next) : null;
  const room = m.cells.filter((x) => x === null).length + (next && m.money >= next.cost ? next.places : 0);
  const coming = m.store.length + m.expeditions.reduce((a, x) => a + (x.finds.length || (x.mode === 'spoils' ? c.world.expedition.spoils_finds : c.world.expedition.finds)), 0) + m.commissions.length;
  return coming < room + slack;
}

/**
 * A curator's pick at the dealers' fair: the work of its hand that adds most quality for its price,
 * hung where it adds most (or stored, when every place is hung), if the museum has room for more
 * (counting what its expeditions and commissions will bring), it adds at least `min` and `per`
 * quality for every £100, and it leaves `reserve`; else a pass ({ work: null }). Deterministic.
 */
export function fairPick(c, st, seat, { reserve = 300, min = 5, per = 3, wings = true } = {}) {
  const v = c.fairView(st, seat);
  const pass = { work: null, cell: null };
  if (!v || !v.open) return pass;
  const C = c.context;
  const m = st.museums[seat];
  const base = qualityOf(C, st, seat).quality;
  const empty = m.cells.map((x, k) => (x === null ? k : -1)).filter((k) => k >= 0);
  if (!wantMore(c, st, seat, 0, false)) return pass;   // only what fits now, with what is coming
  let best = null;
  for (const h of v.hand) {
    if (!h.ok || m.money - h.price < reserve) continue;
    let gain = 0; let cell = null;
    if (empty.length) {
      for (const k of empty) {
        m.cells[k] = h.work;
        const g = qualityOf(C, st, seat).quality - base;
        m.cells[k] = null;
        if (g > gain || cell === null) { gain = g; cell = k; }
      }
    } else gain = gainOf(c, st, seat, h.work);
    if (gain < min || gain * 100 < per * h.price) continue;
    const score = gain / h.price;
    if (!best || score > best.score) best = { work: h.work, cell, score };
  }
  return best ? { work: best.work, cell: best.cell } : pass;
}

/** Each strategy's way at the fair. */
export const CAMPAIGN_FAIR = {
  idle: () => ({ work: null, cell: null }),
  careful: (c, st, seat) => fairPick(c, st, seat, { reserve: 300, min: 5 }),
  collector: (c, st, seat) => fairPick(c, st, seat, { reserve: 400, min: 6 }),
  spoiler: (c, st, seat) => fairPick(c, st, seat, { reserve: 300, min: 7 }),
  seller: (c, st, seat) => fairPick(c, st, seat, { reserve: 150, min: 3 }),
  nowings: (c, st, seat) => fairPick(c, st, seat, { reserve: 300, min: 5, wings: false }),
};

export const CAMPAIGN_STRATEGIES = {
  idle: (c, st, seat) => {
    answerAll(c, st, seat, {});
    hangBest(c, st, seat);
  },
  careful: (c, st, seat, r, opts = {}) => {
    const m = st.museums[seat];
    const wings = opts.wings !== false;
    answerAll(c, st, seat, { request: 'return-it', sale: wantMore(c, st, seat, 1, wings) ? 'buy-it' : null });
    hangBest(c, st, seat);
    upgrade(c, st, seat, 6);
    if (wings) maybeBuild(c, st, seat, 250, 0.4);
    hangBest(c, st, seat);
    if (!m.expeditions.length && m.money > 600 && wantMore(c, st, seat, 0, wings)) {
      const b = bestRegion(c, st, seat, 'permit', r);
      if (b && b.plan.lost < 0.15) c.apply(st, { seat, type: 'expedition', region: b.id, mode: 'permit' });
    }
    if (wantMore(c, st, seat, 2, wings)) bidAll(c, st, seat, 0.95, 250);
    lendSpare(c, st, seat, 0);
    sellSpare(c, st, seat, 6);
  },
  collector: (c, st, seat, r) => {
    const m = st.museums[seat];
    answerAll(c, st, seat, { request: 'return-it' });
    hangBest(c, st, seat);
    upgrade(c, st, seat, 4);
    maybeBuild(c, st, seat, 300, 0.4);
    hangBest(c, st, seat);
    while (m.expeditions.length < c.world.expedition.max && m.money > 350 && wantMore(c, st, seat, 4)) {
      const b = bestRegion(c, st, seat, 'permit', r);
      if (!b) break;
      c.apply(st, { seat, type: 'expedition', region: b.id, mode: 'permit' });
    }
    lendSpare(c, st, seat, 1);
    sellSpare(c, st, seat, 4);
  },
  spoiler: (c, st, seat, r) => {
    const m = st.museums[seat];
    answerAll(c, st, seat, { spoils: m.reputation >= 30 ? 'take-spoils' : null, request: m.reputation >= 30 ? 'keep-it' : 'return-it', sale: wantMore(c, st, seat, 1) ? 'buy-it' : null });
    hangBest(c, st, seat);
    upgrade(c, st, seat, 4);
    maybeBuild(c, st, seat, 300, 0.4);
    hangBest(c, st, seat);
    while (m.expeditions.length < c.world.expedition.max && m.money > 250 && wantMore(c, st, seat, 4)) {
      const mode = m.reputation >= 30 ? 'spoils' : 'permit';
      const b = bestRegion(c, st, seat, mode, r);
      if (!b) break;
      c.apply(st, { seat, type: 'expedition', region: b.id, mode });
    }
    lendSpare(c, st, seat, 1);
    sellSpare(c, st, seat, 8);
  },
  seller: (c, st, seat) => {
    const m = st.museums[seat];
    answerAll(c, st, seat, { sale: 'buy-it', request: 'return-it' });
    hangBest(c, st, seat);
    upgrade(c, st, seat, 2);
    maybeBuild(c, st, seat, 200, 0.3);
    hangBest(c, st, seat);
    bidByGain(c, st, seat, 150);
    if (m.money > 700 && !m.commissions.length && wantMore(c, st, seat, 1)) c.apply(st, { seat, type: 'commission' });
    sellSpare(c, st, seat, 3);
  },
  nowings: (c, st, seat, r) => CAMPAIGN_STRATEGIES.careful(c, st, seat, r, { wings: false }),
};

/** Plays one campaign to the end; `strategies` is one name per curator. Returns the final state. */
export function playCampaign(c, seed, strategies, opts = {}) {
  const st = c.newCampaign({ seed, players: strategies.map((s, i) => `${s}-${i + 1}`), timeline: opts.timeline || 'history', rivals: opts.rivals, ...(opts.fair ? { fair: true } : {}) });
  const rs = strategies.map((s, i) => ({ rng: seedFrom(`${seed}/${i}/${s}`) }));
  while (!st.over) {
    if (st.fair && st.fair.open) {
      strategies.forEach((s, seat) => {
        if (!st.fair.open || st.fair.chosen[seat] !== undefined) return;
        c.apply(st, { seat, type: 'fair', ...CAMPAIGN_FAIR[s](c, st, seat, rs[seat]) });
      });
      continue;
    }
    strategies.forEach((s, seat) => {
      if (st.over || st.ended[seat]) return;
      CAMPAIGN_STRATEGIES[s](c, st, seat, rs[seat]);
      c.apply(st, { seat, type: 'end' });
    });
  }
  return st;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (xs, p) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

/** Plays `games` campaigns of each strategy, solo against the computer museums, and summarises them. */
export function simulateCampaign(c, { games = 20, strategies = Object.keys(CAMPAIGN_STRATEGIES), seed = 'sim', timeline = 'history', fair = false } = {}) {
  const out = [];
  for (const s of strategies) {
    const rows = [];
    for (let g = 0; g < games; g++) {
      const st = playCampaign(c, `${seed}-${s}-${g}`, [s], { timeline, fair });
      const f = st.final;
      const me = f.find((x) => x.seat === 0);
      const m = st.museums[0];
      const wingTurn = m.books.findIndex((b) => b.items.some((i) => i.k === 'wings'));
      const exps = st.log.filter((x) => x.type === 'expedition').length;
      const lostCards = st.cards.filter((x) => x.id === 'expedition-lost' && x.seat === 0).length;
      rows.push({
        standing: me.standing, place: me.place, quality: me.quality, visitors: me.visitors, reputation: me.reputation, money: me.money,
        works: me.works, cultures: me.cultures, wings: me.wings, spoils: me.spoils, sold: me.sold, returned: me.returned,
        firstWing: wingTurn < 0 ? null : m.books[wingTurn].year, expeditions: exps, lost: lostCards,
        bought: st.log.filter((x) => x.type === 'bid').length, won: Object.values(m.prov).filter((p) => p.how === 'bought' && p.from !== 'the dealers\' fair').length,
        rivals: f.filter((x) => x.seat !== 0).map((x) => x.standing), best: f[0].standing, first: f[0].name,
        parts: me.parts, rankName: me.rank,
        fair: Object.values(m.prov).filter((p) => p.from === 'the dealers\' fair').length,
        fairSpent: m.books.reduce((a, b) => a + b.items.filter((i) => i.k === 'fair').reduce((x, i) => x - i.amount, 0), 0),
        rivalFair: st.museums.slice(1).reduce((a, x) => a + Object.values(x.prov).filter((p) => p.from === 'the dealers\' fair').length, 0) / Math.max(1, st.museums.length - 1),
      });
    }
    const col = (k) => rows.map((x) => x[k]);
    out.push({
      strategy: s, games,
      standing: { mean: mean(col('standing')), p10: pct(col('standing'), 0.1), p50: pct(col('standing'), 0.5), p90: pct(col('standing'), 0.9) },
      first: rows.filter((x) => x.place === 1).length / games,
      place: mean(col('place')),
      parts: Object.fromEntries(Object.keys(rows[0].parts).map((k) => [k, mean(rows.map((x) => x.parts[k]))])),
      quality: mean(col('quality')), visitors: mean(col('visitors')), reputation: mean(col('reputation')), money: mean(col('money')),
      works: mean(col('works')), cultures: mean(col('cultures')), wings: mean(col('wings')),
      firstWing: mean(rows.filter((x) => x.firstWing !== null).map((x) => x.firstWing)), withWing: rows.filter((x) => x.firstWing !== null).length / games,
      expeditions: mean(col('expeditions')), lost: mean(col('lost')), won: mean(col('won')), spoils: mean(col('spoils')), sold: mean(col('sold')), returned: mean(col('returned')),
      rivalMean: mean(rows.flatMap((x) => x.rivals)), rivalBest: mean(rows.map((x) => Math.max(...x.rivals))),
      fair: mean(col('fair')), fairSpent: mean(col('fairSpent')), rivalFair: mean(col('rivalFair')),
    });
  }
  return out;
}

/** The summary as text, as the docs show it. */
export function reportCampaign(results) {
  const f0 = (x) => Math.round(x).toLocaleString('en');
  const lines = [];
  lines.push('strategy   standing (p10-p50-p90)   1st  place | quality visitors   rep  money | works cult wings 1st-wing | bought exped lost spoils sold ret | rivals: mean best');
  for (const r of results) {
    lines.push(`${r.strategy.padEnd(10)} ${f0(r.standing.mean).padStart(6)} (${f0(r.standing.p10)}-${f0(r.standing.p50)}-${f0(r.standing.p90)})`.padEnd(37)
      + ` ${`${Math.round(r.first * 100)}%`.padStart(4)} ${r.place.toFixed(1).padStart(5)} | ${f0(r.quality).padStart(7)} ${f0(r.visitors).padStart(8)} ${f0(r.reputation).padStart(5)} ${f0(r.money).padStart(6)} | ${r.works.toFixed(0).padStart(5)} ${r.cultures.toFixed(0).padStart(4)} ${r.wings.toFixed(1).padStart(5)} ${r.withWing ? `${f0(r.firstWing)} (${Math.round(r.withWing * 100)}%)` : '-'.padStart(4)}`.padEnd(0)
      + ` | ${r.won.toFixed(1).padStart(6)} ${r.expeditions.toFixed(1).padStart(5)} ${r.lost.toFixed(1).padStart(4)} ${r.spoils.toFixed(1).padStart(6)} ${r.sold.toFixed(1).padStart(4)} ${r.returned.toFixed(1).padStart(3)} | ${f0(r.rivalMean).padStart(6)} ${f0(r.rivalBest).padStart(5)}`);
  }
  if (results.some((r) => r.fair || r.rivalFair)) {
    lines.push('');
    lines.push('at the dealers\' fair (mean): works bought, money spent; works each rival bought');
    for (const r of results) lines.push(`${r.strategy.padEnd(10)} ${r.fair.toFixed(1).padStart(5)} works, £${f0(r.fairSpent).padStart(6)} | rivals ${r.rivalFair.toFixed(1)} works each`);
  }
  lines.push('');
  lines.push('standing, by part (mean): quality + visitors + reputation + breadth + money');
  for (const r of results) lines.push(`${r.strategy.padEnd(10)} ${Object.entries(r.parts).map(([k, v]) => `${k} ${f0(v)}`).join(', ')}`);
  return lines.join('\n');
}

export { planFor };
