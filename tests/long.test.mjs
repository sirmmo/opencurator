// The long campaign (src/long.js) on a small game written here: eras and their rules, starts,
// the endless continuation past the present and retiring, provenance and claims coming back
// decades later, the UNESCO rule, war (evacuation, bombs), projects (climate control, digitisation,
// open access, tours), bills and condition, deaccessioning, rivals founded late, tables replaying
// to the same fingerprint; and that a campaign without eras plays as before (campaign.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame, createEngine } from '../src/index.js';
import { playCampaign, simulateLong } from '../src/simulate-campaign.js';
import { createCampaignTable, tableFrom, follow, roomCommand } from '../src/table.js';
import { mergeDoc } from '../src/game.js';

const VOCAB = { a: [['x', 'X'], ['y', 'Y'], ['z', 'Z']], place: [['home', 'Home'], ['near', 'Near'], ['far', 'Far']], material: [['paper', 'Paper'], ['stone', 'Stone']] };
// 300 works, made from 1400 to 1699; every third far away; every fifth in copyright (no image);
// every seventh with a documented provenance; one with a real claim.
const WORKS = Array.from({ length: 300 }, (_, i) => ({
  id: `w${String(i).padStart(3, '0')}`, title: `Work ${i}`, year: 1400 + i, year_end: 1400 + i, maker: i % 4 ? 'unknown' : `Maker ${i}`,
  tags: { a: 'xyz'[i % 3], place: ['home', 'near', 'far'][Math.floor(i / 3) % 3], material: i % 2 ? 'paper' : 'stone' },
  image: i % 5 === 4 ? null : `img/w${i}.webp`, rights: i % 5 === 4 ? 'in copyright' : 'public domain',
  provenance: { text: i % 7 === 0 ? 'Bought from a dealer, 1901.' : 'A gift', from: i % 7 === 0 ? 'provenance (test)' : 'credit line', flags: [], claim: i === 12 ? { id: 'test-claim', text: 'A real claim on record.', url: 'https://example.org/claim' } : null },
}));

