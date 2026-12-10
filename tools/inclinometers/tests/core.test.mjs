import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  DEFAULT_LAYOUT, SLOTS, SLOT_COUNT, boxCapacity, boxPositionByIndex, buildBoxes, checkCapacityAdjustment, contrastColor,
  decodeText, describeBoxes, embedJson, extractEmbeddedInventory, fileBaseName, findBoxPlacement, findLegacyInventories,
  findSensor, findWholeNumber, formatBoxLabels, formatBoxLayout, formatDateStamp, formatManualList, inventoryCsv,
  inventoryStats, inventoryTxt, manualListFileName, mergeLogs, normalizeInventory, parseBoxNumbers, parseInventoryTxt,
  parseManualList, parseSensorMapping, parseTrackColorImport, planTxtImport, removeSlot, searchInventory, searchLogLine,
  sessionLogText, trackColorFor
} from '../src/core.js';

const sample = (name) => readFile(new URL('../samples/' + name, import.meta.url), 'utf8');
const date = new Date('2026-05-20T12:00:00Z');

/* ---------- inventory ---------- */

test('slots are 1–12 and 15–26: 24 working positions', () => {
  assert.equal(SLOT_COUNT, 24);
  assert.deepEqual(SLOTS.slice(10, 14), [11, 12, 15, 16]);
  assert.equal(SLOTS.at(-1), 26);
});

test('normalizeInventory pads boxes to 24 slots, names unnamed boxes and keeps the 1.x shape', () => {
  const inventory = normalizeInventory({ gateway: ' 90001 ', boxes: [{ numbers: [' 12345 ', 23456] }, null], log: [{ t: 't', msg: 'm' }, {}] });
  assert.equal(inventory.gateway, '90001');
  assert.equal(inventory.boxes[0].name, 'Box 1');
  assert.equal(inventory.boxes[1].name, 'Box 2');
  assert.equal(inventory.boxes[0].numbers.length, 24);
  assert.deepEqual(inventory.boxes[0].numbers.slice(0, 3), ['12345', '23456', '']);
  assert.deepEqual(inventory.log, [{ t: 't', msg: 'm' }]);
  assert.throws(() => normalizeInventory({ gateway: '1' }), /boxes/);
});

test('TXT list: sorted unique 5–6 digit IDs, gateway line, ignored values (golden from the 1.x page)', async () => {
  const parsed = parseInventoryTxt(await sample('synthetic-inventory.txt'));
  assert.equal(parsed.gateway, '90001');
  assert.equal(parsed.ids.length, 61, '60 sensors + the gateway number repeated as a value');
  assert.equal(parsed.dupCount, 1);
  assert.deepEqual(parsed.ignored, ['99001234']);
  assert.deepEqual(parsed.ids, [...parsed.ids].sort((a, b) => a - b));
});

test('TXT import plan: the gateway is never a sensor; 60 IDs make 25 + 25 + 10', async () => {
  const empty = normalizeInventory({ gateway: '', boxes: [] });
  const plan = planTxtImport(empty, await sample('synthetic-inventory.txt'));
  assert.equal(plan.ids.length, 60);
  assert.equal(plan.gatewaySkipped, true);
  assert.equal(plan.gatewayChanged, true);
  assert.deepEqual(plan.replaceBoxes.map((box) => box.numbers.filter(Boolean).length + (box.reserve ? 1 : 0)), [25, 25, 10]);
  assert.match(describeBoxes(plan.replaceBoxes, 60), /3 box\(es\).*Last box: 10 working sensors, no spare/);

  const existing = { gateway: '90001', boxes: buildBoxes(plan.ids.slice(0, 30)), note: '', log: [] };
  const second = planTxtImport(existing, await sample('synthetic-inventory.txt'));
  assert.equal(second.fresh.length, 30, 'append mode only takes IDs not in the inventory');
  assert.equal(second.appendBoxes[0].name, 'Box 3', 'new boxes are numbered after the existing ones');
});

test('removeSlot moves the following sensors up, empties slot 26 and keeps the spare', () => {
  const [box] = buildBoxes(Array.from({ length: 25 }, (_, i) => String(10001 + i)));
  assert.equal(removeSlot(box, 2), '10003');
  assert.equal(box.numbers[2], '10004');
  assert.equal(box.numbers[23], '');
  assert.equal(box.reserve, '10025');
});

test('stats and search: duplicates, odd formats, exact hits first', async () => {
  const inventory = normalizeInventory(JSON.parse(await sample('synthetic-inventory.json')));
  const stats = inventoryStats(inventory);
  assert.equal(stats.boxes, 3);
  assert.equal(stats.duplicates.length, 1);
  assert.deepEqual(stats.odd, ['12AB']);
  const duplicate = stats.duplicates[0];
  const hits = searchInventory(inventory, duplicate);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].value, duplicate);
  assert.deepEqual(hits.map((hit) => hit.where), ['Box 1 · slot 1', 'Box 2 · slot 4']);
  const spare = searchInventory(inventory, inventory.boxes[0].reserve);
  assert.equal(spare[0].slot, 'R');
  assert.equal(searchInventory(inventory, '  ').length, 0);
});

