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
import { projectTerms, eraNow, provenanceOf } from './long.js';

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
const ownFree = (m, id) => !m.prov[id]?.borrowed && !m.prov[id]?.custody;
const storedByValue = (c, st, seat) => st.museums[seat].store.filter((id) => ownFree(st.museums[seat], id)).sort((a, b) => c.value(st, a, seat) - c.value(st, b, seat) || (a < b ? -1 : 1));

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
  if (st.long) prefer = { ...LONG_ANSWERS[LONG_STYLE[seat] || 'careful'](c, st, seat), ...prefer };
  for (const q0 of c.questions(st, seat)) {
    // Each question's answers as they stand now (an earlier answer may have spent the money).
    const q = c.questions(st, seat).find((x) => x.id === q0.id);
    if (!q) continue;
    let want = prefer[q.kind] ?? null;
    if (typeof want === 'function') want = want(q);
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
  if (!next || next.notYet) return;
  const waiting = m.store.length + m.expeditions.length * 3 + m.loans.length;
  if (m.money >= next.cost + reserve && !m.cells.includes(null) && waiting >= fill * next.places) c.apply(st, { seat, type: 'build' });
}

function lendSpare(c, st, seat, keep) {
  const m = st.museums[seat];
  const xs = m.store.filter((id) => ownFree(m, id)).sort((a, b) => c.value(st, b, seat) - c.value(st, a, seat) || (a < b ? -1 : 1));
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
  const next = wing ? c.wingPrices(st, seat).find((w) => w.next && !w.notYet) : null;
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

// ------------------------------------------------------------------------------------- the long campaign
// Each strategy's way with the long campaign's questions and projects (LONG_STYLE says which a
// seat plays: set by playCampaign). careful: evacuates, returns what is claimed (or lends it back),
// funds every project of its age, rewrites its displays, drops a protested sponsor, caps its crowds;
// collector: keeps what it can (joint custody when it can pay), funds what brings visitors;
// spoiler: keeps everything, never evacuates; seller: sells its storeroom down, funds the shop and
// tours; idle and nowings as careful in their answers, idle funds nothing.

export const LONG_STYLE = [];

const eraNo = (st) => st.era || 0;
const LONG_ANSWERS = {
  careful: (c, st) => ({
    evacuate: 'evacuate-collection', claim: eraNo(st) >= 3 ? 'lend-back' : 'return-claim', request: 'return-it', exhibition: 'host-exhibition', sponsor: 'accept-sponsor',
    protest: 'drop-sponsor', crowds: 'timed-tickets', display: 'rewrite-labels', 'open-access': 'release-images', conservators: 'send-conservators', security: 'audit-security', 'digital-offer': 'accept-digital',
  }),
  collector: (c, st) => ({
    evacuate: 'evacuate-collection', claim: 'joint-custody', exhibition: 'host-exhibition', sponsor: 'accept-sponsor', protest: 'keep-sponsor', crowds: 'let-them-come', display: 'leave-labels',
    'open-access': 'release-images', conservators: 'keep-conservators', security: 'audit-security', 'digital-offer': 'accept-digital',
  }),
  spoiler: () => ({ evacuate: 'stay-open', claim: 'keep-claim', exhibition: 'host-exhibition', sponsor: 'accept-sponsor', protest: 'keep-sponsor', crowds: 'let-them-come', display: 'leave-labels', 'open-access': 'keep-images', security: 'trust-security' }),
  seller: () => ({ evacuate: 'evacuate-collection', claim: 'return-claim', exhibition: 'host-exhibition', sponsor: 'accept-sponsor', protest: 'keep-sponsor', crowds: 'timed-tickets', 'open-access': 'release-images', security: 'audit-security' }),
  idle: () => ({}),
};
LONG_ANSWERS.nowings = LONG_ANSWERS.careful;

/** The long campaign's projects and storeroom, by style: fund what its age offers when it can spare the money; keep the storeroom in bounds. */
function longTurn(c, st, seat, style) {
  if (!st.long || style === 'idle') return;
  const m = st.museums[seat];
  const want = { careful: ['climate', 'digitise', 'open', 'shop', 'tour'], nowings: ['climate', 'digitise', 'open', 'shop', 'tour'], collector: ['climate', 'digitise', 'open', 'tour'], spoiler: ['climate', 'shop', 'tour'], seller: ['shop', 'tour', 'climate', 'digitise'] }[style] || [];
  for (const id of want) {
    const t = projectTerms(c.context, st, seat, id);
    if (t.ok && m.money >= t.cost * 1.6 + 500) c.apply(st, { seat, type: 'project', id });
  }
  if (style === 'careful' && m.timed === false && m.crowd > 1.4) c.apply(st, { seat, type: 'project', id: 'timed' });
  // The storeroom: above what it can use, the least valuable go (clean ones; a questioned one is returned instead, by the careful).
  const keep = { careful: 10, nowings: 10, collector: 16, spoiler: 20, seller: 4 }[style] ?? 12;
  const xs = m.store.filter((id) => !m.prov[id]?.borrowed && !m.prov[id]?.custody);
  if (xs.length > keep) {
    const order = xs.sort((a, b) => c.value(st, a, seat) - c.value(st, b, seat) || (a < b ? -1 : 1));
    for (const id of order.slice(0, xs.length - keep)) {
      const p = provenanceOf(c.context, st, seat, id);
      if (style === 'careful' && ['spoils', 'colonial', 'looted', 'gaps', 'claimed'].some((k) => p.has(k))) c.apply(st, { seat, type: 'return', work: id });
      else c.apply(st, { seat, type: 'sell', work: id });
    }
  }
  void eraNow;
}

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
for (const [k, f] of Object.entries(CAMPAIGN_STRATEGIES)) {
  CAMPAIGN_STRATEGIES[k] = (c, st, seat, r, opts) => {
    if (st.long) LONG_STYLE[seat] = k;
    f(c, st, seat, r, opts);
    if (st.long && !st.over) { LONG_STYLE[seat] = k; try { longTurn(c, st, seat, k); } catch { /* a project refused: the turn goes on */ } }
  };
}

/** Plays one campaign to the end; `strategies` is one name per curator. Returns the final state. */
export function playCampaign(c, seed, strategies, opts = {}) {
  const st = c.newCampaign({ seed, players: strategies.map((s, i) => `${s}-${i + 1}`), timeline: opts.timeline || 'history', rivals: opts.rivals, ...(opts.fair ? { fair: true } : {}), ...(opts.start !== undefined ? { start: opts.start } : {}) });
  const rs = strategies.map((s, i) => ({ rng: seedFrom(`${seed}/${i}/${s}`) }));
  strategies.forEach((s, i) => { LONG_STYLE[i] = s; });
  while (!st.over) {
    // A long campaign has no end: the simulated curators retire at `until` (or after `turns`).
    if (st.long && !(st.fair && st.fair.open) && ((opts.until && st.year >= opts.until) || (opts.turns && st.turn >= opts.turns))) { c.apply(st, { seat: 0, type: 'retire' }); break; }
    if (opts.each) opts.each(st);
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

/**
 * Long campaigns (src/long.js): for each start and strategy, `games` campaigns played solo against
 * the rivals until `until` (a year), then retired. Each game's figures: its place and standing in
 * every era, its money at the start of each era, its claims and how it answered them, what it spent
 * on conservation, the storeroom, insurance and the rest, its bills unpaid, and the time a turn took.
 */
export function simulateLong(c, { games = 6, strategies = ['careful', 'collector', 'spoiler', 'seller', 'idle'], starts = c.world.starts.map((x) => x.id), seed = 'long', until = 2116, timeline = 'history' } = {}) {
  const out = [];
  for (const start of starts) {
    for (const s of strategies) {
      const rows = [];
      for (let g = 0; g < games; g++) {
        const money = {};
        let lowest = Infinity; let unpaidTurns = 0;
        const t0 = Date.now();
        const st = playCampaign(c, `${seed}-${start}-${s}-${g}`, [s], { start, until, timeline, each: (x) => {
          const m = x.museums[0];
          const era = x.long ? c.context.CW.eras[x.era].id : '';
          if (!(era in money)) money[era] = m.money;
          lowest = Math.min(lowest, m.money);
          if (m.unpaid) unpaidTurns++;
        } });
        const ms = (Date.now() - t0) / Math.max(1, st.turn);
        const m = st.museums[0];
        const qs = (st.answered || []).filter((q) => q.seat === 0 && q.kind === 'claim');
        const answers = {};
        for (const q of qs) answers[q.answer] = (answers[q.answer] || 0) + 1;
        const eras = Object.fromEntries(st.eraStand.map((e) => { const r = e.rows.find((x) => x.seat === 0); return [e.era, r ? { place: r.place, of: e.rows.length, standing: r.standing } : null]; }));
        rows.push({ turns: st.turn, ms, eras, money, end: m.money, lowest, unpaidTurns, claims: qs.length, answers, flows: m.record.flows || {}, reputation: m.reputation, condition: m.condition, works: m.cells.filter(Boolean).length + m.store.length, stored: m.store.length, wings: m.wings, firsts: Object.values(st.firsts).filter((f) => f.seat === 0).length, returned: m.returned.length });
      }
      out.push({ start, strategy: s, games, rows });
    }
  }
  return out;
}

/** The long campaigns' summary as text. */
export function reportLong(results) {
  const f0 = (x) => Math.round(x).toLocaleString('en');
  const lines = [];
  const eras = [...new Set(results.flatMap((r) => r.rows.flatMap((x) => Object.keys(x.eras))))];
  lines.push(`start strategy   | place in each era (mean; ${eras.join(', ')}) | money at each era's start | lowest  unpaid | claims: answers | spent a game: conservation, storeroom, insurance, upkeep | end: rep cond works stored wings | ms/turn`);
  for (const r of results) {
    const mean = (f) => r.rows.reduce((a, x) => a + f(x), 0) / r.rows.length;
    const places = eras.map((e) => { const xs = r.rows.map((x) => x.eras[e]).filter(Boolean); return xs.length ? (xs.reduce((a, x) => a + x.place, 0) / xs.length).toFixed(1) : '-'; }).join(' ');
    const money = eras.map((e) => { const xs = r.rows.map((x) => x.money[e]).filter((v) => v !== undefined); return xs.length ? f0(xs.reduce((a, b) => a + b, 0) / xs.length) : '-'; }).join(' ');
    const answers = {};
    for (const x of r.rows) for (const [k, v] of Object.entries(x.answers)) answers[k] = (answers[k] || 0) + v / r.rows.length;
    const flow = (k) => f0(-mean((x) => x.flows[k] || 0));
    lines.push(`${r.start} ${r.strategy.padEnd(9)} | ${places} | ${money} | ${f0(mean((x) => x.lowest)).padStart(6)} ${mean((x) => x.unpaidTurns).toFixed(1).padStart(5)} | ${mean((x) => x.claims).toFixed(1)}: ${Object.entries(answers).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') || '-'} | ${flow('conservation')}, ${flow('storeroom')}, ${flow('insurance')}, ${flow('upkeep')} | ${mean((x) => x.reputation).toFixed(0)} ${mean((x) => x.condition).toFixed(0)} ${mean((x) => x.works).toFixed(0)} ${mean((x) => x.stored).toFixed(0)} ${mean((x) => x.wings).toFixed(1)} | ${mean((x) => x.ms).toFixed(1)}`);
  }
  return lines.join('\n');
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