const GAME = `
[game]
id = "mini-long"
[[facet]]
id = "a"
weight = 2
[[facet]]
id = "place"
[[facet]]
id = "material"
[[place]]
id = "home"
continent = "europe"
[[place]]
id = "near"
continent = "europe"
[[place]]
id = "far"
continent = "asia"
[[route]]
from = "home"
to = "near"
risk = 0
[[route]]
from = "near"
to = "far"
risk = 0
[museum]
home = "home"
[grid]
rooms = ["A A B", "A A B"]
[draft]
rounds = 1
picks = 1
hand = 1
solo_hand = 1
`;
const CAMPAIGN = `
[campaign]
start = 1500
endless = true
present = 1530
years = 5
scripts = ["c.gbx", "c.cur"]
texts = ["c.json", "d.json"]
currency = ["", " gns"]
money = 3000
founding = 3
[campaign.wings]
cost = 100
growth = 3
[campaign.expedition]
cost = 50
step_cost = 10
speed = 2
dig = 0
finds = 2
delay = 0
spoils_finds = 2
spoils_dig = 0
spoils_rep = 1
spoils_heat = 0
[campaign.auction]
lots = 2
[campaign.care]
cost = 1
materials = { paper = 2, stone = 0.5 }
[campaign.digital]
from = 1515
open_from = 1515
cost = 2
online = 10
[campaign.climate]
cost = 50
upkeep = 5
from = 1500
[campaign.tour]
works = 2
min_reputation = 0
[campaign.claims]
unesco = ["place=far"]
resale = 2
[[campaign.wing]]
name = "East"
rooms = ["C C", "C C"]
[[campaign.wing]]
name = "Modern"
from = 1525
rooms = ["D D D"]
[[campaign.era]]
id = "old"
name = "The old days"
from = 1500
[[campaign.era]]
id = "new"
name = "The new days"
from = 1520
spoils = false
unesco = true
partnership = true
climate = true
digital = true
open = true
shop = true
timed = true
tour = true
care = 2
insurance = 0.01
grant = 100
deaccession = 5
tourism = 2
[[campaign.begin]]
id = "1500"
year = 1500
[[campaign.begin]]
id = "1520"
year = 1520
money = 5000
founding = 6
wings = 2
since = 1450
hang = true
history = { spoils = 1 }
[[campaign.map]]
id = "War"
decay = 0.5
[[campaign.rival]]
id = "old-rival"
name = "The Old Rival"
home = "near"
likes = ["a:x"]
[[campaign.rival]]
id = "new-rival"
name = "The New Rival"
home = "near"
from = 1515
money = 2000
likes = ["a:y"]
`;
const GBX = `
unitRule wardens
  appliesTo exhibited
  test global Year less 1520
  global Money in 2
end
unitRule wardens-1520
  appliesTo exhibited
  test global Year atLeast 1520
  global Money in 6
end
`;
const CUR = `
event war
    year 1510
    do map War add 3 at home
    do raise war
end
event evacuation
    year 1510
    after war
    scope museum
    do question evacuate
    do raise evacuation
end
event bombing
    scope museum
    if map War atLeast 1
    if evacuated is 0
    do bomb 1
    do raise bombing
end
event claim
    scope museum
    group claims
    if year atLeast 1520
    if holds prov=spoils|colonial atLeast 1
    do ask claim prov=spoils|colonial
    do raise claim
end
event real-claim
    scope museum
    group claims
    if holds claimed atLeast 1
    do ask claim claimed
    do raise claim
end
event tomorrow
    if year atLeast 1530
    chance 1
    do public mul 1
    do raise tomorrow
end
decision evacuate-it
    for evacuate
    label Evacuate
    do evacuate 2 1
    weight 1
end
decision stay
    for evacuate
    label Stay
    default
    weight 0
end
decision return-it
    for claim
    label Return it
    do return
    do reputation add 5
    weight 0
end
decision lend-back
    for claim
    label Lend back
    do lendback 2
    do goodwill add 1
    weight 0
end
decision custody
    for claim
    label Share
    do custody
    weight 0
end
decision keep
    for claim
    label Keep it
    default
    do contest
    do reputation add -2
    weight 1
end
`;
const TEXTS = { events: { war: { title: 'War', text: 'War.' }, evacuation: { title: 'Evacuate?', text: '?' }, bombing: { title: 'Bombs', text: '{n} lost.' }, claim: { title: 'A claim', text: '{museum}: {work}, {acquired}.' }, tomorrow: { title: 'Tomorrow', text: '.' } } };
const MORE = { events: { 'era-begins': { title: '{era}', text: 'From {from} to {era}.' } }, projects: { climate: { name: 'Climate control' } } };

async function mini({ campaign = CAMPAIGN, cur = CUR } = {}) {
  const all = { 'game.toml': GAME + campaign, 'params.toml': '', 'c.gbx': GBX, 'c.cur': cur, 'c.json': JSON.stringify(TEXTS), 'd.json': JSON.stringify(MORE) };
  const game = await loadGame((n) => { if (!(n in all)) throw new Error(`no ${n}`); return all[n]; }, { works: { vocabulary: VOCAB, works: WORKS } });
  return createEngine(game);
}
const end = (c, st) => c.apply(st, { seat: 0, type: 'end' });
/** Ends turns, hanging what it can and answering every question (with `answer`'s choice if it is one, else the default), until `year`. */
function until(c, st, year, answer = null) {
  while (!st.over && st.year < year) {
    const m = st.museums[0];
    for (const id of m.store.slice()) if (m.cells.includes(null)) c.apply(st, { seat: 0, type: 'hang', work: id, cell: m.cells.indexOf(null) });
    for (const q of c.questions(st, 0)) {
      const want = answer && answer(q);
      c.apply(st, { seat: 0, type: 'decide', id: q.id, choice: q.choices.some((x) => x.name === want && x.ok) ? want : q.choices.find((x) => x.default).name });
    }
    end(c, st);
  }
}

