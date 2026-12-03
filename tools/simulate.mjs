// Plays seeded games of a game folder with strategies and prints the summary:
//   node tools/simulate.mjs <game folder> [--games 100] [--tables greedy,random+greedy,...]
//        [--set name=value ...] [--seed sim] [--json out.json]
// A table is the seats' strategies joined by +, e.g. planner (solo) or greedy+greedy+goals.
// Strategies: random, greedy, goals, planner (see src/simulate.js).
//
// The long campaign: node tools/simulate.mjs <game folder> --campaign [--games 20]
//        [--strategies careful,collector,spoiler,seller,idle,nowings] [--timeline history|random] [--fair]
// plays solo campaigns of each strategy against the game's computer museums (src/simulate-campaign.js);
// --fair holds the dealers' fair every turn.
//
// The long campaign: node tools/simulate.mjs <game folder> --long [--entry long.toml] [--games 3]
//        [--strategies careful,collector,spoiler,seller,idle] [--starts 1750,1945] [--until 2116]
// plays solo long campaigns from each start until the year, then retires (simulateLong).
import { writeFileSync } from 'node:fs';
import { engineFromDir } from '../src/node.js';
import { simulate, report, STRATEGIES } from '../src/simulate.js';
import { simulateCampaign, reportCampaign, simulateLong, reportLong, CAMPAIGN_STRATEGIES } from '../src/simulate-campaign.js';

const args = process.argv.slice(2);
const dir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!dir) { console.error('usage: node tools/simulate.mjs <game folder> [--games N] [--tables a,b+c] [--set k=v] [--seed s] [--json file]'); process.exit(2); }
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const params = {};
args.forEach((a, i) => { if (a === '--set') { const [k, ...v] = args[i + 1].split('='); params[k] = v.join('='); } });
if (args.includes('--long')) {
  const t0 = Date.now();
  const engine = await engineFromDir(dir, { params, entry: opt('entry', 'game.toml') });
  if (!engine.campaign || !engine.campaign.long) { console.error(`${opt('entry', 'game.toml')} has no long campaign (try --entry long.toml)`); process.exit(2); }
  const c = engine.campaign;
  const res = simulateLong(c, { games: Number(opt('games', 3)), strategies: opt('strategies', 'careful,collector,spoiler,seller,idle').split(','), starts: opt('starts', c.starts.map((x) => x.id).join(',')).split(','), until: Number(opt('until', (c.world.present || 2026) + 90)), seed: opt('seed', 'long') });
  console.log(reportLong(res));
  console.log(`\n(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const json = opt('json', null);
  if (json) writeFileSync(json, JSON.stringify(res, null, 1));
  process.exit(0);
}
if (args.includes('--campaign')) {
  const t0 = Date.now();
  const engine = await engineFromDir(dir, { params });
  if (!engine.campaign) { console.error(`${engine.world.name} has no campaign`); process.exit(2); }
  const strategies = opt('strategies', Object.keys(CAMPAIGN_STRATEGIES).join(',')).split(',');
  for (const s of strategies) if (!CAMPAIGN_STRATEGIES[s]) { console.error(`no campaign strategy ${s}: ${Object.keys(CAMPAIGN_STRATEGIES).join(', ')}`); process.exit(2); }
  const games = Number(opt('games', 20));
  const fair = args.includes('--fair');
  const res = simulateCampaign(engine.campaign, { games, strategies, seed: opt('seed', 'sim'), timeline: opt('timeline', 'history'), fair });
  console.log(`${engine.world.name}, the campaign: ${games} campaigns per strategy, ${opt('timeline', 'history')} timeline${fair ? ', the dealers\' fair every turn' : ''}${Object.keys(params).length ? `, with ${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(' ')}` : ''}\n`);
  console.log(reportCampaign(res));
  console.log(`\n(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const json = opt('json', null);
  if (json) writeFileSync(json, JSON.stringify(res, null, 1));
  process.exit(0);
}
const games = Number(opt('games', 100));
const tables = opt('tables', 'random,greedy,goals,planner,greedy+greedy,planner+planner+planner,random+greedy+goals+planner').split(',').map((t) => t.split('+'));
for (const t of tables) for (const s of t) if (!STRATEGIES[s]) { console.error(`no strategy ${s}: ${Object.keys(STRATEGIES).join(', ')}`); process.exit(2); }
const t0 = Date.now();
const engine = await engineFromDir(dir, { params });
const res = simulate(engine, { games, tables, seed: opt('seed', 'sim') });
console.log(`${engine.world.name}: ${games} games per table${Object.keys(params).length ? `, with ${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(' ')}` : ''}\n`);
console.log(report(engine, res));
console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const json = opt('json', null);
if (json) writeFileSync(json, JSON.stringify(res, null, 1));
