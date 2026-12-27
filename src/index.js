// OpenCurator: an engine for museum-building games, where everything is configured (a game
// folder: game.toml, params.toml, GlassBox rules, a file of works) and measured (a score broken
// down to every edge, sequence, room and goal; the simulator).
//
//   import { engineFromUrl } from './vendor/opencurator/src/browser.js';
//   const engine = await engineFromUrl(new URL('game/', location.href));
//   const st = engine.newGame({ seed: 'cabinet-1750', players: ['Anna', 'Ben'] });
//   engine.apply(st, { seat: 0, type: 'take', work: st.hands[0][0], cell: 7 });
//   engine.score(st, 0).total;
import * as E from './engine.js';
import * as K from './campaign.js';
import * as L from './long.js';
import * as S from './shelf.js';
import * as A from './arrange.js';
import { tagLabel, colourName } from './shelf-game.js';

export { loadGame, GameError, buildWorld, buildGrid, checkWorks, tasteMap, DEFAULTS } from './game.js';
export { score, sequencePoints, matches, THEME_KINDS, GOAL_KINDS } from './rules.js';
export { CommandError, STATE_VERSION, fingerprint, commandsOf, save } from './engine.js';
export { seedFrom } from './rng.js';
export { CampaignError, CAMPAIGN_VERSION, planFor, turnYears, fairPickNo } from './campaign.js';
export { PROJECTS } from './long.js';
export { CAMPAIGN_DEFAULTS, UNITS, RESOURCES } from './campaign-game.js';
export { QUANTITIES as CAMPAIGN_QUANTITIES, passes } from './script.js';
export { createTable, createCampaignTable, tableFrom, follow, autoPick, campaignCommand, roomCommand, cleanName, QUICK_OPS, CAMPAIGN_OPS, LONG_OPS, MISSING_PICK, MISSING_FAIR_PICK, STORE_AT, MISSES_TO_AUTO, AUTO_STRATEGY } from './table.js';
export { arrange, segments, buildHarmonies, tagShares, harmonyName, harmonyKey, lengthPoints, textIn, HARMONY_KINDS } from './arrange.js';
export { ShelfError, SHELF_VERSION } from './shelf.js';
export { loadShelf, buildShelfWorld, checkItems, SHELF_DEFAULTS, tagLabel, colourName } from './shelf-game.js';
export const VERSION = '0.2.0';

/** An engine for a loaded game. Its functions take and change a plain JSON state. */
export function createEngine(game) {
  if (game.mode === 'shelf') return createShelf(game);
  const C = E.context(game);
  return {
    game, world: game.world, works: C.works, deck: game.deck, context: C,
    work: (id) => C.works.get(id),
    newGame: (opts) => E.newGame(C, opts),
    apply: (st, cmd) => E.apply(C, st, cmd),
    take: (st, seat, work, cell) => E.apply(C, st, { seat, type: 'take', work, cell }),
    swap: (st, seat, a, b) => E.apply(C, st, { seat, type: 'swap', a, b }),
    score: (st, seat) => E.scoreOf(C, st, seat),
    preview: (st, seat, work, cell) => E.preview(C, st, seat, work, cell),
    standings: (st) => E.standings(C, st),
    soloResult: (st) => E.soloResult(C, st),
    goalProgress: (st, seat) => E.goalProgress(C, st, seat),
    museum: (st, seat) => E.museumWorks(C, st, seat),
    waiting: E.waiting,
    passDirection: (st, round) => E.passDirection(C, st, round),
    vogue: (st) => E.vogue(C, st),
    replay: (setup, log) => E.replay(C, setup, log),
    load: (saved) => E.replay(C, saved.setup, saved.log),
    save: E.save,
    commandsOf: E.commandsOf,
    fingerprint: E.fingerprint,
    campaign: game.campaign ? createCampaign(game) : null,
  };
}

/**
 * A game in the shelf mode ([game] mode = "shelf"): boxes of items unpacked onto shelves, in the
 * order and groups the player chooses, and the harmonies the arrangement scorer recognises.
 *
 *   const sh = createEngine(game);                 // or engineFromUrl / engineFromDir
 *   const st = sh.newGame({ seed: 'nook-1' });
 *   sh.apply(st, { type: 'open' });                // the first box
 *   sh.apply(st, { type: 'put', item: st.box[0], row: 0, at: 0 });
 *   sh.score(st).harmonies;                        // every harmony, with its points
 */
