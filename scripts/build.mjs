// Build (DESIGN_SYSTEM.md §10): tools/<name>/src + shared/ -> apps/<name>.html, one self-contained file per tool.
//
//   node scripts/build.mjs                     build every tool
//   node scripts/build.mjs point-grouping      build one tool
//   node scripts/build.mjs --check [name]      fail if a committed app does not match its sources (CI)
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

export const artifactPath = (name) => resolve(appsDirectory, name + '.html');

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

export async function buildTool(name) {
  const manifest = await readManifest(name);
  const sourceDirectory = resolve(toolsDirectory, name, 'src');
  // Normalise line endings: the HTML parser turns CR into LF, which would change the hashed text.
  const read = async (path) => (await readFile(path, 'utf8')).replace(/\r\n?/g, '\n');
  const [template, sharedStyles, styles, sharedScript, core, app] = await Promise.all([
    read(resolve(sourceDirectory, 'template.html')),
    read(resolve(sharedDirectory, 'ui.css')),
    read(resolve(sourceDirectory, 'styles.css')),
    read(resolve(sharedDirectory, 'ui.js')),
    read(resolve(sourceDirectory, 'core.js')),
    read(resolve(sourceDirectory, 'app.js'))
  ]);

  const script = [sharedScript, core, app].map(bundleModule).join('\n\n').replaceAll('</script', '<\\/script') + '\n';
  const style = sharedStyles.trim() + '\n\n' + styles.trim() + '\n';

  const names = topLevelNames(script);
  const repeated = names.filter((value, index) => names.indexOf(value) !== index);
  if (repeated.length) throw new Error(name + ': top-level name declared twice: ' + [...new Set(repeated)].join(', '));

  const policy = structuredClone(BASE_CSP);
  for (const [directive, sources] of Object.entries(manifest.csp ?? {})) policy[directive].push(...sources);
  policy['script-src'] = ["'sha256-" + sha256(script) + "'"];
  policy['style-src'] = ["'sha256-" + sha256(style) + "'"];
  const csp = Object.keys(policy).sort().map((directive) => directive + ' ' + policy[directive].join(' ')).join('; ');

  const output = template
    .replace('__CSP__', () => csp)
    .replace('__STYLES__', () => style)
    .replace('__SCRIPT__', () => script)
    .replaceAll('__VERSION__', () => manifest.version);

  for (const placeholder of ['__CSP__', '__STYLES__', '__SCRIPT__', '__VERSION__']) {
    if (output.includes(placeholder)) throw new Error(name + ': placeholder ' + placeholder + ' was not replaced.');
  }
  const external = output.match(/\s(?:href|src)="(?!data:|#)[^"]+"/g);
  if (external) throw new Error(name + ': external references in the page: ' + external.join(', '));
  return output;
}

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
  for (const name of requested.length ? requested : all) {
    const output = await buildTool(name);
    const target = artifactPath(name);
    if (check) {
      const current = await readFile(target, 'utf8').catch(() => '');
      if (current === output) {
        console.log('ok    apps/' + name + '.html');
      } else {
        console.error('STALE apps/' + name + '.html — run: npm run build');
        stale += 1;
      }
    } else {
      await writeFile(target, output, 'utf8');
      console.log('built apps/' + name + '.html');
    }
  }
  if (stale) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
