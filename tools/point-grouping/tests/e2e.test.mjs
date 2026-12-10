// End-to-end test of apps/point-grouping.html in real browsers (shared/test-kit.mjs).
import assert from 'node:assert/strict';
import { copyFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, runE2e, setValue, text, waitFor, waitForFile
} from '../../../shared/test-kit.mjs';

const sampleA = fileURLToPath(new URL('../samples/synthetic-site-a.txt', import.meta.url));
const sampleB = fileURLToPath(new URL('../samples/synthetic-site-b.txt', import.meta.url));

const toggleGroup = (name) =>
  '(() => { const box = [...document.querySelectorAll(".group-chip")].find((c) => c.querySelector(".g-name").textContent === ' +
  JSON.stringify(name) + ').querySelector("input"); box.click(); return true; })()';

async function runScenario(t, browser, { dir, downloads }) {
  const fixtures = { a: sampleA, b: sampleB, aCopy: join(dir, 'copy-of-a.txt') };
  await copyFile(sampleA, fixtures.aCopy);
  await browser.open(appUrl('point-grouping'));

  await t.test('app script runs (CSP hashes valid) and styles apply', async () => {
    await waitFor(browser, 'document.getElementById("dropZone").getAttribute("aria-busy") === "false" && typeof state === "object"', 'app initialized');
    assert.equal(await browser.eval('state.files.size'), 0);
    await assertStylesApplied(browser);
    assert.equal(await browser.eval('document.getElementById("downloadBtn").disabled'), true);
  });

  await t.test('file picker: loads, groups and selects everything', async () => {
    await browser.setFiles('#fileInput', [fixtures.a]);
    await waitFor(browser, text('statPoints') + ' === "40"', '40 points');
    assert.equal(await browser.eval(text('statGroups')), '8/8');
    assert.equal(await browser.eval(text('statExport')), '39', 'one duplicate name dropped');
    assert.equal(await browser.eval(text('statDuplicates')), '1');
    assert.equal(await browser.eval(text('statSkipped')), '2');
    assert.equal(await browser.eval('document.getElementById("status").dataset.status'), 'warning');
    assert.equal(await browser.eval('document.getElementById("issuesBox").hidden'), false);
    assert.equal(await browser.eval('document.querySelectorAll("#previewBody tr").length'), 39);
    assert.equal(await browser.eval('document.getElementById("downloadBtn").disabled'), false);
  });

  await t.test('group selection and search change the export', async () => {
    await browser.eval(toggleGroup('Pxx'));
    await waitFor(browser, text('statExport') + ' === "34"', 'Pxx deselected');
    await browser.eval(setValue('groupSearch', 'fp', 'input'));
    await waitFor(browser, 'document.querySelectorAll(".group-chip").length === 2', '2 FP groups match');
    await browser.eval('(document.getElementById("deselectVisible").click(), true)');
    await waitFor(browser, text('statExport') + ' === "26"', 'FP groups deselected');
    await browser.eval(setValue('groupSearch', '', 'input'));
    await waitFor(browser, 'document.querySelectorAll(".group-chip").length === 8', 'all groups listed');
    await browser.eval('(document.getElementById("selectVisible").click(), true)');
    await waitFor(browser, text('statExport') + ' === "39"', 'all selected again');
  });

  await t.test('CSV format with delimiter and formula-safe quoting', async () => {
    await browser.eval(setValue('exportFormat', 'csv'));
    await browser.eval(setValue('csvDelimiter', ';'));
    await waitFor(browser, 'state.outputText.startsWith("\\"Point Name\\";\\"X Coordinate\\"")', 'CSV header');
    assert.equal(await browser.eval(text('downloadBtn')), 'Download CSV');
    assert.match(await browser.eval('state.outputText'), /"MP-1";/);
    await browser.eval(setValue('exportFormat', 'txt'));
    await waitFor(browser, 'state.outputText.trimStart().startsWith("1001")', 'TXT again');
  });

  if (browser.supportsDownloads) {
    await t.test('download writes the selected points', async () => {
      await browser.eval('(document.getElementById("downloadBtn").click(), true)');
      await waitForFile(downloads, 'synthetic-site-a_groups.txt');
      const exported = await readFile(join(downloads, 'synthetic-site-a_groups.txt'), 'utf8');
      assert.equal(exported.trim().split('\n').length, 39);
      assert.equal(await browser.eval('document.getElementById("status").dataset.status'), 'success');
    });
  }

  await t.test('second file, duplicate file and file removal', async () => {
    await browser.setFiles('#fileInput', [fixtures.b, fixtures.aCopy]);
    await waitFor(browser, text('statPoints') + ' === "58"', '40 + 18 points');
    assert.equal(await browser.eval('state.files.size'), 2, 'identical copy is skipped');
    assert.match(await browser.eval(text('status')), /same content as synthetic-site-a\.txt/);
    assert.equal(await browser.eval('document.querySelectorAll("#fileList li").length'), 2);
    await browser.eval('(document.querySelector("#fileList li:last-child button").click(), true)');
    await waitFor(browser, text('statPoints') + ' === "40"', 'second file removed');
  });

  if (browser.dropFiles) {
    await t.test('drag and drop loads a file', async () => {
      await browser.eval('(document.getElementById("clearFiles").click(), true)');
      await waitFor(browser, 'state.files.size === 0 && ' + text('statPoints') + ' === "0"', 'cleared');
      await browser.dropFiles('#dropZone', [fixtures.b]);
      await waitFor(browser, text('statPoints') + ' === "18"', '18 points from dropped file');
      assert.equal(await browser.eval('document.getElementById("status").dataset.status'), 'success');
    });
  }

  if (browser.setViewport) {
    await t.test('mobile 375 px: one column, no horizontal scrolling', async () => {
      await assertNoHorizontalScroll(browser);
      assert.equal(await browser.eval('getComputedStyle(document.querySelector(".layout")).gridTemplateColumns.split(" ").length'), 1);
      await browser.setViewport(1280, 1000);
    });
  }

  await t.test('theme toggle and clear', async () => {
    await assertThemeToggles(browser);
    await browser.eval('(document.getElementById("clearFiles").click(), true)');
    await waitFor(browser, 'state.files.size === 0 && !document.getElementById("groupsEmpty").hidden', 'cleared');
    assert.equal(await browser.eval('document.getElementById("downloadBtn").disabled'), true);
  });

}

runE2e('point-grouping', runScenario);