test('a variant extends its base: tables merge by key, arrays of tables by id', () => {
  const base = { game: { id: 'a', name: 'A' }, facet: [{ id: 'f', label: 'F', values: [1] }], place: [{ id: 'p' }], include: ['x.toml'] };
  const out = mergeDoc(base, { game: { id: 'b' }, facet: [{ id: 'f', values: [1, 2] }], place: [{ id: 'q' }] });
  assert.deepEqual(out.game, { id: 'b', name: 'A' });
  assert.deepEqual(out.facet, [{ id: 'f', label: 'F', values: [1, 2] }]);
  assert.deepEqual(out.place.map((p) => p.id), ['p', 'q']);
});

test('the long campaign loads: eras, starts, no last turn, money in guineas', async () => {
  const c = (await mini()).campaign;
  assert.equal(c.long, true);
  assert.equal(c.world.turns, Infinity);
  assert.deepEqual(c.world.eras.map((e) => e.id), ['old', 'new']);
  assert.deepEqual(c.starts.map((s) => s.id), ['1500', '1520']);
  assert.equal(c.money(1234), '1,234 gns');
  const st = c.newCampaign({ seed: 'load' });
  assert.equal(st.start, 1500);
  assert.equal(c.era(st).id, 'old');
  assert.deepEqual(c.turnYears(2, st), [1510, 1514]);
});

test('a later start: a collection acquired over the years before, wings, money, history passed, rivals founded by then', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'start', start: '1520' });
  const m = st.museums[0];
  assert.equal(st.year, 1520);
  assert.equal(c.era(st).id, 'new');
  assert.equal(m.wings, 2);
  assert.equal(m.money <= 5000, true);
  const held = [...m.cells.filter(Boolean), ...m.store];
  assert.equal(held.length, 6);
  assert.ok(m.cells.filter(Boolean).length >= 6 - m.store.length, 'hung');
  for (const id of held) {
    const pv = m.prov[id];
    assert.ok(pv.year >= 1450 && pv.year <= 1520, `${pv.year}`);
    assert.ok(pv.year >= c.works.get(id).year_end, 'acquired after it was made');
    assert.ok(pv.turn <= 0);
    assert.ok(['spoils', 'bought'].includes(pv.how), pv.how);   // spoils, or bought when from home
  }
  assert.ok(st.passed.war && st.before.war, 'the war of 1510 is history');
  assert.equal(st.museums.find((x) => x.rival === 'new-rival').dormant, false, 'founded in 1515');
  const st0 = c.newCampaign({ seed: 'start', start: '1500' });
  assert.equal(st0.museums.find((x) => x.rival === 'new-rival').dormant, true);
  until(c, st0, 1515);
  assert.equal(st0.museums.find((x) => x.rival === 'new-rival').dormant, false);
  assert.ok(st0.cards.some((k) => k.id === 'rival-founded'));
});

test('the eras: each from the turn that holds its year, its standing recorded; spoils refused, the UNESCO rule, wings from their year', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'eras' });
  assert.ok(c.expeditionPlan(st, 0, 'far', 'spoils').ok);
  until(c, st, 1520);
  assert.equal(c.era(st).id, 'new');
  assert.equal(st.eraStand.length, 1);
  assert.equal(st.eraStand[0].era, 'old');
  assert.ok(st.eraStand[0].rows.some((r) => r.seat === 0 && r.place >= 1));
  assert.ok(st.cards.some((k) => k.id === 'era-begins' && k.vars.era === 'new'));
  const p = c.expeditionPlan(st, 0, 'far', 'spoils');
  assert.equal(p.ok, false);
  // A far work bought now without documented provenance has gaps; a documented one has none.
  const free = c.available(st).filter((w) => w.tags.place === 'far');
  const undocumented = free.find((w) => !c.documented(w.id));
  const documented = free.find((w) => c.documented(w.id));
  assert.equal(c.unescoRisk(st, undocumented.id), true);
  assert.equal(c.unescoRisk(st, documented.id), false);
  // Wings from their year.
  const m = st.museums[0];
  m.money = 1e6;
  c.apply(st, { seat: 0, type: 'build' });
  assert.throws(() => c.apply(st, { seat: 0, type: 'build' }), /before 1525/);
  until(c, st, 1525);
  c.apply(st, { seat: 0, type: 'build' });
  assert.equal(m.wings, 3);
});

