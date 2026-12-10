// Screenshots for tools/<name>/docs/ (DESIGN_SYSTEM.md §8), made in headless Chromium from the synthetic samples.
//
//   node scripts/screenshots.mjs                 every tool
//   node scripts/screenshots.mjs ipkt-renamer    one tool
//
// Writes screenshot-dark.png and screenshot-light.png (1280 px, whole page) and screenshot-mobile.png
// (390 px at 2×, top of the page). Never point this at real survey data: the images are published.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CHROME, appUrl, launchChromium, sleep } from '../shared/test-kit.mjs';
import { listTools, toolsDirectory } from './build.mjs';

const sample = (tool, file) => resolve(toolsDirectory, tool, 'samples', file);
const field = (group, name, value) =>
  'set(' + JSON.stringify(group) + ', ' + JSON.stringify(name) + ', ' + JSON.stringify(value) + ');';

// How each tool is brought into a typical, filled-in state.
const SCENES = {
  'ipkt-converter': { input: '#fileInput', files: (t) => [sample(t, 'SITE_A.ipkt')] },
  'point-grouping': { input: '#fileInput', files: (t) => [sample(t, 'synthetic-site-a.txt'), sample(t, 'synthetic-site-b.txt')] },
  'axis-staking': { input: '#file', files: (t) => [sample(t, 'input.txt')] },
  'ipkt-renamer': {
    input: '#fileInput',
    files: (t) => [sample(t, 'TRACK_A.ipkt')],
    setup: '(() => { const set = (g, f, v) => { const e = document.querySelector(\'[data-group="\' + g + \'"] [data-field="\' + f + \'"]\'); ' +
      'if (e.type === "checkbox") e.checked = v; else e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }; ' +
      'document.getElementById("defaultPrefix").value = "3560"; document.getElementById("applyPrefix").click(); ' +
      field('2505.1', 'type', 'Q') + field('2505.1', 'pathNumber', '1') + field('2505.1', 'basePrefix', '3570') +
      field('G101', 'bridgeDetection', true) + ' return true; })()'
  },
  'coordinate-converter': { setup: '(() => { document.getElementById("sampleBtn").click(); return true; })()' },
  geopoint: { input: '#lqpFile', files: (t) => [sample(t, 'synthetic.lqp')], setup: '(() => { document.getElementById("showFile2").click(); return true; })()' },
  inclinometers: {
    input: '#invFile',
    files: (t) => [sample(t, 'synthetic-inventory.json')],
    setup: '(() => { document.querySelector(\'#dialogButtons button[data-value="true"]\').click(); document.getElementById("toast").classList.remove("on"); return true; })()'
  }
};

async function shoot(browser, tool, scene, theme, width, mobile) {
  await browser.setColorScheme(theme);
  await browser.setViewport(width, mobile ? 844 : 1000, mobile ? 2 : 1);
  // Start from default settings: open, forget saved settings, open again.
  await browser.open(appUrl(tool));
  await browser.eval('(() => { localStorage.clear(); return true; })()');
  await browser.open(appUrl(tool));
  if (scene.input) {
    await browser.setFiles(scene.input, scene.files(tool));
    await sleep(700);
  }
  if (scene.setup) await browser.eval(scene.setup);
  await sleep(900);
  await browser.eval('(() => { document.activeElement?.blur(); window.scrollTo(0, 0); return true; })()');
  const height = mobile ? 844 : await browser.eval('document.documentElement.scrollHeight');
  return browser.screenshot(width, height);
}

async function main() {
  if (!CHROME) throw new Error('Chromium or Chrome is required (set CHROME_BIN).');
  const requested = process.argv.slice(2);
  const tools = requested.length ? requested : await listTools();
  const dir = await mkdtemp(join(tmpdir(), 'survey-tools-shots-'));
  await Promise.all([mkdir(join(dir, 'profile')), mkdir(join(dir, 'downloads'))]);
  const browser = await launchChromium(join(dir, 'profile'), join(dir, 'downloads'));
  try {
    for (const tool of tools) {
      const scene = SCENES[tool];
      if (!scene) throw new Error('No screenshot scene for ' + tool + ' in scripts/screenshots.mjs.');
      const docs = resolve(toolsDirectory, tool, 'docs');
      await mkdir(docs, { recursive: true });
      for (const [file, theme, width, mobile] of [['screenshot-dark.png', 'dark', 1280, false], ['screenshot-light.png', 'light', 1280, false], ['screenshot-mobile.png', 'dark', 390, true]]) {
        await writeFile(join(docs, file), await shoot(browser, tool, scene, theme, width, mobile));
        console.log('wrote tools/' + tool + '/docs/' + file);
      }
    }
    if (browser.errors.length) throw new Error('Script errors while taking screenshots:\n' + browser.errors.join('\n'));
  } finally {
    await browser.close();
    await sleep(300);
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

await main();
