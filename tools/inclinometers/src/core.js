// Inclinometers: pure logic for the four tabs (sensor inventory, find sensor, box sorting, manual list).
// No DOM access here, so every rule is covered by tests/core.test.mjs. The build joins this file with
// shared/ui.js and app.js into one script: top-level names must stay unique.

/* =====================================================================================================
   Common
   ===================================================================================================== */

/** A sensor ID is 5 or 6 digits. Other values are allowed in the inventory but highlighted. */
export const SENSOR_ID = /^[0-9]{5,6}$/;

const pad2 = (value) => String(value).padStart(2, '0');

/** 2026-05-20 14:03:09 in local time. */
export function formatLocalDateTime(date) {
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) + ' ' +
    pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds());
}

/** 20260520_140309 in local time, for file names. */
export function formatDateStamp(date) {
  return date.getFullYear() + pad2(date.getMonth() + 1) + pad2(date.getDate()) + '_' +
    pad2(date.getHours()) + pad2(date.getMinutes()) + pad2(date.getSeconds());
}

/** File name without its last extension; "sensors" when nothing is left. */
export function fileBaseName(fileName) {
  const trimmed = String(fileName ?? '').trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0) return trimmed || 'sensors';
  return trimmed.slice(0, dot);
}

/** Text of a file: UTF-8 when it is valid UTF-8, otherwise Windows-1252 (old Windows exports). */
export function decodeText(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^﻿/, '');
}

/* =====================================================================================================
   01 · Sensor inventory: boxes with slots 1–12 and 15–26 (24 working sensors) plus one spare
   ===================================================================================================== */

export const SLOTS = [...Array.from({ length: 12 }, (_, i) => i + 1), ...Array.from({ length: 12 }, (_, i) => i + 15)];
export const SLOT_COUNT = SLOTS.length;
export const LAST_SLOT = SLOTS[SLOT_COUNT - 1];
export const LOG_MAX = 300;
export const UNDO_MAX = 15;
export const REMIND_AFTER_MS = 2 * 60 * 60 * 1000;

export function normalizeLog(log) {
  return Array.isArray(log)
    ? log.filter((entry) => entry && entry.msg).map((entry) => ({ t: String(entry.t ?? ''), msg: String(entry.msg) })).slice(-LOG_MAX)
    : [];
}

/**
 * The inventory as stored and exported: { gateway, boxes: [{ name, numbers[24], reserve }], note, log }.
 * The same shape as the 1.x "Sensor Inventory" page, so backups move both ways.
 */
export function normalizeInventory(data, fallbackGateway = '') {
  if (!data || typeof data !== 'object' || !Array.isArray(data.boxes)) throw new Error('Missing "boxes" array');
  return {
    gateway: String(data.gateway ?? fallbackGateway ?? '').trim(),
    boxes: data.boxes.map((raw, index) => {
      const box = raw && typeof raw === 'object' ? raw : {};
      return {
        name: String(box.name ?? '').trim() || 'Box ' + (index + 1),
        numbers: Array.from({ length: SLOT_COUNT }, (_, slot) => String(box.numbers?.[slot] ?? '').trim()),
        reserve: String(box.reserve ?? '').trim()
      };
    }),
    note: String(data.note ?? ''),
    log: normalizeLog(data.log)
  };
}

export const emptyInventory = () => ({ gateway: '', boxes: [], note: '', log: [] });
export const emptyBox = (number) => ({ name: 'Box ' + number, numbers: Array(SLOT_COUNT).fill(''), reserve: '' });
export const filledCount = (box) => box.numbers.filter(Boolean).length;
export const hasInventoryData = (inventory) => inventory.boxes.some((box) => filledCount(box) || box.reserve);

/** Working sensors, spares, values that occur more than once, values that are not 5–6 digits. */
export function inventoryStats(inventory) {
  const counts = new Map();
  let active = 0;
  let spares = 0;
  for (const box of inventory.boxes) {
    for (const value of [...box.numbers, box.reserve]) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    active += filledCount(box);
    if (box.reserve) spares += 1;
  }
  const duplicates = [...counts].filter(([, count]) => count > 1).map(([value]) => value);
  const odd = [...counts.keys()].filter((value) => !SENSOR_ID.test(value) && !duplicates.includes(value));
  return { boxes: inventory.boxes.length, active, spares, total: active + spares, duplicates, odd, counts };
}