test('spoils taken in the old days come back as claims decades later: return, lend back, custody, keep', async () => {
  const c = (await mini()).campaign;
  const run = (answer) => {
    const st = c.newCampaign({ seed: 'claims' });
    c.apply(st, { seat: 0, type: 'expedition', region: 'far', mode: 'spoils' });
    until(c, st, 1510, () => 'evacuate-it');
    const m = st.museums[0];
    const spoils = Object.keys(m.prov).filter((id) => m.prov[id].how === 'spoils');
    assert.ok(spoils.length >= 1, 'spoils home');
    assert.ok(c.provenance(st, 0, spoils[0]).includes('colonial'), 'taken by force far from home: colonial');
    let asked = null;
    until(c, st, 1520, () => 'evacuate-it');
    // From 1520 the claim comes (chance 1): about one of the spoils.
    const q = c.questions(st, 0).find((x) => x.kind === 'claim');
    assert.ok(q, 'a claim, in the new days');
    asked = q.works[0];
    assert.ok(spoils.includes(asked) || c.provenance(st, 0, asked).includes('colonial'));
    assert.ok(q.vars.acquired >= 1500 && q.vars.acquired < 1520);
    c.apply(st, { seat: 0, type: 'decide', id: q.id, choice: answer });
    return { st, m, asked };
  };
  {
    const { st, m, asked } = run('return-it');
    assert.equal(st.gone[asked], 'returned');
    assert.ok(m.goodwill >= 1);
    assert.ok(st.firsts.restitution && st.firsts.restitution.seat === 0);
  }
  {
    const { st, m, asked } = run('lend-back');
    assert.ok(m.prov[asked].borrowed?.lentBack, 'lent back');
    assert.ok(m.cells.includes(asked) || m.store.includes(asked), 'still here');
    assert.throws(() => c.apply(st, { seat: 0, type: 'sell', work: asked }));
    until(c, st, 1535);
    assert.equal(st.gone[asked], 'returned', 'then it goes home');
  }
  {
    const { st, m, asked } = run('custody');
    assert.equal(m.prov[asked].custody, true);
    assert.ok(!c.provenance(st, 0, asked).includes('contested'));
    until(c, st, 1530);
    assert.ok(!(st.answered || []).filter((x) => x.kind === 'claim').slice(1).some((x) => x.works[0] === asked), 'no claim again');
  }
  {
    const { st, m, asked } = run('keep');
    assert.equal(m.prov[asked].contested, true);
    // A contested work on the walls keeps visitors away.
    if (!m.cells.includes(asked)) { const k = m.cells.indexOf(null); if (k >= 0) c.apply(st, { seat: 0, type: 'hang', work: asked, cell: k }); }
    if (m.cells.includes(asked)) {
      const q1 = c.quality(st, 0);
      m.prov[asked].contested = false;
      const q0 = c.quality(st, 0);
      m.prov[asked].contested = true;
      assert.ok(q1.visitors < q0.visitors, `${q1.visitors} < ${q0.visitors}`);
    }
  }
});

