// Test runner (DESIGN_SYSTEM.md §10): finds the test files and hands them to node:test.
//
//   node scripts/test.mjs                    unit + build + E2E tests of every tool and the hub
//   node scripts/test.mjs unit [tool…]       tests/*.test.mjs and tools/<tool>/tests/*.test.mjs except e2e
//   node scripts/test.mjs e2e [tool…]        tests/e2e.test.mjs (hub) and tools/<tool>/tests/e2e.test.mjs (real browsers)
// The root tests/ (build rules, hub) run only when no tool is named.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { listTools, root } from './build.mjs';

const args = process.argv.slice(2);
const kind = ['unit', 'e2e', 'all'].includes(args[0]) ? args.shift() : 'all';
const tools = await listTools();
const unknown = args.filter((name) => !tools.includes(name));
if (unknown.length) {
  console.error('Unknown tool: ' + unknown.join(', ') + '. Tools: ' + tools.join(', '));
  process.exit(2);
}
const selected = args.length ? args : tools;

async function testFiles(directory) {
  if (!existsSync(directory)) return [];
  return (await readdir(directory)).filter((file) => file.endsWith('.test.mjs')).sort().map((file) => resolve(directory, file));
}

const files = [];
const directories = [...(args.length ? [] : [resolve(root, 'tests')]), ...selected.map((name) => resolve(root, 'tools', name, 'tests'))];
for (const directory of directories) {
  for (const file of await testFiles(directory)) {
    const isE2e = file.endsWith('e2e.test.mjs');
    if (kind === 'all' || (kind === 'e2e') === isE2e) files.push(file);
  }
}

console.log('node --test ' + files.map((file) => relative(root, file)).join(' '));
const child = spawn(process.execPath, ['--test', '--test-concurrency=1', ...files], { cwd: root, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 1));