/** Removes the sensor at a slot index: the following sensors move up, the last slot empties, the spare stays. */
export function removeSlot(box, slotIndex) {
  const removed = box.numbers[slotIndex];
  box.numbers.splice(slotIndex, 1);
  box.numbers.push('');
  return removed;
}

/** Search by any part of an ID; exact matches first. Each hit names its box and slot. */
export function searchInventory(inventory, query) {
  const q = String(query ?? '').trim();
  if (!q) return [];
  const hits = [];
  inventory.boxes.forEach((box, boxIndex) => {
    box.numbers.forEach((value, slotIndex) => {
      if (value.includes(q)) hits.push({ value, box: boxIndex, slot: SLOTS[slotIndex], where: box.name + ' · slot ' + SLOTS[slotIndex] });
    });
    if (box.reserve.includes(q)) hits.push({ value: box.reserve, box: boxIndex, slot: 'R', where: box.name + ' · spare' });
  });
  return hits.sort((a, b) => (b.value === q) - (a.value === q));
}

export function mergeLogs(a, b) {
  const seen = new Set();
  const out = [];
  [...a, ...b].sort((x, y) => x.t.localeCompare(y.t)).forEach((entry) => {
    const key = entry.t + '|' + entry.msg;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(entry);
    }
  });
  return out.slice(-LOG_MAX);
}

export const safeFileName = (value) => String(value).replace(/[^\w-]+/g, '_') || 'unknown';
export const inventoryFileBase = (gateway) => 'sensor-inventory-' + safeFileName(gateway || 'no-gateway');

const csvCell = (value) => '"' + String(value).replaceAll('"', '""') + '"';

/** CSV for Excel: BOM, semicolons, CRLF. One row per slot and one per spare. */
export function inventoryCsv(inventory) {
  const rows = [['Gateway', 'Box', 'Slot', 'Sensor ID', 'Type']];
  for (const box of inventory.boxes) {
    SLOTS.forEach((slot, index) => rows.push([inventory.gateway, box.name, slot, box.numbers[index], 'Working']));
    rows.push([inventory.gateway, box.name, 'R', box.reserve, 'Spare']);
  }
  return '﻿' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
}

/** Printable text list: BOM, CRLF, "01. 12345" per slot, "R.  12345 (Spare)". */
export function inventoryTxt(inventory) {
  const title = 'SENSOR INVENTORY · GATEWAY ' + inventory.gateway;
  const lines = [title, '='.repeat(title.length), ''];
  for (const box of inventory.boxes) {
    lines.push(box.name, '-'.repeat(box.name.length));
    SLOTS.forEach((slot, index) => lines.push(pad2(slot) + '. ' + (box.numbers[index] || '[EMPTY]')));
    lines.push('R.  ' + (box.reserve || '[EMPTY]') + ' (Spare)', '');
  }
  if (inventory.note.trim()) lines.push('Notes:', inventory.note, '');
  return '﻿' + lines.join('\r\n');
}

/** JSON for the embedded-data block of a saved page: "<" escaped so the text can never close the element. */
export const embedJson = (inventory) => JSON.stringify(inventory).replace(/</g, '\\u003c');

