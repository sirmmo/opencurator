// The long campaign on a small game written here: loading and its errors, the wings' cost curve
// and plans, the year filter on the works, the economy (quality, visitors, GlassBox upkeep),
// expeditions (travel, risk, spoils), provenance and reputation, events and decisions, auctions,
// the randomised timeline, determinism and replay; and that none of it touches the quick game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame, createEngine, CampaignError } from '../src/index.js';
import { CAMPAIGN_STRATEGIES, playCampaign } from '../src/simulate-campaign.js';
import { createCampaignTable, tableFrom, follow, pickRng } from '../src/table.js';

const VOCAB = { a: [['x', 'X'], ['y', 'Y'], ['z', 'Z']], place: [['home', 'Home'], ['near', 'Near'], ['far', 'Far']] };
// 240 works, made from 1400 to 1639: the campaign runs 1500-1530, so some are not made yet.
const WORKS = Array.from({ length: 240 }, (_, i) => ({ id: `w${String(i).padStart(3, '0')}`, title: `Work ${i}`, year: 1400 + i, year_end: 1400 + i, maker: i % 4 ? 'unknown' : `Maker ${i}`, tags: { a: 'xyz'[i % 3], place: ['home', 'near', 'far'][Math.floor(i / 3) % 3] } }));

const GAME = `
[game]
id = "mini"
[[facet]]
id = "a"
weight = 2
[[facet]]
id = "place"
[[place]]
id = "home"
[[place]]
id = "near"
[[place]]
id = "far"
[[route]]
from = "home"
to = "near"
risk = $near_risk
[[route]]
from = "near"
to = "far"
risk = $far_risk
[museum]
home = "home"
[grid]
rooms = ["A A B", "A A B"]
[draft]
rounds = 1
picks = 1
hand = 1
solo_hand = 1
[[theme]]
id = "same"
kind = "same"
facet = "a"
per_work = 2
`;
const CAMPAIGN = `
[campaign]
start = 1500
end = 1530
years = 5
scripts = ["c.gbx", "c.cur"]
texts = "c.json"
money = 1000
founding = 3
[campaign.wings]
cost = 100
growth = 3
[campaign.expedition]
cost = 50
step_cost = 10
speed = 1
dig = 1
finds = 2
delay = 0
spoils_finds = 3
spoils_rep = 5
spoils_heat = 0
[campaign.auction]
lots = 1
[campaign.economy]
move_cost = 7
[[campaign.wing]]
name = "East"
rooms = ["C C", "C C"]
[[campaign.wing]]
name = "West"
rooms = ["D D D"]
[[campaign.rival]]
id = "rival"
name = "The Rival"
home = "near"
likes = ["a:x"]
`;
const GBX = `
unitRule wardens
  appliesTo exhibited
  global Money in $upkeep
end
`;
const CUR = `
event coronation
    year 1507
    do public add 0.5
    do raise coronation
end
event war
    year 1512
    do close far 2
    do raise war
end
event peace
    year 1502
    after war
    do raise peace
end
event plea
    scope museum
    if player
    if spoils atLeast 1
    do request spoils
    do raise plea
end
decision give-back
    for request
    label Give it back
    do return
    do reputation add 10
end
decision keep
    for request
    label Keep it
    default
    do contest
    do reputation add -3
end
`;
const TEXTS = { events: { coronation: { title: 'A coronation', text: 'Crowds.', fiction: { title: 'A crowning', text: 'Crowds.' } }, war: { title: 'War', text: 'War.' }, peace: { title: 'Peace', text: 'Peace.' }, plea: { title: 'A plea', text: '{museum} is asked for {work}.' } } };

async function mini({ params = {}, files = {}, campaign = CAMPAIGN } = {}) {
  const all = {
    'game.toml': GAME + campaign,
    'params.toml': 'near_risk = 0\nfar_risk = 0\nupkeep = 2\n',
    'c.gbx': GBX, 'c.cur': CUR, 'c.json': JSON.stringify(TEXTS), ...files,
  };
  const game = await loadGame((n) => { if (!(n in all)) throw new Error(`no ${n}`); return all[n]; }, { works: { vocabulary: VOCAB, works: WORKS }, params });
  return createEngine(game);
}
const end = (c, st) => c.apply(st, { seat: 0, type: 'end' });