export function createShelf(game) {
  const C = S.shelfContext(game);
  const W = game.world;
  return {
    mode: 'shelf', game, world: W, items: C.items, works: C.items, context: C,
    item: (id) => C.items.get(id),
    work: (id) => C.items.get(id),
    newGame: (opts) => S.newShelf(C, opts),
    apply: (st, cmd) => S.apply(C, st, cmd),
    score: (st) => S.scoreShelf(C, st),
    preview: (st, item, row, at) => S.preview(C, st, item, row, at),
    rows: (st) => S.rowsOf(C, st),
    fill: (st) => S.fill(C, st),
    widthOf: (slot) => S.widthOf(C, slot),
    rowWidth: (row) => S.rowWidth(C, row),
    whereIs: S.whereIs,
    wishMet: (st, v) => S.wishMet(C, st, v),
    collection: (id) => S.collectionItems(C, id),
    criterion: (id) => W.harmonies.find((h) => h.id === id),
    label: (facet, value, lang, field) => tagLabel(W, facet, value, lang, field),
    colourName: (c, lang) => colourName(W, c, lang),
    name: (hm, lang, show) => A.harmonyName(W.harmonies.find((h) => h.id === hm.criterion), hm, lang, { label: (f, v, l, field) => tagLabel(W, f, v, l, field), show }),
    replay: (setup, log) => S.replayShelf(C, setup, log),
    load: (saved) => S.replayShelf(C, saved.setup, saved.log),
    save: S.saveShelf,
    fingerprint: E.fingerprint,
  };
}

/**
 * The long campaign of a game that has one ([campaign] in game.toml): a museum's century, turn by
 * turn. Its functions take and change a plain JSON state, as the quick game's do.
 *
 *   const c = engine.campaign;
 *   const st = c.newCampaign({ seed: 'museum-1750', players: ['The Museum'], timeline: 'history' });
 *   c.apply(st, { seat: 0, type: 'hang', work: st.museums[0].store[0], cell: 7 });
 *   c.apply(st, { seat: 0, type: 'end' });   // the turn resolves when every curator has ended
 */
export function createCampaign(game) {
  const C = K.campaignContext(game);
  return {
    context: C, world: C.CW, works: C.works,
    newCampaign: (opts) => K.newCampaign(C, opts),
    apply: (st, cmd) => K.apply(C, st, cmd),
    replay: (setup, log) => K.replay(C, setup, log),
    load: (saved) => K.replay(C, saved.setup, saved.log),
    save: K.save,
    commandsOf: K.commandsOf,
    fingerprint: E.fingerprint,
    plan: (st, seat) => K.planFor(C, st.museums[seat].wings),
    planFor: (n) => K.planFor(C, n),
    turnYears: (turn, st = null) => K.turnYears(C, turn, st),
    quality: (st, seat) => K.quality(C, st, seat),
    fame: (st, id, seat = null) => K.fameOf(C, st, id, seat),
    value: (st, id, seat = null) => K.valueOf(C, st, id, seat),
    interest: (st, id, place) => K.interest(C, st, C.works.get(id), place === undefined ? C.W.home : C.W.placeIndex.get(place)),
    previewHang: (st, seat, work, cell) => K.previewHang(C, st, seat, work, cell),
    wingPrices: (st, seat) => K.wingPrices(C, st, seat),
    expeditionPlan: (st, seat, region, mode) => K.expeditionPlan(C, st, seat, region, mode),
    route: (st, from, to) => K.route(C, st, from, to),
    stepRisk: (st, a, b) => K.stepRisk(C, st, a, b),
    lotView: (st, seat, lot, amount) => K.lotView(C, st, seat, lot, amount),
    loanTerms: (st, seat, id) => K.loanTerms(C, st, seat, id),
    saleTerms: (st, seat, id) => K.saleTerms(C, st, seat, id),
    questions: (st, seat) => K.questions(C, st, seat),
    choose: (st, q) => K.choose(C, st, q),
    fairPrice: (st, id) => K.fairPrice(C, st, id),
    fairView: (st, seat) => K.fairView(C, st, seat),
    fairPickNo: K.fairPickNo,
    available: (st) => K.available(C, st),
    assess: (st) => K.assess(C, st),
    vogue: (st) => K.vogue(C, st),
    unitMoney: (def, st = null) => K.unitMoney(C, def, st),
    cardText: (st, card) => K.cardText(C, st, card),
    epilogue: (st, seat) => K.epilogue(C, st, seat),
    texts: game.campaign.texts,
    // The long campaign (src/long.js): eras, starts, provenance, projects, bills, the record.
    long: !!C.long,
    era: (st) => (C.long ? L.eraNow(C, st) : null),
    eraOf: (year) => (C.long ? C.CW.eras[L.eraIndex(C, year)] : null),
    starts: C.CW.starts,
    provenance: (st, seat, id) => [...L.provenanceOf(C, st, seat, id)],
    documented: (id) => L.documented(C.works.get(id)),
    care: (id) => L.careOf(C, C.works.get(id)),
    bills: (st, seat) => L.billsOf(C, st, seat),
    online: (st, seat) => L.onlineOf(C, st, seat),
    project: (st, seat, id) => L.projectTerms(C, st, seat, id),
    projects: (st, seat) => L.PROJECTS.map((id) => L.projectTerms(C, st, seat, id)),
    record: (st, seat) => L.recordOf(C, st, seat),
    capacity: (st, seat) => L.capacityOf(C, st.museums[seat]),
    money: (x) => C.CW.money(x),
    unescoRisk: (st, id) => !!(C.long && L.acquired(C, st, id, 'bought').gaps),
  };
}
export { RECORD_FIELDS, CONTEXT_COLUMNS, citation, recordRow, collectionRows, collectionJson, toCsv, csvCell, imageSource, workManifest, iiifCollection, iiifProblems, exportName, ownFacets, slug, objectPage } from './export.js';
