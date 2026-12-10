import {
  DEFAULTS, LIMITS, TYPES, TYPE_LABELS, buildOutputs, defaultConfigs, downloadBase, duplicateRange, findDuplicateGroups,
  findRepeatedIds, formatDuplicateReport, formatRenameReport, isIpktFileName, isQuadroPrism, parseIpkt, parseNumber, planAll, previewName,
  schematic, validateTolerance
} from './core.js';
import { bindDropZone, createNode, debounce, downloadBlob, downloadText, formatBytes, initTheme, setStatus, storageGet, storageSet } from '../../../shared/ui.js';

/* app.js — wires the DOM to core.js. File content (Point IDs, names) is inserted with textContent only. */

const SETTINGS_KEY = 'surveyTools.ipkt-renamer.settings';
const MAX_PREVIEW_ROWS = 50;
const MAX_LIST_ITEMS = 25;

const $ = (id) => {
  const element = document.getElementById(id);
  if (!element) throw new Error('Required element not found: ' + id);
  return element;
};

const ui = Object.fromEntries([
  'applyPrefix', 'clearBtn', 'defaultPrefix', 'downloadDuplicates', 'downloadNormalized', 'downloadRenamed', 'downloadReport',
  'dropZone', 'duplicatesBox', 'duplicatesList', 'duplicatesSummary', 'errorsBox', 'errorsList', 'errorsSummary', 'fileInfo',
  'fileInput', 'groupList', 'groupSummary', 'groupsEmpty', 'infoLines', 'infoName', 'infoSize', 'lineEmpty', 'previewBody',
  'resultSummary', 'schematic', 'statBridges', 'statDuplicates', 'statGaps', 'statGroups', 'statRecords', 'statRenamed',
  'tolerance', 'warningsBox', 'warningsList', 'warningsSummary'
].map((id) => [id, $(id)]));

const state = {
  file: null,          // { name, size }
  bytes: null,         // Uint8Array of the source, never modified
  parsed: null,        // parseIpkt() result
  configs: new Map(),  // sourceGroup -> config
  plans: new Map(),
  outputs: null,       // buildOutputs() result, only when there are no errors
  errors: [],
  warnings: [],
  duplicates: [],
  tolerance: DEFAULTS.tolerance
};

const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
const reportDate = () => new Date().toLocaleString('en-GB', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short'
});

/* ---------- settings ---------- */

function loadSettings() {
  const saved = storageGet(SETTINGS_KEY, {});
  if (typeof saved?.defaultPrefix === 'string') ui.defaultPrefix.value = saved.defaultPrefix.slice(0, 20);
  if (validateTolerance(saved?.tolerance).valid) ui.tolerance.value = String(saved.tolerance);
}

function saveSettings() {
  const tolerance = validateTolerance(ui.tolerance.value);
  storageSet(SETTINGS_KEY, { defaultPrefix: ui.defaultPrefix.value.trim(), tolerance: tolerance.valid ? tolerance.tolerance : DEFAULTS.tolerance });
}

/* ---------- step 03: group cards ---------- */

function numberField(label, field, value, attributes = {}) {
  const wrapper = createNode('label', 'field', label);
  const input = createNode('input');
  input.type = 'text';
  input.inputMode = attributes.integer ? 'numeric' : 'decimal';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.dataset.field = field;
  input.value = String(value);
  wrapper.append(input);
  return wrapper;
}

function checkField(label, field, checked) {
  const wrapper = createNode('label', 'check');
  const input = createNode('input');
  input.type = 'checkbox';
  input.dataset.field = field;
  input.checked = checked;
  wrapper.append(input, document.createTextNode(label));
  return wrapper;
}