test('loading: the campaign has its own GlassBox rules; the quick game is untouched', async () => {
  const e = await mini();
  const plain = createEngine(await loadGame((n) => ({ 'game.toml': GAME, 'params.toml': 'near_risk = 0\nfar_risk = 0\nupkeep = 2\n' })[n], { works: { vocabulary: VOCAB, works: WORKS } }));
  assert.ok(e.campaign && !plain.campaign);
  assert.equal(e.game.gb.maps.length, plain.game.gb.maps.length, 'no campaign map in the quick game');
  assert.equal(e.game.gb.unitRules.length, 0);
  assert.equal(e.campaign.context.gb.unitRules.length, 1);
  const a = e.newGame({ seed: 's', players: ['A'] }); const b = plain.newGame({ seed: 's', players: ['A'] });
  assert.equal(e.fingerprint(a), plain.fingerprint(b));
  assert.equal(e.campaign.world.turns, 6);
});

test('loading: errors name the file and line', async () => {
  await assert.rejects(mini({ files: { 'c.cur': 'event x\n    do nothing\nend\n' } }), /c\.cur:2: unknown effect/);
  await assert.rejects(mini({ files: { 'c.cur': 'event x\n    do close nowhere 2\nend\n' } }), /c\.cur:2: there is no region "nowhere"/);
  await assert.rejects(mini({ files: { 'c.cur': 'event x\n    do raise x\nend\n' } }), /raise x: no text/);
  await assert.rejects(mini({ files: { 'c.cur': 'event x\n    if money atLeast 3\nend\n' } }), /needs a museum: add `scope museum`/);
  await assert.rejects(mini({ files: { 'c.cur': 'event x\n    year 1600\nend\n' } }), /outside the campaign/);
  await assert.rejects(mini({ campaign: CAMPAIGN.replace('rooms = ["D D D"]', 'rooms = ["C C C"]') }), /room "C" is in another wing already/);
});

test('the wings: each costs growth times the last; the plan grows and the first places keep their numbers', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'w' });
  const prices = c.wingPrices(st, 0);
  assert.deepEqual(prices.map((w) => [w.name, w.cost, w.places]), [['East', 100, 4], ['West', 300, 3]]);
  const p1 = c.planFor(1).grid; const p2 = c.planFor(2).grid;
  for (const cell of p1.cells) assert.deepEqual([p2.cells[cell.i].x, p2.cells[cell.i].y], [cell.x, cell.y]);
  assert.equal(p2.cells.length, 10);
  assert.ok(!p2.neighbours[3].some((n) => n >= 6), 'no edge between wings');
  // The first wing's plan scores as the quick game's.
  assert.deepEqual(p1.edges, c.context.W.grid.edges);
  const m = st.museums[0];
  const money = m.money;
  c.apply(st, { seat: 0, type: 'build' });
  assert.equal(m.money, money - 100);
  assert.equal(m.cells.length, 10);
  c.apply(st, { seat: 0, type: 'build' });
  assert.equal(m.money, money - 400);
  assert.throws(() => c.apply(st, { seat: 0, type: 'build' }), /no wing left/);
  const poor = c.newCampaign({ seed: 'w' });
  poor.museums[0].money = 50;
  assert.throws(() => c.apply(poor, { seat: 0, type: 'build' }), /£100, but the museum has £50/);
});

test('the year filter: only works made by the end of the turn come into play', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'y' });
  const [, last] = c.turnYears(0);
  assert.equal(last, 1504);
  assert.ok(c.available(st).every((w) => w.year_end <= 1504));
  assert.ok(c.available(st).length < 105);
  const held = Object.keys(st.held);
  assert.ok(held.every((id) => c.works.get(id).year_end <= 1504), 'founding collections and lots');
  while (!st.over) end(c, st);
  for (const m of st.museums) for (const [id, p] of Object.entries(m.prov)) assert.ok(c.works.get(id).year_end <= c.turnYears(p.turn)[1] + 5, `${id} came in ${p.year}`);
});

