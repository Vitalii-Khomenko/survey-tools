import {
  MAX_ZOOM, MODES, TILE_SOURCES, convertText, fitView, formatKml, formatLatLng, formatMetres, formatTxt, isTextFile,
  normalizeImport, outputName, project, unproject, visibleTiles
} from './core.js';
import { bindDropZone, copyText, createNode, debounce, downloadText, initTheme, setStatus, storageGet, storageSet } from '../../../shared/ui.js';

/* app.js — wires the DOM to core.js. Point IDs are inserted with textContent only. Coordinates are never stored. */

const SETTINGS_KEY = 'surveyTools.coordinate-converter.settings';
const MAX_PREVIEW_ROWS = 200;
const MAX_LIST_ITEMS = 25;
const MAX_IMPORT_SIZE = 5 * 1024 * 1024;

const $ = (id) => {
  const element = document.getElementById(id);
  if (!element) throw new Error('Required element not found: ' + id);
  return element;
};

const ui = Object.fromEntries([
  'clearBtn', 'copyBtn', 'downloadKml', 'downloadTxt', 'dropZone', 'errorsBox', 'errorsList', 'errorsSummary', 'fileInput',
  'formatHint', 'input', 'inputLabel', 'mapAttribution', 'mapFit', 'mapIntro', 'mapMarkers', 'mapTiles', 'mapToggle', 'mapView',
  'previewBody', 'previewHead', 'resultSummary', 'resultSystem', 'sampleBtn', 'statErrors', 'statLines', 'statPoints',
  'statWarnings', 'systemTag', 'target', 'targetField', 'warningsBox', 'warningsList', 'warningsSummary', 'workspace', 'zoomIn', 'zoomOut'
].map((id) => [id, $(id)]));
const tabs = [...document.querySelectorAll('.tab[data-mode]')];

// Synthetic points only (public repository). SWEREF row S1 is Stockholm city centre (59.3293 N, 18.0686 E).
const SAMPLES = {
  gk: '# PointID Easting Northing Height\nA1 3500000.000 5500000.000 100.000\nA2 3500150.000 5500020.000 101.250\nA3 3500300.000 5500040.000 102.500\nB 7 3650000.000 5750000.000 85.000\nC1 4450000.000 5600000.000',
  sweref: '# PointID Easting Northing Height\nS1 153905.093 6579354.449 0.000\nS2 150000.000 6600000.000 12.500\nS3 160000.000 6400000.000',
  wgs: '# PointID Latitude Longitude\nW1 50.000000 9.000000\nW2 51.500000 10.250000\nW3 59.329300 18.068600'
};
const SYSTEM_TAGS = { gk: 'GK · Bessel / DHDN', sweref: 'SWEREF99 18 00 · EPSG:3011', wgs: 'WGS84 · degrees' };
const INPUT_LABELS = { gk: 'PointID Easting Northing [Height]', sweref: 'PointID Easting Northing [Height]', wgs: 'PointID Latitude Longitude' };
const PLACEHOLDERS = { gk: 'A1 3500000.000 5500000.000 100.000', sweref: 'S1 150000.000 6600000.000 10.000', wgs: 'W1 50.000000 9.000000' };

const state = {
  mode: 'gk',
  target: 'gk',
  texts: { gk: '', sweref: '', wgs: '' },     // input per direction, kept only in memory
  sources: { gk: null, sweref: null, wgs: null }, // imported file name per direction
  result: { rows: [], errors: [], warnings: [] },
  dataLines: 0,
  map: { on: false, center: { lat: 51, lng: 10 }, zoom: 5, source: 0, failed: 0, fitted: false }
};

const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
const targetName = () => (state.mode === 'wgs' ? (state.target === 'gk' ? 'GK' : 'SWEREF99 18 00') : 'WGS84');

/* ---------- settings ---------- */

function loadSettings() {
  const saved = storageGet(SETTINGS_KEY, {});
  if (saved && MODES[saved.mode]) state.mode = saved.mode;
  if (saved?.target === 'gk' || saved?.target === 'sweref') state.target = saved.target;
}
const saveSettings = () => storageSet(SETTINGS_KEY, { mode: state.mode, target: state.target });