function renderGroups() {
  ui.groupList.textContent = '';
  const groups = state.parsed?.groups ?? [];
  ui.groupsEmpty.hidden = groups.length > 0;
  groups.forEach((group) => {
    const config = state.configs.get(group.sourceGroup);
    const card = createNode('article', 'group-card');
    card.dataset.group = group.sourceGroup;

    const head = createNode('header', 'group-head');
    const enabled = checkField('', 'enabled', config.enabled);
    enabled.title = 'Rename this group';
    const name = createNode('span', 'g-name', group.sourceGroup);
    enabled.append(name);
    head.append(enabled, createNode('span', 'g-meta', plural(group.count, 'record') + ' · ' + group.minIndex + '…' + group.maxIndex));
    if (group.isExplicitEx) head.append(createNode('span', 'tag tag-ex', 'EX'));
    head.append(createNode('span', 'g-preview'));
    card.append(head);

    const fields = createNode('div', 'group-fields');
    if (group.isExplicitEx) {
      fields.append(
        textField('Prefix', 'basePrefix', config.basePrefix),
        numberField('Bridge min, m', 'bridgeMinDistance', config.bridgeMinDistance)
      );
      card.append(fields, createNode('p', 'group-note', 'Placed by coordinates: 4 positions per MQ, 2 beside a bridge, one MQ reserved across it.'));
    } else {
      const typeLabel = createNode('label', 'field', 'Type');
      const select = createNode('select');
      select.dataset.field = 'type';
      TYPES.forEach((type) => {
        const option = createNode('option', '', type);
        option.title = TYPE_LABELS[type];
        option.value = type;
        select.append(option);
      });
      select.value = config.type;
      typeLabel.append(select);
      fields.append(
        typeLabel,
        numberField('Path no.', 'pathNumber', config.pathNumber, { integer: true }),
        textField('Prefix', 'basePrefix', config.basePrefix),
        numberField('Start MQ', 'startMq', config.startMq, { integer: true }),
        toggledField('Gaps · step, m', 'coordinateGapCheck', config.coordinateGapCheck, 'normalStep', config.normalStep),
        toggledField('Bridges · min, m', 'bridgeDetection', config.bridgeDetection, 'bridgeMinDistance', config.bridgeMinDistance),
        numberField('Approach max, m', 'bridgeApproachMax', config.bridgeApproachMax)
      );
      card.append(fields);
    }
    ui.groupList.append(card);
    updateCard(card);
  });
}

/** A number field whose label holds the checkbox that switches it on (gap check, bridges). */
function toggledField(label, toggle, checked, field, value) {
  const wrapper = createNode('div', 'field');
  const head = checkField(label, toggle, checked);
  head.classList.add('field-toggle');
  const input = numberField('', field, value).querySelector('input');
  input.setAttribute('aria-label', label.replace(/^.* · /, '').replace(', m', '') + ' (m)');
  wrapper.append(head, input);
  return wrapper;
}

function textField(label, field, value) {
  const wrapper = createNode('label', 'field', label);
  const input = createNode('input');
  input.type = 'text';
  input.maxLength = 20;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.dataset.field = field;
  input.value = value;
  wrapper.append(input);
  return wrapper;
}

/** Card look follows its config: type colour, disabled fields, preview, error border. */
function updateCard(card) {
  const group = state.parsed.groups.find((candidate) => candidate.sourceGroup === card.dataset.group);
  const config = state.configs.get(group.sourceGroup);
  card.dataset.type = group.isExplicitEx ? 'EX' : config.type;
  card.classList.toggle('off', !config.enabled);
  card.querySelector('.g-preview').textContent = previewName(group, config);
  card.querySelectorAll('.group-fields [data-field]').forEach((input) => {
    const field = input.dataset.field;
    input.disabled = !config.enabled ||
      ((field === 'normalStep' || field === 'bridgeDetection') && !config.coordinateGapCheck) ||
      ((field === 'bridgeMinDistance' || field === 'bridgeApproachMax') && !group.isExplicitEx && (!config.coordinateGapCheck || !config.bridgeDetection));
  });
}

function readField(input) {
  const field = input.dataset.field;
  if (input.type === 'checkbox') return input.checked;
  if (field === 'type' || field === 'basePrefix') return input.value.trim();
  const value = parseNumber(input.value);
  input.setAttribute('aria-invalid', String(Number.isNaN(value)));
  return value;
}

/* ---------- planning and output ---------- */

function recompute() {
  state.plans = new Map();
  state.outputs = null;
  state.errors = [];
  state.warnings = [];
  if (!state.parsed) return renderOutput();

  const { plans, errors } = planAll(state.parsed.groups, state.configs);
  state.plans = plans;
  state.errors = errors;
  for (const list of findRepeatedIds(state.parsed.groups)) {
    if (!state.configs.get(list[0].sourceGroup)?.enabled) continue;
    state.warnings.push(list[0].pointId + ' appears ' + list.length + ' times (lines ' + list.map((record) => record.lineNumber).join(', ') +
      '): all copies get the same new name.');
  }
  if (errors.length === 0) {
    try {
      state.outputs = buildOutputs(state.bytes, state.parsed.groups, plans);
    } catch (error) {
      state.errors.push(error.message);
    }
  }
  for (const card of ui.groupList.children) {
    const name = card.dataset.group;
    card.classList.toggle('invalid', state.errors.some((message) => message.startsWith(name + ':')));
  }
  renderSchematic();
  renderOutput();
}

