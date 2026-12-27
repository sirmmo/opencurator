// Builds the documentation site into _site/ from docs/pages/*.md: each page in the template, with
// a contents sidebar; the reference tables generated from the engine itself (the room themes and
// goal kinds of src/rules.js, the defaults of src/game.js), so they cannot drift from the code;
// the simulator's real output and the dataset's counts (docs/data/); the example game.
//
//   cd docs && npm ci && node build.mjs     # then serve _site/ (python3 -m http.server -d ../_site)
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { THEME_KINDS, GOAL_KINDS } from '../src/rules.js';
import { DEFAULTS } from '../src/game.js';
import { CAMPAIGN_DEFAULTS, UNITS, RESOURCES, ERA_DEFAULTS, START_DEFAULTS } from '../src/campaign-game.js';
import { QUANTITIES } from '../src/script.js';
import { HARMONY_KINDS } from '../src/arrange.js';
import { SHELF_DEFAULTS } from '../src/shelf-game.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(root, '_site');
const repo = 'https://github.com/sirmmo/opencurator';
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const PAGES = [
  ['index', 'Introduction'],
  ['data', 'The data'],
  ['configuring', 'Configuring a game'],
  ['scoring', 'Scoring'],
  ['measuring', 'Measuring'],
  ['campaign', 'The campaign'],
  ['long', 'The long campaign'],
  ['multiplayer', 'Playing together'],
  ['export', 'Exporting a collection'],
  ['shelf', 'The shelf mode'],
  ['wunderkammer', 'Wunderkammer'],
  ['roadmap', 'Roadmap'],
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const code = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const val = (v) => `<code>${esc(typeof v === 'string' ? `"${v}"` : JSON.stringify(v).replace(/,/g, ', '))}</code>`;

// Generated parts, put where a page says <!-- name -->.
const GENERATED = {
  themes: () => `<div class="table"><table><thead><tr><th>Kind</th><th>Needs</th><th>A finished room meets it when</th></tr></thead><tbody>\n${Object.entries(THEME_KINDS).map(([k, t]) => `<tr><td><code>${k}</code></td><td>${t.needs.map((n) => `<code>${n}</code>`).join(' ')}</td><td>${code(t.doc)}</td></tr>`).join('\n')}\n</tbody></table></div>`,
  goals: () => `<div class="table"><table><thead><tr><th>Kind</th><th>Needs</th><th>A museum meets it with</th></tr></thead><tbody>\n${Object.entries(GOAL_KINDS).map(([k, t]) => `<tr><td><code>${k}</code></td><td>${t.needs.map((n) => `<code>${n}</code>`).join(' ')}</td><td>${code(t.doc)}</td></tr>`).join('\n')}\n</tbody></table></div>`,
  'campaign-defaults': () => `<div class="table"><table><thead><tr><th>Table</th><th>Defaults</th></tr></thead><tbody>\n${Object.entries(CAMPAIGN_DEFAULTS).map(([k, d]) => `<tr><td><code>[${k === 'campaign' ? 'campaign' : `campaign.${k}`}]</code></td><td>${Object.entries(d).map(([kk, v]) => `<code>${kk}</code> = ${val(v)}`).join(', ')}</td></tr>`).join('\n')}\n</tbody></table></div>`,
  'campaign-quantities': () => `<div class="table"><table><thead><tr><th>Quantity</th><th>Reads</th></tr></thead><tbody>\n${Object.entries(QUANTITIES).map(([k, q]) => `<tr><td><code>${k}</code></td><td>${code(q.doc)}${q.museum ? ' (needs <code>scope museum</code>)' : ''}</td></tr>`).join('\n')}\n</tbody></table></div>`,
  'campaign-units': () => `<div class="table"><table><thead><tr><th>Unit</th><th>Is</th></tr></thead><tbody>\n${UNITS.map(([k, d]) => `<tr><td><code>${k}</code></td><td>${esc(d)}</td></tr>`).join('\n')}\n</tbody></table></div><p>Global resources in every account: ${RESOURCES.map((r) => `<code>${r}</code>`).join(', ')}.</p>`,
  'era-defaults': () => `<p>Each rule's default: ${Object.entries(ERA_DEFAULTS).map(([k, v]) => `<code>${k}</code> = ${val(v)}`).join(', ')}.</p>`,
  'begin-defaults': () => `<p>Each key's default (a start without them takes the campaign's money, reputation and founding): ${Object.entries(START_DEFAULTS).map(([k, v]) => `<code>${k}</code> = ${val(v)}`).join(', ')}.</p>`,
  harmonies: () => `<div class="table"><table><thead><tr><th>Kind</th><th>Needs</th><th>Recognises</th></tr></thead><tbody>\n${Object.entries(HARMONY_KINDS).map(([k, t]) => `<tr><td><code>${k}</code></td><td>${t.needs.map((n) => `<code>${n}</code>`).join(' ') || '–'}</td><td>${code(t.doc)}</td></tr>`).join('\n')}\n</tbody></table></div>`,
  'shelf-defaults': () => `<div class="table"><table><thead><tr><th>Table</th><th>Defaults</th></tr></thead><tbody>\n${Object.entries(SHELF_DEFAULTS).map(([k, d]) => `<tr><td><code>[${k}]</code></td><td>${Object.entries(d).map(([kk, v]) => `<code>${kk}</code> = ${val(v)}`).join(', ')}</td></tr>`).join('\n')}\n</tbody></table></div>`,
  defaults: () => `<div class="table"><table><thead><tr><th>Table</th><th>Defaults</th></tr></thead><tbody>\n${Object.entries(DEFAULTS).map(([k, d]) => `<tr><td><code>[${k}]</code></td><td>${Object.entries(d).map(([kk, v]) => `<code>${kk}</code> = ${val(v)}`).join(', ')}</td></tr>`).join('\n')}\n</tbody></table></div>`,
};
for (const f of existsSync(join(here, 'data')) ? readdirSync(join(here, 'data')) : []) {
  if (f.endsWith('.txt')) GENERATED[`file:${f.replace(/\.txt$/, '')}`] = () => `<pre class="sim">${esc(readFileSync(join(here, 'data', f), 'utf8').replace(/\n\(\d+\.\d s\)\n?$/s, '\n').trimEnd())}</pre>`;
}

const slug = (text) => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/&(#\d+|[a-z]+);/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const template = readFileSync(join(here, 'template.html'), 'utf8');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const used = new Set();
for (const [name, title] of PAGES) {
  const toc = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const id = slug(html);
        if (depth === 2 || depth === 3) toc.push({ depth, id, html });
        if (depth === 1) return `<h1>${html}</h1>\n`;
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${html}</h${depth}>\n`;
      },
    },
  });
  const md = readFileSync(join(here, 'pages', `${name}.md`), 'utf8');
  let body = marked.parse(md).replaceAll('<table>', '<div class="table"><table>').replaceAll('</table>', '</table></div>');
  body = body.replace(/<!--\s*([\w:-]+)\s*-->/g, (m, k) => {
    if (/:(start|end)$/.test(k)) return '';   // markers the dataset builder writes its counts between
    if (!GENERATED[k]) throw new Error(`${name}.md: nothing generates <!-- ${k} -->`);
    used.add(k);
    return GENERATED[k]();
  });
  const nav = PAGES.map(([n, t]) => `<a href="${n === 'index' ? './' : `${n}.html`}"${n === name ? ' aria-current="page"' : ''}>${t}</a>`).join('\n');
  const contents = toc.map((t) => `<a class="d${t.depth}" href="#${t.id}">${t.html.replace(/<\/?code>/g, '')}</a>`).join('\n');
  const i = PAGES.findIndex(([n]) => n === name);
  const next = PAGES[i + 1] ? `<a class="next" href="${PAGES[i + 1][0]}.html">Next: ${PAGES[i + 1][1]} →</a>` : '';
  const page = template
    .replaceAll('{{title}}', name === 'index' ? 'OpenCurator' : `${title} · OpenCurator`)
    .replaceAll('{{repo}}', repo)
    .replaceAll('{{version}}', version)
    .replace('{{nav}}', nav)
    .replace('{{contents}}', contents)
    .replace('{{content}}', body)
    .replace('{{next}}', next)
    .replace('{{page}}', name);
  writeFileSync(join(out, name === 'index' ? 'index.html' : `${name}.html`), page);
}
// The generated references are all on some page.
for (const k of ['themes', 'goals', 'defaults', 'campaign-defaults', 'campaign-quantities', 'campaign-units']) if (!used.has(k)) throw new Error(`no page includes <!-- ${k} -->`);

cpSync(join(here, 'style.css'), join(out, 'style.css'));
cpSync(join(here, 'fonts'), join(out, 'fonts'), { recursive: true });
if (existsSync(join(here, 'img'))) cpSync(join(here, 'img'), join(out, 'img'), { recursive: true });
// The example game, to read and download.
cpSync(join(root, 'examples', 'aquarium'), join(out, 'examples', 'aquarium'), { recursive: true });
writeFileSync(join(out, '.nojekyll'), '');
console.log(`_site: OpenCurator ${version}, ${PAGES.length} pages`);