/* ---------- direction ---------- */

function setMode(mode, focus = false) {
  state.texts[state.mode] = ui.input.value;
  state.mode = mode;
  tabs.forEach((tab) => {
    const selected = tab.dataset.mode === mode;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected) {
      ui.workspace.setAttribute('aria-labelledby', tab.id);
      if (focus) tab.focus();
    }
  });
  ui.input.value = state.texts[mode];
  ui.inputLabel.textContent = INPUT_LABELS[mode];
  ui.input.placeholder = PLACEHOLDERS[mode];
  ui.systemTag.textContent = SYSTEM_TAGS[mode];
  ui.targetField.hidden = mode !== 'wgs';
  ui.target.value = state.target;
  ui.formatHint.textContent = mode === 'wgs'
    ? 'One point per line, decimal degrees (latitude first). Separators: space, tab, ; or |. Lines starting with # or // are comments.'
    : 'One point per line. Height is optional (0.000 when missing). Separators: space, tab, ; or |. Lines starting with # or // are comments.';
  saveSettings();
  convert();
}

tabs.forEach((tab) => tab.addEventListener('click', () => setMode(tab.dataset.mode)));
document.querySelector('.tabs').addEventListener('keydown', (event) => {
  const index = tabs.findIndex((tab) => tab.dataset.mode === state.mode);
  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  setMode(tabs[(next + tabs.length) % tabs.length].dataset.mode, true);
});

/* ---------- conversion ---------- */

function convert() {
  const text = ui.input.value;
  state.texts[state.mode] = text;
  state.dataLines = text.split('\n').filter((line) => {
    const trimmed = line.trim();
    return trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//');
  }).length;
  state.result = convertText(text, state.mode, state.target);
  render();
}
const convertSoon = debounce(convert, 200);

function renderList(box, summary, list, title, items) {
  list.textContent = '';
  box.hidden = items.length === 0;
  if (!items.length) return;
  summary.textContent = title;
  items.slice(0, MAX_LIST_ITEMS).forEach((item) => list.append(createNode('li', '', item)));
  if (items.length > MAX_LIST_ITEMS) list.append(createNode('li', '', '… and ' + (items.length - MAX_LIST_ITEMS) + ' more'));
}

function columns() {
  if (state.mode === 'wgs') {
    const system = state.target === 'gk' ? 'GK' : 'SWEREF99';
    return [['Line', ''], ['PointID', 'h-point'], ['Latitude', 'h-y'], ['Longitude', 'h-x'], ['Easting ' + system, 'h-x'], ['Northing ' + system, 'h-y'], ['', '']];
  }
  const system = state.mode === 'gk' ? 'GK' : 'SWEREF99';
  return [['Line', ''], ['PointID', 'h-point'], ['Easting ' + system, 'h-x'], ['Northing ' + system, 'h-y'], ['Height', 'h-z'], ['Latitude', 'h-y'], ['Longitude', 'h-x'], ['', '']];
}

function mapsLink(row) {
  const link = createNode('a', 'maps-link', 'Maps ↗');
  link.href = 'https://www.google.com/maps?q=' + formatLatLng(row.lat) + ',' + formatLatLng(row.lng);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.title = 'Open ' + row.pointId + ' in Google Maps (online)';
  return link;
}

function renderPreview() {
  const head = columns();
  ui.previewHead.textContent = '';
  head.forEach(([label, className]) => {
    const th = createNode('th', className, label);
    th.scope = 'col';
    ui.previewHead.append(th);
  });
  ui.previewBody.textContent = '';
  const { rows } = state.result;
  const message = (text, className = 'empty') => {
    const row = createNode('tr', className);
    const cell = createNode('td', '', text);
    cell.colSpan = head.length;
    row.append(cell);
    ui.previewBody.append(row);
  };
  if (!rows.length) {
    message(state.dataLines ? 'No valid point yet. See the problems in step 02.' : 'Waiting for points…');
    return;
  }
  rows.slice(0, MAX_PREVIEW_ROWS).forEach((row) => {
    const tr = createNode('tr');
    const cells = state.mode === 'wgs'
      ? [row.line, row.pointId, formatLatLng(row.lat), formatLatLng(row.lng), formatMetres(row.easting), formatMetres(row.northing)]
      : [row.line, row.pointId, formatMetres(row.easting), formatMetres(row.northing), formatMetres(row.height), formatLatLng(row.lat), formatLatLng(row.lng)];
    cells.forEach((value) => tr.append(createNode('td', '', String(value))));
    const linkCell = createNode('td');
    linkCell.append(mapsLink(row));
    tr.append(linkCell);
    ui.previewBody.append(tr);
  });
  if (rows.length > MAX_PREVIEW_ROWS) message('… ' + (rows.length - MAX_PREVIEW_ROWS) + ' more row(s) in the download', 'more');
}