const recomputeSoon = debounce(recompute, 200);

function renderSchematic() {
  ui.schematic.textContent = '';
  let shown = 0;
  state.plans.forEach((plan) => {
    if (!plan.group.isExplicitEx && plan.sections.length === 0) return;
    if (plan.group.isExplicitEx && !plan.exPlan) return;
    const line = schematic(plan);
    const block = createNode('div', 'schematic-group');
    const title = createNode('div', 'schematic-title');
    title.append(createNode('span', '', line.name), createNode('span', 'muted', line.summary));
    const row = createNode('div', 'mq-line');
    row.setAttribute('role', 'list');
    for (const node of line.nodes) {
      const chip = createNode('span', 'mq-node' + (node.missing ? ' missing' : '') + (node.bridge ? ' bridge' : ''), node.label);
      chip.title = node.title;
      chip.setAttribute('role', 'listitem');
      row.append(chip);
    }
    block.append(title, row);
    ui.schematic.append(block);
    shown += 1;
  });
  ui.lineEmpty.hidden = shown > 0;
}

function renderList(box, summary, list, title, items) {
  list.textContent = '';
  box.hidden = items.length === 0;
  if (!items.length) return;
  summary.textContent = title;
  items.slice(0, MAX_LIST_ITEMS).forEach((item) => list.append(createNode('li', '', item)));
  if (items.length > MAX_LIST_ITEMS) list.append(createNode('li', '', '… and ' + (items.length - MAX_LIST_ITEMS) + ' more'));
}

function renderDuplicates() {
  const groups = state.duplicates;
  const items = groups.map((group, index) => {
    const range = duplicateRange(group);
    return '#' + (index + 1) + ' ' + group.map((point) => point.pointId + ' (line ' + point.lineNumber + ')').join(' ↔ ') +
      ' · range Y ' + range.y.toFixed(3) + ' m, X ' + range.x.toFixed(3) + ' m';
  });
  renderList(ui.duplicatesBox, ui.duplicatesSummary, ui.duplicatesList,
    plural(groups.length, 'duplicate coordinate group') + ' within ' + state.tolerance + ' m — show details', items);
  ui.statDuplicates.textContent = String(groups.length);
  ui.statDuplicates.classList.toggle('warn', groups.length > 0);
}

function renderOutput() {
  const parsed = state.parsed;
  const outputs = state.outputs;
  const enabledGroups = parsed ? parsed.groups.filter((group) => state.configs.get(group.sourceGroup)?.enabled).length : 0;
  ui.statRecords.textContent = String(parsed?.records.length ?? 0);
  ui.statRenamed.textContent = String(outputs?.replacements.length ?? 0);
  ui.statGroups.textContent = parsed ? enabledGroups + '/' + parsed.groups.length : '0';
  ui.statGaps.textContent = String(outputs?.skippedMqs ?? 0);
  ui.statBridges.textContent = String(outputs?.bridgeCount ?? 0);
  ui.groupSummary.textContent = parsed ? plural(parsed.groups.length, 'group') + ' · ' + enabledGroups + ' enabled' : '';

  renderList(ui.errorsBox, ui.errorsSummary, ui.errorsList, plural(state.errors.length, 'problem') + ' to fix before download', state.errors);
  const notes = [...state.warnings];
  if (parsed?.skippedRecords) notes.push(plural(parsed.skippedRecords, 'line') + ' without a .<index> Point ID stay unchanged.');
  if (parsed?.invalidCoordinates) notes.push(plural(parsed.invalidCoordinates, 'YXZ line') + ' without valid Y/X are not part of the duplicate check.');
  renderList(ui.warningsBox, ui.warningsSummary, ui.warningsList, plural(notes.length, 'note'), notes);

  const ready = Boolean(outputs);
  ui.downloadRenamed.disabled = !ready;
  ui.downloadNormalized.disabled = !ready;
  ui.downloadReport.disabled = !ready;
  ui.downloadDuplicates.disabled = !parsed;
  ui.applyPrefix.disabled = !parsed;
  ui.clearBtn.disabled = !parsed;
  renderPreview();
  if (parsed) announce();
}