/** The inventory inside a page saved by "Save HTML with data" (this tool or the 1.x page); null when none. */
export function extractEmbeddedInventory(html) {
  const match = /<script[^>]*\bid=["']?embedded-data["']?[^>]*>([\s\S]*?)<\/script>/i.exec(String(html));
  if (!match) return null;
  return normalizeInventory(JSON.parse(match[1]));
}

/**
 * A plain list of sensor IDs: 5–6 digit tokens, de-duplicated and sorted ascending. Separators: new line,
 * space, comma, semicolon, tab or |. A line containing "gateway" sets the gateway and holds no sensors.
 */
export function parseInventoryTxt(text) {
  const ids = [];
  const ignored = [];
  let gateway = null;
  for (const line of String(text).split(/\r?\n/)) {
    if (/gateway/i.test(line)) {
      const number = line.match(/\d+/);
      if (number) gateway = number[0];
      continue;
    }
    for (const token of line.split(/[\s,;|]+/)) {
      const value = token.replace(/^[^\w]+|[^\w]+$/g, '');
      if (SENSOR_ID.test(value)) ids.push(value);
      else if ((value.match(/\d/g) || []).length >= 3) ignored.push(value);
    }
  }
  const unique = [...new Set(ids)].sort((a, b) => Number(a) - Number(b));
  return { ids: unique, dupCount: ids.length - unique.length, ignored, gateway };
}

/** Sorted IDs → boxes: 24 working slots in ascending order, the next ID is the spare, then the next box. */
export function buildBoxes(ids, firstNumber = 1) {
  const perBox = SLOT_COUNT + 1;
  const boxes = [];
  for (let start = 0; start < ids.length; start += perBox) {
    const chunk = ids.slice(start, start + perBox);
    boxes.push({
      name: 'Box ' + (firstNumber + boxes.length),
      numbers: Array.from({ length: SLOT_COUNT }, (_, index) => chunk[index] ?? ''),
      reserve: chunk[SLOT_COUNT] ?? ''
    });
  }
  return boxes;
}

/** What a TXT import would do, for the confirmation dialog: replace everything, or add the new IDs as boxes. */
export function planTxtImport(inventory, text) {
  const parsed = parseInventoryTxt(text);
  const gateway = parsed.gateway || inventory.gateway;
  const ids = parsed.ids.filter((id) => id !== gateway);
  const existing = new Set(inventory.boxes.flatMap((box) => [...box.numbers, box.reserve]).filter(Boolean));
  const fresh = ids.filter((id) => !existing.has(id));
  return {
    ...parsed,
    gateway,
    ids,
    gatewaySkipped: ids.length !== parsed.ids.length,
    gatewayChanged: Boolean(parsed.gateway) && parsed.gateway !== inventory.gateway,
    replaceBoxes: buildBoxes(ids, 1),
    fresh,
    appendBoxes: buildBoxes(fresh, inventory.boxes.length + 1)
  };
}

/** "75 sensors → 3 box(es): 24 working + 1 spare each." plus a note on a short last box. */
export function describeBoxes(boxes, count) {
  const last = boxes[boxes.length - 1];
  const lastInfo = last && !last.reserve ? ' Last box: ' + filledCount(last) + ' working sensors, no spare.' : '';
  return count + ' sensors → ' + boxes.length + ' box(es): 24 working + 1 spare each.' + lastInfo;
}

/** Inventories left in this browser by the 1.x page ("sensor-inventory:<gateway>", first version "sensoren-<gateway>-v2"). */
export function findLegacyInventories(storage) {
  const found = [];
  for (const key of storage.keys) {
    if (!/^sensor-inventory:[^:]+$/.test(key) && !/^sensoren-\d+-v2$/.test(key)) continue;
    try {
      const inventory = normalizeInventory(JSON.parse(storage.get(key)), key.startsWith('sensor-inventory:') ? key.slice(17) : '');
      if (hasInventoryData(inventory)) found.push({ key, inventory });
    } catch {
      // Unreadable entry: not offered.
    }
  }
  return found;
}

/** "today 14:03" or "20 May 2026 14:03". */
export function formatLogTime(iso, now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return 'today ' + time;
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + time;
}

/* =====================================================================================================
   02 · Find sensor: mapping "sensor track ... location" → location, session log, track colours
   ===================================================================================================== */

export const TRACK_PALETTE = [
  ['Blue', '#2a65ea'], ['Green', '#1ec47c'], ['Purple', '#ad3ee6'], ['Yellow', '#ffd600'], ['Red', '#e53935'],
  ['Orange', '#ff9800'], ['Cyan', '#00bcd4'], ['Gray', '#607d8b'], ['Brown', '#795548'], ['Lime', '#8bc34a'],
  ['Pink', '#f06292'], ['Coffee', '#6d4c41']
];
export const DEFAULT_TRACKS = [
  { name: 'U1', color: '#2a65ea' }, { name: 'U2', color: '#1ec47c' },
  { name: 'N1', color: '#ad3ee6' }, { name: 'N2', color: '#ffd600' }
];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Mapping file: one sensor per line, sensor number first, the location after it ("181336 U2 1 MQ101").
 * Tab or whitespace separated. A repeated sensor keeps its first location and is reported.
 */
export function parseSensorMapping(text) {
  const mapping = {};
  const duplicates = [];
  let invalid = 0;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let parts = line.split('\t');
    if (parts.length < 2) parts = line.split(/\s+/);
    if (parts.length < 2) {
      invalid += 1;
      continue;
    }
    const sensor = parts[0].trim();
    const location = parts.slice(1).join(' ').replace(/\s+/g, ' ').trim();
    if (!sensor || !location) {
      invalid += 1;
      continue;
    }
    if (Object.hasOwn(mapping, sensor)) {
      duplicates.push(sensor);
      continue;
    }
    mapping[sensor] = location;
  }
  const tracks = [...new Set(Object.values(mapping).map((location) => location.split(' ')[0].toUpperCase()).filter(Boolean))];
  return { mapping, duplicates, invalid, tracks };
}

