import {
  DEFAULT_LIMITS,
  ENCODINGS,
  autoDetectMapping,
  checkRecords,
  createZip,
  decodeIpkt,
  firstDataRow,
  formatOutput,
  isIpktFileName,
  normalizeOutputOptions,
  parseIpkt,
  parseSelection,
  sanitizeDownloadName,
  uniqueNames,
  validateMapping
} from './core.js';
import { bindDropZone, copyText, debounce, downloadBlob, formatBytes, initTheme, setStatus, storageGet, storageSet } from '../../../shared/ui.js';

const $ = (id) => {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error('Required element not found: ' + id);
  }
  return element;
};

const el = {
  autoDetectBtn: $('autoDetectBtn'),
  batchModeField: $('batchModeField'),
  boundXMax: $('boundXMax'),
  boundXMin: $('boundXMin'),
  boundYMax: $('boundYMax'),
  boundYMin: $('boundYMin'),
  cancelBtn: $('cancelBtn'),
  clearBtn: $('clearBtn'),
  copyBtn: $('copyBtn'),
  customBounds: $('customBounds'),
  downloadBtn: $('downloadBtn'),
  dropZone: $('dropZone'),
  encoding: $('encoding'),
  fileInfo: $('fileInfo'),
  fileInput: $('fileInput'),
  fileList: $('fileList'),
  formatHint: $('formatHint'),
  infoEncoding: $('infoEncoding'),
  infoName: $('infoName'),
  infoSize: $('infoSize'),
  issuesBox: $('issuesBox'),
  issuesList: $('issuesList'),
  issuesSummary: $('issuesSummary'),
  optBatch: $('optBatch'),
  optLineEnding: $('optLineEnding'),
  optOrder: $('optOrder'),
  optSeparator: $('optSeparator'),
  optZone: $('optZone'),
  outName: $('outName'),
  previewBody: $('previewBody'),
  previewColA: $('previewColA'),
  previewColB: $('previewColB'),
  previewFileCol: $('previewFileCol'),
  processBtn: $('processBtn'),
  progress: $('progress'),
  rangeInput: $('rangeInput'),
  resultSummary: $('resultSummary'),
  sampleCells: $('sampleCells'),
  sampleSection: $('sampleSection'),
  sampleTarget: $('sampleTarget'),
  statNoZ: $('statNoZ'),
  statPoints: $('statPoints'),
  statSelected: $('statSelected'),
  statSkipped: $('statSkipped'),
  statWarnings: $('statWarnings'),
  status: $('status'),
  warningsBox: $('warningsBox'),
  warningsList: $('warningsList'),
  warningsSummary: $('warningsSummary')
};

const mappingInputs = { point: $('colPoint'), x: $('colX'), y: $('colY'), z: $('colZ') };
const boundInputs = [el.boundXMin, el.boundXMax, el.boundYMin, el.boundYMax];
const ROLE_LABELS = { point: 'Point name', x: 'X', y: 'Y', z: 'Z' };
const ENCODING_NAMES = { 'utf-8': 'UTF-8', 'windows-1252': 'Windows-1252', 'windows-1251': 'Windows-1251' };
const SETTINGS_KEY = 'surveyTools.ipkt-converter.settings';
const MAX_LIST_SHOWN = 25;
const MAX_FILES = 20;
const MAX_TOTAL_SIZE = 50 * 1024 * 1024;

const state = {
  cancelRequested: false,
  defaultName: '',
  files: [], // { name, size, bytes, text, encoding }
  isBusy: false,
  issues: [],
  outputText: '',
  records: [],
  selected: [],
  version: 0
};

/* ---------- helpers ---------- */

const hasData = () => state.files.some((file) => file.text);
const isBatch = () => state.files.length > 1;