function render() {
  const { rows, errors, warnings } = state.result;
  ui.statPoints.textContent = String(rows.length);
  ui.statLines.textContent = String(state.dataLines);
  ui.statErrors.textContent = String(errors.length);
  ui.statErrors.classList.toggle('err', errors.length > 0);
  ui.statWarnings.textContent = String(warnings.length);
  ui.statWarnings.classList.toggle('warn', warnings.length > 0);
  ui.resultSystem.textContent = '→ ' + targetName();
  renderList(ui.errorsBox, ui.errorsSummary, ui.errorsList, plural(errors.length, 'line') + ' not converted', errors);
  renderList(ui.warningsBox, ui.warningsSummary, ui.warningsList, plural(warnings.length, 'note'), warnings);
  const ready = rows.length > 0;
  ui.downloadTxt.disabled = !ready;
  ui.copyBtn.disabled = !ready;
  ui.downloadKml.disabled = !ready;
  ui.clearBtn.disabled = !ui.input.value;
  ui.input.setAttribute('aria-invalid', String(errors.length > 0 && rows.length === 0));
  ui.resultSummary.textContent = ready ? plural(rows.length, 'point') + ' → ' + targetName() : 'Nothing converted yet.';
  renderPreview();
  state.map.fitted = false;
  if (state.map.on) {
    if (ready) fitMap();
    renderMap();
  }
  announce();
}

function announce() {
  const { rows, errors, warnings } = state.result;
  if (!state.dataLines) return setStatus('Paste points, import a TXT file or load the sample.', 'info');
  if (!rows.length) return setStatus('No line could be converted: ' + errors[0], 'error');
  const parts = [plural(rows.length, 'point') + ' converted to ' + targetName()];
  if (errors.length) parts.push(plural(errors.length, 'line') + ' skipped');
  if (warnings.length) parts.push(plural(warnings.length, 'note'));
  setStatus(parts.join(' · ') + '.', errors.length ? 'error' : warnings.length ? 'warning' : 'success');
}

ui.input.addEventListener('input', () => {
  state.sources[state.mode] = null;
  ui.clearBtn.disabled = !ui.input.value;
  convertSoon();
});
ui.target.addEventListener('change', () => {
  state.target = ui.target.value;
  saveSettings();
  convert();
});
ui.sampleBtn.addEventListener('click', () => {
  ui.input.value = SAMPLES[state.mode];
  state.sources[state.mode] = null;
  convert();
});
ui.clearBtn.addEventListener('click', () => {
  ui.input.value = '';
  state.sources[state.mode] = null;
  convert();
  setStatus('Cleared. Nothing was stored.', 'info');
  ui.input.focus();
});

/* ---------- import ---------- */

async function importFile(files) {
  const file = files[0];
  if (!isTextFile(file.name, file.type)) return setStatus('“' + file.name + '” is not a .txt file.', 'error');
  if (file.size > MAX_IMPORT_SIZE) return setStatus('“' + file.name + '” is larger than the 5 MB limit.', 'error');
  try {
    const { text, summary } = normalizeImport(await file.text(), state.mode);
    if (!summary.imported) {
      setStatus('“' + file.name + '” has no line that reads as ' + INPUT_LABELS[state.mode] + '.', 'error');
      return;
    }
    ui.input.value = text;
    convert();
    state.sources[state.mode] = file.name;
    const removed = [];
    if (summary.comments) removed.push(plural(summary.comments, 'comment line'));
    if (summary.invalid) removed.push(plural(summary.invalid, 'unreadable line'));
    if (summary.extraFields) removed.push(plural(summary.extraFields, 'extra field'));
    const message = file.name + ': ' + plural(summary.imported, 'point') + ' imported' + (removed.length ? ' · removed ' + removed.join(', ') : '') +
      (summary.defaultedHeights ? ' · ' + plural(summary.defaultedHeights, 'height') + ' set to 0.000' : '') + '.';
    setStatus(message, summary.invalid || state.result.errors.length ? 'warning' : 'success');
  } catch (error) {
    setStatus('Could not read “' + file.name + '”: ' + error.message, 'error');
  }
}
bindDropZone(ui.dropZone, ui.fileInput, importFile);

