// End-to-end test of the hub (index.html) in real browsers (shared/test-kit.mjs).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, click, runE2e, waitFor
} from '../shared/test-kit.mjs';
import { listTools } from '../scripts/build.mjs';

const hubUrl = pathToFileURL(join(fileURLToPath(new URL('..', import.meta.url)), 'index.html')).href;
const tools = await listTools();

runE2e('hub: tool cards, links both ways, theme shared with the tools', async (t, browser) => {
  await browser.open(hubUrl);

  await t.test('page script runs (CSP hashes valid) and styles apply', async () => {
    await waitFor(browser, 'document.getElementById("themeToggle").textContent.length > 0', 'hub initialized');
    await assertStylesApplied(browser);
  });

  await t.test('one card per tool, each with open and download links', async () => {
    const cards = await browser.eval('JSON.stringify([...document.querySelectorAll(".card")].map((card) => card.dataset.tool))');
    assert.deepEqual(JSON.parse(cards).sort(), tools);
    for (const tool of tools) {
      assert.equal(await browser.eval('document.querySelector(".card[data-tool=\\"' + tool + '\\"] .card-link").getAttribute("href")'), 'apps/' + tool + '.html');
      assert.equal(await browser.eval('document.querySelector(".card[data-tool=\\"' + tool + '\\"] .card-download").getAttribute("download")'), tool + '.html');
    }
  });

  await t.test('theme toggles, and phones get no horizontal scroll', async () => {
    await assertThemeToggles(browser);
    await assertNoHorizontalScroll(browser);
    await browser.setViewport(1280, 900);
  });

  await t.test('the theme chosen on the hub carries into a tool, which links back', async () => {
    if (await browser.eval('document.documentElement.dataset.theme') === 'dark') await browser.eval(click('#themeToggle'));
    assert.equal(await browser.eval('document.documentElement.dataset.theme'), 'light');
    await browser.open(appUrl('point-grouping'));
    await waitFor(browser, 'typeof state === "object"', 'tool initialized');
    assert.equal(await browser.eval('document.documentElement.dataset.theme'), 'light');
    assert.equal(await browser.eval('document.querySelector(".home-link").href'), hubUrl);
    await browser.eval(click('#themeToggle'));
  });
});
