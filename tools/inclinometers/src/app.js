// Inclinometers: DOM wiring. Logic lives in core.js; shared helpers in shared/ui.js.
import {
  bindDropZone, createNode, debounce, downloadText, formatBytes, initTheme, setStatus, storageGet, storageSet
} from '../../../shared/ui.js';
import {
  DEFAULT_LAYOUT, DEFAULT_TRACKS, LAST_SLOT, LOG_MAX, REMIND_AFTER_MS, SENSOR_ID, SLOTS, SLOT_COUNT, TRACK_PALETTE, UNDO_MAX,
  boxCapacity, boxLayoutDescription, boxSensorCount, checkCapacityAdjustment, contrastColor, decodeText, describeBoxes,
  embedJson, emptyBox, emptyInventory, extractEmbeddedInventory, fileBaseName, filledCount, findBoxPlacement,
  findLegacyInventories, findSensor, findWholeNumber, formatBoxLabels, formatBoxLayout, formatLogTime, formatManualList,
  hasInventoryData, inventoryCsv, inventoryFileBase, inventoryStats, inventoryTxt, manualListFileName, mergeLogs,
  normalizeInventory, normalizeTrackColors, parseBoxNumbers, parseManualList, parseSensorMapping, parseTrackColorImport,
  planTxtImport, removeSlot, searchInventory, searchLogLine, sessionLogText, trackColorFor
} from './core.js';

// The page exactly as it was loaded, before anything is rendered: "Save HTML with data" writes a copy of it
// with only the embedded-data block replaced, so the script and style hashes of the CSP stay valid.
const PRISTINE_PAGE = document.documentElement.cloneNode(true);

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const SETTINGS_KEY = 'surveyTools.inclinometers.settings';
const FINDER_KEY = 'surveyTools.inclinometers.finder';
const TRACKS_KEY = 'surveyTools.inclinometers.tracks';
const BOXES_KEY = 'surveyTools.inclinometers.boxes';
const MANUAL_KEY = 'surveyTools.inclinometers.manual';
const RESULTS_SHOWN = 30;

const byId = (id) => document.getElementById(id);
const plural = (count, word) => count + ' ' + (count === 1 ? word : /x$/.test(word) ? word + 'es' : /[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies' : word + 's');

/* ---------- small UI kit: dialog, toast, safe storage ---------- */

let dialogFinish = null;

/** Modal question. Buttons: [{ label, value, kind }]. With input, a truthy button returns the typed text. */
function ask({ title, text = '', buttons, input = null }) {
  const dialog = byId('dialog');
  const field = byId('dialogInput');
  byId('dialogTitle').textContent = title;
  byId('dialogText').textContent = text;
  field.hidden = input === null;
  field.value = input ?? '';
  const row = byId('dialogButtons');
  row.replaceChildren();
  return new Promise((resolve) => {
    dialogFinish = (value) => {
      dialogFinish = null;
      if (dialog.open) dialog.close();
      resolve(input !== null && value ? field.value.trim() : value);
    };
    for (const button of buttons) {
      const node = createNode('button', 'button' + (button.kind ? ' ' + button.kind : ''), button.label);
      node.type = 'button';
      node.dataset.value = String(button.value);
      node.addEventListener('click', () => dialogFinish?.(button.value));
      row.append(node);
    }
    dialog.showModal();
    (input !== null ? field : row.querySelector('.primary, .danger') ?? row.lastElementChild)?.focus();
  });
}
byId('dialog').addEventListener('cancel', (event) => {
  event.preventDefault();
  dialogFinish?.(null);
});
byId('dialogInput').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    dialogFinish?.(true);
  }
});

const confirmAction = (title, text, label, kind = 'primary') =>
  ask({ title, text, buttons: [{ label: 'Cancel', value: null }, { label, value: true, kind }] }).then(Boolean);

let toastTimer;
/** Short note at the bottom; with undo, a button that reverts the last inventory change. */
function toast(message, withUndo = false) {
  const node = byId('toast');
  node.replaceChildren(createNode('span', '', message));
  if (withUndo) {
    const button = createNode('button', 'button small', '↶ Undo');
    button.type = 'button';
    button.addEventListener('click', () => {
      node.classList.remove('on');
      undo();
    });
    node.append(button);
  }
  node.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('on'), withUndo ? 6000 : 2500);
}

/** localStorage write that reports failure (full or blocked storage). */
function persist(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

async function readTextFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error(file.name + ' is ' + formatBytes(file.size) + '; the limit is ' + formatBytes(MAX_FILE_BYTES) + '.');
  return decodeText(new Uint8Array(await file.arrayBuffer()));
}

/* ---------- tabs ---------- */

const settings = { tab: 'inventory', layout: { ...DEFAULT_LAYOUT }, numbered: true, ...storageGet(SETTINGS_KEY, {}) };
const tabs = [...document.querySelectorAll('.tab[data-tab]')];

function showTab(name, focus = false) {
  if (!tabs.some((tab) => tab.dataset.tab === name)) name = 'inventory';
  for (const tab of tabs) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId('panel-' + tab.dataset.tab).hidden = !selected;
    if (selected && focus) tab.focus();
  }
  settings.tab = name;
  storageSet(SETTINGS_KEY, settings);
}
tabs.forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.tab)));
document.querySelector('.tabs').addEventListener('keydown', (event) => {
  const index = tabs.findIndex((tab) => tab.dataset.tab === settings.tab);
  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  showTab(tabs[(next + tabs.length) % tabs.length].dataset.tab, true);
});

/* =====================================================================================================
   01 · Inventory
   ===================================================================================================== */

function readEmbedded() {
  try {
    const data = JSON.parse(byId('embedded-data').textContent);
    return data ? normalizeInventory(data) : null;
  } catch {
    return null;
  }
}

// Each saved page keeps its own browser storage, keyed by the gateway inside it (as in the 1.x page):
// a page saved for gateway 27xxx never overwrites the inventory of another saved page.
const EMBEDDED = readEmbedded();
const INV_KEY = 'surveyTools.inclinometers.inventory:' + (EMBEDDED?.gateway || '-');
const UNDO_KEY = INV_KEY + ':undo';
const META_KEY = INV_KEY + ':meta';

function loadInventory() {
  const stored = storageGet(INV_KEY, null);
  if (stored) {
    try {
      return normalizeInventory(stored, EMBEDDED?.gateway);
    } catch {
      // Damaged entry: fall back to the page data.
    }
  }
  return EMBEDDED ? structuredClone(EMBEDDED) : emptyInventory();
}

