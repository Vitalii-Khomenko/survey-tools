import {
  DEFAULT_LIMITS,
  calculateCoordinateRanges,
  collectExport,
  determineGroupName,
  exportFileName,
  formatByteSize,
  formatCsv,
  formatRange,
  formatText,
  groupKey,
  groupPoints,
  isTextFile,
  parsePoints
} from './core.js';
import { bindDropZone, copyText, createNode, downloadText, initTheme, setStatus, storageGet, storageSet } from '../../../shared/ui.js';

/* app.js — wires the DOM to core.js. Imported text (file names, point and group names)
   is only ever inserted with textContent. */

const SETTINGS_KEY = 'surveyTools.point-grouping.settings';
const SETTINGS_FIELDS = ['exportFormat', 'csvDelimiter', 'csvHeaders'];
const MAX_GROUP_CHIPS = 600;
const MAX_PREVIEW_ROWS = 50;
const MAX_ISSUES = 25;

const $ = (id) => {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error('Required DOM element not found: ' + id);
  }
  return element;
};

const elements = Object.fromEntries([
  'clearFiles', 'copyBtn', 'csvDelimiter', 'csvHeaders', 'deselectVisible', 'downloadBtn', 'dropZone',
  'duplicatesBox', 'duplicatesList', 'duplicatesSummary', 'exportFormat', 'fileInput', 'fileList',
  'fileListHead', 'fileSummary', 'formatHint', 'groupSearch', 'groupSummary', 'groupsContainer',
  'groupsEmpty', 'issuesBox', 'issuesList', 'issuesSummary', 'outName', 'previewBody', 'resultSummary',
  'searchInfo', 'selectVisible', 'statDuplicates', 'statExport', 'statGroups', 'statPoints',
  'statSkipped', 'status', 'xRange', 'yRange', 'zRange'
].map((id) => [id, $(id)]));

const state = {
  files: new Map(),          // fileId -> { name, size, groups: Map<groupName, point[]>, pointCount, issues[] }
  fingerprints: new Map(),   // sha256 -> fileId
  selected: new Set(),       // groupKey(fileId, groupName)
  skippedFiles: [],          // { name, reason }
  isProcessing: false,
  nextFileId: 1,
  totalBytes: 0,
  outputText: '',
  exportPoints: []
};

let searchTimer;
let updateTimer;

/* ---------- settings are remembered automatically ---------- */
function loadSettings() {
  const saved = storageGet(SETTINGS_KEY, {});
  if (!saved || typeof saved !== 'object') return;
  SETTINGS_FIELDS.forEach((id) => {
    if (saved[id] === undefined) return;
    const element = elements[id];
    if (element.type === 'checkbox') {
      element.checked = Boolean(saved[id]);
    } else if ([...element.options].some((option) => option.value === saved[id])) {
      element.value = saved[id];
    }
  });
}

function saveSettings() {
  const values = {};
  SETTINGS_FIELDS.forEach((id) => {
    values[id] = elements[id].type === 'checkbox' ? elements[id].checked : elements[id].value;
  });
  storageSet(SETTINGS_KEY, values);
}

/* ---------- helpers ---------- */
const isCsv = () => elements.exportFormat.value === 'csv';
const extension = () => (isCsv() ? 'csv' : 'txt');
const sourceNames = () => [...state.files.values()].map((file) => file.name);
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

function allGroups() {
  const result = [];
  state.files.forEach((file, fileId) => {
    file.groups.forEach((points, groupName) => result.push({ fileId, groupName, points }));
  });
  return result;
}

function totalPointCount() {
  let count = 0;
  state.files.forEach((file) => { count += file.pointCount; });
  return count;
}