/** Exact number first; otherwise a suffix ("…336") that matches exactly one sensor. */
export function findSensor(mapping, input) {
  const query = String(input).trim();
  if (Object.hasOwn(mapping, query)) return { status: 'found', sensorId: query, location: mapping[query], matches: [] };
  const matches = Object.keys(mapping).filter((key) => key.endsWith(query)).map((sensorId) => ({ sensorId, location: mapping[sensorId] }));
  if (matches.length === 1) return { status: 'found', sensorId: matches[0].sensorId, location: matches[0].location, matches };
  if (matches.length > 1) return { status: 'ambiguous', sensorId: null, location: null, matches };
  return { status: 'not_found', sensorId: null, location: null, matches: [] };
}

/** One line of the search log: ISO time, sensor, location / AMBIGUOUS (…) / NOT FOUND, tab-separated. */
export function searchLogLine(lookup, input, date = new Date()) {
  const time = date.toISOString();
  if (lookup.status === 'found') return time + '\t' + lookup.sensorId + '\t' + lookup.location;
  if (lookup.status === 'ambiguous') return time + '\t' + input + '\tAMBIGUOUS (' + lookup.matches.map((m) => m.sensorId).join(', ') + ')';
  return time + '\t' + input + '\tNOT FOUND';
}

export function sessionLogText(lines, notes, date = new Date()) {
  return ['Sensor Search Log', 'Exported at: ' + date.toISOString(), 'Operator notes: ' + (notes.trim() || 'None'), '', ...lines].join('\n');
}

/** Valid entries only, names upper-cased, first entry per name kept. */
export function normalizeTrackColors(list) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    if (!entry || typeof entry.name !== 'string' || !entry.name.trim() || typeof entry.color !== 'string' || !HEX_COLOR.test(entry.color)) continue;
    const name = entry.name.trim().toUpperCase();
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({ name, color: entry.color.toLowerCase() });
  }
  return out;
}

/** Import file: an array, or { trackColors: [...] } as written by the export. */
export function parseTrackColorImport(text) {
  const parsed = JSON.parse(text);
  const list = normalizeTrackColors(Array.isArray(parsed) ? parsed : parsed?.trackColors);
  if (!list) throw new Error('Track colour file must contain an array of { name, color }.');
  return list;
}

/** Colour of the first location token that names a configured track. */
export function trackColorFor(location, colors) {
  if (!location) return null;
  const parts = location.trim().split(/\s+/).map((part) => part.toUpperCase());
  for (const track of colors) if (parts.includes(track.name)) return track.color;
  return null;
}

/** Dark or light text for a coloured badge (YIQ brightness). */
export function contrastColor(hex) {
  const value = String(hex).replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 >= 180 ? '#222222' : '#ffffff';
}

/* =====================================================================================================
   03 · Box sorting: a loose list → sorted boxes of rows × positions, exports and position search
   ===================================================================================================== */

const POSITIONED_LINE = /^\s*(\d+)\s*\.\s*([0-9]{5,6})\s*$/;
export const DEFAULT_LAYOUT = { rowCount: 3, rowSize: 8, capacityAdjustment: 0 };

/** Any order, any whitespace: valid IDs de-duplicated and sorted ascending. */
export function parseSortedBoxNumbers(text) {
  const unique = new Set();
  const duplicateNumbers = [];
  let invalidCount = 0;
  for (const token of String(text).split(/\s+/).filter(Boolean)) {
    if (!SENSOR_ID.test(token)) invalidCount += 1;
    else if (unique.has(token)) duplicateNumbers.push(token);
    else unique.add(token);
  }
  const numbers = [...unique].sort((a, b) => Number(a) - Number(b));
  return {
    numbers, duplicateNumbers, invalidCount, duplicateCount: duplicateNumbers.length, duplicatePositions: [],
    duplicatePositionCount: 0, importMode: 'sorted', missingPositionCount: 0, placedCount: numbers.length
  };
}