test('CSV and TXT exports keep the 1.x formats (BOM, CRLF, ; separated)', () => {
  const inventory = { gateway: '90001', boxes: [{ name: 'Box "A"', numbers: ['12345', ...Array(23).fill('')], reserve: '54321' }], note: 'n', log: [] };
  const csv = inventoryCsv(inventory);
  assert.ok(csv.startsWith('﻿"Gateway";"Box";"Slot";"Sensor ID";"Type"\r\n"90001";"Box ""A""";"1";"12345";"Working"'));
  assert.ok(csv.endsWith('"90001";"Box ""A""";"R";"54321";"Spare"'));
  assert.equal(csv.split('\r\n').length, 26);
  const txt = inventoryTxt(inventory);
  assert.ok(txt.startsWith('﻿SENSOR INVENTORY · GATEWAY 90001\r\n'));
  assert.ok(txt.includes('\r\n01. 12345\r\n02. [EMPTY]\r\n'));
  assert.ok(txt.includes('\r\n26. [EMPTY]\r\nR.  54321 (Spare)\r\n'));
  assert.ok(txt.endsWith('Notes:\r\nn\r\n'));
});

test('embedded data: "<" is escaped, saved pages of this tool and of the 1.x page are read back', async () => {
  const inventory = normalizeInventory({ gateway: '1', boxes: [{ name: '</script><b>', numbers: [] }] });
  const json = embedJson(inventory);
  assert.equal(json.includes('<'), false);
  const page = '<html><script id="embedded-data" type="application/json">' + json + '</script><script>x</script></html>';
  assert.deepEqual(extractEmbeddedInventory(page), inventory);
  const old = extractEmbeddedInventory(await sample('synthetic-old-inventory.html'));
  assert.equal(old.gateway, '90002');
  assert.equal(old.boxes.length, 2);
  assert.equal(extractEmbeddedInventory('<html></html>'), null);
});

test('inventories of the 1.x page in localStorage are found; empty or broken ones are not offered', () => {
  const entries = {
    'sensor-inventory:90002': JSON.stringify({ gateway: '90002', boxes: [{ numbers: ['12345'] }] }),
    'sensor-inventory:90002:undo': '[]',
    'sensor-inventory:90003': JSON.stringify({ gateway: '90003', boxes: [{ numbers: [] }] }),
    'sensoren-90009-v2': '{broken',
    'surveyTools.theme': '"dark"'
  };
  const found = findLegacyInventories({ keys: Object.keys(entries), get: (key) => entries[key] });
  assert.deepEqual(found.map((entry) => entry.key), ['sensor-inventory:90002']);
});

test('change logs merge by time without duplicates', () => {
  const a = [{ t: '2026-01-01T10:00:00Z', msg: 'a' }, { t: '2026-01-01T12:00:00Z', msg: 'c' }];
  const b = [{ t: '2026-01-01T11:00:00Z', msg: 'b' }, { t: '2026-01-01T12:00:00Z', msg: 'c' }];
  assert.deepEqual(mergeLogs(a, b).map((entry) => entry.msg), ['a', 'b', 'c']);
});

/* ---------- find sensor ---------- */

test('mapping: tab or space separated, first location of a repeated sensor wins', async () => {
  const parsed = parseSensorMapping(await sample('synthetic-mapping.txt'));
  assert.equal(Object.keys(parsed.mapping).length, 39);
  assert.equal(parsed.duplicates.length, 1);
  assert.equal(parsed.mapping[parsed.duplicates[0]], 'U1 1 MQ001');
  assert.deepEqual([...parsed.tracks].sort(), ['N1', 'N2', 'U1', 'U2']);
  assert.deepEqual(parseSensorMapping('# comment\n12345  U1   2  MQ1\nonlyone\n').mapping, { 12345: 'U1 2 MQ1' });
});

test('lookup: exact, unique suffix, ambiguous suffix, not found; log lines', async () => {
  const { mapping } = parseSensorMapping(await sample('synthetic-mapping.txt'));
  assert.equal(findSensor(mapping, '181336').status, 'found');
  const suffix = findSensor(mapping, '81336');
  assert.equal(suffix.sensorId, '181336');
  const ambiguous = findSensor(mapping, '12345');
  assert.equal(ambiguous.status, 'ambiguous');
  assert.deepEqual(ambiguous.matches.map((m) => m.sensorId), ['412345', '712345']);
  assert.equal(findSensor(mapping, '99999').status, 'not_found');
  assert.equal(searchLogLine(suffix, '81336', date), '2026-05-20T12:00:00.000Z\t181336\tU2 1 MQ101');
  assert.equal(searchLogLine(ambiguous, '12345', date), '2026-05-20T12:00:00.000Z\t12345\tAMBIGUOUS (412345, 712345)');
  assert.equal(searchLogLine(findSensor(mapping, '99999'), '99999', date), '2026-05-20T12:00:00.000Z\t99999\tNOT FOUND');
  assert.equal(sessionLogText(['l1'], '  ', date), 'Sensor Search Log\nExported at: 2026-05-20T12:00:00.000Z\nOperator notes: None\n\nl1');
});

