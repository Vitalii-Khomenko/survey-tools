// End-to-end test of the hub (index.html) in real browsers (shared/test-kit.mjs).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, click, freePort, runE2e, statusType, text, waitFor, waitForFile
} from '../shared/test-kit.mjs';
import { listTools } from '../scripts/build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const hubUrl = pathToFileURL(join(root, 'index.html')).href;
const tools = await listTools();

// A minimal static server for the repository root, standing in for GitHub Pages.
async function serveRoot() {
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname)).replace(/^([/\\])+/, '');
    try {
      const body = await readFile(join(root, path === '' ? 'index.html' : path));
      response.writeHead(200, { 'content-type': path.endsWith('.html') || path === '' ? 'text/html; charset=utf-8' : 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  const port = await freePort();
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { url: 'http://127.0.0.1:' + port + '/', close: () => new Promise((resolve) => server.close(resolve)) };
}

runE2e('hub: tool cards, links both ways, theme shared with the tools', async (t, browser, { downloads }) => {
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

  await t.test('Download on a page opened from disk explains instead of opening the tool', async () => {
    await browser.eval(click('.card[data-tool="geopoint"] .card-download'));
    await waitFor(browser, statusType + ' === "warning"', 'warning in the status line');
    assert.match(await browser.eval(text('status')), /geopoint\.html is already on this computer/);
    assert.equal(await browser.eval('location.href'), hubUrl, 'still on the hub');
  });

  if (browser.supportsDownloads) {
    await t.test('Download on the web saves the tool file, byte for byte', async () => {
      const server = await serveRoot();
      try {
        await browser.open(server.url);
        await waitFor(browser, 'document.querySelectorAll(".card-download").length === ' + tools.length, 'hub over http');
        await browser.eval(click('.card[data-tool="inclinometers"] .card-download'));
        await waitFor(browser, statusType + ' === "success"', 'download reported');
        await waitForFile(downloads, 'inclinometers.html');
        assert.equal(await readFile(join(downloads, 'inclinometers.html'), 'utf8'), await readFile(join(root, 'apps', 'inclinometers.html'), 'utf8'));
        assert.equal(await browser.eval('location.href'), server.url, 'still on the hub');
      } finally {
        await server.close();
        await browser.open(hubUrl);
      }
    });
  }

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