test('the economy: visitors from quality, tickets in, upkeep out through GlassBox', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'e', rivals: 0 });
  const m = st.museums[0];
  for (const id of m.store.slice()) c.apply(st, { seat: 0, type: 'hang', work: id, cell: m.cells.indexOf(null) });
  const q = c.quality(st, 0);
  const E = c.world.economy;
  assert.equal(q.quality, Math.round(q.score.total + E.fame_weight * q.fame));
  assert.equal(q.visitors, Math.round((q.quality + E.taste_weight * q.appeal) * E.visitors_per_point * (E.rep_base + E.rep_scale * m.reputation) * st.world.public));
  const before = m.money;
  end(c, st);
  const book = m.books[0];
  const upkeep = book.items.filter((i) => i.k === 'upkeep');
  assert.deepEqual(upkeep.map((i) => [i.label, i.amount]), [['wardens', -2 * 3]]);
  assert.equal(m.money, before + q.tickets - 6);
  // Bills the museum cannot pay cost reputation.
  m.money = 0;
  m.reputation = 40;
  for (const id of m.store.slice()) c.apply(st, { seat: 0, type: 'hang', work: id, cell: m.cells.indexOf(null) });
  c.context.CW.economy.ticket = 0;
  end(c, st);
  c.context.CW.economy.ticket = E.ticket;
  assert.ok(m.unpaid > 0 && m.reputation < 40, `unpaid ${m.unpaid}, reputation ${m.reputation}`);
});

test('rearranging costs money; hanging on an empty wall does not', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'r', rivals: 0 });
  const m = st.museums[0];
  const money = m.money;
  c.apply(st, { seat: 0, type: 'hang', work: m.store[0], cell: 0 });
  c.apply(st, { seat: 0, type: 'hang', work: m.store[0], cell: 1 });
  assert.equal(m.money, money);
  c.apply(st, { seat: 0, type: 'move', from: 0, to: 1 });
  c.apply(st, { seat: 0, type: 'takeDown', cell: 1 });
  assert.equal(m.money, money - 14);
  assert.equal(m.store.length, 2);
});

test('expeditions: travel along the routes, dig, come home with finds; the odds before', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'x', rivals: 0 });
  const m = st.museums[0];
  const plan = c.expeditionPlan(st, 0, 'far', 'permit');
  assert.deepEqual(plan.path, ['home', 'near', 'far']);
  assert.equal(plan.cost, 70);
  assert.equal(plan.turns, 5);           // two routes out at one a turn, a turn digging, two back
  assert.equal(plan.lost, 0);
  c.apply(st, { seat: 0, type: 'expedition', region: 'far' });
  const turn = st.turn;
  while (m.expeditions.length) end(c, st);
  assert.equal(st.turn - turn, plan.turns);
  const found = Object.entries(m.prov).filter(([, p]) => p.how === 'excavated');
  assert.equal(found.length, 2);
  for (const [id] of found) assert.equal(c.works.get(id).tags.place, 'far');
  assert.equal(m.reputation, 50 + 0);
});

test('expeditions: a dangerous route loses them, with what they found', async () => {
  const c = (await mini({ params: { near_risk: 0.9 } })).campaign;
  const st = c.newCampaign({ seed: 'lost', rivals: 0 });
  const m = st.museums[0];
  const plan = c.expeditionPlan(st, 0, 'near');
  assert.ok(plan.lost > 0.98, `${plan.lost}`);
  c.apply(st, { seat: 0, type: 'expedition', region: 'near' });
  while (m.expeditions.length) end(c, st);
  assert.ok(st.cards.some((x) => x.id === 'expedition-lost'));
  assert.equal(Object.values(m.prov).filter((p) => p.how === 'excavated').length, 0);
});

test('spoils: cheaper and faster, at a cost in reputation; then a request for return', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 's', rivals: 0 });
  const m = st.museums[0];
  const permit = c.expeditionPlan(st, 0, 'near', 'permit'); const spoils = c.expeditionPlan(st, 0, 'near', 'spoils');
  assert.ok(spoils.cost < permit.cost && spoils.turns < permit.turns && spoils.finds > permit.finds);
  assert.equal(spoils.reputation, -15);
  c.apply(st, { seat: 0, type: 'expedition', region: 'near', mode: 'spoils' });
  end(c, st);
  end(c, st);
  const taken = Object.keys(m.prov).filter((id) => m.prov[id].how === 'spoils');
  assert.equal(taken.length, 3);
  // Reputation: -5 a work, then back towards its rest by rep_recover.
  assert.equal(m.reputation, 50 - 15 + c.world.economy.rep_recover);
  // The plea event asks for one back; unanswered, the default keeps it, contested.
  const q = c.questions(st, 0);
  assert.equal(q.length, 1);
  assert.equal(q[0].kind, 'request');
  assert.deepEqual(q[0].choices.map((x) => x.name), ['give-back', 'keep']);
  const rep = m.reputation;
  const work = q[0].works[0];
  c.apply(st, { seat: 0, type: 'decide', id: q[0].id, choice: 'give-back' });
  assert.equal(m.reputation, rep + 10);
  assert.equal(st.gone[work], 'returned');
  assert.ok(!m.store.includes(work));
  // The next is not answered: kept, contested.
  end(c, st);
  end(c, st);
  const q2 = st.answered.filter((a) => a.kind === 'request');
  assert.equal(q2[q2.length - 1].answer, 'keep');
  assert.ok(Object.values(m.prov).some((p) => p.contested));
});

