// End-to-end test of apps/ipkt-renamer.html in real browsers (shared/test-kit.mjs).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, click, runE2e, setValue, statusType, text,
  waitFor, waitForFile
} from '../../../shared/test-kit.mjs';

const sample = fileURLToPath(new URL('../samples/TRACK_A.ipkt', import.meta.url));
const expectedRenamed = fileURLToPath(new URL('../samples/TRACK_A_renamed.ipkt', import.meta.url));

/** Sets a field in one group card and fires change (the app listens on the card list). */
const setGroupField = (group, field, value) =>
  '(() => { const e = document.querySelector(\'[data-group="' + group + '"] [data-field="' + field + '"]\'); ' +
  (typeof value === 'boolean' ? 'e.checked = ' + value : 'e.value = ' + JSON.stringify(String(value))) +
  '; e.dispatchEvent(new Event("change", { bubbles: true })); return true; })()';

async function runScenario(t, browser, { downloads }) {
  await browser.open(appUrl('ipkt-renamer'));

  await t.test('app script runs (CSP hashes valid) and styles apply', async () => {
    await waitFor(browser, 'document.getElementById("dropZone").getAttribute("aria-busy") === "false" && typeof state === "object"', 'app initialized');
    await assertStylesApplied(browser);
    assert.equal(await browser.eval('document.getElementById("downloadRenamed").disabled'), true);
  });

  await t.test('loading the file discovers groups and checks duplicates', async () => {
    await browser.setFiles('#fileInput', [sample]);
    await waitFor(browser, text('statRecords') + ' === "100"', '100 renameable records');
    assert.equal(await browser.eval('document.querySelectorAll(".group-card").length'), 4);
    assert.equal(await browser.eval(text('statDuplicates')), '1');
    assert.equal(await browser.eval(statusType), 'error', 'no prefix yet');
    assert.match(await browser.eval(text('errorsSummary')), /problems? to fix/);
    assert.equal(await browser.eval('document.getElementById("downloadRenamed").disabled'), true);
  });

  await t.test('prefix and types give the expected names', async () => {
    await browser.eval(setValue('defaultPrefix', '3560', 'input'));
    await browser.eval(click('#applyPrefix'));
    await browser.eval(setGroupField('G101', 'pathNumber', 2));
    await browser.eval(setGroupField('2505.1', 'type', 'Q'));
    await browser.eval(setGroupField('2505.1', 'pathNumber', 3));
    await browser.eval(setGroupField('2505.1', 'basePrefix', '3570'));
    await waitFor(browser, text('statRenamed') + ' === "100"', 'all 100 renamed');
    assert.equal(await browser.eval(statusType), 'warning', 'the duplicate group stays visible');
    assert.equal(await browser.eval(text('statGaps')), '6');
    assert.equal(await browser.eval('document.querySelector("#previewBody tr td.c-final").textContent'), '3560.MQ01.1');
    assert.equal(await browser.eval('document.querySelectorAll(".schematic-group").length'), 4);
    assert.equal(await browser.eval('document.getElementById("downloadRenamed").disabled'), false);
  });

  if (browser.supportsDownloads) {
    await t.test('download: renamed IPKT equals the expected sample byte for byte', async () => {
      await browser.eval(click('#downloadRenamed'));
      await waitForFile(downloads, 'TRACK_A_renamed.ipkt');
      assert.deepEqual(await readFile(join(downloads, 'TRACK_A_renamed.ipkt')), await readFile(expectedRenamed));
      await browser.eval(click('#downloadReport'));
      await waitForFile(downloads, 'TRACK_A_rename_report.txt');
      assert.match(await readFile(join(downloads, 'TRACK_A_rename_report.txt'), 'utf8'), /Renamed records: 100/);
    });
  }

  await t.test('bridge detection and a conflicting prefix update live', async () => {
    await browser.eval(setGroupField('G101', 'bridgeDetection', true));
    await waitFor(browser, text('statGaps') + ' === "2"', 'bridge releases 4 reserved MQs');
    assert.equal(await browser.eval(text('statBridges')), '2');
    await browser.eval(setGroupField('2505.1', 'basePrefix', '3560'));
    await waitFor(browser, 'document.getElementById("status").dataset.status === "error"', 'name conflict');
    assert.match(await browser.eval(text('status')), /would be given to both G101 and 2505\.1/);
    assert.equal(await browser.eval('document.getElementById("downloadRenamed").disabled'), true);
    await browser.eval(setGroupField('2505.1', 'basePrefix', '3570'));
    await waitFor(browser, text('statRenamed') + ' === "100"', 'valid again');
  });

  await t.test('duplicate tolerance is applied live', async () => {
    await browser.eval(setValue('tolerance', '0.02', 'input'));
    await waitFor(browser, text('statDuplicates') + ' === "0"', 'no duplicates at 2 cm');
    await browser.eval(setValue('tolerance', '5', 'input'));
    await waitFor(browser, 'document.getElementById("tolerance").getAttribute("aria-invalid") === "true"', 'tolerance out of range');
    await browser.eval(setValue('tolerance', '0.1', 'input'));
    await waitFor(browser, text('statDuplicates') + ' === "1"', 'back to 0.1 m');
  });

  if (browser.dropFiles) {
    await t.test('drag and drop loads a file', async () => {
      await browser.eval(click('#clearBtn'));
      await waitFor(browser, 'state.parsed === null && ' + text('statRecords') + ' === "0"', 'cleared');
      await browser.dropFiles('#dropZone', [sample]);
      await waitFor(browser, text('statRecords') + ' === "100"', 'loaded by drop');
      // The prefix 3560 is remembered; two groups guessed as P paths now share names until one is changed.
      assert.equal(await browser.eval('document.getElementById("defaultPrefix").value'), '3560');
      await waitFor(browser, 'document.getElementById("status").textContent.includes("would be given to both")', 'name conflict explained');
    });
  }

  if (browser.setViewport) {
    await t.test('mobile 375 px: one column, no horizontal scrolling', async () => {
      await assertNoHorizontalScroll(browser);
      assert.equal(await browser.eval('getComputedStyle(document.querySelector(".layout")).gridTemplateColumns.split(" ").length'), 1);
      await browser.setViewport(1280, 1000);
    });
  }

  await t.test('theme toggle', () => assertThemeToggles(browser));
}

runE2e('ipkt-renamer', runScenario);