let inventory = loadInventory();
let undoStack = (storageGet(UNDO_KEY, []) || []).filter((step) => step && step.label && step.snap && Array.isArray(step.snap.boxes));
let meta = { lastBackup: null, dirtySince: null, ...(storageGet(META_KEY, {}) || {}) };
let saveWarned = false;

const inv = {
  cards: byId('cards'),
  gateway: byId('gateway'),
  search: byId('invSearch'),
  results: byId('invResults'),
  undo: byId('undo'),
  backup: byId('backup'),
  note: byId('note')
};

const snapshot = () => structuredClone({ gateway: inventory.gateway, boxes: inventory.boxes, note: inventory.note });
const gatewayLabel = () => inventory.gateway || 'not set';

function saveInventory(markChanged = true) {
  if (persist(INV_KEY, inventory)) saveWarned = false;
  else if (!saveWarned) {
    saveWarned = true;
    setStatus('This browser refused to store the inventory. Save a JSON backup or HTML with data now.', 'error');
  }
  if (markChanged && !meta.dirtySince) {
    meta.dirtySince = new Date().toISOString();
    persist(META_KEY, meta);
    renderBackup();
  }
  renderStats();
}

function markBackedUp() {
  meta = { lastBackup: new Date().toISOString(), dirtySince: null };
  persist(META_KEY, meta);
  renderBackup();
}

function addLog(message) {
  inventory.log.push({ t: new Date().toISOString(), msg: message });
  if (inventory.log.length > LOG_MAX) inventory.log.splice(0, inventory.log.length - LOG_MAX);
  renderLog();
}

function pushUndo(label, snap = snapshot()) {
  undoStack.push({ label, snap });
  if (undoStack.length > UNDO_MAX) undoStack.splice(0, undoStack.length - UNDO_MAX);
  persist(UNDO_KEY, undoStack);
  updateUndoButton();
}

function updateUndoButton() {
  const last = undoStack[undoStack.length - 1];
  inv.undo.disabled = !last;
  inv.undo.title = last ? 'Undo: ' + last.label : 'Nothing to undo';
}

/** An undoable change: remember → change → log → save → redraw. */
function commit(label, mutate) {
  pushUndo(label);
  mutate();
  addLog(label);
  saveInventory();
  renderInventory();
}

function undo() {
  const step = undoStack.pop();
  if (!step) {
    toast('Nothing to undo');
    return;
  }
  persist(UNDO_KEY, undoStack);
  let restored;
  try {
    restored = normalizeInventory(step.snap, inventory.gateway);
  } catch {
    updateUndoButton();
    toast('That undo step was damaged and was skipped');
    return;
  }
  Object.assign(inventory, { gateway: restored.gateway, boxes: restored.boxes, note: restored.note });
  addLog('Undo: ' + step.label);
  saveInventory();
  renderInventory();
  setStatus('Undone: ' + step.label, 'info');
}

/* ---------- rendering ---------- */

function decorateInputs() {
  const inputs = [...inv.cards.querySelectorAll('input[data-sensor]')];
  const counts = new Map();
  inputs.forEach((input) => {
    const value = input.value.trim();
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  });
  for (const input of inputs) {
    const value = input.value.trim();
    const duplicate = Boolean(value) && counts.get(value) > 1;
    const odd = Boolean(value) && !SENSOR_ID.test(value);
    input.classList.toggle('dup', duplicate);
    input.classList.toggle('odd', odd && !duplicate);
    input.title = duplicate ? 'Duplicate sensor ID' : odd ? 'Unusual format: expected 5–6 digits' : '';
  }
}

function renderStats() {
  const stats = inventoryStats(inventory);
  byId('statWorking').textContent = stats.active;
  byId('statSpares').textContent = stats.spares;
  byId('statBoxes').textContent = stats.boxes;
  byId('statProblems').textContent = stats.duplicates.length + stats.odd.length;
  byId('statProblems').parentElement.classList.toggle('alert', stats.duplicates.length + stats.odd.length > 0);
  const parts = ['Gateway ' + gatewayLabel(), 'total ' + stats.total + ' sensors'];
  if (stats.duplicates.length) parts.push('duplicate IDs: ' + stats.duplicates.join(', '));
  if (stats.odd.length) parts.push('check format: ' + stats.odd.join(', '));
  byId('overview').textContent = parts.join(' · ');
  decorateInputs();
  inv.cards.querySelectorAll('[data-count]').forEach((node) => {
    const box = inventory.boxes[Number(node.dataset.count)];
    if (box) node.textContent = filledCount(box) + '/' + SLOT_COUNT;
  });
  runSearch();
}

function renderBackup() {
  const box = inv.backup;
  box.replaceChildren();
  box.className = 'notice';
  const last = meta.lastBackup ? 'last backup ' + formatLogTime(meta.lastBackup) : 'no backup made yet';
  if (!meta.dirtySince) {
    box.hidden = !meta.lastBackup;
    box.classList.add('ok');
    box.textContent = '✓ All changes backed up (' + last + ').';
    return;
  }
  box.hidden = false;
  if (Date.now() - Date.parse(meta.dirtySince) < REMIND_AFTER_MS) {
    box.textContent = 'Changes since ' + formatLogTime(meta.dirtySince) + ' are not backed up yet (' + last + ').';
    return;
  }
  box.classList.add('warn');
  const json = createNode('button', 'button small', 'Backup JSON');
  json.type = 'button';
  json.addEventListener('click', exportJson);
  const html = createNode('button', 'button small', 'Save HTML');
  html.type = 'button';
  html.addEventListener('click', exportHtml);
  box.append(createNode('span', '', '⚠ Changes since ' + formatLogTime(meta.dirtySince) + ' are not backed up. Phone browsers can clear stored data — save a backup now. '), json, html);
}

function renderLog() {
  byId('logCount').textContent = inventory.log.length;
  const list = byId('logList');
  if (!inventory.log.length) {
    list.replaceChildren(createNode('li', 'muted', 'No changes recorded yet.'));
    return;
  }
  list.replaceChildren(...inventory.log.slice().reverse().map((entry) => {
    const item = createNode('li');
    const time = createNode('time', '', formatLogTime(entry.t));
    time.dateTime = entry.t;
    item.append(time, entry.msg);
    return item;
  }));
}