/* ---------- export ---------- */

function fileName(extension) {
  const suffix = state.mode === 'wgs' ? (state.target === 'gk' ? 'gk' : 'sweref99') : 'wgs84';
  const from = { gk: 'gk', sweref: 'sweref99', wgs: 'wgs84' }[state.mode];
  return outputName(state.sources[state.mode], suffix, from + '_to_' + suffix, extension);
}

ui.downloadTxt.addEventListener('click', () => {
  const name = fileName('txt');
  downloadText(formatTxt(state.result.rows, state.mode, state.target), name);
  setStatus('Download started: ' + name + ' (' + plural(state.result.rows.length, 'point') + ').', 'success');
});
ui.copyBtn.addEventListener('click', async () => {
  const ok = await copyText(formatTxt(state.result.rows, state.mode, state.target));
  setStatus(ok ? 'Copied ' + plural(state.result.rows.length, 'point') + ' (tab-separated, with header).' : 'Copy failed: the browser blocked the clipboard.', ok ? 'success' : 'error');
});
ui.downloadKml.addEventListener('click', () => {
  const name = fileName('kml');
  downloadText(formatKml(state.result.rows, name.replace(/\.kml$/, '')), name, 'application/vnd.google-earth.kml+xml');
  setStatus('Download started: ' + name + ' (' + plural(state.result.rows.length, 'placemark') + ').', 'success');
});

/* ---------- map (online, only after Load map) ---------- */

function mapSize() {
  return { width: ui.mapView.clientWidth || 800, height: ui.mapView.clientHeight || 420 };
}

function fitMap() {
  const { width, height } = mapSize();
  const view = fitView(state.result.rows, width, height);
  state.map.center = view.center;
  state.map.zoom = view.zoom;
  state.map.fitted = true;
}

function renderMap() {
  if (!state.map.on) return;
  const { width, height } = mapSize();
  const { center, zoom } = state.map;
  const source = TILE_SOURCES[state.map.source];
  ui.mapAttribution.textContent = source.attribution + (state.map.failed ? ' · some tiles could not be loaded' : '');

  const existing = new Map([...ui.mapTiles.children].map((img) => [img.dataset.key, img]));
  const keep = new Set();
  for (const tile of visibleTiles(center, zoom, width, height)) {
    const key = state.map.source + '/' + tile.z + '/' + tile.x + '/' + tile.y + '@' + Math.round(tile.left) + ',' + Math.round(tile.top);
    keep.add(key);
    if (existing.has(key)) continue;
    const img = createNode('img', 'map-tile');
    img.dataset.key = key;
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.style.left = Math.round(tile.left) + 'px';
    img.style.top = Math.round(tile.top) + 'px';
    img.addEventListener('error', onTileError, { once: true });
    img.src = source.url(tile.z, tile.x, tile.y);
    ui.mapTiles.append(img);
  }
  existing.forEach((img, key) => {
    if (!keep.has(key)) img.remove();
  });

  ui.mapMarkers.textContent = '';
  const middle = project(center.lat, center.lng, zoom);
  for (const row of state.result.rows) {
    const point = project(row.lat, row.lng, zoom);
    const left = point.x - middle.x + width / 2;
    const top = point.y - middle.y + height / 2;
    if (left < -20 || top < -20 || left > width + 20 || top > height + 20) continue;
    const marker = createNode('span', 'map-marker');
    marker.setAttribute('role', 'listitem');
    marker.style.left = left + 'px';
    marker.style.top = top + 'px';
    marker.title = row.pointId + ' · ' + formatLatLng(row.lat) + ', ' + formatLatLng(row.lng);
    marker.append(createNode('span', 'map-label', row.pointId));
    ui.mapMarkers.append(marker);
  }
}

