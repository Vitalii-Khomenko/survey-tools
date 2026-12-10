// End-to-end test of apps/axis-staking.html in real browsers (shared/test-kit.mjs).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, runE2e, setValue, waitFor, waitForFile
} from '../../../shared/test-kit.mjs';

const sampleInput = fileURLToPath(new URL('../samples/input.txt', import.meta.url));
const sampleOutput = fileURLToPath(new URL('../samples/output_example.txt', import.meta.url));
const rows = 'document.querySelectorAll("#tbody tr").length';
const status = 'document.getElementById("status").dataset.status';

async function runScenario(t, browser, { downloads }) {
  await browser.open(appUrl('axis-staking'));

  await t.test('app script runs (CSP hashes valid) and styles apply', async () => {
    await waitFor(browser, 'document.readyState === "complete" && document.getElementById("themeToggle").getAttribute("aria-pressed") !== null', 'app initialized');
    assert.ok(['dark', 'light'].includes(await browser.eval('document.documentElement.dataset.theme')));
    await assertStylesApplied(browser);
  });

  await t.test('file picker: synthetic sample gives 7 axes x 5 points', async () => {
    await browser.setFiles('#file', [sampleInput]);
    await waitFor(browser, rows + ' === 35', '35 result rows');
    assert.equal(await browser.eval(status), 'success');
    assert.equal(await browser.eval('document.getElementById("out").hidden'), false);
    assert.ok(await browser.eval('document.querySelectorAll("#svg circle").length') >= 35, 'plan view drawn');
  });

  if (browser.supportsDownloads) {
    await t.test('download writes the instrument file', async () => {
      await browser.eval('(document.getElementById("dl").click(), true)');
      await waitForFile(downloads, 'input_out.txt');
      assert.equal(await readFile(join(downloads, 'input_out.txt'), 'utf8'), await readFile(sampleOutput, 'utf8'));
    });
  }

  await t.test('a parameter change recomputes', async () => {
    await browser.eval(setValue('nPts', '3', 'input'));
    await waitFor(browser, rows + ' === 21', '7 x 3 rows after change');
    await browser.eval(setValue('nPts', '5', 'input'));
    await waitFor(browser, rows + ' === 35', 'back to 35 rows');
  });

  await t.test('invalid input gives an error in the status line', async () => {
    await browser.eval(setValue('input', 'A 1 2 3\nB 1 2 3', 'input'));
    await waitFor(browser, status + ' === "error"', 'error status');
  });

  if (browser.dropFiles) {
    await t.test('drag and drop loads a file', async () => {
      await browser.eval('(document.getElementById("clear").click(), true)');
      await browser.dropFiles('#drop', [sampleInput]);
      await waitFor(browser, rows + ' === 35', '35 rows from dropped file');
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
    await browser.eval('(document.getElementById("clear").click(), true)');
    await waitFor(browser, 'document.getElementById("input").value === "" && !document.getElementById("empty").hidden', 'cleared');
  });

}

runE2e('axis-staking', runScenario);
