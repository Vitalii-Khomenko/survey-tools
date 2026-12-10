// End-to-end test of apps/ipkt-converter.html in real browsers (shared/test-kit.mjs).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, runE2e, setValue, text, waitFor, waitForFile
} from '../../../shared/test-kit.mjs';

const fixtures = {
  a: fileURLToPath(new URL('../samples/SITE_A.ipkt', import.meta.url)),
  b: fileURLToPath(new URL('../samples/SITE_B.ipkt', import.meta.url))
};

async function runScenario(t, browser, { downloads }) {
  await browser.open(appUrl('ipkt-converter'));

  await t.test('app script runs (CSP hashes valid)', async () => {
    await waitFor(browser, 'document.getElementById("dropZone").getAttribute("aria-busy") === "false"', 'app initialized');
    assert.equal(await browser.eval('state.files.length'), 0);
    await assertStylesApplied(browser);
  });

  await t.test('file picker: auto-detects columns and converts', async () => {
    await browser.setFiles('#fileInput', [fixtures.a]);
    await waitFor(browser, text('statPoints') + ' === "25"', '25 points');
    assert.equal(await browser.eval('["colPoint","colX","colY","colZ"].map((id) => document.getElementById(id).value).join(",")'), '6,8,9,10');
    assert.equal(await browser.eval(text('statWarnings')), '1', 'duplicate P1 is flagged');
    assert.match(await browser.eval('state.outputText.split("\\n")[0]'), /^P1 3500000\.12345 5500000\.54321 101\.00000$/);
  });

  await t.test('range selection exports only chosen points', async () => {
    await browser.eval(setValue('rangeInput', '1-3, 10', 'input'));
    await waitFor(browser, text('statSelected') + ' === "4"', '4 selected');
    assert.deepEqual(await browser.eval('state.selected.map((r) => r.position)'), [1, 2, 3, 10]);
    await browser.eval(setValue('rangeInput', '5-2', 'input'));
    await waitFor(browser, 'document.getElementById("rangeInput").getAttribute("aria-invalid") === "true"', 'invalid range flagged');
    await browser.eval('(document.querySelector("[data-range=\\"21-30\\"]").click(), true)');
    await waitFor(browser, text('statSelected') + ' === "5"', '21-30 selects the last 5');
    await browser.eval('(document.querySelector("[data-range=\\"\\"]").click(), true)');
    await waitFor(browser, text('statSelected') + ' === "25"', 'all selected again');
  });

  await t.test('output options change the TXT', async () => {
    await browser.eval(setValue('optSeparator', 'semicolon', 'change'));
    await browser.eval(setValue('optOrder', 'pyxz', 'change'));
    await browser.eval(setValue('optLineEnding', 'crlf', 'change'));
    await waitFor(browser, 'state.outputText.startsWith("P1;5500000.54321;3500000.12345;101.00000\\r\\n")', 'P;Y;X;Z with CRLF');
    assert.equal(await browser.eval(text('previewColA')), 'Y');
    for (const [id, value] of [['optSeparator', 'space'], ['optOrder', 'pxyz'], ['optLineEnding', 'lf']]) {
      await browser.eval(setValue(id, value, 'change'));
    }
  });

  await t.test('coordinate check flags points outside the zone', async () => {
    await browser.eval(setValue('optZone', 'utm', 'change'));
    await waitFor(browser, text('statWarnings') + ' === "26"', '25 out-of-zone + 1 duplicate');
    await browser.eval(setValue('optZone', 'gk', 'change'));
    await waitFor(browser, text('statWarnings') + ' === "1"', 'only the duplicate remains');
    await browser.eval(setValue('optZone', 'off', 'change'));
  });

  await t.test('sample row click assigns a column', async () => {
    await browser.eval(setValue('sampleTarget', 'z', 'change'));
    await browser.eval('(document.querySelector(".sample-cell[data-index=\\"11\\"]").click(), true)');
    assert.equal(await browser.eval('document.getElementById("colZ").value'), '11');
    await waitFor(browser, text('statPoints') + ' === "0"', 'invalid Z column skips all rows');
    await browser.eval(setValue('colZ', '10', 'input'));
    await waitFor(browser, text('statPoints') + ' === "25"', 'restored');
  });

  await t.test('batch: two files merged, then downloaded as ZIP', async () => {
    await browser.setFiles('#fileInput', [fixtures.a, fixtures.b]);
    await waitFor(browser, text('statPoints') + ' === "30"', '25 + 5 points');
    assert.equal(await browser.eval('document.getElementById("batchModeField").hidden'), false);
    assert.equal(await browser.eval(text('statNoZ')), '5');
    assert.equal(await browser.eval('document.querySelectorAll("#fileList li").length'), 2);

    if (browser.supportsDownloads) {
      await browser.eval('(document.getElementById("downloadBtn").click(), true)');
      await waitForFile(downloads, 'ipkt-merged.txt');
      const merged = await readFile(join(downloads, 'ipkt-merged.txt'), 'utf8');
      assert.equal(merged.trim().split('\n').length, 30);

      await browser.eval(setValue('optBatch', 'zip', 'change'));
      await browser.eval(setValue('rangeInput', '24-27', 'input'));
      await waitFor(browser, text('statSelected') + ' === "4"', '4 selected across files');
      await browser.eval('(document.getElementById("downloadBtn").click(), true)');
      const zipName = 'ipkt-merged_24-27.zip';
      await waitForFile(downloads, zipName);
      const zip = await readFile(join(downloads, zipName));
      assert.equal(zip.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
      assert.ok(zip.includes('SITE_A_24-27.txt') && zip.includes('SITE_B_24-27.txt'), 'one TXT per source file');
      await browser.eval(setValue('optBatch', 'merge', 'change'));
    } else {
      assert.equal((await browser.eval('state.outputText')).trim().split('\n').length, 30);
    }
  });

  if (browser.dropFiles) {
    await t.test('drag and drop loads a file', async () => {
      await browser.eval('(document.getElementById("clearBtn").click(), true)');
      await waitFor(browser, 'state.files.length === 0', 'cleared');
      await browser.dropFiles('#dropZone', [fixtures.b]);
      await waitFor(browser, text('statPoints') + ' === "5"', '5 points from dropped file');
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

runE2e('ipkt-converter', runScenario);