test('a real claim in the data is asked with its source', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'real' });
  const m = st.museums[0];
  // Give the museum the claimed work.
  const id = 'w012';
  for (const x of st.museums) {
    const i = x.cells.indexOf(id);
    if (i >= 0) x.cells[i] = null;
    if (x.store.includes(id)) x.store.splice(x.store.indexOf(id), 1);
  }
  st.held[id] = 0; m.store.push(id); m.prov[id] = { how: 'bought', turn: 0, year: 1500, from: null, price: 1, contested: false, renown: 0 };
  assert.ok(c.provenance(st, 0, id).includes('claimed'));
  until(c, st, 1506, () => 'evacuate-it');
  const asked = (st.answered || []).concat(c.questions(st, 0)).find((q) => q.kind === 'claim' && q.works[0] === id);
  assert.ok(asked, 'asked');
  const card = st.cards.find((k) => k.id === 'claim' && k.vars.work === id);
  assert.equal(card.vars.url, 'https://example.org/claim');
  assert.ok(c.cardText(st, card).text.includes('w012') || c.cardText(st, card).text.includes('Work 12'));
});

test('war: the evacuation question first; evacuated, nothing is bombed; open, the works on the walls are', async () => {
  const c = (await mini()).campaign;
  for (const [answer, lost] of [['evacuate-it', false], ['stay', true]]) {
    const st = c.newCampaign({ seed: 'war' });
    const m = st.museums[0];
    for (const id of m.store.slice()) c.apply(st, { seat: 0, type: 'hang', work: id, cell: m.cells.indexOf(null) });
    until(c, st, 1510);
    const q = c.questions(st, 0).find((x) => x.kind === 'evacuate');
    assert.ok(q, 'asked to evacuate, before any bomb');
    assert.equal(st.cards.filter((k) => k.id === 'bombing' && k.seat === 0 && k.vars.n).length, 0, 'the war waits for the answer');
    c.apply(st, { seat: 0, type: 'decide', id: q.id, choice: answer });
    end(c, st);
    const destroyed = Object.values(st.gone).filter((x) => x === 'destroyed').length;
    if (lost) { assert.ok(m.record.destroyed > 0 && destroyed > 0, 'bombed'); assert.ok(m.condition < 100); } else assert.equal(m.record.destroyed, 0);
    if (!lost) assert.ok(m.evacuated > st.turn - 1);
  }
});

test('projects: climate control halves conservation; digitisation brings online visitors; open access releases only the public domain', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'projects', start: '1520' });
  const m = st.museums[0];
  const cons = () => c.bills(st, 0).filter((l) => l.k === 'conservation').reduce((a, l) => a + l.amount, 0);
  const before = cons();
  assert.ok(before < 0);
  assert.equal(c.project(st, 0, 'open').ok, false, 'nothing to release yet');
  c.apply(st, { seat: 0, type: 'project', id: 'climate' });
  assert.equal(m.climate, true);
  assert.ok(Math.abs(cons() - before / 2) <= 2, `${cons()} ~ ${before / 2}`);
  assert.ok(c.bills(st, 0).some((l) => l.k === 'climate'));
  assert.ok(c.bills(st, 0).some((l) => l.k === 'insurance' && l.amount < 0));
  assert.ok(c.bills(st, 0).some((l) => l.k === 'grant' && l.amount > 0));
  const t = c.project(st, 0, 'digitise');
  assert.ok(t.ok && t.n === 6 && t.cost === 2 * 6 * 2, JSON.stringify(t));
  c.apply(st, { seat: 0, type: 'project', id: 'digitise' });
  const on = c.online(st, 0);
  assert.equal(on.digitised, 6);
  const pd = [...m.cells.filter(Boolean), ...m.store].filter((id) => c.works.get(id).image).length;
  c.apply(st, { seat: 0, type: 'project', id: 'open' });
  assert.equal(c.online(st, 0).released, pd, 'the works in copyright are not released');
  assert.ok(c.online(st, 0).visitors > on.visitors);
  assert.ok(st.firsts['project-open']);
  // A tour: the most famous works hung leave, and come home with renown.
  const tour = c.project(st, 0, 'tour');
  assert.ok(tour.ok, tour.why);
  c.apply(st, { seat: 0, type: 'project', id: 'tour' });
  for (const id of tour.works) assert.ok(!m.cells.includes(id));
  until(c, st, 1530);
  for (const id of tour.works) assert.ok(m.store.includes(id) && m.prov[id].renown >= 1);
});

