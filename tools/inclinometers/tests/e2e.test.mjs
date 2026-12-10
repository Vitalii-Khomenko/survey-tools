// End-to-end test of apps/inclinometers.html in real browsers (shared/test-kit.mjs).
// Covers the four tabs, the dialogs, undo, the 1.x migration paths and the self-saving HTML page.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  appUrl, assertNoHorizontalScroll, assertStylesApplied, assertThemeToggles, click, runE2e, setValue, statusType, text,
  waitFor, waitForFile
} from '../../../shared/test-kit.mjs';

const sample = (name) => fileURLToPath(new URL('../samples/' + name, import.meta.url));
const ready = 'document.body.dataset.ready === "true"';
const dialogOpen = 'document.getElementById("dialog").open';
const answer = (value) => click('#dialogButtons button[data-value="' + value + '"]');
const value = (id) => 'document.getElementById(' + JSON.stringify(id) + ').value';
/** Types into a slot like a person: focus, input, change (one undo step). */
const typeInto = (id, typed) => '(() => { const e = document.getElementById(' + JSON.stringify(id) + '); e.focus(); e.value = ' + JSON.stringify(typed) +
  '; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); e.blur(); return true; })()';

async function runScenario(t, browser, { downloads }) {
  await browser.open(appUrl('inclinometers'));
  await browser.eval('(() => { localStorage.clear(); return true; })()');
  await browser.open(appUrl('inclinometers'));

  await t.test('app script runs (CSP hashes valid) and styles apply', async () => {
    await waitFor(browser, ready, 'app initialized');
    await assertStylesApplied(browser);
    assert.equal(await browser.eval('document.querySelectorAll("#cards .empty-state").length'), 1);
    assert.equal(await browser.eval('document.getElementById("restoreFile").disabled'), true, 'the built page carries no inventory');
    assert.equal(await browser.eval('document.getElementById("panel-finder").hidden'), true);
  });

  await t.test('inventory: TXT list → sorted boxes of 24 + spare, gateway from the file', async () => {
    await browser.setFiles('#invFile', [sample('synthetic-inventory.txt')]);
    await waitFor(browser, dialogOpen, 'import dialog');
    assert.match(await browser.eval(text('dialogText')), /60 valid sensor IDs.*Gateway number 90001 was not used as a sensor/);
    await browser.eval(answer('replace'));
    await waitFor(browser, 'document.querySelectorAll("#cards .box-card").length === 3', '3 boxes');
    assert.equal(await browser.eval(text('statWorking')), '58');
    assert.equal(await browser.eval(text('statSpares')), '2');
    assert.equal(await browser.eval(value('gateway')), '90001');
    assert.equal(await browser.eval('document.getElementById("undo").disabled'), false);
  });

  await t.test('inventory: duplicate highlighted, typed edit undone, slot removal shifts sensors up', async () => {
    const first = await browser.eval(value('b0s1'));
    const second = await browser.eval(value('b0s2'));
    await browser.eval(typeInto('b0s2', first));
    assert.equal(await browser.eval('document.getElementById("b0s2").classList.contains("dup")'), true);
    assert.equal(await browser.eval(text('statProblems')), '1');
    await browser.eval(click('#undo'));
    await waitFor(browser, value('b0s2') + ' === ' + JSON.stringify(second), 'undo restores the slot');
    assert.equal(await browser.eval(text('statProblems')), '0');

    const fourth = await browser.eval(value('b0s4'));
    const spare = await browser.eval(value('b0r'));
    await browser.eval(click('#cards .box-card .slot:nth-child(3) .slot-number'));
    await waitFor(browser, dialogOpen, 'remove dialog');
    await browser.eval(answer('true'));
    await waitFor(browser, value('b0s3') + ' === ' + JSON.stringify(fourth), 'slot 4 moved to slot 3');
    assert.equal(await browser.eval(value('b0s26')), '');
    assert.equal(await browser.eval(value('b0r')), spare, 'the spare stays');
    assert.match(await browser.eval(text('logList')), /Removed sensor/);
  });

  await t.test('inventory: search lists hits and jumps to the slot', async () => {
    const target = await browser.eval(value('b1s15'));
    await browser.eval(setValue('invSearch', target, 'input'));
    await waitFor(browser, '!document.getElementById("invResults").hidden', 'results shown');
    assert.match(await browser.eval('document.querySelector("#invResults .result-row").textContent'), /Box 2 · slot 15/);
    assert.equal(await browser.eval('document.getElementById("b1s15").classList.contains("hit")'), true);
    await browser.eval(click('#invResults .result-row'));
    await waitFor(browser, 'document.getElementById("invResults").hidden', 'results closed');
    await browser.eval(setValue('invSearch', '', 'input'));
  });

  if (browser.supportsDownloads) {
    await t.test('Save HTML with data: the saved page runs (CSP intact) and opens with the inventory', async () => {
      await browser.eval(click('#exportCsv'));
      await waitForFile(downloads, 'sensor-inventory-90001.csv');
      assert.ok((await readFile(join(downloads, 'sensor-inventory-90001.csv'), 'utf8')).startsWith('﻿"Gateway";"Box";"Slot"'));
      await browser.eval(click('#exportJson'));
      await waitForFile(downloads, 'sensor-inventory-90001.json');
      const backup = JSON.parse(await readFile(join(downloads, 'sensor-inventory-90001.json'), 'utf8'));
      assert.equal(backup.boxes.length, 3);
      assert.match(await browser.eval(text('backup')), /All changes backed up/);

      await browser.eval(click('#exportHtml'));
      await waitForFile(downloads, 'sensor-inventory-90001.html');
      const saved = await readFile(join(downloads, 'sensor-inventory-90001.html'), 'utf8');
      assert.ok(saved.startsWith('<!doctype html>'));
      assert.ok(saved.includes('"gateway":"90001"'));
      await browser.open(pathToFileURL(join(downloads, 'sensor-inventory-90001.html')).href);
      await waitFor(browser, ready, 'saved page initialized');
      await assertStylesApplied(browser);
      assert.equal(await browser.eval('document.querySelectorAll("#cards .box-card").length'), 3);
      assert.match(await browser.eval(text('status')), /Inventory loaded from this file: gateway 90001, 3 boxes/);
      assert.equal(await browser.eval('document.getElementById("restoreFile").disabled'), false);
      assert.equal(await browser.eval(value('b0s3')), backup.boxes[0].numbers[2]);
      await browser.open(appUrl('inclinometers'));
      await waitFor(browser, ready, 'app reopened');
    });
  }

  await t.test('migration: a page saved by the 1.x Sensor Inventory imports with confirmation', async () => {
    await browser.setFiles('#invFile', [sample('synthetic-old-inventory.html')]);
    await waitFor(browser, dialogOpen, 'replace dialog');
    await browser.eval(answer('true'));
    await waitFor(browser, value('gateway') + ' === "90002"', 'gateway of the old page');
    assert.equal(await browser.eval('document.querySelectorAll("#cards .box-card").length'), 2);
    await browser.eval(click('#undo'));
    await waitFor(browser, value('gateway') + ' === "90001"', 'import undone');
  });

  await t.test('migration: an inventory of the 1.x page in this browser is offered when the tool is empty', async () => {
    await browser.eval('(() => { localStorage.clear(); localStorage.setItem("sensor-inventory:90003", JSON.stringify({ gateway: "90003", boxes: [{ name: "Box 1", numbers: ["54321", "65432"], reserve: "76543" }], note: "", log: [] })); return true; })()');
    await browser.open(appUrl('inclinometers'));
    await waitFor(browser, ready, 'reopened');
    await waitFor(browser, '!document.getElementById("legacyBox").hidden', 'offer shown');
    await browser.eval(click('#legacyBox button'));
    await waitFor(browser, dialogOpen, 'confirm dialog');
    await browser.eval(answer('true'));
    await waitFor(browser, value('gateway') + ' === "90003"', 'old inventory loaded');
    assert.equal(await browser.eval(text('statWorking')), '2');
    assert.equal(await browser.eval('document.getElementById("legacyBox").hidden'), true);
  });

  await t.test('find sensor: mapping, unique suffix, ambiguous and unknown numbers, session log', async () => {
    await browser.eval(click('#tab-finder'));
    assert.equal(await browser.eval('document.getElementById("panel-finder").hidden'), false);
    await browser.setFiles('#mappingFile', [sample('synthetic-mapping.txt')]);
    await waitFor(browser, text('statMapped') + ' === "39"', 'mapping loaded');
    assert.equal(await browser.eval(statusType), 'warning', 'the repeated sensor is reported');
    for (const typed of ['81336', '12345', '99999']) {
      await browser.eval(setValue('finderInput', typed, 'input'));
      await browser.eval(click('#finderForm button[type="submit"]'));
    }
    assert.equal(await browser.eval(text('statSearches')), '3');
    assert.equal(await browser.eval(text('statChecked')), '1');
    assert.match(await browser.eval(text('finderResult')), /99999 is not in the mapping/);
    assert.match(await browser.eval(text('logPreview')), /181336\tU2 1 MQ101/);
    await browser.eval(click('#checkedList button'));
    assert.match(await browser.eval(text('finderResult')), /181336 → U2 1 MQ101/);
    assert.equal(await browser.eval('getComputedStyle(document.querySelector("#finderResult .sensor-badge")).backgroundColor'), 'rgb(30, 196, 124)', 'U2 colour');
    if (browser.supportsDownloads) {
      await browser.eval(click('#downloadLog'));
      await waitForFile(downloads, 'sensor_log.txt');
      const log = await readFile(join(downloads, 'sensor_log.txt'), 'utf8');
      assert.match(log, /^Sensor Search Log\n/);
      assert.match(log, /\t12345\tAMBIGUOUS \(412345, 712345\)\n.*\t99999\tNOT FOUND$/);
    }
  });

  await t.test('find sensor: track colours can be added and the session survives a reload', async () => {
    await browser.eval(setValue('trackName', 'q7', 'input'));
    await browser.eval(click('#trackForm button[type="submit"]'));
    assert.equal(await browser.eval('document.querySelectorAll("#trackList .track-item").length'), 5);
    await browser.open(appUrl('inclinometers'));
    await waitFor(browser, ready, 'reopened');
    assert.equal(await browser.eval('document.getElementById("panel-finder").hidden'), false, 'last tab restored');
    assert.equal(await browser.eval(text('statSearches')), '3');
    assert.match(await browser.eval(text('trackList')), /Q7/);
  });

  await t.test('box sorting: list → boxes, position search, layout export', async () => {
    await browser.eval(click('#tab-boxes'));
    await browser.setFiles('#boxFile', [sample('synthetic-sensors.txt')]);
    await waitFor(browser, text('statBoxSensors') + ' === "40"', 'list loaded');
    assert.equal(await browser.eval(text('statBoxCount')), '2');
    const smallest = await browser.eval('document.getElementById("boxPreview").textContent.match(/^\\s+1\\s+(\\d{5,6})/m)[1]');
    await browser.eval(setValue('boxInput', smallest, 'input'));
    await browser.eval(click('#boxForm button[type="submit"]'));
    assert.match(await browser.eval(text('boxResult')), /Box 1 · Row 1 · Position 1/);
    assert.equal(await browser.eval('document.querySelectorAll("#boxPreview mark").length'), 1);
    await browser.eval(setValue('boxAdjust', '-1', 'input'));
    await waitFor(browser, text('statBoxCapacity') + ' === "23"', 'capacity follows the adjustment');
    await browser.eval(setValue('boxAdjust', '-99', 'input'));
    await waitFor(browser, 'document.getElementById("boxAdjust").getAttribute("aria-invalid") === "true"', 'bad adjustment flagged');
    await browser.eval(setValue('boxAdjust', '0', 'input'));
    await waitFor(browser, text('statBoxCapacity') + ' === "24"', 'capacity back to 24');
    if (browser.supportsDownloads) {
      await browser.eval(click('#exportLayout'));
      await waitForFile(downloads, 'synthetic-sensors_box_layout.txt');
      const exported = await readFile(join(downloads, 'synthetic-sensors_box_layout.txt'), 'utf8');
      const expected = await readFile(sample('synthetic-sensors_box_layout.txt'), 'utf8');
      assert.equal(exported.replace(/^Exported at: .*$/m, ''), expected.replace(/^Exported at: .*$/m, ''), 'equals the golden layout');
    }
  });

  await t.test('manual list: add, refuse duplicates, export', async () => {
    await browser.eval(click('#tab-manual'));
    for (const typed of ['22222', '11111', '22222', '12']) {
      await browser.eval(setValue('manualInput', typed, 'input'));
      await browser.eval(click('#manualForm button[type="submit"]'));
    }
    assert.equal(await browser.eval(value('manualList')), '22222\n11111');
    assert.match(await browser.eval(text('manualStatus')), /5 or 6 digit/);
    await browser.eval(click('#manualUndo'));
    assert.equal(await browser.eval(value('manualList')), '22222');
    if (browser.supportsDownloads) {
      await browser.eval(click('#manualExport'));
      await new Promise((resolve) => setTimeout(resolve, 500));
      const files = (await readdir(downloads)).filter((name) => /^manual_sensors_\d{8}_\d{6}\.txt$/.test(name));
      assert.equal(files.length, 1);
      assert.match(await readFile(join(downloads, files[0]), 'utf8'), /Total sensors: 1\n.*\n\n22222$/);
    }
    await browser.eval(click('#manualReset'));
    await waitFor(browser, dialogOpen, 'clear dialog');
    await browser.eval(answer('null'));
    assert.equal(await browser.eval(value('manualList')), '22222', 'cancel keeps the list');
  });

  if (browser.setViewport) {
    await t.test('mobile 375 px: no horizontal scrolling on any tab', async () => {
      for (const tab of ['inventory', 'finder', 'boxes', 'manual']) {
        await browser.eval(click('#tab-' + tab));
        await assertNoHorizontalScroll(browser);
      }
      await browser.setViewport(1280, 1000);
    });
  }

  await t.test('theme toggle', () => assertThemeToggles(browser));
}

runE2e('inclinometers', runScenario);