function setBusy(isBusy) {
  state.isBusy = isBusy;
  const loaded = hasData();
  const hasOutput = state.selected.length > 0;
  el.autoDetectBtn.disabled = isBusy || !loaded;
  el.processBtn.disabled = isBusy || !loaded;
  el.downloadBtn.disabled = isBusy || !hasOutput;
  el.copyBtn.disabled = isBusy || !hasOutput;
  el.cancelBtn.disabled = !isBusy;
  el.clearBtn.disabled = isBusy || state.files.length === 0;
  el.dropZone.disabled = isBusy;
  el.fileInput.disabled = isBusy;
  el.dropZone.setAttribute('aria-busy', String(isBusy));
}

function readMapping() {
  const mapping = {};
  for (const [key, input] of Object.entries(mappingInputs)) {
    const raw = input.value.trim();
    mapping[key] = raw === '' ? Number.NaN : Number(raw);
  }
  return mapping;
}

function applyMapping(mapping) {
  for (const [key, input] of Object.entries(mappingInputs)) {
    input.value = String(mapping[key]);
  }
}

function markMappingValidity(valid) {
  for (const input of Object.values(mappingInputs)) {
    input.setAttribute('aria-invalid', String(!valid));
  }
}

function readOutputOptions() {
  return normalizeOutputOptions({
    separator: el.optSeparator.value,
    order: el.optOrder.value,
    lineEnding: el.optLineEnding.value
  });
}

function readCheckOptions() {
  const zone = el.optZone.value;
  if (zone !== 'custom') {
    return { zone };
  }
  const [xMin, xMax, yMin, yMax] = boundInputs.map((input) => (input.value.trim() === '' ? Number.NaN : Number(input.value)));
  return { zone, bounds: { x: [xMin, xMax], y: [yMin, yMax] } };
}

function updateFormatHint() {
  const { separator, order } = readOutputOptions();
  el.previewColA.textContent = order === 'pyxz' ? 'Y' : 'X';
  el.previewColB.textContent = order === 'pyxz' ? 'X' : 'Y';
  el.previewColA.dataset.axis = order === 'pyxz' ? 'y' : 'x';
  el.previewColB.dataset.axis = order === 'pyxz' ? 'x' : 'y';
  const sep = { space: ' ', tab: ' ⇥ ', comma: ',', semicolon: ';' }[separator];
  el.formatHint.textContent = (order === 'pyxz' ? ['POINT', 'Y', 'X', 'Z'] : ['POINT', 'X', 'Y', 'Z']).join(sep);
}

/* ---------- persistence ---------- */

function saveSettings() {
  const mapping = validateMapping(readMapping());
  storageSet(SETTINGS_KEY, {
    encoding: el.encoding.value,
    mapping: mapping.valid ? mapping.mapping : undefined,
    output: readOutputOptions(),
    zone: el.optZone.value,
    bounds: boundInputs.map((input) => input.value),
    batch: el.optBatch.value
  });
}

function setSelectValue(select, value) {
  if ([...select.options].some((option) => option.value === value)) {
    select.value = value;
  }
}

function loadSettings() {
  try {
    const settings = storageGet(SETTINGS_KEY, null);
    if (!settings) {
      return;
    }
    if (ENCODINGS.includes(settings.encoding)) {
      el.encoding.value = settings.encoding;
    }
    const mapping = validateMapping(settings.mapping);
    if (mapping.valid) {
      applyMapping(mapping.mapping);
    }
    const output = normalizeOutputOptions(settings.output);
    el.optSeparator.value = output.separator;
    el.optOrder.value = output.order;
    el.optLineEnding.value = output.lineEnding;
    setSelectValue(el.optZone, settings.zone);
    setSelectValue(el.optBatch, settings.batch);
    if (Array.isArray(settings.bounds)) {
      boundInputs.forEach((input, index) => {
        const value = settings.bounds[index];
        input.value = typeof value === 'string' && Number.isFinite(Number(value)) ? value : '';
      });
    }
  } catch {
    // Invalid stored values are ignored.
  }
}

/* ---------- rendering ---------- */