/** Lines like "1. 344567": the number before the dot is the absolute box slot; gaps stay empty. */
export function parsePositionedBoxNumbers(text) {
  const placed = [];
  const seen = new Set();
  const duplicateNumbers = [];
  const duplicatePositions = [];
  let invalidCount = 0;
  let placedCount = 0;
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = line.match(POSITIONED_LINE);
    const position = match ? Number(match[1]) : 0;
    if (!match || position < 1) {
      invalidCount += 1;
      continue;
    }
    if (placed[position - 1]) {
      duplicatePositions.push(String(position));
      continue;
    }
    if (seen.has(match[2])) {
      duplicateNumbers.push(match[2]);
      continue;
    }
    seen.add(match[2]);
    placed[position - 1] = match[2];
    placedCount += 1;
  }
  const numbers = Array.from({ length: placed.length }, (_, index) => placed[index] || '');
  return {
    numbers, duplicateNumbers, duplicatePositions, invalidCount, duplicateCount: duplicateNumbers.length,
    duplicatePositionCount: duplicatePositions.length, importMode: 'numbered positions',
    missingPositionCount: Math.max(0, numbers.length - placedCount), placedCount
  };
}

/** Numbered positions when enabled and present, otherwise a sorted list. */
export function parseBoxNumbers(text, useNumberedPositions = true) {
  if (useNumberedPositions) {
    const positioned = parsePositionedBoxNumbers(text);
    if (positioned.placedCount > 0) return positioned;
  }
  return parseSortedBoxNumbers(text);
}

export const boxSensorCount = (numbers) => numbers.filter(Boolean).length;
export const boxLastRowLength = (layout) => layout.rowSize + (layout.capacityAdjustment || 0);
export function boxCapacity(layout) {
  return Math.max(0, layout.rowCount - 1) * layout.rowSize + Math.max(0, boxLastRowLength(layout));
}

/** "" for an integer adjustment that fits the layout, otherwise the problem in one sentence. */
export function checkCapacityAdjustment(text, rowCount, rowSize) {
  const value = String(text).trim();
  if (value !== '' && !/^[+-]?\d+$/.test(value)) return { error: 'Enter a whole-number capacity adjustment, for example -1, 0 or 1.' };
  const adjustment = value === '' ? 0 : Number(value);
  const minimum = rowCount === 1 ? 1 - rowSize : -rowSize;
  if (adjustment < minimum) return { error: 'Capacity adjustment can only remove sensors from the last row. Minimum for this layout is ' + minimum + '.' };
  return { adjustment };
}

const signed = (value) => (value > 0 ? '+' + value : String(value));
export function boxLayoutDescription(layout) {
  const base = layout.rowCount + ' rows x ' + layout.rowSize;
  return layout.capacityAdjustment ? base + ', last row adjustment ' + signed(layout.capacityAdjustment) : base;
}

/** List index → box, row and position (the last row takes the capacity adjustment). */
export function boxPositionByIndex(index, layout) {
  const capacity = boxCapacity(layout);
  const inBox = index % capacity;
  const box = Math.floor(index / capacity) + 1;
  const fixedRows = Math.max(0, layout.rowCount - 1) * layout.rowSize;
  if (inBox >= fixedRows) return { box, row: layout.rowCount, position: inBox - fixedRows + 1 };
  return { box, row: Math.floor(inBox / layout.rowSize) + 1, position: (inBox % layout.rowSize) + 1 };
}

export function findBoxPlacement(numbers, sensor, layout) {
  const sensorId = String(sensor).trim();
  const index = numbers.indexOf(sensorId);
  return index === -1 ? null : { sensorId, index, ...boxPositionByIndex(index, layout) };
}

function singleBoxBlock(numbers, boxIndex, layout, capacity) {
  const start = boxIndex * capacity;
  const lastRow = boxLastRowLength(layout);
  const shown = Math.max(layout.rowSize, lastRow);
  const header = Array.from({ length: layout.rowCount }, (_, row) => ('Row ' + (row + 1)).padStart(8, ' ')).join(' ');
  const lines = ['Box ' + (boxIndex + 1), 'Position' + header];
  for (let position = 0; position < shown; position += 1) {
    const cells = [];
    for (let row = 0; row < layout.rowCount; row += 1) {
      const rowLength = row === layout.rowCount - 1 ? lastRow : layout.rowSize;
      const value = position < rowLength ? numbers[start + row * layout.rowSize + position] : '';
      cells.push((value || '------').padStart(8, ' '));
    }
    lines.push(String(position + 1).padStart(8, ' ') + cells.join(' '));
  }
  return lines;
}