/* ---------- step 01: file list ---------- */
function renderFileList() {
  const fragment = document.createDocumentFragment();
  state.files.forEach((file, fileId) => {
    const item = createNode('li');
    const name = createNode('span', 'name', file.name);
    name.title = file.name;
    const meta = createNode('span', 'meta' + (file.issues.length ? ' warn' : ''),
      file.pointCount + ' pts · ' + formatByteSize(file.size) + (file.issues.length ? ' · ' + file.issues.length + ' skipped' : ''));
    const remove = createNode('button', 'button ghost small danger remove', '✕');
    remove.type = 'button';
    remove.dataset.fileId = fileId;
    remove.setAttribute('aria-label', 'Remove ' + file.name);
    remove.title = 'Remove this file';
    item.append(name, meta, remove);
    fragment.append(item);
  });
  elements.fileList.replaceChildren(fragment);

  const hasFiles = state.files.size > 0;
  elements.fileList.hidden = !hasFiles;
  elements.fileListHead.hidden = !hasFiles;
  elements.dropZone.classList.toggle('has-file', hasFiles);
  elements.fileSummary.textContent = plural(state.files.size, 'file') + ' · ' + formatByteSize(state.totalBytes) +
    ' of ' + formatByteSize(DEFAULT_LIMITS.maxTotalFileSize);
}

/* ---------- step 02: groups ---------- */
function matchingGroups() {
  const term = elements.groupSearch.value.trim().toLocaleLowerCase();
  const groups = allGroups();
  return term ? groups.filter((group) => group.groupName.toLocaleLowerCase().includes(term)) : groups;
}