function renderFileInfo() {
  const files = state.files;
  el.fileInfo.hidden = files.length === 0;
  el.dropZone.classList.toggle('has-file', files.length > 0);
  el.batchModeField.hidden = files.length < 2;
  el.previewFileCol.hidden = files.length < 2;
  if (files.length === 0) {
    el.fileList.hidden = true;
    return;
  }

  const encodings = [...new Set(files.filter((file) => file.encoding).map((file) => ENCODING_NAMES[file.encoding]))];
  const auto = el.encoding.value === 'auto' ? ' (auto)' : '';
  el.infoName.textContent = files.length === 1 ? files[0].name : files.length + ' files';
  el.infoName.title = files.map((file) => file.name).join('\n');
  el.infoSize.textContent = formatBytes(files.reduce((sum, file) => sum + file.size, 0));
  el.infoEncoding.textContent = encodings.length ? encodings.join(' + ') + auto : '—';

  el.fileList.replaceChildren();
  el.fileList.hidden = files.length < 2;
  if (files.length > 1) {
    const counts = new Map();
    state.records.forEach((record) => counts.set(record.fileIndex, (counts.get(record.fileIndex) ?? 0) + 1));
    files.forEach((file, index) => {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = file.name;
      name.title = file.name;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = file.text
        ? (counts.get(index) ?? 0) + ' pts · ' + ENCODING_NAMES[file.encoding]
        : 'decode error';
      item.append(name, meta);
      el.fileList.append(item);
    });
  }
}

function renderSample() {
  const columns = firstDataRow(state.files.find((file) => file.text)?.text ?? '');
  const roles = new Map(Object.entries(readMapping()).map(([role, index]) => [index, role]));

  el.sampleCells.replaceChildren();
  el.sampleSection.hidden = columns.length === 0;

  columns.forEach((value, index) => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'sample-cell';
    cell.dataset.index = String(index);
    const role = roles.get(index);
    if (role) {
      cell.dataset.role = role;
    }
    cell.title = 'Column ' + index + (role ? ' — ' + ROLE_LABELS[role] : '') + '. Click to assign.';

    const idx = document.createElement('span');
    idx.className = 'idx';
    idx.textContent = String(index);
    const val = document.createElement('span');
    val.className = 'val' + (value ? '' : ' blank');
    val.textContent = value || '∅';
    cell.append(idx, val);
    el.sampleCells.append(cell);
  });
}

function messageRow(text, className = 'empty') {
  const row = document.createElement('tr');
  row.className = className;
  const cell = document.createElement('td');
  cell.colSpan = isBatch() ? 6 : 5;
  cell.textContent = text;
  row.append(cell);
  return row;
}

function renderPreview(selected, flagged) {
  el.previewBody.replaceChildren();
  if (selected.length === 0) {
    el.previewBody.append(messageRow(
      !hasData() ? 'Waiting for input…'
        : state.records.length ? 'No points in the selected range.' : 'No valid rows with the current mapping.'
    ));
    return;
  }

  const { order } = readOutputOptions();
  const batch = isBatch();
  const shown = selected.slice(0, DEFAULT_LIMITS.maxPreviewRows);
  for (const record of shown) {
    const row = document.createElement('tr');
    if (flagged.has(record.position)) {
      row.className = 'flagged';
      row.title = flagged.get(record.position);
    }
    const values = [record.position];
    if (batch) {
      values.push(state.files[record.fileIndex].name);
    }
    // Preview columns follow the chosen output order.
    values.push(record.point, ...(order === 'pyxz' ? [record.y, record.x] : [record.x, record.y]), record.z || '—');
    values.forEach((value, index) => {
      const cell = document.createElement('td');
      cell.textContent = String(value);
      if (batch && index === 1) {
        cell.className = 'col-file';
      }
      row.append(cell);
    });
    el.previewBody.append(row);
  }

  if (selected.length > shown.length) {
    el.previewBody.append(messageRow('… ' + (selected.length - shown.length) + ' more row(s) in the download', 'more'));
  }
}

function renderList(box, list, summary, items) {
  list.replaceChildren();
  box.hidden = items.length === 0;
  if (items.length === 0) {
    return;
  }
  box.querySelector('summary').textContent = summary;
  items.slice(0, MAX_LIST_SHOWN).forEach((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    list.append(item);
  });
  if (items.length > MAX_LIST_SHOWN) {
    const item = document.createElement('li');
    item.textContent = '… and ' + (items.length - MAX_LIST_SHOWN) + ' more';
    list.append(item);
  }
}