/** Typed edits become one undo step and one log entry when the field is left (change event). */
function bindSensorInput(input, { id, label, get, set }) {
  let before = null;
  let beforeValue = '';
  Object.assign(input, { type: 'text', inputMode: 'numeric', autocomplete: 'off', enterKeyHint: 'next', id, value: get() });
  input.dataset.sensor = '';
  input.setAttribute('aria-label', label);
  input.addEventListener('focus', () => {
    before = snapshot();
    beforeValue = get();
  });
  input.addEventListener('input', () => {
    // A field can receive input without a focus event (autofill, some keyboards): remember the state now.
    if (!before) {
      before = snapshot();
      beforeValue = get();
    }
    set(input.value.trim());
    saveInventory();
  });
  input.addEventListener('change', () => {
    const now = get();
    if (before && now !== beforeValue) {
      const message = label + ': ' + (beforeValue || 'empty') + ' → ' + (now || 'empty');
      pushUndo(message, before);
      addLog(message);
      saveInventory();
    }
    before = snapshot();
    beforeValue = now;
  });
}

function actionButton(label, className, onClick, title = '') {
  const button = createNode('button', className, label);
  button.type = 'button';
  if (title) button.title = title;
  button.addEventListener('click', onClick);
  return button;
}

function renderInventory() {
  inv.cards.replaceChildren();
  if (!inventory.boxes.length) {
    const empty = createNode('div', 'empty-state');
    empty.append(createNode('p', '', 'No boxes yet.'), createNode('p', 'muted', 'Add a box, import a TXT list of sensor IDs, or import a JSON backup or a saved HTML page.'));
    inv.cards.append(empty);
  }
  inventory.boxes.forEach((box, boxIndex) => {
    const card = createNode('section', 'panel box-card');
    card.setAttribute('aria-label', box.name);
    const head = createNode('header', 'panel-head');
    const count = createNode('span', 'tag', filledCount(box) + '/' + SLOT_COUNT);
    count.dataset.count = String(boxIndex);
    head.append(createNode('h2', '', box.name), count);
    const tools = createNode('div', 'chips push');
    tools.append(
      actionButton('Rename', 'button ghost small', () => renameBox(boxIndex)),
      actionButton('Delete', 'button danger small', () => deleteBox(boxIndex))
    );
    head.append(tools);
    card.append(head);

    const grid = createNode('div', 'sensor-grid');
    SLOTS.forEach((slot, slotIndex) => {
      const line = createNode('div', 'slot');
      const number = actionButton(String(slot), 'slot-number', () => removeSensor(boxIndex, slotIndex), 'Remove the sensor at slot ' + slot + ' and move the following sensors up');
      number.setAttribute('aria-label', 'Remove sensor in ' + box.name + ', slot ' + slot);
      const input = createNode('input');
      bindSensorInput(input, {
        id: 'b' + boxIndex + 's' + slot, label: box.name + ', slot ' + slot,
        get: () => box.numbers[slotIndex], set: (value) => { box.numbers[slotIndex] = value; }
      });
      line.append(number, input);
      grid.append(line);
    });
    card.append(grid);

    const spare = createNode('div', 'slot spare');
    const spareLabel = createNode('label', 'slot-number', 'R');
    spareLabel.title = 'Spare';
    const spareInput = createNode('input');
    bindSensorInput(spareInput, {
      id: 'b' + boxIndex + 'r', label: box.name + ', spare',
      get: () => box.reserve, set: (value) => { box.reserve = value; }
    });
    spareLabel.htmlFor = spareInput.id;
    spare.append(spareLabel, spareInput, createNode('span', 'muted', 'spare'));
    card.append(spare);
    inv.cards.append(card);
  });

  inv.note.value = inventory.note;
  if (document.activeElement !== inv.gateway) inv.gateway.value = inventory.gateway;
  document.title = (inventory.gateway ? 'Inventory ' + inventory.gateway + ' · ' : '') + 'Inclinometers';
  updateUndoButton();
  renderStats();
  renderLegacyOffer();
}

/* ---------- box and slot actions ---------- */

async function removeSensor(boxIndex, slotIndex) {
  const box = inventory.boxes[boxIndex];
  const slot = SLOTS[slotIndex];
  const removed = box.numbers[slotIndex];
  if (!removed) {
    toast('Slot ' + slot + ' is already empty');
    return;
  }
  const ok = await confirmAction('Remove sensor ' + removed + '?',
    box.name + ', slot ' + slot + '. Every sensor after it moves up one slot; slot ' + LAST_SLOT + ' becomes empty. The spare stays.', 'Remove', 'danger');
  if (!ok) return;
  commit('Removed sensor ' + removed + ' from ' + box.name + ', slot ' + slot, () => removeSlot(box, slotIndex));
  toast('Sensor ' + removed + ' removed from ' + box.name, true);
}

async function renameBox(boxIndex) {
  const box = inventory.boxes[boxIndex];
  const name = await ask({ title: 'Rename box', text: 'New name for ' + box.name + ':', input: box.name,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Rename', value: true, kind: 'primary' }] });
  if (name === null) return;
  if (!name) {
    toast('Box name cannot be empty');
    return;
  }
  if (name === box.name) return;
  commit('Renamed ' + box.name + ' → ' + name, () => { box.name = name; });
}

async function deleteBox(boxIndex) {
  const box = inventory.boxes[boxIndex];
  const ok = await confirmAction('Delete ' + box.name + '?', 'The box and its ' + plural(filledCount(box), 'sensor') + (box.reserve ? ' and spare' : '') + ' are removed. You can undo this.', 'Delete', 'danger');
  if (!ok) return;
  commit('Deleted ' + box.name + ' (' + plural(filledCount(box), 'sensor') + (box.reserve ? ' + spare' : '') + ')', () => inventory.boxes.splice(boxIndex, 1));
  toast(box.name + ' deleted', true);
}

byId('addBox').addEventListener('click', () => {
  const number = inventory.boxes.length + 1;
  commit('Added Box ' + number, () => inventory.boxes.push(emptyBox(number)));
  inv.cards.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  inv.cards.lastElementChild?.querySelector('input')?.focus({ preventScroll: true });
  setStatus('Box ' + number + ' added. Type the sensor IDs; Enter moves to the next slot.', 'success');
});

inv.undo.addEventListener('click', undo);

// Enter moves to the next sensor field (fast entry on a phone keyboard).
inv.cards.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || !event.target.matches('input[data-sensor]')) return;
  event.preventDefault();
  const all = [...inv.cards.querySelectorAll('input[data-sensor]')];
  const next = all[all.indexOf(event.target) + 1];
  if (next) next.focus();
  else event.target.blur();
});

inv.note.addEventListener('input', () => {
  inventory.note = inv.note.value;
  saveInventory();
});

inv.gateway.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') inv.gateway.blur();
});
inv.gateway.addEventListener('change', () => {
  const value = inv.gateway.value.trim();
  if (value === inventory.gateway) return;
  commit('Gateway ID changed ' + gatewayLabel() + ' → ' + (value || 'not set'), () => { inventory.gateway = value; });
  toast('Gateway set to ' + gatewayLabel(), true);
});