function blocksInPrintRows(lines, blocks, perLine = 2) {
  for (let first = 0; first < blocks.length; first += perLine) {
    const row = blocks.slice(first, first + perLine);
    const height = Math.max(...row.map((block) => block.length));
    const width = Math.max(...row.flat().map((line) => line.length));
    for (let line = 0; line < height; line += 1) {
      lines.push(row.map((block) => (block[line] || '').padEnd(width, ' ')).join('    ').trimEnd());
    }
    lines.push('');
  }
}

/** Box layout export: vertical boxes, rows as columns from left to right, two boxes per print line. */
export function formatBoxLayout(numbers, sourceFileName, exportedAt, duplicateNumbers, layout) {
  const capacity = boxCapacity(layout);
  const count = boxSensorCount(numbers);
  const lines = [
    'Sensor Box Layout',
    'Source file: ' + (sourceFileName || 'Unknown source file'),
    'Exported at: ' + exportedAt.toISOString(),
    'Total sensors: ' + count,
    'Duplicate sensors ignored: ' + (duplicateNumbers.length ? duplicateNumbers.join(', ') : 'None'),
    'Box capacity: ' + capacity + ' sensors (' + boxLayoutDescription(layout) + ')',
    'Orientation: vertical box, rows increase from left to right',
    'Print layout: 2 boxes per line',
    ''
  ];
  if (numbers.length !== count) lines.splice(5, 0, 'Numbered slots: ' + numbers.length);
  const boxCount = Math.ceil(numbers.length / capacity);
  blocksInPrintRows(lines, Array.from({ length: boxCount }, (_, box) => singleBoxBlock(numbers, box, layout, capacity)));
  return lines.join('\n');
}

/** One label per box: first and last sensor, count, layout. */
export function formatBoxLabels(numbers, sourceFileName, exportedAt, layout) {
  const capacity = boxCapacity(layout);
  const lines = ['Printable Box Labels', 'Source file: ' + (sourceFileName || 'Unknown source file'), 'Exported at: ' + exportedAt.toISOString(), ''];
  const boxCount = Math.ceil(numbers.length / capacity);
  for (let box = 0; box < boxCount; box += 1) {
    const present = numbers.slice(box * capacity, (box + 1) * capacity).filter(Boolean);
    lines.push('================================', 'BOX ' + (box + 1),
      'Sensors: ' + (present[0] || '------') + ' - ' + (present[present.length - 1] || '------'),
      'Count: ' + present.length + ' / ' + capacity, 'Rows: ' + boxLayoutDescription(layout),
      '================================', '');
  }
  return lines.join('\n');
}

/** Index of a whole sensor number inside text (not part of a longer number), or -1. */
export function findWholeNumber(text, sensorId, from = 0) {
  const digit = (char) => char >= '0' && char <= '9';
  let index = text.indexOf(sensorId, from);
  while (index !== -1) {
    if (!digit(text[index - 1] || '') && !digit(text[index + sensorId.length] || '')) return index;
    index = text.indexOf(sensorId, index + 1);
  }
  return -1;
}

/* =====================================================================================================
   04 · Manual list: typed IDs in typed order, exported with a dated header
   ===================================================================================================== */

export function parseManualList(text) {
  const numbers = [];
  const seen = new Set();
  const duplicateNumbers = [];
  let invalidCount = 0;
  for (const token of String(text).split(/\s+/).filter(Boolean)) {
    if (!SENSOR_ID.test(token)) invalidCount += 1;
    else if (seen.has(token)) duplicateNumbers.push(token);
    else {
      seen.add(token);
      numbers.push(token);
    }
  }
  return { numbers, duplicateNumbers, invalidCount, duplicateCount: duplicateNumbers.length };
}

export function formatManualList(numbers, exportedAt, duplicateNumbers) {
  return ['Manual Sensor List', 'Created at: ' + exportedAt.toISOString(), 'Local time: ' + formatLocalDateTime(exportedAt),
    'Total sensors: ' + numbers.length, 'Duplicate sensors ignored: ' + (duplicateNumbers.length ? duplicateNumbers.join(', ') : 'None'),
    '', ...numbers].join('\n');
}

export const manualListFileName = (date) => 'manual_sensors_' + formatDateStamp(date) + '.txt';