function renderStats(selected, warnings) {
  el.statPoints.textContent = String(state.records.length);
  el.statSelected.textContent = String(selected.length);
  el.statSkipped.textContent = String(state.issues.length);
  el.statSkipped.classList.toggle('warn', state.issues.length > 0);
  el.statNoZ.textContent = String(selected.filter((record) => !record.z).length);
  el.statWarnings.textContent = String(warnings.length);
  el.statWarnings.classList.toggle('warn', warnings.length > 0);
}

function resetOutput() {
  state.outputText = '';
  state.records = [];
  state.selected = [];
  state.issues = [];
  renderStats([], []);
  renderList(el.issuesBox, el.issuesList, '', []);
  renderList(el.warningsBox, el.warningsList, '', []);
  renderPreview([], new Map());
  el.resultSummary.textContent = 'No file processed yet.';
  el.progress.value = 0;
}

/* ---------- core flow ---------- */

function decodeAll() {
  let failed = 0;
  for (const file of state.files) {
    try {
      const decoded = decodeIpkt(file.bytes, el.encoding.value);
      file.text = decoded.text;
      file.encoding = decoded.encoding;
    } catch {
      file.text = '';
      file.encoding = '';
      failed += 1;
    }
  }
  return failed;
}

function convert({ quiet = false } = {}) {
  if (!hasData()) {
    setStatus('Load an .ipkt file first.', 'error');
    return;
  }

  const mapping = validateMapping(readMapping());
  markMappingValidity(mapping.valid);
  renderSample();
  if (!mapping.valid) {
    resetOutput();
    setBusy(false);
    setStatus(mapping.error, 'error');
    return;
  }

  const records = [];
  const issues = [];
  state.files.forEach((file, fileIndex) => {
    if (!file.text) {
      issues.push({ fileIndex, lineNumber: 0, reason: 'File could not be decoded with the selected encoding.' });
      return;
    }
    const result = parseIpkt(file.text, mapping.mapping);
    result.records.forEach((record) => records.push({ ...record, fileIndex, position: records.length + 1 }));
    result.issues.forEach((issue) => issues.push({ ...issue, fileIndex }));
  });

  state.records = records;
  state.issues = issues;
  el.progress.value = 100;
  renderFileInfo();
  renderList(el.issuesBox, el.issuesList, issues.length + ' row(s) skipped — show details', issues.map((issue) =>
    (isBatch() ? state.files[issue.fileIndex].name + ' · ' : '') +
    (issue.lineNumber ? 'Line ' + issue.lineNumber + ': ' : '') + issue.reason));
  applySelection({ quiet });
}

function describeSelection(selected) {
  const first = selected[0];
  const last = selected[selected.length - 1];
  return selected.length === 1
    ? ' (#' + first.position + ' ' + first.point + ')'
    : ' (#' + first.position + ' ' + first.point + ' … #' + last.position + ' ' + last.point + ')';
}

