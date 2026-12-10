// End-to-end test of apps/coordinate-converter.html in real browsers (shared/test-kit.mjs).
// The map test replaces the tile URLs with data: images, so no test ever contacts a tile server.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, click, runE2e, setValue, statusType, text,
  waitFor, waitForFile
} from '../../../shared/test-kit.mjs';

const sample = (name) => fileURLToPath(new URL('../samples/' + name, import.meta.url));
const rows = 'document.querySelectorAll("#previewBody tr:not(.empty):not(.more)").length';

async function runScenario(t, browser, { downloads }) {
  await browser.open(appUrl('coordinate-converter'));

  await t.test('app script runs (CSP hashes valid) and styles apply', async () => {
    await waitFor(browser, 'document.getElementById("dropZone").getAttribute("aria-busy") === "false" && typeof state === "object"', 'app initialized');
    await assertStylesApplied(browser);
    assert.equal(await browser.eval('document.getElementById("downloadTxt").disabled'), true);
    assert.equal(await browser.eval('document.querySelectorAll("#mapTiles img").length'), 0, 'no tiles before Load map');
  });

  await t.test('GK import: separators, comments and a bad line', async () => {
    await browser.setFiles('#fileInput', [sample('synthetic-gk.txt')]);
    await waitFor(browser, text('statPoints') + ' === "5"', '5 points');
    assert.equal(await browser.eval(statusType), 'warning', 'one unreadable line removed');
    assert.match(await browser.eval(text('status')), /5 points imported · removed 2 comment lines, 1 unreadable line/);
    assert.equal(await browser.eval(rows), 5);
    assert.equal(await browser.eval('document.querySelector("#previewBody tr td:nth-child(6)").textContent'), '49.63671064');
  });

  if (browser.supportsDownloads) {
    await t.test('download: TXT equals the expected sample, KML has 5 placemarks', async () => {
      await browser.eval(click('#downloadTxt'));
      await waitForFile(downloads, 'synthetic-gk_wgs84.txt');
      assert.equal(await readFile(join(downloads, 'synthetic-gk_wgs84.txt'), 'utf8'), await readFile(sample('synthetic-gk_wgs84.txt'), 'utf8'));
      await browser.eval(click('#downloadKml'));
      await waitForFile(downloads, 'synthetic-gk_wgs84.kml');
      const kml = await readFile(join(downloads, 'synthetic-gk_wgs84.kml'), 'utf8');
      assert.equal(kml.match(/<Placemark>/g).length, 5);
      assert.match(kml, /<name>Station 7<\/name>/);
    });
  }

  await t.test('typing converts live and reports bad lines', async () => {
    await browser.eval(setValue('input', 'A1 3500000 5500000 10\nB1 3500000,5 5500000', 'input'));
    await waitFor(browser, text('statErrors') + ' === "1"', 'one problem');
    assert.equal(await browser.eval(text('statPoints')), '1');
    assert.equal(await browser.eval(statusType), 'error');
    assert.match(await browser.eval(text('errorsList')), /Line 2: Easting must be digits/);
  });

  await t.test('WGS84 → GK and SWEREF99; each direction keeps its own input', async () => {
    await browser.eval(click('#tab-wgs'));
    assert.equal(await browser.eval('document.getElementById("input").value'), '', 'WGS84 input starts empty');
    assert.equal(await browser.eval('document.getElementById("targetField").hidden'), false);
    await browser.setFiles('#fileInput', [sample('synthetic-wgs.txt')]);
    await waitFor(browser, text('statPoints') + ' === "3"', '3 points');
    assert.equal(await browser.eval('document.querySelector("#previewBody tr td:nth-child(5)").textContent'), '3500074.525');
    await browser.eval(setValue('target', 'sweref'));
    await waitFor(browser, text('resultSystem') + ' === "→ SWEREF99 18 00"', 'target switched');
    assert.equal(await browser.eval(text('statWarnings')), '3', 'Germany is outside the SWEREF99 18 00 strip');
    await browser.eval(click('#tab-gk'));
    await waitFor(browser, text('statPoints') + ' === "1"', 'GK text restored');
    assert.match(await browser.eval('document.getElementById("input").value'), /^A1 3500000 5500000 10/);
  });

  await t.test('SWEREF99 sample: Stockholm city centre', async () => {
    await browser.eval(click('#tab-sweref'));
    await browser.eval(click('#sampleBtn'));
    await waitFor(browser, text('statPoints') + ' === "3"', '3 points');
    assert.equal(await browser.eval('document.querySelector("#previewBody tr td:nth-child(6)").textContent'), '59.32930000');
    assert.equal(await browser.eval('document.querySelector("#previewBody a.maps-link").rel'), 'noopener noreferrer');
  });

  await t.test('map: loads only on request, draws every point', async () => {
    await browser.eval('(() => { TILE_SOURCES[0].url = () => "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22256%22 height=%22256%22/%3E"; return true; })()');
    await browser.eval(click('#mapToggle'));
    await waitFor(browser, 'document.querySelectorAll("#mapTiles img").length > 0', 'tiles requested');
    assert.equal(await browser.eval('document.querySelectorAll("#mapMarkers .map-marker").length'), 3);
    const zoom = await browser.eval('state.map.zoom');
    await browser.eval(click('#zoomOut'));
    assert.equal(await browser.eval('state.map.zoom'), zoom - 1);
    await browser.eval(click('#mapToggle'));
    assert.equal(await browser.eval('document.getElementById("mapView").hidden'), true);
  });

  if (browser.setViewport) {
    await t.test('mobile 375 px: one column, no horizontal scrolling', async () => {
      await assertNoHorizontalScroll(browser);
      assert.equal(await browser.eval('getComputedStyle(document.querySelector(".layout")).gridTemplateColumns.split(" ").length'), 1);
      await browser.setViewport(1280, 1000);
    });
  }

  await t.test('theme toggle', () => assertThemeToggles(browser));
}

runE2e('coordinate-converter', runScenario);