test('selling: money now, reputation lost; a sold work goes to a rival who likes it, or away', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'sell' });
  const m = st.museums[0];
  const id = m.store[0];
  const t = c.saleTerms(st, 0, id);
  const money = m.money; const rep = m.reputation;
  c.apply(st, { seat: 0, type: 'sell', work: id });
  assert.equal(m.money, money + t.money);
  assert.equal(m.reputation, rep - c.world.sale.rep);
  assert.ok(st.gone[id] === 'sold' || st.museums[1].store.includes(id) || st.museums[1].cells.includes(id));
});

test('loans: the work leaves for some turns, earns a fee each, comes back with renown', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'loan', rivals: 0 });
  const m = st.museums[0];
  const id = m.store[0];
  const t = c.loanTerms(st, 0, id);
  c.apply(st, { seat: 0, type: 'loan', work: id });
  assert.equal(m.loans.length, 1);
  assert.throws(() => c.apply(st, { seat: 0, type: 'hang', work: id, cell: 0 }), /not stored/);
  for (let i = 0; i < t.turns; i++) end(c, st);
  assert.ok(m.store.includes(id));
  assert.equal(m.prov[id].renown, c.world.loan.fame);
  const fees = m.books.flatMap((b) => b.items).filter((i) => i.k === 'loans');
  assert.equal(fees.length, t.turns);
});

test('events: history at its dates, once; `after` waits for its cause; closing a region stops expeditions', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'ev', rivals: 0 });
  const years = () => st.cards.filter((x) => ['coronation', 'war', 'peace'].includes(x.id)).map((x) => [x.id, x.year]);
  while (!st.over) {
    if (st.year === 1505) {
      assert.equal(st.world.public, 1.5);
      assert.ok(c.expeditionPlan(st, 0, 'far').ok);
    }
    if (st.year === 1510 || st.year === 1515) {
      assert.match(c.expeditionPlan(st, 0, 'far').why, /closed/);
      assert.throws(() => c.apply(st, { seat: 0, type: 'expedition', region: 'far' }), CampaignError);
    }
    end(c, st);
  }
  // peace (1502) comes after war (1512): it waits for it.
  assert.deepEqual(years(), [['coronation', 1505], ['war', 1510], ['peace', 1510]]);
  assert.equal(c.cardText(st, st.cards.find((x) => x.id === 'coronation')).title, 'A coronation');
});

test('the randomised timeline: the same events, years shuffled, chains in order, told as fiction', async () => {
  const c = (await mini()).campaign;
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const st = c.newCampaign({ seed, timeline: 'random', rivals: 0 });
    assert.deepEqual(Object.values(st.years).sort(), [1502, 1507, 1512]);
    assert.ok(st.years.peace >= st.years.war, `${seed}: ${JSON.stringify(st.years)}`);
    while (!st.over) end(c, st);
    const ids = st.cards.map((x) => x.id);
    assert.ok(ids.indexOf('peace') > ids.indexOf('war'));
    const k = st.cards.find((x) => x.id === 'coronation');
    if (k) assert.equal(c.cardText(st, k).title, 'A crowning');
  }
});

test('auctions: sealed bids against the rivals; the winner pays the second bid and a step', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'auction' });
  const lot = st.lots[0];
  const rival = lot.rivals[0];
  assert.throws(() => c.apply(st, { seat: 0, type: 'bid', lot: 0, amount: lot.reserve - 1 }), /reserve/);
  const view = c.lotView(st, 0, 0, rival.max + 50);
  assert.ok(view.win > 0.5);
  c.apply(st, { seat: 0, type: 'bid', lot: 0, amount: rival.max + 50 });
  const money = st.museums[0].money;
  end(c, st);
  const res = st.lastLots[0].result;
  assert.equal(res.seat, 0);
  const step = Math.round(c.world.auction.increment * lot.estimate);
  assert.equal(res.price, Math.min(rival.max + 50, Math.max(lot.reserve, rival.max >= lot.reserve ? rival.max + step : lot.reserve)));
  assert.equal(st.museums[0].prov[lot.work].how, 'bought');
  assert.ok(st.museums[0].money <= money - res.price + 500);
});