/* ---------- search ---------- */

let resultsOpen = false;

function runSearch() {
  const query = inv.search.value.trim();
  inv.cards.querySelectorAll('input.hit').forEach((input) => input.classList.remove('hit'));
  inv.results.replaceChildren();
  inv.results.hidden = !query || !resultsOpen;
  if (!query) return;
  const hits = searchInventory(inventory, query);
  for (const hit of hits) byId(fieldId(hit))?.classList.add('hit');
  if (!hits.length) {
    inv.results.append(createNode('div', 'none', 'No sensor matches “' + query + '”'));
    return;
  }
  for (const hit of hits.slice(0, RESULTS_SHOWN)) {
    const row = actionButton('', 'result-row', () => jumpTo(fieldId(hit)));
    row.append(createNode('strong', 'mono', hit.value), createNode('span', '', hit.where));
    inv.results.append(row);
  }
  if (hits.length > RESULTS_SHOWN) inv.results.append(createNode('div', 'none', '…and ' + (hits.length - RESULTS_SHOWN) + ' more. Type more digits to narrow down.'));
}

const fieldId = (hit) => 'b' + hit.box + (hit.slot === 'R' ? 'r' : 's' + hit.slot);

function jumpTo(id) {
  const input = byId(id);
  if (!input) return;
  resultsOpen = false;
  inv.results.hidden = true;
  inv.search.blur();
  input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  input.classList.remove('flash');
  void input.offsetWidth; // restart the animation
  input.classList.add('flash');
}

inv.search.addEventListener('input', () => {
  resultsOpen = true;
  runSearch();
});
inv.search.addEventListener('focus', () => {
  resultsOpen = true;
  runSearch();
});
inv.search.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    inv.search.value = '';
    resultsOpen = false;
    runSearch();
  }
  if (event.key === 'Enter') inv.results.querySelector('button')?.click();
});
document.addEventListener('click', (event) => {
  if (resultsOpen && !byId('searchBar').contains(event.target)) {
    resultsOpen = false;
    inv.results.hidden = true;
  }
});

/* ---------- export ---------- */

function exportJson() {
  addLog('JSON backup saved');
  downloadText(JSON.stringify(inventory, null, 2), inventoryFileBase(inventory.gateway) + '.json', 'application/json;charset=utf-8');
  saveInventory(false);
  markBackedUp();
  setStatus('JSON backup saved: ' + inventoryFileBase(inventory.gateway) + '.json', 'success');
}

function exportHtml() {
  addLog('HTML file with data saved');
  const page = PRISTINE_PAGE.cloneNode(true);
  page.querySelector('#embedded-data').textContent = embedJson(inventory);
  page.querySelector('title').textContent = (inventory.gateway ? 'Inventory ' + inventory.gateway + ' · ' : '') + 'Inclinometers';
  downloadText('<!doctype html>\n' + page.outerHTML + '\n', inventoryFileBase(inventory.gateway) + '.html', 'text/html;charset=utf-8');
  saveInventory(false);
  markBackedUp();
  setStatus('Saved ' + inventoryFileBase(inventory.gateway) + '.html: this page with the current inventory inside. Open it on any device.', 'success');
}

byId('exportJson').addEventListener('click', exportJson);
byId('exportHtml').addEventListener('click', exportHtml);
byId('exportCsv').addEventListener('click', () => {
  downloadText(inventoryCsv(inventory), inventoryFileBase(inventory.gateway) + '.csv', 'text/csv;charset=utf-8');
  setStatus('CSV exported (semicolon-separated, opens in Excel).', 'success');
});
byId('exportTxt').addEventListener('click', () => {
  downloadText(inventoryTxt(inventory), inventoryFileBase(inventory.gateway) + '.txt');
  setStatus('TXT exported.', 'success');
});
byId('print').addEventListener('click', () => window.print());

/* ---------- import ---------- */

async function importInventory(source, data) {
  const ok = await confirmAction('Replace the inventory?', 'Imported from ' + source + ': gateway ' + (data.gateway || 'not set') + ', ' + plural(data.boxes.length, 'box') + ', ' + plural(inventoryStats(data).total, 'sensor') + '. The current inventory is replaced; you can undo this.', 'Replace');
  if (!ok) return;
  commit('Imported ' + source + ' (gateway ' + (data.gateway || 'not set') + ', ' + plural(data.boxes.length, 'box') + ')', () => {
    Object.assign(inventory, { gateway: data.gateway, boxes: data.boxes, note: data.note, log: mergeLogs(inventory.log, data.log) });
  });
  setStatus('Imported ' + source + ': ' + plural(data.boxes.length, 'box') + '.', 'success');
  toast('Inventory imported', true);
}