test('deaccessioning costs what the age thinks of it, and the work comes back to the market later', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'sell', start: '1520', rivals: 0 });
  const m = st.museums[0];
  const id = [...m.cells.filter(Boolean), ...m.store].find((x) => !m.prov[x].borrowed);
  const t = c.saleTerms(st, 0, id);
  assert.equal(t.reputation, -(c.world.sale.rep + 5));
  c.apply(st, { seat: 0, type: 'sell', work: id });
  assert.ok(!c.available(st).some((w) => w.id === id));
  until(c, st, 1530);
  assert.ok(c.available(st).some((w) => w.id === id), 'back on the market');
});

test('past the present the campaign goes on, until the curators retire', async () => {
  const c = (await mini()).campaign;
  const st = c.newCampaign({ seed: 'endless' });
  until(c, st, 1560, () => 'evacuate-it');
  assert.equal(st.over, false);
  assert.ok(st.cards.filter((k) => k.id === 'tomorrow').length >= 3, 'the undated events carry on');
  c.apply(st, { seat: 0, type: 'retire' });
  assert.equal(st.over, true);
  assert.ok(st.final.length >= 2);
  assert.equal(st.eraStand[st.eraStand.length - 1].last, true);
  const R = c.record(st, 0);
  assert.equal(R.founded, 1500);
  assert.ok(R.visitors > 0 && R.bestDecade && R.eras.length === 2);
  assert.throws(() => c.apply(st, { seat: 0, type: 'end' }), /over/);
});

test('a long campaign replays from its log to the same state, and plays deterministically', async () => {
  const c = (await mini()).campaign;
  const a = playCampaign(c, 'det', ['careful'], { start: '1500', until: 1545 });
  const b = playCampaign(c, 'det', ['careful'], { start: '1500', until: 1545 });
  assert.equal(c.fingerprint(a), c.fingerprint(b));
  assert.equal(c.fingerprint(c.load(c.save(a))), c.fingerprint(a));
  assert.ok(a.over && a.retired);
});

test('tables: two curators fund projects, answer claims; the host alone retires; another table follows the log to the same fingerprint', async () => {
  const engine = await mini();
  const t = createCampaignTable(engine, { seed: 'room', players: ['A', 'B'], start: '1520' });
  const u = createCampaignTable(engine, { seed: 'room', players: ['A', 'B'], start: '1520' });
  const send = (x) => { const r = follow(t, x); follow(u, x); return r; };
  assert.equal(send({ op: 'fund', faction: 1, project: 'climate' }).ok, true);
  assert.equal(t.st.museums[1].climate, true);
  assert.deepEqual(roomCommand(t.st, 0, { type: 'project', id: 'shop' }), { op: 'fund', project: 'shop' });
  for (let i = 0; i < 4; i++) {
    for (const seat of [0, 1]) for (const q of engine.campaign.questions(t.st, seat)) send({ op: 'answer', faction: seat, event: q.id, option: q.choices.find((x) => x.name === 'return-it')?.name || q.choices.find((x) => x.default).name });
    send({ op: 'step' });
    assert.equal(t.fingerprint(), u.fingerprint());
  }
  assert.equal(send({ op: 'retire', faction: 1 }).ok, false, 'only the host');
  assert.equal(send({ op: 'retire', faction: 0 }).ok, true);
  assert.equal(t.over, true);
  assert.equal(t.fingerprint(), u.fingerprint());
  const again = tableFrom(engine, t.save());
  assert.equal(again.fingerprint(), t.fingerprint());
});

test('the long simulator reports eras, money, claims and spending', async () => {
  const c = (await mini()).campaign;
  const res = simulateLong(c, { games: 1, strategies: ['careful', 'spoiler'], starts: ['1500'], until: 1545 });
  assert.equal(res.length, 2);
  for (const r of res) {
    const x = r.rows[0];
    assert.ok(x.eras.old && x.eras.new, 'a place in each era');
    assert.ok(x.flows.tickets > 0);
  }
});