function renderGroups() {
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const matches = matchingGroups();
  const fragment = document.createDocumentFragment();
  let rendered = 0;

  state.files.forEach((file, fileId) => {
    if (rendered >= MAX_GROUP_CHIPS) return;
    const fileMatches = matches
      .filter((group) => group.fileId === fileId)
      .sort((left, right) => collator.compare(left.groupName, right.groupName));
    if (fileMatches.length === 0) return;

    const section = createNode('section', 'file-group');
    const head = createNode('div', 'file-group-head');
    const title = createNode('span', 'label', file.name);
    title.title = file.name;
    const selectedInFile = fileMatches.filter((group) => state.selected.has(groupKey(fileId, group.groupName))).length;
    head.append(title, createNode('span', 'muted', selectedInFile + '/' + fileMatches.length + ' groups'));

    const grid = createNode('div', 'group-grid');
    for (const group of fileMatches) {
      if (rendered >= MAX_GROUP_CHIPS) break;
      const chip = createNode('label', 'group-chip');
      chip.title = group.groupName + ' — ' + plural(group.points.length, 'point');
      const checkbox = createNode('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.key = groupKey(fileId, group.groupName);
      checkbox.checked = state.selected.has(checkbox.dataset.key);
      chip.append(checkbox, createNode('span', 'g-name', group.groupName), createNode('span', 'g-count', String(group.points.length)));
      grid.append(chip);
      rendered += 1;
    }
    section.append(head, grid);
    fragment.append(section);
  });

  if (matches.length > rendered) {
    fragment.append(createNode('p', 'groups-more', '… ' + (matches.length - rendered) + ' more group(s). Type in Find groups to narrow the list.'));
  }
  elements.groupsContainer.replaceChildren(fragment);

  const total = allGroups().length;
  const hasFiles = state.files.size > 0;
  elements.groupsEmpty.hidden = hasFiles;
  elements.groupsContainer.hidden = !hasFiles;
  elements.groupSearch.disabled = !hasFiles;
  elements.groupSearch.placeholder = hasFiles ? 'Filter, e.g. FP or 1xxx' : 'Load files to enable search';
  elements.selectVisible.disabled = !hasFiles || matches.length === 0;
  elements.deselectVisible.disabled = !hasFiles || matches.length === 0;
  elements.selectVisible.textContent = elements.groupSearch.value.trim() ? 'Select matching' : 'Select all';
  elements.deselectVisible.textContent = elements.groupSearch.value.trim() ? 'Deselect matching' : 'Select none';
  elements.groupSummary.textContent = hasFiles ? state.selected.size + ' / ' + total + ' selected' : '';
  if (hasFiles && elements.groupSearch.value.trim()) {
    elements.searchInfo.textContent = 'Showing ' + matches.length + ' of ' + plural(total, 'group') + '. Press Esc to clear the search.';
  } else if (hasFiles) {
    elements.searchInfo.textContent = plural(total, 'group') + ' from ' + plural(state.files.size, 'file') + '. Untick the groups you do not need.';
  }
}

function setMatchingSelected(isSelected) {
  matchingGroups().forEach((group) => {
    const key = groupKey(group.fileId, group.groupName);
    if (isSelected) state.selected.add(key); else state.selected.delete(key);
  });
  renderGroups();
  updateOutput();
}

/* ---------- step 04: output ---------- */
function selectedPoints() {
  const points = [];
  state.files.forEach((file, fileId) => {
    file.groups.forEach((groupPointsList, groupName) => {
      if (state.selected.has(groupKey(fileId, groupName))) points.push(...groupPointsList);
    });
  });
  return points;
}

function renderList(box, summary, list, summaryText, items) {
  box.hidden = items.length === 0;
  if (!items.length) {
    list.replaceChildren();
    return;
  }
  summary.textContent = summaryText;
  const fragment = document.createDocumentFragment();
  items.slice(0, MAX_ISSUES).forEach((text) => fragment.append(createNode('li', '', text)));
  if (items.length > MAX_ISSUES) fragment.append(createNode('li', '', '… and ' + (items.length - MAX_ISSUES) + ' more'));
  list.replaceChildren(fragment);
}

function renderPreview(points) {
  const fragment = document.createDocumentFragment();
  if (points.length === 0) {
    const row = createNode('tr', 'empty');
    const cell = createNode('td', '', state.files.size ? 'No group selected. Tick at least one group in step 02.' : 'Waiting for input…');
    cell.colSpan = 6;
    row.append(cell);
    fragment.append(row);
  } else {
    points.slice(0, MAX_PREVIEW_ROWS).forEach((point, index) => {
      const row = createNode('tr');
      const name = createNode('td', 'c-point', point.name);
      name.title = point.name;
      row.append(createNode('td', '', String(index + 1)), name, createNode('td', 'c-group', determineGroupName(point.name)),
        createNode('td', '', point.x), createNode('td', '', point.y), createNode('td', '', point.z || '—'));
      fragment.append(row);
    });
    if (points.length > MAX_PREVIEW_ROWS) {
      const row = createNode('tr', 'more');
      const cell = createNode('td', '', '… ' + (points.length - MAX_PREVIEW_ROWS) + ' more row(s) in the download');
      cell.colSpan = 6;
      row.append(cell);
      fragment.append(row);
    }
  }
  elements.previewBody.replaceChildren(fragment);
}

function updateFormatControls() {
  const csv = isCsv();
  elements.csvDelimiter.disabled = !csv;
  elements.csvHeaders.disabled = !csv;
  elements.downloadBtn.textContent = csv ? 'Download CSV' : 'Download TXT';
  elements.formatHint.textContent = csv ? '"NAME","X","Y","Z","GROUP"' : 'NAME X Y Z';
  elements.outName.placeholder = exportFileName('', sourceNames(), extension());
}

function updateOutput() {
  updateFormatControls();
  const { points, duplicateNames } = collectExport(selectedPoints());
  state.exportPoints = points;
  state.outputText = points.length === 0 ? '' : isCsv()
    ? formatCsv(points, {
        delimiter: elements.csvDelimiter.value === 'tab' ? '\t' : elements.csvDelimiter.value,
        includeHeaders: elements.csvHeaders.checked
      })
    : formatText(points) + '\n';

  const skippedLines = [];
  state.files.forEach((file) => file.issues.forEach((issue) => skippedLines.push(file.name + ' · Line ' + issue.lineNumber + ': ' + issue.reason)));
  const skippedFiles = state.skippedFiles.map((file) => file.name + ': ' + file.reason);
  const ranges = calculateCoordinateRanges(points);

  elements.statPoints.textContent = String(totalPointCount());
  elements.statExport.textContent = String(points.length);
  elements.statGroups.textContent = state.selected.size + '/' + allGroups().length;
  elements.statSkipped.textContent = String(skippedLines.length);
  elements.statSkipped.classList.toggle('warn', skippedLines.length > 0);
  elements.statDuplicates.textContent = String(duplicateNames.length);
  elements.statDuplicates.classList.toggle('warn', duplicateNames.length > 0);
  elements.xRange.textContent = formatRange(ranges.x);
  elements.yRange.textContent = formatRange(ranges.y);
  elements.zRange.textContent = formatRange(ranges.z);

  const issueItems = skippedFiles.concat(skippedLines);
  renderList(elements.issuesBox, elements.issuesSummary, elements.issuesList,
    [skippedFiles.length ? plural(skippedFiles.length, 'file') : '', skippedLines.length ? plural(skippedLines.length, 'line') : '']
      .filter(Boolean).join(' and ') + ' skipped — show details', issueItems);
  renderList(elements.duplicatesBox, elements.duplicatesSummary, elements.duplicatesList,
    plural(duplicateNames.length, 'duplicate name') + ' left out of the export — show details',
    duplicateNames.map((name) => name + ': same name already exported from an earlier selected group'));

  renderPreview(points);
  elements.resultSummary.textContent = state.files.size === 0
    ? 'No files loaded yet.'
    : points.length + ' point(s) from ' + plural(state.selected.size, 'group') + ', sorted by name.';
  elements.downloadBtn.disabled = points.length === 0;
  elements.copyBtn.disabled = points.length === 0;
  elements.clearFiles.disabled = state.isProcessing || state.files.size === 0;
}

function scheduleUpdate() {
  window.clearTimeout(updateTimer);
  updateTimer = window.setTimeout(updateOutput, 120);
}

function renderAll() {
  renderFileList();
  renderGroups();
  updateOutput();
}

/* ---------- import ---------- */
async function fingerprint(buffer) {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

function skipReason(file) {
  if (!isTextFile(file.name, file.type)) return 'not a .txt file';
  if (file.size === 0) return 'the file is empty';
  if (file.size > DEFAULT_LIMITS.maxFileSize) return 'larger than ' + formatByteSize(DEFAULT_LIMITS.maxFileSize);
  if (state.files.size >= DEFAULT_LIMITS.maxFileCount) return 'the ' + DEFAULT_LIMITS.maxFileCount + '-file limit is reached';
  if (state.totalBytes + file.size > DEFAULT_LIMITS.maxTotalFileSize) return 'the ' + formatByteSize(DEFAULT_LIMITS.maxTotalFileSize) + ' total limit would be exceeded';
  return '';
}

function setProcessing(isProcessing) {
  state.isProcessing = isProcessing;
  elements.dropZone.disabled = isProcessing;
  elements.dropZone.setAttribute('aria-busy', String(isProcessing));
  elements.clearFiles.disabled = isProcessing || state.files.size === 0;
}

async function processFiles(fileList) {
  if (state.isProcessing) {
    setStatus('An import is already running. Wait until it finishes.', 'warning');
    return;
  }
  const files = [...fileList];
  if (files.length === 0) return;

  setProcessing(true);
  setStatus('Reading ' + plural(files.length, 'file') + '…', 'info');
  let loadedFiles = 0;
  let loadedPoints = 0;
  let invalidLines = 0;
  const skipped = [];

  try {
    for (const file of files) {
      const reason = skipReason(file);
      if (reason) {
        skipped.push({ name: file.name, reason });
        continue;
      }
      try {
        const buffer = await file.arrayBuffer();
        let text;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        } catch {
          skipped.push({ name: file.name, reason: 'not valid UTF-8 text — save it as UTF-8 and load it again' });
          continue;
        }
        const hash = await fingerprint(buffer);
        if (hash && state.fingerprints.has(hash)) {
          skipped.push({ name: file.name, reason: 'same content as ' + state.files.get(state.fingerprints.get(hash)).name });
          continue;
        }
        const result = parsePoints(text);
        if (result.points.length === 0) {
          skipped.push({ name: file.name, reason: 'no valid NAME X Y [Z] line found' });
          continue;
        }
        if (totalPointCount() + result.points.length > DEFAULT_LIMITS.maxPointCount) {
          skipped.push({ name: file.name, reason: 'the ' + DEFAULT_LIMITS.maxPointCount.toLocaleString('en') + '-point limit would be exceeded' });
          continue;
        }

        const fileId = 'file-' + state.nextFileId;
        state.nextFileId += 1;
        const groups = groupPoints(result.points);
        state.files.set(fileId, { name: file.name, size: file.size, groups, pointCount: result.points.length, issues: result.issues, hash });
        groups.forEach((_points, groupName) => state.selected.add(groupKey(fileId, groupName)));
        if (hash) state.fingerprints.set(hash, fileId);
        state.totalBytes += file.size;
        loadedFiles += 1;
        loadedPoints += result.points.length;
        invalidLines += result.issues.length;
      } catch {
        skipped.push({ name: file.name, reason: 'the browser could not read the file' });
      }
      // Yield so the page stays responsive with many files.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
  } finally {
    elements.fileInput.value = '';
    state.skippedFiles.push(...skipped);
    setProcessing(false);
  }

  renderAll();

  const parts = [];
  if (loadedFiles) parts.push('Loaded ' + plural(loadedFiles, 'file') + ' — ' + loadedPoints + ' point(s) in ' + allGroups().length + ' group(s)');
  else parts.push('No file loaded');
  if (invalidLines) parts.push(plural(invalidLines, 'line') + ' skipped');
  if (skipped.length) parts.push(plural(skipped.length, 'file') + ' skipped (' + skipped[0].name + ': ' + skipped[0].reason + (skipped.length > 1 ? ', …' : '') + ')');
  const ending = loadedFiles ? '. Untick groups you do not need, then download.' : '. Load .txt files with lines like NAME X Y Z.';
  setStatus(parts.join(' · ') + ending, !loadedFiles ? 'error' : invalidLines || skipped.length ? 'warning' : 'success');
}

function removeFile(fileId) {
  const file = state.files.get(fileId);
  if (!file) return;
  file.groups.forEach((_points, groupName) => state.selected.delete(groupKey(fileId, groupName)));
  if (file.hash) state.fingerprints.delete(file.hash);
  state.totalBytes -= file.size;
  state.files.delete(fileId);
  renderAll();
  setStatus('Removed ' + file.name + '. ' + plural(state.files.size, 'file') + ' left.', 'info');
}

function clearFiles() {
  state.files.clear();
  state.fingerprints.clear();
  state.selected.clear();
  state.skippedFiles = [];
  state.totalBytes = 0;
  elements.fileInput.value = '';
  elements.groupSearch.value = '';
  renderAll();
  setStatus('Cleared. All loaded files were removed from memory.', 'info');
}

/* ---------- download & copy ---------- */
function download() {
  if (!state.outputText) {
    setStatus('Nothing to export. Tick at least one group in step 02.', 'error');
    return;
  }
  const fileName = exportFileName(elements.outName.value, sourceNames(), extension());
  // CSV gets a BOM so Excel opens UTF-8 names correctly.
  const content = isCsv() ? '﻿' + state.outputText : state.outputText;
  downloadText(content, fileName, isCsv() ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8');
  setStatus('Download started: ' + fileName + ' — ' + state.exportPoints.length + ' point(s).', 'success');
}

async function copyOutput() {
  if (!state.outputText) return;
  try {
    await copyText(state.outputText);
    setStatus('Copied ' + state.exportPoints.length + ' point(s) to the clipboard.', 'success');
  } catch {
    setStatus('The browser blocked the clipboard. Use Download instead.', 'error');
  }
}

/* ---------- events ---------- */
bindDropZone(elements.dropZone, elements.fileInput, (files) => {
  if (!state.isProcessing) processFiles(files);
});
elements.fileList.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-file-id]');
  if (button) removeFile(button.dataset.fileId);
});
elements.clearFiles.addEventListener('click', clearFiles);