test('track colours: import validates, upper-cases and de-duplicates; colour by location token', async () => {
  const colors = parseTrackColorImport(await sample('synthetic-track-colors.json'));
  assert.deepEqual(colors, [{ name: 'U1', color: '#e53935' }, { name: 'U2', color: '#1ec47c' }, { name: 'N1', color: '#ffd600' }]);
  assert.equal(trackColorFor('U2 1 MQ001', colors), '#1ec47c');
  assert.equal(trackColorFor('N2 1 MQ001', colors), null);
  assert.throws(() => parseTrackColorImport('{"x":1}'), /array/);
  assert.equal(contrastColor('#ffd600'), '#222222');
  assert.equal(contrastColor('#2a65ea'), '#ffffff');
});

/* ---------- box sorting ---------- */

test('box layout and labels equal the 1.x exports (golden files)', async () => {
  const parsed = parseBoxNumbers(await sample('synthetic-sensors.txt'), true);
  assert.equal(parsed.importMode, 'sorted', 'no numbered lines: falls back to a sorted list');
  assert.equal(parsed.numbers.length, 40);
  assert.equal(parsed.invalidCount, 2);
  assert.equal(formatBoxLayout(parsed.numbers, 'synthetic-sensors.txt', date, parsed.duplicateNumbers, DEFAULT_LAYOUT), await sample('synthetic-sensors_box_layout.txt'));
  assert.equal(formatBoxLabels(parsed.numbers, 'synthetic-sensors.txt', date, DEFAULT_LAYOUT), await sample('synthetic-sensors_box_labels.txt'));
});

test('numbered positions keep absolute slots; a repeated position is ignored', async () => {
  const parsed = parseBoxNumbers(await sample('synthetic-numbered.txt'), true);
  assert.equal(parsed.importMode, 'numbered positions');
  assert.equal(parsed.numbers.length, 22);
  assert.equal(parsed.numbers[10], '');
  assert.equal(parsed.missingPositionCount, 2);
  assert.deepEqual(parsed.duplicatePositions, ['4']);
  const sorted = parseBoxNumbers(await sample('synthetic-numbered.txt'), false);
  assert.equal(sorted.importMode, 'sorted');
  assert.equal(sorted.invalidCount, 21, 'the "1." tokens are not sensor numbers');
});

test('capacity adjustment changes only the last row', () => {
  const layout = { rowCount: 3, rowSize: 8, capacityAdjustment: -1 };
  assert.equal(boxCapacity(layout), 23);
  assert.deepEqual(boxPositionByIndex(22, layout), { box: 1, row: 3, position: 7 });
  assert.deepEqual(boxPositionByIndex(23, layout), { box: 2, row: 1, position: 1 });
  assert.deepEqual(findBoxPlacement(['11111', '22222'], '22222', DEFAULT_LAYOUT), { sensorId: '22222', index: 1, box: 1, row: 1, position: 2 });
  assert.deepEqual(checkCapacityAdjustment('+2', 3, 8), { adjustment: 2 });
  assert.match(checkCapacityAdjustment('-9', 3, 8).error, /Minimum for this layout is -8/);
  assert.match(checkCapacityAdjustment('-7', 1, 7).error, /Minimum for this layout is -6/);
  assert.match(checkCapacityAdjustment('1.5', 3, 8).error, /whole-number/);
});

test('whole-number search does not match inside longer numbers', () => {
  assert.equal(findWholeNumber('112345 12345', '12345'), 7);
  assert.equal(findWholeNumber('123456', '12345'), -1);
});

/* ---------- manual list and helpers ---------- */

test('manual list keeps typed order and reports duplicates', () => {
  const parsed = parseManualList('22222 11111 22222 abc 1234');
  assert.deepEqual(parsed.numbers, ['22222', '11111']);
  assert.deepEqual(parsed.duplicateNumbers, ['22222']);
  assert.equal(parsed.invalidCount, 2);
  const text = formatManualList(parsed.numbers, date, parsed.duplicateNumbers);
  assert.match(text, /^Manual Sensor List\nCreated at: 2026-05-20T12:00:00.000Z\nLocal time: 2026-05-20 \d\d:00:00\nTotal sensors: 2\nDuplicate sensors ignored: 22222\n\n22222\n11111$/);
  assert.match(manualListFileName(date), /^manual_sensors_20260520_\d{6}\.txt$/);
  assert.match(formatDateStamp(date), /^20260520_\d{6}$/);
});

test('file names and text decoding', () => {
  assert.equal(fileBaseName('list.v2.txt'), 'list.v2');
  assert.equal(fileBaseName('.txt'), '.txt');
  assert.equal(fileBaseName(''), 'sensors');
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x48, 0xc3, 0xb6])), 'Hö');
  assert.equal(decodeText(new Uint8Array([0x48, 0xf6, 0x68, 0x65])), 'Höhe', 'Windows-1252 fallback');
});