async function importTxt(fileName, text) {
  const plan = planTxtImport(inventory, text);
  if (!plan.ids.length) throw new Error('No 5–6 digit sensor IDs found in ' + fileName + '.');
  const info = [
    plan.ids.length + ' valid sensor IDs, sorted ascending.',
    plan.dupCount ? 'Duplicates removed: ' + plan.dupCount + '.' : '',
    plan.ignored.length ? 'Ignored (not 5–6 digits): ' + plan.ignored.slice(0, 8).join(', ') + (plan.ignored.length > 8 ? ' … +' + (plan.ignored.length - 8) : '') + '.' : '',
    plan.gatewaySkipped ? 'Gateway number ' + plan.gateway + ' was not used as a sensor.' : '',
    plan.gatewayChanged ? 'Gateway from the file: ' + plan.gateway + '.' : ''
  ].filter(Boolean).join(' ');
  const ignoredNote = plan.ignored.length ? '; ignored: ' + plan.ignored.slice(0, 8).join(', ') + (plan.ignored.length > 8 ? ' …' : '') : '';
  const buttons = [{ label: 'Cancel', value: null }];
  if (hasInventoryData(inventory)) buttons.push({ label: 'Add ' + plural(plan.appendBoxes.length, 'new box'), value: 'append' });
  buttons.push({ label: hasInventoryData(inventory) ? 'Replace all boxes' : 'Import', value: 'replace', kind: hasInventoryData(inventory) ? 'danger' : 'primary' });
  const text2 = info + ' Replace: ' + describeBoxes(plan.replaceBoxes, plan.ids.length) +
    (hasInventoryData(inventory) ? ' Add: only the ' + plural(plan.fresh.length, 'ID') + ' not in the inventory yet, as new boxes after the existing ones.' : '');
  const choice = await ask({ title: 'Import ' + fileName, text: text2, buttons });
  if (choice === 'replace') {
    commit('Imported ' + fileName + ': ' + plan.ids.length + ' sensors → ' + plural(plan.replaceBoxes.length, 'box') + ' (replaced' + ignoredNote + ')', () => {
      inventory.gateway = plan.gateway;
      inventory.boxes = plan.replaceBoxes;
    });
    setStatus('Imported ' + plural(plan.ids.length, 'sensor') + ' into ' + plural(plan.replaceBoxes.length, 'box') + '.', 'success');
    toast('Imported ' + plan.ids.length + ' sensors', true);
  } else if (choice === 'append') {
    if (!plan.fresh.length) {
      setStatus('All sensor IDs from ' + fileName + ' are already in the inventory. Nothing added.', 'warning');
      return;
    }
    const firstNew = inventory.boxes.length;
    commit('Imported ' + fileName + ': ' + plan.fresh.length + ' sensors → ' + plural(plan.appendBoxes.length, 'new box') + ' (added' + ignoredNote + ')', () => {
      inventory.boxes.push(...plan.appendBoxes);
    });
    setStatus('Added ' + plural(plan.appendBoxes.length, 'box') + ' with ' + plural(plan.fresh.length, 'sensor') + '; ' + (plan.ids.length - plan.fresh.length) + ' already present.', 'success');
    toast('Added ' + plan.appendBoxes.length + ' boxes', true);
    inv.cards.children[firstNew]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function importInventoryFile(files) {
  const file = files[0];
  try {
    const text = await readTextFile(file);
    if (/\.html?$/i.test(file.name) || /^\s*<!doctype html/i.test(text)) {
      const data = extractEmbeddedInventory(text);
      if (!data) throw new Error(file.name + ' contains no saved inventory.');
      await importInventory(file.name, data);
    } else if (/\.json$/i.test(file.name) || /^\s*\{/.test(text)) {
      await importInventory(file.name, normalizeInventory(JSON.parse(text), inventory.gateway));
    } else {
      await importTxt(file.name, text);
    }
  } catch (error) {
    setStatus('Import failed: ' + error.message, 'error');
  }
}
bindDropZone(byId('invDrop'), byId('invFile'), importInventoryFile);

/* ---------- migration from the 1.x page (same browser) ---------- */

function renderLegacyOffer() {
  const box = byId('legacyBox');
  box.replaceChildren();
  let found = [];
  if (!hasInventoryData(inventory)) {
    try {
      found = findLegacyInventories({ keys: Object.keys(localStorage), get: (key) => localStorage.getItem(key) });
    } catch {
      found = [];
    }
  }
  box.hidden = !found.length;
  if (!found.length) return;
  box.append(createNode('span', '', 'An inventory from the old Sensor Inventory page is stored in this browser: '));
  for (const entry of found) {
    const stats = inventoryStats(entry.inventory);
    box.append(actionButton('Load gateway ' + (entry.inventory.gateway || '?') + ' · ' + plural(stats.boxes, 'box') + ' · ' + stats.total + ' sensors', 'button small', () => {
      importInventory('the old page (' + entry.key + ')', structuredClone(entry.inventory));
    }));
  }
}

/* ---------- log, new project, restore ---------- */

byId('clearLog').addEventListener('click', async () => {
  if (!await confirmAction('Clear the change log?', 'All ' + plural(inventory.log.length, 'entry') + ' are removed. This cannot be undone.', 'Clear log', 'danger')) return;
  inventory.log = [];
  renderLog();
  saveInventory();
});

byId('newProject').addEventListener('click', async () => {
  const gateway = await ask({ title: 'New project', text: 'Gateway ID for the new project:', input: '',
    buttons: [{ label: 'Cancel', value: null }, { label: 'Next', value: true, kind: 'primary' }] });
  if (gateway === null) return;
  if (!gateway) {
    toast('Gateway ID cannot be empty');
    return;
  }
  const ok = await confirmAction('Start a new project for gateway ' + gateway + '?', 'A JSON backup of the current inventory (gateway ' + gatewayLabel() + ') is downloaded first; then all boxes and the change log are cleared.', 'Back up and start', 'danger');
  if (!ok) return;
  const previous = gatewayLabel();
  exportJson();
  commit('Started a new project for gateway ' + gateway + ' (previous gateway ' + previous + ', backup downloaded)', () => {
    Object.assign(inventory, { gateway, boxes: [emptyBox(1)], note: '', log: [] });
  });
  setStatus('New project for gateway ' + gateway + '. The previous inventory was downloaded as JSON.', 'success');
});

byId('restoreFile').disabled = !EMBEDDED;
byId('restoreFile').title = EMBEDDED ? '' : 'This page has no saved inventory inside. Pages written by Save HTML with data have one.';
byId('restoreFile').addEventListener('click', async () => {
  if (!EMBEDDED) return;
  const ok = await confirmAction('Restore the data saved in this file?', 'Changes made in this browser since the file was saved are discarded (you can undo this).', 'Restore', 'danger');
  if (!ok) return;
  commit('Restored the data saved in this HTML file', () => {
    const data = structuredClone(EMBEDDED);
    Object.assign(inventory, { gateway: data.gateway, boxes: data.boxes, note: data.note });
  });
  toast('Data from this file restored', true);
});

setInterval(renderBackup, 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) renderBackup();
});

/* =====================================================================================================
   02 · Find sensor
   ===================================================================================================== */

const finder = { fileName: '', mapping: {}, found: [], log: [], ...storageGet(FINDER_KEY, {}) };
let tracks = normalizeTrackColors(storageGet(TRACKS_KEY, null)) ?? structuredClone(DEFAULT_TRACKS);
let logFileHandle = null;

const saveFinder = () => {
  if (!persist(FINDER_KEY, finder)) setStatus('This browser refused to store the search session; download the log regularly.', 'warning');
};
const saveTracks = () => storageSet(TRACKS_KEY, tracks);

function badge(text, color) {
  const node = createNode('span', 'sensor-badge', text);
  if (color) {
    node.style.background = color;
    node.style.color = contrastColor(color);
    node.style.borderColor = color;
  }
  return node;
}

function renderFinder() {
  const mapped = Object.keys(finder.mapping).length;
  const trackNames = new Set(Object.values(finder.mapping).map((location) => location.split(' ')[0].toUpperCase()));
  byId('mappingTag').textContent = mapped ? finder.fileName || 'mapping' : 'no mapping';
  byId('mappingTag').className = 'tag' + (mapped ? ' tag-p' : '');
  byId('statChecked').textContent = finder.found.length;
  byId('statMapped').textContent = mapped;
  byId('statSearches').textContent = finder.log.length;
  byId('statTracks').textContent = trackNames.size;
  const list = byId('checkedList');
  list.replaceChildren();
  for (const sensorId of finder.found) {
    const chip = badge(sensorId, trackColorFor(finder.mapping[sensorId], tracks));
    const button = createNode('button', 'chip-button');
    button.type = 'button';
    button.title = 'Show the location of ' + sensorId;
    button.append(chip);
    button.addEventListener('click', () => showLocation(sensorId, finder.mapping[sensorId]));
    list.append(button);
  }
  byId('downloadLog').disabled = !finder.log.length;
  byId('newSession').disabled = !finder.log.length && !finder.found.length;
  byId('logPreview').textContent = finder.log.length ? finder.log.slice(-8).reverse().join('\n') : 'No searches yet.';
  renderLogFileStatus();
}

function showLocation(sensorId, location, note = '') {
  const result = byId('finderResult');
  result.replaceChildren(createNode('span', 'muted mono', sensorId + ' → '), badge(location, trackColorFor(location, tracks)));
  if (note) result.append(createNode('p', 'result-note', note));
}

function showFinderMessage(message, type) {
  const result = byId('finderResult');
  result.replaceChildren(createNode('p', 'result-message ' + type, message));
}

async function loadMapping(files) {
  const file = files[0];
  try {
    const parsed = parseSensorMapping(await readTextFile(file));
    const count = Object.keys(parsed.mapping).length;
    if (!count) throw new Error('no "sensor location" lines in ' + file.name + '.');
    Object.assign(finder, { fileName: file.name, mapping: parsed.mapping, found: [] });
    saveFinder();
    renderFinder();
    byId('finderResult').replaceChildren();
    const missing = tracks.map((track) => track.name).filter((name) => !parsed.tracks.includes(name));
    const notes = [];
    if (parsed.duplicates.length) notes.push('repeated sensors kept once: ' + parsed.duplicates.join(', '));
    if (parsed.invalid) notes.push(plural(parsed.invalid, 'unreadable line') + ' skipped');
    if (missing.length) notes.push('tracks with a colour but not in this file: ' + missing.join(', ') + ' — check that this is the right mapping');
    setStatus('Mapping ' + file.name + ': ' + plural(count, 'sensor') + ' on ' + plural(parsed.tracks.length, 'track') + ' (' + parsed.tracks.join(', ') + ')' +
      (notes.length ? '. Note: ' + notes.join('; ') + '.' : '.'), notes.length ? 'warning' : 'success');
  } catch (error) {
    setStatus('Mapping not loaded: ' + error.message, 'error');
  }
}
bindDropZone(byId('mappingDrop'), byId('mappingFile'), loadMapping);

byId('finderForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const field = byId('finderInput');
  const input = field.value.trim();
  if (!SENSOR_ID.test(input)) {
    showFinderMessage('Enter a 5 or 6 digit sensor number.', 'error');
    return;
  }
  if (!Object.keys(finder.mapping).length) {
    showFinderMessage('Load a sensor mapping first.', 'error');
    return;
  }
  const lookup = findSensor(finder.mapping, input);
  const line = searchLogLine(lookup, input);
  finder.log.push(line);
  if (lookup.status === 'found') {
    const repeat = finder.found.includes(lookup.sensorId);
    if (!repeat) finder.found.push(lookup.sensorId);
    const via = lookup.sensorId !== input ? 'Found by its last digits.' : '';
    showLocation(lookup.sensorId, lookup.location, [repeat ? 'This sensor was already checked in this session.' : '', via].filter(Boolean).join(' '));
  } else if (lookup.status === 'ambiguous') {
    showFinderMessage(input + ' is ambiguous: ' + lookup.matches.map((match) => match.sensorId).join(', ') + '. Enter the full number.', 'warning');
  } else {
    showFinderMessage('Sensor ' + input + ' is not in the mapping.', 'error');
  }
  saveFinder();
  renderFinder();
  field.select();
  await appendToLogFile(line);
});

