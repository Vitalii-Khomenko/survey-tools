// End-to-end test of apps/geopoint.html in real browsers (shared/test-kit.mjs).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, click, runE2e, setValue, statusType, text,
  waitFor, waitForFile
} from '../../../shared/test-kit.mjs';

const sample = (name) => fileURLToPath(new URL('../samples/' + name, import.meta.url));
const ready = 'document.body.dataset.ready === "true"';
const rows = (body) => 'document.querySelectorAll("#' + body + ' tr:not(.empty):not(.more)").length';

async function runScenario(t, browser, { downloads }) {
  await browser.open(appUrl('geopoint'));
  await browser.eval('(() => { localStorage.clear(); return true; })()');
  await browser.open(appUrl('geopoint'));

  await t.test('app script runs (CSP hashes valid) and styles apply', async () => {
    await waitFor(browser, ready, 'app initialized');
    await assertStylesApplied(browser);
    assert.equal(await browser.eval('document.getElementById("downloadFile1").disabled'), true);
    assert.equal(await browser.eval('document.getElementById("panel-station").hidden'), true);
  });

  await t.test('extract: protocol → File1 and File2, outlier reported', async () => {
    await browser.setFiles('#lqpFile', [sample('synthetic.lqp')]);
    await waitFor(browser, text('statObs') + ' === "18"', 'observations');
    assert.equal(await browser.eval(text('statPoints')), '16');
    assert.equal(await browser.eval(text('statOutliers')), '1');
    assert.equal(await browser.eval(text('statStation')), '001');
    assert.equal(await browser.eval(statusType), 'warning');
    assert.match(await browser.eval(text('outlierList')), /ERR-99/);
    assert.equal(await browser.eval(rows('extractBody')), 18);
    await browser.eval(click('#showFile2'));
    assert.equal(await browser.eval(rows('extractBody')), 16);
    assert.equal(await browser.eval('document.querySelectorAll("#extractBody tr.design").length'), 4);
  });

  if (browser.supportsDownloads) {
    await t.test('download: File1 and File2 equal the golden files', async () => {
      await browser.eval(click('#downloadFile1'));
      await waitForFile(downloads, 'synthetic_file1.txt');
      assert.equal(await readFile(join(downloads, 'synthetic_file1.txt'), 'utf8'), await readFile(sample('synthetic_file1.txt'), 'utf8'));
      await browser.eval(click('#downloadFile2'));
      await waitForFile(downloads, 'synthetic_file2.txt');
      assert.equal(await readFile(join(downloads, 'synthetic_file2.txt'), 'utf8'), await readFile(sample('synthetic_file2.txt'), 'utf8'));
    });
  }

  await t.test('check: an exported File2 matches the protocol', async () => {
    await browser.setFiles('#checkFile', [sample('synthetic_file2.txt')]);
    await waitFor(browser, text('checkMatches') + ' === "16"', 'all rows match');
    assert.equal(await browser.eval(text('checkMismatches')), '0');
    assert.equal(await browser.eval(statusType), 'success');
  });

  await t.test('triangulate: hand-over uses the design points as references', async () => {
    await browser.eval(click('#toStation'));
    assert.equal(await browser.eval('document.getElementById("panel-station").hidden'), false);
    await waitFor(browser, text('solRefs') + ' === "4"', '4 references');
    assert.equal(await browser.eval(text('solutionTag')), 'solved');
    assert.ok(Number(await browser.eval(text('solRms'))) < 4);
    assert.match(await browser.eval(text('solutionList')), /Protocol station 001/);
    assert.equal(await browser.eval(text('solOrientation')), '37.4539');
  });

  await t.test('triangulate: own File1 + known points, reference toggles and settings', async () => {
    await browser.setFiles('#obsFile', [sample('synthetic_file1.txt')]);
    await browser.setFiles('#knownFile', [sample('synthetic-known.txt')]);
    await waitFor(browser, rows('computedBody') + ' === 13', 'computed points');
    assert.equal(await browser.eval(rows('refsBody')), 4);
    await browser.eval('(() => { const box = document.querySelector("#refsBody input[data-ref=\\"11/3\\"]"); box.checked = false; box.dispatchEvent(new Event("change", { bubbles: true })); return true; })()');
    await waitFor(browser, text('solRefs') + ' === "3"', '3 references');
    await browser.eval(click('#refsNone'));
    await waitFor(browser, text('solutionTag') + ' === "no solution"', 'too few references');
    assert.equal(await browser.eval('document.getElementById("downloadComputed").disabled'), true);
    await browser.eval(click('#refsAll'));
    await waitFor(browser, text('solRefs') + ' === "4"', 'all references');
    await browser.eval(setValue('direction', 'auto'));
    await waitFor(browser, text('solDirection') + ' === "cw"', 'auto picks clockwise');
    if (browser.supportsDownloads) {
      await browser.eval(click('#downloadComputed'));
      await waitForFile(downloads, 'computed_coords.txt');
      assert.equal(await readFile(join(downloads, 'computed_coords.txt'), 'utf8'), await readFile(sample('synthetic_computed_coords.txt'), 'utf8'));
    }
  });

  await t.test('name check: computed points against reference names', async () => {
    await browser.eval(click('#toNames'));
    await browser.setFiles('#fixFile', [sample('synthetic-fixpoints.txt')]);
    await waitFor(browser, text('nameMatches') + ' === "11"', 'pairs');
    assert.equal(await browser.eval(text('nameDiff')), '3');
    assert.equal(await browser.eval(text('nameUnmatched')), '2');
    await browser.eval(click('#onlyDiff'));
    assert.equal(await browser.eval(rows('matchBody')), 3);
    assert.equal(await browser.eval('document.querySelectorAll("#matchBody tr.flagged").length'), 3);
    await browser.eval(setValue('nameTol', '0.5', 'input'));
    await waitFor(browser, 'document.getElementById("status").textContent.includes("tolerance limited to 0.075 m")', 'tolerance clamped');
    await browser.eval(setValue('nameTol', 'x', 'input'));
    await waitFor(browser, 'document.getElementById("nameTol").getAttribute("aria-invalid") === "true"', 'bad tolerance flagged');
    await browser.eval(setValue('nameTol', '0.02', 'input'));
    await waitFor(browser, text('nameMatches') + ' === "11"', 'pairs again');
    if (browser.supportsDownloads) {
      await browser.eval(click('#exportMatches'));
      await waitForFile(downloads, 'fixpoint_matches.txt');
      const exported = await readFile(join(downloads, 'fixpoint_matches.txt'), 'utf8');
      assert.equal(exported.split('\r\n').length, 4, 'header + the 3 name differences');
    }
  });

  if (browser.setViewport) {
    await t.test('mobile 375 px: one column, no horizontal scrolling on any tab', async () => {
      for (const tab of ['extract', 'station', 'names']) {
        await browser.eval(click('#tab-' + tab));
        await assertNoHorizontalScroll(browser);
      }
      assert.equal(await browser.eval('getComputedStyle(document.getElementById("panel-names")).gridTemplateColumns.split(" ").length'), 1);
      await browser.setViewport(1280, 1000);
    });
  }

  await t.test('theme toggle', () => assertThemeToggles(browser));
}

runE2e('geopoint', runScenario);
