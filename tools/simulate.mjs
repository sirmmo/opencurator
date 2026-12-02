// Plays seeded games of a game folder with strategies and prints the summary:
//   node tools/simulate.mjs <game folder> [--games 100] [--tables greedy,random+greedy,...]
//        [--set name=value ...] [--seed sim] [--json out.json]
// A table is the seats' strategies joined by +, e.g. planner (solo) or greedy+greedy+goals.
// Strategies: random, greedy, goals, planner (see src/simulate.js).
import { writeFileSync } from 'node:fs';
import { engineFromDir } from '../src/node.js';
import { simulate, report, STRATEGIES } from '../src/simulate.js';

const args = process.argv.slice(2);
const dir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!dir) { console.error('usage: node tools/simulate.mjs <game folder> [--games N] [--tables a,b+c] [--set k=v] [--seed s] [--json file]'); process.exit(2); }
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const params = {};
args.forEach((a, i) => { if (a === '--set') { const [k, ...v] = args[i + 1].split('='); params[k] = v.join('='); } });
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