byId('finderClear').addEventListener('click', () => {
  byId('finderInput').value = '';
  byId('finderInput').focus();
});

byId('downloadLog').addEventListener('click', () => {
  downloadText(sessionLogText(finder.log, byId('operatorNotes').value), 'sensor_log.txt');
  setStatus('Session log downloaded (' + plural(finder.log.length, 'search') + ').', 'success');
});

byId('newSession').addEventListener('click', async () => {
  const ok = await confirmAction('Start a new session?', 'The checked list and ' + plural(finder.log.length, 'logged search') + ' are cleared. Download the session log first if you need it.', 'New session', 'danger');
  if (!ok) return;
  finder.found = [];
  finder.log = [];
  saveFinder();
  renderFinder();
  byId('finderResult').replaceChildren();
  setStatus('New search session started. The mapping stays loaded.', 'info');
});

/* ---------- optional persistent log file (Chromium: File System Access API) ---------- */

const logFileSupported = () => typeof window.showSaveFilePicker === 'function' && typeof navigator.brave === 'undefined';

function renderLogFileStatus() {
  const button = byId('chooseLogFile');
  button.disabled = !logFileSupported();
  byId('logFileStatus').textContent = !logFileSupported()
    ? 'This browser cannot write to a chosen file; use Download session log.'
    : logFileHandle ? 'Every search is also appended to ' + logFileHandle.name + '.' : 'Optional: choose a TXT file and every search line is appended to it.';
  button.textContent = logFileHandle ? 'Stop writing to file' : 'Write to a log file…';
}

byId('chooseLogFile').addEventListener('click', async () => {
  if (logFileHandle) {
    logFileHandle = null;
    renderLogFileStatus();
    return;
  }
  try {
    logFileHandle = await window.showSaveFilePicker({ suggestedName: 'sensor_log.txt', types: [{ description: 'Text files', accept: { 'text/plain': ['.txt'] } }] });
  } catch {
    logFileHandle = null;
  }
  renderLogFileStatus();
});

async function appendToLogFile(line) {
  if (!logFileHandle) return;
  try {
    const writable = await logFileHandle.createWritable({ keepExistingData: true });
    await writable.seek((await logFileHandle.getFile()).size);
    await writable.write(line + '\n');
    await writable.close();
  } catch {
    logFileHandle = null;
    renderLogFileStatus();
    setStatus('Writing to the log file failed (permission or file gone). The search stays in the session log.', 'warning');
  }
}

/* ---------- track colours ---------- */