// Filters records by "Points to export", runs data checks, formats output and refreshes the view.
function applySelection({ quiet = false } = {}) {
  const records = state.records;
  const selection = parseSelection(el.rangeInput.value, records.length);
  el.rangeInput.setAttribute('aria-invalid', String(!selection.valid));

  let selected = records;
  if (!selection.valid) {
    selected = [];
  } else if (selection.positions) {
    const wanted = new Set(selection.positions);
    selected = records.filter((record) => wanted.has(record.position));
  }

  const warnings = checkRecords(selected, readCheckOptions());
  const flagged = new Map();
  warnings.forEach((warning) => flagged.set(warning.position, warning.reason));
  for (const warning of warnings.filter((item) => item.type === 'duplicate')) {
    selected.filter((record) => record.point === warning.point).forEach((record) => flagged.set(record.position, warning.reason));
  }

  state.selected = selected;
  state.outputText = formatOutput(selected, readOutputOptions());
  renderStats(selected, warnings);
  renderPreview(selected, flagged);
  renderList(el.warningsBox, el.warningsList, warnings.length + ' warning(s) — show details',
    warnings.map((warning) => '#' + warning.position + ' ' + warning.point + ': ' + warning.reason));
  el.resultSummary.textContent = selected.length
    ? 'Showing ' + Math.min(selected.length, DEFAULT_LIMITS.maxPreviewRows) + ' of ' + selected.length + ' point(s) to export.'
    : 'Nothing to export.';
  setBusy(false);

  const files = isBatch() ? ' from ' + state.files.length + ' files' : '';
  const warn = warnings.length ? ' · ' + warnings.length + ' warning(s)' : '';
  if (records.length === 0) {
    setStatus('No valid rows with this mapping. Check the column numbers against the sample row.', 'warning');
  } else if (!selection.valid) {
    setStatus(selection.error, 'error');
  } else if (selected.length === 0) {
    setStatus('The selected range is outside 1–' + records.length + '. There are ' + records.length + ' point(s).', 'warning');
  } else if (selection.positions) {
    setStatus('Exporting ' + selected.length + ' of ' + records.length + ' point(s)' + describeSelection(selected) + warn + '.',
      warnings.length ? 'warning' : 'success');
  } else if (!quiet || state.issues.length || warnings.length) {
    setStatus(
      'Converted ' + records.length + ' point(s)' + files +
        (state.issues.length ? ', ' + state.issues.length + ' row(s) skipped' : '') + warn + '. Ready to download.',
      state.issues.length || warnings.length ? 'warning' : 'success'
    );
  }
}

function runAutoDetect({ announce = true } = {}) {
  const first = state.files.find((file) => file.text);
  if (!first) {
    return false;
  }
  const detected = autoDetectMapping(first.text);
  if (!detected) {
    if (announce) {
      setStatus('Could not detect the columns automatically. Set them by clicking cells in the sample row.', 'warning');
    }
    return false;
  }
  applyMapping(detected);
  saveSettings();
  return true;
}

async function selectFiles(fileList) {
  const picked = [...(fileList ?? [])];
  if (picked.length === 0) {
    return;
  }
  const rejected = picked.filter((file) => !isIpktFileName(file.name) || file.size === 0 || file.size > DEFAULT_LIMITS.maxFileSize);
  const accepted = picked.filter((file) => !rejected.includes(file)).slice(0, MAX_FILES);
  if (accepted.length === 0) {
    setStatus(picked.length === 1
      ? (!isIpktFileName(picked[0].name) ? '“' + picked[0].name + '” is not an .ipkt file.'
        : picked[0].size === 0 ? 'The selected file is empty.' : 'The file is larger than the 10 MB limit.')
      : 'None of the selected files is a valid .ipkt file (max 10 MB each).', 'error');
    return;
  }
  if (accepted.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_SIZE) {
    setStatus('The selected files are larger than 50 MB in total.', 'error');
    return;
  }

  const version = ++state.version;
  state.cancelRequested = false;
  state.files = [];
  resetOutput();
  setBusy(true);
  el.progress.value = 10;
  setStatus('Reading ' + (accepted.length === 1 ? accepted[0].name : accepted.length + ' files') + '…');

  try {
    const loaded = [];
    for (const [index, file] of accepted.entries()) {
      const buffer = await file.arrayBuffer();
      if (version !== state.version) {
        return;
      }
      if (state.cancelRequested) {
        clearApplication('Loading cancelled.');
        return;
      }
      loaded.push({ name: file.name, size: file.size, bytes: new Uint8Array(buffer), text: '', encoding: '' });
      el.progress.value = 10 + Math.round(60 * (index + 1) / accepted.length);
    }

    state.files = loaded;
    const failed = decodeAll();
    const base = loaded.length === 1 ? loaded[0].name.replace(/\.ipkt$/i, '') : 'ipkt-merged';
    state.defaultName = sanitizeDownloadName(base + '.txt');
    el.outName.value = state.defaultName;
    el.rangeInput.value = '';
    renderFileInfo();

    if (!hasData()) {
      setBusy(false);
      setStatus('The file could not be decoded. Try a different text encoding.', 'error');
      return;
    }
    renderSample();
    if (el.sampleSection.hidden) {
      setBusy(false);
      renderPreview([], new Map());
      setStatus('No pipe-separated (|) data rows were found.', 'error');
      return;
    }

    const detected = runAutoDetect({ announce: false });
    convert({ quiet: true });
    if (state.records.length && el.issuesBox.hidden && el.warningsBox.hidden) {
      setStatus(
        'Loaded ' + (loaded.length === 1 ? loaded[0].name : loaded.length + ' files') + ' — ' + state.records.length +
          ' point(s) converted' + (detected ? ' with auto-detected columns' : ' using the saved columns') +
          '. Check the preview, then download.',
        'success'
      );
    }
    const notes = [];
    if (rejected.length) notes.push(rejected.length + ' file(s) ignored (not .ipkt, empty or over 10 MB)');
    if (picked.length - rejected.length > MAX_FILES) notes.push('only the first ' + MAX_FILES + ' files were loaded');
    if (failed) notes.push(failed + ' file(s) could not be decoded');
    if (notes.length) {
      setStatus(el.status.textContent.replace(/\.$/, '') + ' · Note: ' + notes.join('; ') + '.', 'warning');
    }
  } catch {
    if (version === state.version) {
      state.files = [];
      renderFileInfo();
      setBusy(false);
      setStatus('The file could not be read.', 'error');
    }
  } finally {
    if (version === state.version) {
      state.cancelRequested = false;
      window.setTimeout(() => { el.progress.value = 0; }, 600);
    }
  }
}