test('determinism: a save replays exactly; each museum\'s commands are a stream', async () => {
  const c = (await mini()).campaign;
  const st = playCampaign(c, 'replay', ['careful']);
  assert.ok(st.over && st.final.length === 2);
  const again = c.load(JSON.parse(JSON.stringify(c.save(st))));
  assert.equal(c.fingerprint(again), c.fingerprint(st));
  assert.deepEqual(c.commandsOf(st, 0), st.log);
  const twice = playCampaign(c, 'replay', ['careful']);
  assert.equal(c.fingerprint(twice), c.fingerprint(st));
  for (const s of Object.keys(CAMPAIGN_STRATEGIES)) assert.ok(playCampaign(c, `all-${s}`, [s]).over, s);
});

test('the end: an assessment and a ranking; commands after it are refused', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'fin' });
  while (!st.over) end(c, st);
  const f = st.final;
  assert.deepEqual(f.map((r) => r.place), [1, 2]);
  for (const r of f) assert.equal(r.standing, Math.round(Object.values(r.parts).reduce((a, b) => a + b, 0)));
  assert.throws(() => end(c, st), /over/);
});

// ------------------------------------------------------------------------------------- played together

test('together: two curators\' turns at once, resolved by one step; sealed bids against each other', async () => {
  const e = await mini();
  const t = createCampaignTable(e, { seed: 'both', players: ['North', 'South'] });
  const { st } = t;
  assert.equal(st.museums.length, 3, 'two museums and the rival');
  assert.deepEqual(st.ended, [false, false, true]);
  const lot = st.lots[0];
  const a = lot.reserve + 40; const b = lot.reserve + 90;
  assert.ok(t.command({ op: 'bid', faction: 0, lot: 0, amount: a }).ok);
  assert.ok(t.command({ op: 'bid', faction: 1, lot: 0, amount: b }).ok);
  const id = st.museums[0].store[0];
  assert.ok(t.command({ op: 'hang', faction: 0, work: id, at: 0 }).ok);
  assert.ok(t.command({ op: 'rehang', faction: 0, work: id, at: 2 }).ok);
  assert.equal(st.museums[0].cells[2], id);
  assert.ok(t.command({ op: 'store', faction: 0, work: id }).ok);
  assert.ok(st.museums[0].store.includes(id));
  assert.match(t.command({ op: 'store', faction: 1, work: id }).error, /not hung/);
  assert.equal(st.turn, 0, 'nothing resolves before the step');
  const rival = lot.rivals[0];
  const money = st.museums[1].money;
  const r = t.step();
  assert.equal(st.turn, 1);
  assert.equal(r.turn, 0);
  const res = st.lastLots[0].result;
  const top = [{ seat: 0, amount: a }, { seat: 1, amount: b }, ...(Math.min(rival.max, 1e9) >= lot.reserve ? [{ seat: 2, amount: rival.max }] : [])].sort((x, y) => y.amount - x.amount);
  assert.equal(res.seat, top[0].seat);
  if (res.seat === 1) {
    const step = Math.round(e.campaign.world.auction.increment * lot.estimate);
    assert.equal(res.price, Math.min(b, Math.max(lot.reserve, top[1].amount + step)));
    assert.ok(st.museums[1].money <= money - res.price + 500);
  }
  assert.ok(r.cards.some((x) => x.id === 'auction-result'));
});

test('together: every command of the room maps to the campaign\'s own', async () => {
  const e = await mini();
  const t = createCampaignTable(e, { seed: 'ops', players: ['North', 'South'] });
  const { st } = t;
  st.museums[0].money = 100000;
  const [w1, w2, w3] = st.museums[0].store;
  for (const c of [
    { op: 'hang', work: w1, at: 0 }, { op: 'hang', work: w2, at: 1 }, { op: 'build' }, { op: 'commission' },
    { op: 'expedition', region: 'far', mode: 'permit' }, { op: 'lend', work: w2 }, { op: 'sell', work: w3 },
  ]) assert.ok(t.command({ ...c, faction: 0 }).ok, JSON.stringify(c));
  assert.equal(st.museums[0].wings, 2);
  assert.equal(st.museums[0].commissions.length, 1);
  assert.equal(st.museums[0].expeditions.length, 1);
  assert.equal(st.museums[0].loans[0].work, w2);
  assert.ok(st.museums[0].sold.includes(w3));
  assert.match(t.command({ op: 'give', faction: 0, work: w1 }).error, /spoils/);
  assert.match(t.command({ op: 'answer', faction: 0, event: 99, option: 'keep' }).error, /no question/);
  assert.match(t.command({ op: 'bid', faction: 2, lot: 0, amount: 10 }).error, /no seat/);
  assert.deepEqual(st.log.map((x) => x.type), ['hang', 'hang', 'build', 'commission', 'expedition', 'loan', 'sell']);
});