function renderPreview() {
  ui.previewBody.textContent = '';
  const message = (text, className = 'empty') => {
    const row = createNode('tr', className);
    const cell = createNode('td', '', text);
    cell.colSpan = 5;
    row.append(cell);
    ui.previewBody.append(row);
  };
  if (!state.parsed) {
    ui.resultSummary.textContent = 'No file loaded yet.';
    return message('Waiting for input…');
  }
  if (!state.outputs) {
    ui.resultSummary.textContent = 'Fix the problems above to see the new names.';
    return message('No output while there are problems.');
  }
  const { replacements } = state.outputs;
  const corrected = (item) => !item.plan.group.isExplicitEx && isQuadroPrism(item.plan.config.type, item.record.sourceIndex);
  replacements.slice(0, MAX_PREVIEW_ROWS).forEach((item) => {
    const row = createNode('tr');
    const isCorrected = corrected(item) && item.record.height !== null;
    row.append(
      createNode('td', '', String(item.record.lineNumber)),
      createNode('td', 'c-source', item.record.pointId),
      createNode('td', '', item.normalized),
      createNode('td', 'c-final', item.newName),
      createNode('td', isCorrected ? 'corrected' : '', item.record.height === null ? '—'
        : (item.record.height + (isCorrected ? DEFAULTS.heightOffset : 0)).toFixed(3) + (isCorrected ? ' (−0.04)' : ''))
    );
    ui.previewBody.append(row);
  });
  if (replacements.length > MAX_PREVIEW_ROWS) message('… ' + (replacements.length - MAX_PREVIEW_ROWS) + ' more row(s) in the download', 'more');
  ui.resultSummary.textContent = plural(replacements.length, 'record') + ' renamed · ' + plural(state.outputs.correctedHeights, 'height') + ' corrected.';
}

function announce() {
  const name = state.file.name;
  if (state.errors.length) {
    setStatus(name + ' — ' + plural(state.errors.length, 'problem') + ': ' + state.errors[0], 'error');
  } else if (state.outputs) {
    const extra = [];
    if (state.outputs.skippedMqs) extra.push(plural(state.outputs.skippedMqs, 'MQ') + ' reserved for gaps');
    if (state.outputs.bridgeCount) extra.push(plural(state.outputs.bridgeCount, 'bridge'));
    if (state.duplicates.length) extra.push(plural(state.duplicates.length, 'duplicate group'));
    if (state.warnings.length) extra.push(plural(state.warnings.length, 'note'));
    setStatus(name + ' — ' + plural(state.outputs.replacements.length, 'Point ID') + ' renamed' + (extra.length ? ' · ' + extra.join(' · ') : '') +
      '. Check the MQ line, then download.', state.duplicates.length || state.warnings.length ? 'warning' : 'success');
  }
}

/* ---------- step 01: file ---------- */

function runDuplicateCheck() {
  const tolerance = validateTolerance(ui.tolerance.value);
  ui.tolerance.setAttribute('aria-invalid', String(!tolerance.valid));
  if (!tolerance.valid) {
    setStatus(tolerance.message, 'error');
    return false;
  }
  state.tolerance = tolerance.tolerance;
  state.duplicates = state.parsed ? findDuplicateGroups(state.parsed.points, state.tolerance) : [];
  renderDuplicates();
  return true;
}

async function loadFile(files) {
  const file = files[0];
  if (files.length > 1) setStatus('One file at a time: only ' + file.name + ' is loaded.', 'warning');
  if (!isIpktFileName(file.name)) return setStatus('“' + file.name + '” is not an .ipkt file.', 'error');
  if (file.size === 0) return setStatus('“' + file.name + '” is empty.', 'error');
  if (file.size > LIMITS.maxFileSize) return setStatus('“' + file.name + '” is larger than the 10 MB limit.', 'error');

  ui.dropZone.disabled = true;
  ui.dropZone.setAttribute('aria-busy', 'true');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseIpkt(bytes);
    if (parsed.yxzLines === 0) {
      setStatus('“' + file.name + '” has no |YXZ| point lines. Is it an IPKT file?', 'error');
      return;
    }
    state.file = { name: file.name, size: file.size };
    state.bytes = bytes;
    state.parsed = parsed;
    state.configs = defaultConfigs(parsed.groups, ui.defaultPrefix.value.trim());
    ui.infoName.textContent = file.name;
    ui.infoSize.textContent = formatBytes(file.size);
    ui.infoLines.textContent = parsed.yxzLines + ' (' + parsed.records.length + ' renameable)';
    ui.fileInfo.hidden = false;
    ui.dropZone.classList.add('has-file');
    renderGroups();
    runDuplicateCheck();
    recompute();
    if (parsed.groups.length === 0) {
      setStatus(file.name + ' — no Point ID ends in .<index> (1–998), so nothing can be renamed. The duplicate check still ran.', 'warning');
    }
  } catch (error) {
    setStatus('Could not read “' + file.name + '”: ' + error.message, 'error');
  } finally {
    ui.dropZone.disabled = false;
    ui.dropZone.setAttribute('aria-busy', 'false');
  }
}

