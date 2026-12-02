// Loads a game folder and says what is in it, or what is wrong with it (every error names its
// file and the key):  node tools/check.mjs examples/aquarium
import { loadGameDir } from '../src/node.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/check.mjs <game folder>'); process.exit(2); }
try {
  const g = await loadGameDir(dir);
  const W = g.world;
  console.log(`${W.name} (${W.id}): ${g.works.length} works, ${g.deck.length} in the deck`);
  console.log(`  facets: ${W.facets.map((f) => `${f.id} (${f.values.length}${f.from ? `, from ${f.from}` : ''}${f.scoring ? `, ×${W.adjacency.weights[f.id]}` : ''})`).join(', ')}`);
  console.log(`  plan: ${W.grid.width}×${W.grid.height}, ${W.grid.cells.length} places, ${W.grid.rooms.length} rooms, ${W.grid.spots.length} spots, ${W.grid.walls.length} walls`);
  console.log(`  draft: ${W.draft.rounds} rounds of ${W.draft.picks} picks; hands of ${W.draft.hand} (alone: ${W.draft.soloHand})`);
  console.log(`  ${W.themes.length} room themes, ${W.goals.length} goals (${W.goalsDeal} dealt), ${W.places.length} places, ${g.gb.maps.length} GlassBox maps, ${g.gb.mapRules.length} map rules`);
  for (const w of g.warnings) console.log(`  warning: ${w}`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
