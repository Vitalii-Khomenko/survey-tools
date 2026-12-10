// Builds a separate, self-contained copy of the program under a name of your choice.
//
//   node tools/axis-staking/scripts/make_copy.mjs NAME                  -> tools/axis-staking/copies/NAME.html
//   node tools/axis-staking/scripts/make_copy.mjs NAME --dir ~/Desktop  -> ~/Desktop/NAME.html
//   node tools/axis-staking/scripts/make_copy.mjs NAME --force          overwrite an existing file
//
// NAME may end in .html or not. Only letters, digits, space, '.', '_', '-' are allowed
// (no folders in the name; use --dir). The copy is built from src/ exactly like apps/axis-staking.html.
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTool } from '../../../scripts/build.mjs';

const NAME_RE = /^\w[\w .-]{0,100}$/;
let name = '';
let dirArg = null;
let force = false;
let missingDir = false;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--force') force = true;
  else if (args[i] === '--dir') { dirArg = args[i + 1] ?? null; missingDir = !dirArg; i += 1; }
  else if (!name) name = args[i].trim();
}

if (!name || missingDir) {
  console.error('Usage: node tools/axis-staking/scripts/make_copy.mjs NAME [--dir FOLDER] [--force]');
  process.exit(2);
}
if (name.toLowerCase().endsWith('.html')) name = name.slice(0, -5);
if (!NAME_RE.test(name) || name.endsWith('.') || name.endsWith(' ') || name.includes('..')) {
  console.error("Invalid name: use letters, digits, space, '.', '_', '-' only (no folders; use --dir).");
  process.exit(2);
}

const defaultDir = fileURLToPath(new URL('../copies/', import.meta.url));
const outDir = dirArg ? resolve(dirArg.replace(/^~(?=$|\/)/, homedir())) : defaultDir;
const out = resolve(outDir, name + '.html');
if (existsSync(out) && !force) {
  console.error('Already exists: ' + out + ' (use --force to overwrite)');
  process.exit(1);
}
await mkdir(outDir, { recursive: true });
const html = await buildTool('axis-staking');
await writeFile(out, html, 'utf8');
console.log('OK: ' + out + ' (' + (Buffer.byteLength(html) / 1024).toFixed(1) + ' KB)');