function renderTracks() {
  const select = byId('trackColor');
  if (!select.options.length) {
    for (const [name, color] of TRACK_PALETTE) select.append(new Option(name, color));
  }
  const list = byId('trackList');
  list.replaceChildren();
  if (!tracks.length) list.append(createNode('span', 'muted', 'No track colours. Locations are shown in the neutral colour.'));
  for (const track of tracks) {
    const item = createNode('span', 'track-item');
    const remove = actionButton('✕', 'chip-remove', () => {
      tracks = tracks.filter((entry) => entry.name !== track.name);
      saveTracks();
      renderTracks();
      renderFinder();
    }, 'Remove ' + track.name);
    remove.setAttribute('aria-label', 'Remove track ' + track.name);
    item.append(badge(track.name, track.color), remove);
    list.append(item);
  }
}

byId('trackForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = byId('trackName').value.trim().toUpperCase();
  if (!name) return;
  const color = byId('trackColor').value;
  const existing = tracks.find((track) => track.name === name);
  if (existing) existing.color = color;
  else tracks.push({ name, color });
  saveTracks();
  renderTracks();
  renderFinder();
  byId('trackName').value = '';
  setStatus('Track ' + name + (existing ? ' updated.' : ' added.'), 'success');
});

byId('exportTracks').addEventListener('click', () => {
  downloadText(JSON.stringify({ exportedAt: new Date().toISOString(), trackColors: tracks }, null, 2), 'track_colors.json', 'application/json;charset=utf-8');
});
byId('importTracksBtn').addEventListener('click', () => byId('importTracks').click());
byId('importTracks').addEventListener('change', async () => {
  const file = byId('importTracks').files[0];
  byId('importTracks').value = '';
  if (!file) return;
  try {
    tracks = parseTrackColorImport(await readTextFile(file));
    saveTracks();
    renderTracks();
    renderFinder();
    setStatus('Imported ' + plural(tracks.length, 'track colour') + ' from ' + file.name + '.', 'success');
  } catch (error) {
    setStatus('Track colours not imported: ' + error.message, 'error');
  }
});
byId('resetTracks').addEventListener('click', async () => {
  if (!await confirmAction('Restore the default track colours?', 'U1, U2, N1 and N2 with their default colours replace the current list.', 'Restore defaults', 'danger')) return;
  tracks = structuredClone(DEFAULT_TRACKS);
  saveTracks();
  renderTracks();
  renderFinder();
});

/* =====================================================================================================
   03 · Box sorting
   ===================================================================================================== */

const boxSource = { fileName: '', text: '', ...storageGet(BOXES_KEY, {}) };
let boxPlan = null;
let boxHighlight = '';

function fillSelect(select, max, unit, value) {
  for (let count = 1; count <= max; count += 1) select.append(new Option(plural(count, unit), String(count)));
  select.value = String(value);
}

function currentLayout() {
  return settings.layout;
}

function renderBoxes() {
  const layout = currentLayout();
  const numbers = boxPlan?.numbers ?? [];
  const count = boxSensorCount(numbers);
  const capacity = boxCapacity(layout);
  byId('statBoxSensors').textContent = count;
  byId('statBoxCount').textContent = count ? Math.ceil(numbers.length / capacity) : 0;
  byId('statBoxCapacity').textContent = capacity;
  byId('statBoxIgnored').textContent = boxPlan ? boxPlan.invalidCount + boxPlan.duplicateCount + boxPlan.duplicatePositionCount : 0;
  byId('boxSource').textContent = boxSource.fileName;
  byId('exportLayout').disabled = !count;
  byId('exportLabels').disabled = !count;
  const summary = [];
  if (boxPlan && count) {
    summary.push(boxPlan.importMode === 'numbered positions' ? 'Numbered positions across ' + numbers.length + ' slots.' : 'Sorted ascending.');
    summary.push('Layout ' + boxLayoutDescription(layout) + '.');
    if (boxPlan.duplicateNumbers.length) summary.push('Duplicates ignored: ' + boxPlan.duplicateNumbers.join(', ') + '.');
    if (boxPlan.duplicatePositions.length) summary.push('Repeated positions ignored: ' + boxPlan.duplicatePositions.join(', ') + '.');
    if (boxPlan.missingPositionCount) summary.push('Empty numbered slots: ' + boxPlan.missingPositionCount + '.');
    if (boxPlan.invalidCount) summary.push(plural(boxPlan.invalidCount, 'value') + ' that are not sensor numbers ignored.');
  }
  byId('boxSummary').textContent = summary.join(' ');

  const preview = byId('boxPreview');
  preview.replaceChildren();
  if (!count) {
    preview.textContent = 'Load a list of sensor numbers to see the boxes.';
    return;
  }
  const text = formatBoxLayout(numbers, boxSource.fileName, new Date(), boxPlan.duplicateNumbers, layout);
  let first = null;
  let start = 0;
  let index = boxHighlight ? findWholeNumber(text, boxHighlight) : -1;
  while (index !== -1) {
    preview.append(text.slice(start, index));
    const mark = createNode('mark', '', boxHighlight);
    first ??= mark;
    preview.append(mark);
    start = index + boxHighlight.length;
    index = findWholeNumber(text, boxHighlight, start);
  }
  preview.append(text.slice(start));
  first?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function parseBoxSource() {
  boxPlan = boxSource.text ? parseBoxNumbers(boxSource.text, settings.numbered) : null;
  boxHighlight = '';
  byId('boxResult').replaceChildren();
  renderBoxes();
}

async function loadBoxFile(files) {
  const file = files[0];
  try {
    const text = await readTextFile(file);
    Object.assign(boxSource, { fileName: file.name, text });
    if (!persist(BOXES_KEY, boxSource)) storageSet(BOXES_KEY, { fileName: '', text: '' });
    parseBoxSource();
    const count = boxSensorCount(boxPlan.numbers);
    setStatus(count ? 'Loaded ' + plural(count, 'sensor') + ' from ' + file.name + ' into ' + plural(Math.ceil(boxPlan.numbers.length / boxCapacity(currentLayout())), 'box') + '.' : 'No 5–6 digit sensor numbers found in ' + file.name + '.', count ? 'success' : 'warning');
  } catch (error) {
    setStatus('List not loaded: ' + error.message, 'error');
  }
}
bindDropZone(byId('boxDrop'), byId('boxFile'), loadBoxFile);

function updateLayout() {
  const rowCount = Number(byId('boxRowCount').value);
  const rowSize = Number(byId('boxRowSize').value);
  const checked = checkCapacityAdjustment(byId('boxAdjust').value, rowCount, rowSize);
  byId('boxAdjust').setAttribute('aria-invalid', String(Boolean(checked.error)));
  byId('boxAdjustHelp').textContent = checked.error ?? 'Use -1 or 1 to remove or add sensors in the last row of each box.';
  byId('boxAdjustHelp').classList.toggle('error-text', Boolean(checked.error));
  if (checked.error) return;
  settings.layout = { rowCount, rowSize, capacityAdjustment: checked.adjustment };
  storageSet(SETTINGS_KEY, settings);
  renderBoxes();
  if (boxHighlight) showBoxPlacement(boxHighlight);
}

function showBoxPlacement(input) {
  const result = byId('boxResult');
  const placement = findBoxPlacement(boxPlan?.numbers ?? [], input, currentLayout());
  boxHighlight = placement ? placement.sensorId : '';
  renderBoxes();
  if (!placement) {
    result.replaceChildren(createNode('p', 'result-message error', 'Sensor ' + input + ' is not in the loaded list.'));
    return;
  }
  const line = createNode('p', 'result-message ok');
  line.append(createNode('strong', 'mono', placement.sensorId), ' → Box ' + placement.box + ' · Row ' + placement.row + ' · Position ' + placement.position);
  result.replaceChildren(line);
}

byId('boxForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = byId('boxInput').value.trim();
  if (!SENSOR_ID.test(input)) {
    byId('boxResult').replaceChildren(createNode('p', 'result-message error', 'Enter a 5 or 6 digit sensor number.'));
    return;
  }
  if (!boxPlan || !boxSensorCount(boxPlan.numbers)) {
    byId('boxResult').replaceChildren(createNode('p', 'result-message error', 'Load a sensor number list first.'));
    return;
  }
  showBoxPlacement(input);
  byId('boxInput').select();
});
byId('boxClear').addEventListener('click', () => {
  byId('boxInput').value = '';
  boxHighlight = '';
  byId('boxResult').replaceChildren();
  renderBoxes();
  byId('boxInput').focus();
});
byId('boxRowCount').addEventListener('change', updateLayout);
byId('boxRowSize').addEventListener('change', updateLayout);
byId('boxAdjust').addEventListener('input', debounce(updateLayout, 250));
byId('boxNumbered').addEventListener('change', () => {
  settings.numbered = byId('boxNumbered').checked;
  storageSet(SETTINGS_KEY, settings);
  parseBoxSource();
});
byId('exportLayout').addEventListener('click', () => {
  downloadText(formatBoxLayout(boxPlan.numbers, boxSource.fileName, new Date(), boxPlan.duplicateNumbers, currentLayout()), fileBaseName(boxSource.fileName) + '_box_layout.txt');
  setStatus('Box layout exported.', 'success');
});
byId('exportLabels').addEventListener('click', () => {
  downloadText(formatBoxLabels(boxPlan.numbers, boxSource.fileName, new Date(), currentLayout()), fileBaseName(boxSource.fileName) + '_box_labels.txt');
  setStatus('Box labels exported.', 'success');
});