function onTileError() {
  state.map.failed += 1;
  // Esri first (it serves pages opened from disk); after repeated failures fall back to OpenStreetMap once.
  if (state.map.source === 0 && state.map.failed >= 4) {
    state.map.source = 1;
    state.map.failed = 0;
    ui.mapTiles.textContent = '';
    renderMap();
    return;
  }
  if (state.map.source === 1 && state.map.failed === 4) {
    setStatus('Map tiles could not be loaded (offline?). Conversion, TXT and KML are not affected.', 'warning');
  }
  ui.mapAttribution.textContent = TILE_SOURCES[state.map.source].attribution + ' · some tiles could not be loaded';
}

const renderMapSoon = debounce(renderMap, 16);

function setZoom(zoom, anchor) {
  const next = Math.min(MAX_ZOOM, Math.max(2, zoom));
  if (next === state.map.zoom) return;
  if (anchor) {
    // Keep the map point under the cursor in place.
    const { width, height } = mapSize();
    const middle = project(state.map.center.lat, state.map.center.lng, state.map.zoom);
    const world = { x: middle.x + anchor.x - width / 2, y: middle.y + anchor.y - height / 2 };
    const geo = unproject(world.x, world.y, state.map.zoom);
    const after = project(geo.lat, geo.lng, next);
    state.map.center = unproject(after.x - anchor.x + width / 2, after.y - anchor.y + height / 2, next);
  }
  state.map.zoom = next;
  ui.mapTiles.textContent = '';
  renderMap();
}

ui.mapToggle.addEventListener('click', () => {
  state.map.on = !state.map.on;
  ui.mapView.hidden = !state.map.on;
  ui.mapFit.hidden = !state.map.on;
  ui.mapIntro.hidden = state.map.on;
  ui.mapToggle.textContent = state.map.on ? 'Hide map' : 'Load map';
  ui.mapToggle.setAttribute('aria-pressed', String(state.map.on));
  ui.mapTiles.textContent = '';
  if (state.map.on) {
    if (state.result.rows.length && !state.map.fitted) fitMap();
    renderMap();
  }
});
ui.mapFit.addEventListener('click', () => {
  if (!state.result.rows.length) return;
  fitMap();
  ui.mapTiles.textContent = '';
  renderMap();
});
ui.zoomIn.addEventListener('click', () => setZoom(state.map.zoom + 1));
ui.zoomOut.addEventListener('click', () => setZoom(state.map.zoom - 1));
ui.mapView.addEventListener('wheel', (event) => {
  event.preventDefault();
  const box = ui.mapView.getBoundingClientRect();
  setZoom(state.map.zoom + (event.deltaY < 0 ? 1 : -1), { x: event.clientX - box.left, y: event.clientY - box.top });
}, { passive: false });

let drag = null;
ui.mapView.addEventListener('pointerdown', (event) => {
  if (event.target.closest('button')) return;
  drag = { x: event.clientX, y: event.clientY, start: project(state.map.center.lat, state.map.center.lng, state.map.zoom) };
  ui.mapView.setPointerCapture(event.pointerId);
  ui.mapView.classList.add('dragging');
});
ui.mapView.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const scale = 256 * 2 ** state.map.zoom;
  const x = drag.start.x - (event.clientX - drag.x);
  const y = Math.min(Math.max(drag.start.y - (event.clientY - drag.y), 0), scale);
  state.map.center = unproject(x, y, state.map.zoom);
  renderMapSoon();
});
const endDrag = () => {
  drag = null;
  ui.mapView.classList.remove('dragging');
};
ui.mapView.addEventListener('pointerup', endDrag);
ui.mapView.addEventListener('pointercancel', endDrag);
window.addEventListener('resize', debounce(() => {
  if (!state.map.on) return;
  ui.mapTiles.textContent = '';
  renderMap();
}, 150));

/* ---------- start ---------- */
initTheme();
loadSettings();
setMode(state.mode);
ui.dropZone.setAttribute('aria-busy', 'false');
