// Build (DESIGN_SYSTEM.md §10): tools/<name>/src + shared/ -> apps/<name>.html, one self-contained file per tool,
// and hub/ -> index.html, the start page that links every tool (GitHub Pages serves it).
//
//   node scripts/build.mjs                     build every tool and the hub
//   node scripts/build.mjs point-grouping      build one tool (and the hub)
//   node scripts/build.mjs --check [name]      fail if a committed page does not match its sources (CI)
//
// Script = shared/ui.js + src/core.js + src/app.js, joined into one classic <script> (export keywords and
// import lines removed). Styles = shared/ui.css + src/styles.css. The CSP allows the inline script and
// style only by their SHA-256 hashes, so a stale or hand-edited app is blocked by the browser. That is
// why --check runs in CI.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const toolsDirectory = resolve(root, 'tools');
export const appsDirectory = resolve(root, 'apps');
const sharedDirectory = resolve(root, 'shared');
const hubDirectory = resolve(root, 'hub');

// Every tool links back to the hub, left of its brand mark. A downloaded copy keeps the link; it then leads
// nowhere, which is harmless (the tool itself needs nothing else).
const HOME_LINK = '<a class="home-link" href="../index.html" aria-label="All tools" title="All survey tools">'
  + '<span class="home-mark" aria-hidden="true">←</span><span class="home-text" aria-hidden="true">Tools</span></a>';