function rangeSuffix() {
  const range = el.rangeInput.value.trim();
  return range
    ? '_' + range.replace(/\s*(-|–|—|\.\.)\s*/g, '-').replace(/[\s,;]+/g, '_').slice(0, 40)
    : '';
}

function downloadOutput() {
  if (state.selected.length === 0) {
    setStatus('Nothing to download yet.', 'error');
    return;
  }
  let filename = sanitizeDownloadName(el.outName.value || 'results.txt');
  el.outName.value = filename;
  // Keep separate downloads apart (e.g. points 1-20 and 21-30) unless the user renamed the file.
  if (filename === state.defaultName) {
    filename = sanitizeDownloadName(filename.replace(/\.txt$/i, '') + rangeSuffix() + '.txt');
  }

  if (isBatch() && el.optBatch.value === 'zip') {
    const options = readOutputOptions();
    const used = state.files
      .map((file, fileIndex) => ({ file, records: state.selected.filter((record) => record.fileIndex === fileIndex) }))
      .filter((entry) => entry.records.length > 0);
    const names = uniqueNames(used.map((entry) => sanitizeDownloadName(entry.file.name.replace(/\.ipkt$/i, '') + rangeSuffix() + '.txt')));
    const zip = createZip(used.map((entry, index) => ({ name: names[index], data: formatOutput(entry.records, options) })));
    const zipName = filename.replace(/\.txt$/i, '') + '.zip';
    downloadBlob(new Blob([zip], { type: 'application/zip' }), zipName);
    setStatus('Download started: ' + zipName + ' (' + used.length + ' TXT file(s), ' + state.selected.length + ' point(s)).', 'success');
    return;
  }

  downloadBlob(new Blob([state.outputText], { type: 'text/plain;charset=utf-8' }), filename);
  setStatus('Download started: ' + filename + ' (' + state.selected.length + ' point(s)).', 'success');
}

async function copyOutput() {
  if (!state.outputText) {
    return;
  }
  try {
    await copyText(state.outputText);
    setStatus('Copied ' + state.selected.length + ' row(s) to the clipboard.', 'success');
  } catch {
    setStatus('The browser blocked clipboard access. Use Download instead.', 'warning');
  }
}