elements.groupsContainer.addEventListener('change', (event) => {
  const checkbox = event.target;
  if (!checkbox.matches('input[type="checkbox"][data-key]')) return;
  if (checkbox.checked) state.selected.add(checkbox.dataset.key); else state.selected.delete(checkbox.dataset.key);
  const head = checkbox.closest('.file-group')?.querySelector('.file-group-head .muted');
  if (head) {
    const boxes = checkbox.closest('.file-group').querySelectorAll('input[type="checkbox"]');
    head.textContent = [...boxes].filter((box) => box.checked).length + '/' + boxes.length + ' groups';
  }
  elements.groupSummary.textContent = state.selected.size + ' / ' + allGroups().length + ' selected';
  scheduleUpdate();
});
elements.groupSearch.addEventListener('input', () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(renderGroups, 150);
});
elements.groupSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    elements.groupSearch.value = '';
    renderGroups();
  }
});
elements.selectVisible.addEventListener('click', () => setMatchingSelected(true));
elements.deselectVisible.addEventListener('click', () => setMatchingSelected(false));

SETTINGS_FIELDS.forEach((id) => elements[id].addEventListener('change', () => {
  saveSettings();
  updateOutput();
}));
elements.outName.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') download();
});
elements.downloadBtn.addEventListener('click', download);
elements.copyBtn.addEventListener('click', copyOutput);

/* ---------- start ---------- */
initTheme();
loadSettings();
renderAll();