// The base policy. A tool may add sources for a directive in tool.json ("csp"), and must explain why
// in its TECHNICAL_SPECIFICATION.md. Script and style sources can never be widened.
const BASE_CSP = {
  'default-src': ["'none'"],
  'base-uri': ["'none'"],
  'connect-src': ["'none'"],
  'form-action': ["'none'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'object-src': ["'none'"],
  'worker-src': ["'none'"]
};
const EXTENDABLE = new Set(['img-src']);

export async function listTools() {
  const entries = await readdir(toolsDirectory, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

export async function readManifest(name) {
  const manifest = JSON.parse(await readFile(resolve(toolsDirectory, name, 'tool.json'), 'utf8'));
  for (const key of ['name', 'title', 'version', 'summary']) {
    if (typeof manifest[key] !== 'string' || !manifest[key]) throw new Error(name + '/tool.json: "' + key + '" is required.');
  }
  if (manifest.name !== name) throw new Error(name + '/tool.json: "name" must equal the folder name.');
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) throw new Error(name + '/tool.json: "version" must be X.Y.Z.');
  for (const directive of Object.keys(manifest.csp ?? {})) {
    if (!EXTENDABLE.has(directive)) throw new Error(name + '/tool.json: CSP directive ' + directive + ' cannot be extended.');
    for (const source of manifest.csp[directive]) {
      if (!/^https:\/\/[a-z0-9.-]+$/.test(source)) throw new Error(name + '/tool.json: CSP source must be a bare https host: ' + source);
    }
  }
  return manifest;
}

export const artifactPath = (name) => (name === 'index' ? resolve(root, 'index.html') : resolve(appsDirectory, name + '.html'));
const artifactLabel = (name) => (name === 'index' ? 'index.html' : 'apps/' + name + '.html');

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest('base64');

// Module syntax -> one shared classic-script scope.
function bundleModule(source) {
  return source
    .replace(/^import\s[^;]*?from\s*['"][^'"]+['"];?[ \t]*\r?\n/gm, '')
    .replace(/^export (?=(?:async\s+)?function|const|let|class)/gm, '')
    .trim();
}

// Top-level names of the joined script; a repeated name would break or shadow silently.
function topLevelNames(script) {
  const names = [];
  for (const match of script.matchAll(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    names.push(match[1] ?? match[2]);
  }
  return names;
}

// Normalise line endings: the HTML parser turns CR into LF, which would change the hashed text.
const read = async (path) => (await readFile(path, 'utf8')).replace(/\r\n?/g, '\n');

// One classic script from ES modules, one stylesheet, a CSP that pins both by hash, placeholders filled.
function assemble(name, { template, styles, modules, version, extraCsp = {}, connect = null, values = {} }) {
  const script = modules.map(bundleModule).join('\n\n').replaceAll('</script', '<\\/script') + '\n';
  const style = styles.map((part) => part.trim()).join('\n\n') + '\n';

  const names = topLevelNames(script);
  const repeated = names.filter((value, index) => names.indexOf(value) !== index);
  if (repeated.length) throw new Error(name + ': top-level name declared twice: ' + [...new Set(repeated)].join(', '));

  const policy = structuredClone(BASE_CSP);
  for (const [directive, sources] of Object.entries(extraCsp)) policy[directive].push(...sources);
  if (connect) policy['connect-src'] = connect;
  policy['script-src'] = ["'sha256-" + sha256(script) + "'"];
  policy['style-src'] = ["'sha256-" + sha256(style) + "'"];
  const csp = Object.keys(policy).sort().map((directive) => directive + ' ' + policy[directive].join(' ')).join('; ');

  let output = template
    .replace('__CSP__', () => csp)
    .replace('__STYLES__', () => style)
    .replace('__SCRIPT__', () => script)
    .replaceAll('__VERSION__', () => version);
  for (const [placeholder, value] of Object.entries(values)) output = output.replaceAll(placeholder, () => value);

  for (const placeholder of ['__CSP__', '__STYLES__', '__SCRIPT__', '__VERSION__', ...Object.keys(values)]) {
    if (output.includes(placeholder)) throw new Error(name + ': placeholder ' + placeholder + ' was not replaced.');
  }
  return output;
}

// Links may point only inside the page, to data: URLs, and between the hub and the tools.
function checkLinks(name, output, allowed) {
  const external = [...output.matchAll(/\s(?:href|src)="([^"]*)"/g)]
    .map((match) => match[1])
    .filter((target) => !target.startsWith('data:') && !target.startsWith('#') && !allowed(target));
  if (external.length) throw new Error(name + ': external references in the page: ' + external.join(', '));
}

export async function buildTool(name) {
  const manifest = await readManifest(name);
  const sourceDirectory = resolve(toolsDirectory, name, 'src');
  const [template, sharedStyles, styles, sharedScript, core, app] = await Promise.all([
    read(resolve(sourceDirectory, 'template.html')),
    read(resolve(sharedDirectory, 'ui.css')),
    read(resolve(sourceDirectory, 'styles.css')),
    read(resolve(sharedDirectory, 'ui.js')),
    read(resolve(sourceDirectory, 'core.js')),
    read(resolve(sourceDirectory, 'app.js'))
  ]);

  const anchor = '<div class="brand">';
  if (template.split(anchor).length !== 2) throw new Error(name + ': the template needs exactly one ' + anchor + ' (§4.1).');
  const indent = template.match(/\n([ \t]*)<div class="brand">/)?.[1] ?? '';
  const withHome = template.replace(anchor, () => anchor + '\n' + indent + '  ' + HOME_LINK);

  const output = assemble(name, {
    template: withHome,
    styles: [sharedStyles, styles],
    modules: [sharedScript, core, app],
    version: manifest.version,
    extraCsp: manifest.csp ?? {}
  });
  checkLinks(name, output, (target) => target === '../index.html');
  return output;
}

const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

export async function readHubManifest() {
  const manifest = JSON.parse(await read(resolve(hubDirectory, 'hub.json')));
  for (const key of ['title', 'version', 'summary']) {
    if (typeof manifest[key] !== 'string' || !manifest[key]) throw new Error('hub/hub.json: "' + key + '" is required.');
  }
  const tools = await listTools();
  const listed = manifest.tools.map((entry) => entry.name);
  const missing = tools.filter((name) => !listed.includes(name));
  const unknown = listed.filter((name) => !tools.includes(name));
  if (missing.length) throw new Error('hub/hub.json: tools missing from the hub: ' + missing.join(', '));
  if (unknown.length) throw new Error('hub/hub.json: unknown tools: ' + unknown.join(', '));
  for (const entry of manifest.tools) {
    for (const key of ['label', 'glyph', 'kind']) {
      if (typeof entry[key] !== 'string' || !entry[key]) throw new Error('hub/hub.json: ' + entry.name + ' needs "' + key + '".');
    }
  }
  return manifest;
}

export async function buildHub() {
  const manifest = await readHubManifest();
  const [template, sharedStyles, styles, sharedScript, app] = await Promise.all([
    read(resolve(hubDirectory, 'template.html')),
    read(resolve(sharedDirectory, 'ui.css')),
    read(resolve(hubDirectory, 'styles.css')),
    read(resolve(sharedDirectory, 'ui.js')),
    read(resolve(hubDirectory, 'app.js'))
  ]);

  const cards = [];
  for (const [index, entry] of manifest.tools.entries()) {
    const tool = await readManifest(entry.name);
    const href = 'apps/' + entry.name + '.html';
    const tags = (entry.tags ?? []).map((tag) => '<span class="tag-chip">' + escapeHtml(tag) + '</span>').join('');
    cards.push([
      '      <article class="card" data-tool="' + entry.name + '">',
      '        <span class="card-index">' + String(index + 1).padStart(2, '0') + '</span>',
      '        <span class="card-glyph" aria-hidden="true">' + escapeHtml(entry.glyph) + '</span>',
      '        <h2 class="card-title"><a class="card-link" href="' + href + '">' + escapeHtml(entry.label) + '</a></h2>',
      '        <p class="card-kind">' + escapeHtml(entry.kind) + '</p>',
      '        <p class="card-summary">' + escapeHtml(tool.summary) + '</p>',
      '        <div class="card-tags">' + tags + '</div>',
      '        <div class="card-foot">',
      '          <span class="card-version">v' + escapeHtml(tool.version) + '</span>',
      '          <a class="button ghost small card-download" href="' + href + '" download="' + entry.name + '.html" title="Save the tool as one HTML file to use without internet">Download</a>',
      '          <a class="button primary small card-open" href="' + href + '" tabindex="-1" aria-hidden="true">Open ▸</a>',
      '        </div>',
      '      </article>'
    ].join('\n'));
  }

  const output = assemble('hub', {
    template,
    styles: [sharedStyles, styles],
    modules: [sharedScript, app],
    version: manifest.version,
    // The Download buttons read the tools from the hub's own site (hub/app.js). Same origin only.
    connect: ["'self'"],
    values: { __TOOLS__: cards.join('\n'), __COUNT__: String(manifest.tools.length) }
  });
  checkLinks('hub', output, (target) => /^apps\/[a-z0-9-]+\.html$/.test(target));
  return output;
}

export const buildPage = (name) => (name === 'index' ? buildHub() : buildTool(name));

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const requested = args.filter((arg) => !arg.startsWith('--'));
  const all = await listTools();
  const unknown = requested.filter((name) => !all.includes(name));
  if (unknown.length) {
    console.error('Unknown tool: ' + unknown.join(', ') + '. Tools: ' + all.join(', '));
    process.exit(2);
  }
  let stale = 0;
  for (const name of [...(requested.length ? requested : all), 'index']) {
    const output = await buildPage(name);
    const target = artifactPath(name);
    if (check) {
      const current = await readFile(target, 'utf8').catch(() => '');
      if (current === output) {
        console.log('ok    ' + artifactLabel(name));
      } else {
        console.error('STALE ' + artifactLabel(name) + ' — run: npm run build');
        stale += 1;
      }
    } else {
      await writeFile(target, output, 'utf8');
      console.log('built ' + artifactLabel(name));
    }
  }
  if (stale) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