test('together: two expeditions to one region share its works, the nearer first, then by seat', async () => {
  const e = await mini({ params: { near_risk: 0, far_risk: 0 } });
  const t = createCampaignTable(e, { seed: 'share', players: ['North', 'South'] });
  const { st } = t;
  for (const s of [1, 0]) assert.ok(t.command({ op: 'expedition', faction: s, region: 'far' }).ok);
  let guard = 0;
  while (st.museums.some((m) => m.expeditions.length) && guard++ < 20) t.step();
  const got = [0, 1].map((s) => Object.entries(st.museums[s].prov).filter(([, p]) => p.how === 'excavated').map(([id]) => id));
  assert.ok(got[0].length > 0 && got[1].length > 0, 'both came back with finds');
  assert.equal(new Set([...got[0], ...got[1]]).size, got[0].length + got[1].length, 'no work found twice');
  // Seat 0 dug first (the same distance from home): its finds come first in the region's draw.
  const order = st.cards.filter((x) => x.id === 'expedition-home').map((x) => x.seat);
  assert.deepEqual(order, [0, 1]);
});

test('together: a museum the computer takes over plays its turn by a strategy; mixed logs replay alike', async () => {
  const e = await mini();
  const t = createCampaignTable(e, { seed: 'mixed', players: ['North', 'South', 'East'], humans: [0, 1, 2], rivals: 1, computer: 'collector' });
  const fps = [];
  let k = 0;
  while (!t.over) {
    const st = t.st;
    if (st.museums[0].store.length) t.command({ op: 'hang', faction: 0, work: st.museums[0].store[0], at: st.museums[0].cells.indexOf(null) });
    if (st.lots.length) t.command({ op: 'bid', faction: k % 2, lot: 0, amount: st.lots[0].reserve + 10 * k });
    for (const q of e.campaign.questions(st, 1)) t.command({ op: 'answer', faction: 1, event: q.id, option: 'give-back' });
    if (k === 1) t.command({ op: 'sign', faction: 1, name: 'Ben' });
    if (k === 2) t.command({ op: 'release', faction: 2 });
    if (k === 4) t.command({ op: 'claim', faction: 2 });
    t.step();
    fps.push(t.fingerprint());
    k++;
  }
  assert.ok(t.st.final && t.st.final.length === 4);
  assert.equal(t.nameOf(1), 'Ben');
  const u = createCampaignTable(e, { seed: 'mixed', players: ['North', 'South', 'East'], humans: [0, 1, 2], rivals: 1, computer: 'collector' });
  const seen = [];
  for (const c of t.log) { follow(u, c); if (c.op === 'step') seen.push(u.fingerprint()); }
  assert.deepEqual(seen, fps);
  assert.equal(tableFrom(e, JSON.parse(JSON.stringify(t.save()))).fingerprint(), t.fingerprint());
  // The computer played seat 2 while it was away: it hung what it had.
  assert.ok(t.st.museums[2].cells.some(Boolean));
});

test('together: a curator alone at a table plays exactly as the solo campaign does', async () => {
  const c = (await mini()).campaign;
  const solo = c.newCampaign({ seed: 'alone', players: ['careful-1'], timeline: 'history' });
  while (!solo.over) {
    CAMPAIGN_STRATEGIES.careful(c, solo, 0, pickRng('alone', 0, solo.turn, 'careful'));
    c.apply(solo, { seat: 0, type: 'end' });
  }
  const t = createCampaignTable({ campaign: c }, { seed: 'alone', players: ['careful-1'], humans: [], computer: 'careful' });
  while (!t.over) t.step();
  assert.equal(c.fingerprint(t.st), c.fingerprint(solo));
});