function clearApplication(message = 'Cleared. Drop .ipkt files to begin.') {
  state.version += 1;
  state.cancelRequested = false;
  state.files = [];
  state.defaultName = '';
  el.fileInput.value = '';
  el.outName.value = '';
  el.rangeInput.value = '';
  el.rangeInput.setAttribute('aria-invalid', 'false');
  markMappingValidity(true);
  resetOutput();
  renderFileInfo();
  renderSample();
  setBusy(false);
  setStatus(message, 'info');
}

/* ---------- events ---------- */

const refreshSelection = () => {
  if (state.records.length) {
    applySelection();
  }
};

bindDropZone(el.dropZone, el.fileInput, (files) => {
  if (!state.isBusy) {
    selectFiles(files);
  }
});
el.autoDetectBtn.addEventListener('click', () => {
  if (runAutoDetect()) {
    convert({ quiet: true });
    setStatus('Columns detected: point ' + mappingInputs.point.value + ', X ' + mappingInputs.x.value +
      ', Y ' + mappingInputs.y.value + ', Z ' + mappingInputs.z.value + '.', 'success');
  }
});
el.processBtn.addEventListener('click', () => convert());
el.cancelBtn.addEventListener('click', () => {
  state.cancelRequested = true;
  setStatus('Cancelling…', 'warning');
});
el.downloadBtn.addEventListener('click', downloadOutput);
el.copyBtn.addEventListener('click', copyOutput);
el.clearBtn.addEventListener('click', () => clearApplication());
el.outName.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    downloadOutput();
  }
});

const onMappingEdited = debounce(() => {
  if (hasData()) {
    convert();
  } else {
    markMappingValidity(validateMapping(readMapping()).valid);
  }
}, 250);
for (const input of Object.values(mappingInputs)) {
  input.addEventListener('input', () => {
    saveSettings();
    onMappingEdited();
  });
}

el.rangeInput.addEventListener('input', debounce(refreshSelection, 200));
el.rangeInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && state.selected.length) {
    downloadOutput();
  }
});
document.querySelectorAll('[data-range]').forEach((button) => {
  button.addEventListener('click', () => {
    el.rangeInput.value = button.dataset.range;
    refreshSelection();
    el.rangeInput.focus();
  });
});

[el.optSeparator, el.optOrder, el.optLineEnding, el.optBatch].forEach((select) => {
  select.addEventListener('change', () => {
    saveSettings();
    updateFormatHint();
    refreshSelection();
  });
});
el.optZone.addEventListener('change', () => {
  el.customBounds.hidden = el.optZone.value !== 'custom';
  saveSettings();
  refreshSelection();
});
const onBoundsEdited = debounce(() => {
  saveSettings();
  refreshSelection();
}, 300);
boundInputs.forEach((input) => input.addEventListener('input', onBoundsEdited));

el.sampleCells.addEventListener('click', (event) => {
  const cell = event.target.closest('.sample-cell');
  if (!cell) {
    return;
  }
  const role = el.sampleTarget.value;
  mappingInputs[role].value = cell.dataset.index;
  saveSettings();
  convert({ quiet: true });
  setStatus('Column ' + cell.dataset.index + ' assigned to ' + ROLE_LABELS[role] + '.', 'success');
  // Advance to the next field for quick sequential assignment.
  const order = ['point', 'x', 'y', 'z'];
  el.sampleTarget.value = order[(order.indexOf(role) + 1) % order.length];
});

el.encoding.addEventListener('change', () => {
  saveSettings();
  if (state.files.length === 0) {
    return;
  }
  const failed = decodeAll();
  renderFileInfo();
  if (!hasData()) {
    resetOutput();
    renderSample();
    setBusy(false);
    setStatus('The file is not valid ' + (ENCODING_NAMES[el.encoding.value] ?? el.encoding.value) + '. Choose another encoding.', 'error');
    return;
  }
  convert();
  if (failed) {
    setStatus(failed + ' file(s) could not be decoded with this encoding.', 'warning');
  }
});

loadSettings();
el.customBounds.hidden = el.optZone.value !== 'custom';
updateFormatHint();
initTheme();
setBusy(false);
