// Loads a game folder and says what is in it, or what is wrong with it (every error names its
// file and the key):  node tools/check.mjs examples/aquarium
import { loadGameDir } from '../src/node.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/check.mjs <game folder>'); process.exit(2); }
try {
  const g = await loadGameDir(dir);
  const W = g.world;
  if (g.mode === 'shelf') {
    console.log(`${typeof W.name === 'object' ? W.name.en || Object.values(W.name)[0] : W.name} (${W.id}), shelf mode: ${g.items.length} items`);
    console.log(`  facets: ${W.facets.map((f) => `${f.id} (${f.values.length}${f.multi ? ', several' : ''})`).join(', ')}; keys: ${W.keys.map((k) => k.id).join(', ')}`);
    console.log(`  shelves: ${W.shelf.rows} of ${W.shelf.width}, ${W.shelf.start} open at the start; boxes of ${W.box.size}${W.box.first ? ` (the first ${W.box.first})` : ''}`);
    console.log(`  harmonies: ${W.harmonies.map((h) => `${h.id} (${h.kind}, ${h.min}+, ×${h.weight})`).join(', ')}`);
    console.log(`  ${W.decorations.length} decorations, ${W.rewards.length} rewards, ${W.visitors.list.length} visitors, ${W.collections.length} collections`);
    for (const c of W.collections) {
      const n = g.items.filter((it) => Object.entries(c.where).every(([f, vs]) => [].concat(it.tags[f] ?? []).some((v) => vs.includes(v)))).length;
      console.log(`    collection ${c.id}: ${n} items`);
    }
    for (const v of W.visitors.list) {
      const n = g.items.filter((it) => [].concat(it.tags[v.facet] ?? []).includes(v.value)).length;
      if (n < v.n * 3) console.log(`  warning: visitor ${v.id} wants ${v.n} of ${v.facet} ${v.value}, and only ${n} items have it`);
    }
    process.exit(0);
  }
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