function clearAll() {
  Object.assign(state, { file: null, bytes: null, parsed: null, configs: new Map(), plans: new Map(), outputs: null, errors: [], warnings: [], duplicates: [] });
  ui.fileInfo.hidden = true;
  ui.dropZone.classList.remove('has-file');
  renderGroups();
  renderSchematic();
  renderDuplicates();
  renderOutput();
  setStatus('Cleared. The file was removed from memory.', 'info');
}

/* ---------- downloads ---------- */

function download(kind) {
  if (!state.parsed) return;
  const base = downloadBase(state.file.name);
  if (kind === 'duplicates') {
    const name = base + '_duplicate_coordinates.txt';
    downloadText(formatDuplicateReport({
      fileName: state.file.name, generatedAt: reportDate(), tolerance: state.tolerance, points: state.parsed.points,
      invalidCoordinates: state.parsed.invalidCoordinates, groups: state.duplicates
    }), name);
    return setStatus('Download started: ' + name + '.', 'success');
  }
  if (!state.outputs) return setStatus('Nothing to download: fix the problems in step 05 first.', 'error');
  let name;
  if (kind === 'report') {
    name = base + '_rename_report.txt';
    downloadText(formatRenameReport({ fileName: state.file.name, generatedAt: reportDate(), plans: state.plans, outputs: state.outputs }), name);
  } else {
    name = base + (kind === 'normalized' ? '_normalized.ipkt' : '_renamed.ipkt');
    const bytes = kind === 'normalized' ? state.outputs.normalizedBytes : state.outputs.renamedBytes;
    downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), name);
  }
  setStatus('Download started: ' + name + ' (' + plural(state.outputs.replacements.length, 'record') + ' renamed).', 'success');
}

/* ---------- events ---------- */

bindDropZone(ui.dropZone, ui.fileInput, loadFile);
ui.clearBtn.addEventListener('click', clearAll);

function onGroupEdit(event) {
  const input = event.target.closest('[data-field]');
  const card = event.target.closest('.group-card');
  if (!input || !card || !state.parsed) return;
  const config = state.configs.get(card.dataset.group);
  config[input.dataset.field] = readField(input);
  updateCard(card);
  recomputeSoon();
}
ui.groupList.addEventListener('input', onGroupEdit);
ui.groupList.addEventListener('change', onGroupEdit);

ui.applyPrefix.addEventListener('click', () => {
  const prefix = ui.defaultPrefix.value.trim();
  saveSettings();
  if (!state.parsed) return;
  for (const card of ui.groupList.children) {
    const group = state.parsed.groups.find((candidate) => candidate.sourceGroup === card.dataset.group);
    const value = group.isExplicitEx ? (prefix || group.exBaseGroup) : prefix;
    state.configs.get(group.sourceGroup).basePrefix = value;
    card.querySelector('[data-field="basePrefix"]').value = value;
    updateCard(card);
  }
  recompute();
});
ui.defaultPrefix.addEventListener('input', debounce(saveSettings, 300));
ui.defaultPrefix.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') ui.applyPrefix.click();
});
ui.tolerance.addEventListener('input', debounce(() => {
  if (runDuplicateCheck()) {
    saveSettings();
    if (state.parsed) renderOutput();
  }
}, 250));

ui.downloadRenamed.addEventListener('click', () => download('renamed'));
ui.downloadNormalized.addEventListener('click', () => download('normalized'));
ui.downloadReport.addEventListener('click', () => download('report'));
ui.downloadDuplicates.addEventListener('click', () => download('duplicates'));

/* ---------- start ---------- */
initTheme();
loadSettings();
renderGroups();
renderSchematic();
renderOutput();
ui.dropZone.setAttribute('aria-busy', 'false');