/* =====================================================================================================
   04 · Manual list
   ===================================================================================================== */

const manualList = byId('manualList');

function renderManual(message = '') {
  const parsed = parseManualList(manualList.value);
  byId('manualCount').textContent = parsed.numbers.length;
  byId('manualExport').disabled = !parsed.numbers.length;
  byId('manualUndo').disabled = !parsed.numbers.length;
  byId('manualReset').disabled = !manualList.value.trim();
  const ignored = [];
  if (parsed.invalidCount) ignored.push(plural(parsed.invalidCount, 'invalid value'));
  if (parsed.duplicateCount) ignored.push('duplicates ' + parsed.duplicateNumbers.join(', '));
  byId('manualStatus').textContent = message || (plural(parsed.numbers.length, 'sensor') + ' ready to export' + (ignored.length ? ' · ignored: ' + ignored.join(', ') : '') + '.');
  storageSet(MANUAL_KEY, manualList.value);
  return parsed;
}

function setManualNumbers(numbers) {
  manualList.value = numbers.join('\n');
}

byId('manualForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const field = byId('manualInput');
  const input = field.value.trim();
  if (!SENSOR_ID.test(input)) {
    renderManual('Enter a 5 or 6 digit sensor number.');
  } else {
    const parsed = parseManualList(manualList.value);
    if (parsed.numbers.includes(input)) {
      renderManual('Sensor ' + input + ' is already in the list.');
    } else {
      setManualNumbers([...parsed.numbers, input]);
      field.value = '';
      renderManual();
    }
  }
  field.focus();
});
byId('manualClear').addEventListener('click', () => {
  byId('manualInput').value = '';
  byId('manualInput').focus();
});
manualList.addEventListener('input', () => renderManual());
byId('manualUndo').addEventListener('click', () => {
  const parsed = parseManualList(manualList.value);
  parsed.numbers.pop();
  setManualNumbers(parsed.numbers);
  renderManual();
});
byId('manualReset').addEventListener('click', async () => {
  if (!await confirmAction('Clear the manual list?', 'All typed sensor numbers are removed.', 'Clear list', 'danger')) return;
  manualList.value = '';
  renderManual();
});
byId('manualExport').addEventListener('click', () => {
  const parsed = parseManualList(manualList.value);
  const now = new Date();
  downloadText(formatManualList(parsed.numbers, now, parsed.duplicateNumbers), manualListFileName(now));
  setStatus('Exported ' + manualListFileName(now) + ' with ' + plural(parsed.numbers.length, 'sensor') + '.', 'success');
});

/* ---------- start ---------- */

initTheme();
fillSelect(byId('boxRowCount'), 6, 'row', settings.layout.rowCount);
fillSelect(byId('boxRowSize'), 12, 'sensor', settings.layout.rowSize);
byId('boxAdjust').value = String(settings.layout.capacityAdjustment ?? 0);
byId('boxNumbered').checked = settings.numbered !== false;
manualList.value = storageGet(MANUAL_KEY, '') || '';
renderLog();
renderBackup();
renderInventory();
renderTracks();
renderFinder();
parseBoxSource();
renderManual();
showTab(settings.tab);
setStatus(EMBEDDED && !storageGet(INV_KEY, null)
  ? 'Inventory loaded from this file: gateway ' + gatewayLabel() + ', ' + plural(inventory.boxes.length, 'box') + '.'
  : inventory.boxes.length ? 'Inventory: gateway ' + gatewayLabel() + ', ' + plural(inventory.boxes.length, 'box') + '. Changes are saved in this browser.' : 'Ready. Start an inventory, load a sensor mapping, or sort a list into boxes.', 'info');
document.body.dataset.ready = 'true';
