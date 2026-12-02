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

export { loadGame, GameError, buildWorld, buildGrid, checkWorks, tasteMap, DEFAULTS } from './game.js';
export { score, sequencePoints, matches, THEME_KINDS, GOAL_KINDS } from './rules.js';
export { CommandError, STATE_VERSION, fingerprint, commandsOf, save } from './engine.js';
export { seedFrom } from './rng.js';
export const VERSION = '0.1.0';

/** An engine for a loaded game. Its functions take and change a plain JSON state. */
export function createEngine(game) {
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
  };
}
