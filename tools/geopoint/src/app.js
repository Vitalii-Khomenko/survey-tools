// Geopoint: DOM wiring. Logic lives in core.js; shared helpers in shared/ui.js.
import {
  bindDropZone, copyText, createNode, debounce, downloadText, formatBytes, initTheme, setStatus, storageGet, storageSet
} from '../../../shared/ui.js';
import {
  MAX_TOLERANCE, compareFile2, computePoints, decodeText, formatComputed, formatFile1, formatFile2, formatMatches,
  matchByCoordinates, parseFile2Text, parseKnownPoints, parseObservations, parsePointList, parseProtocol, solveStation
} from './core.js';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const PREVIEW_ROWS = 500;
const SETTINGS_KEY = 'surveyTools.geopoint.settings';

const byId = (id) => document.getElementById(id);
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
const fixed = (value, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : '');
const mm = (metres) => (metres * 1000).toFixed(1);

const settings = {
  tab: 'extract', units: 'gon', vertical: 'zenith', direction: 'clockwise', checkTol: '0.005', nameTol: '0.02', onlyDiff: false,
  ...storageGet(SETTINGS_KEY, {})
};
const saveSettings = () => storageSet(SETTINGS_KEY, settings);

const state = {
  extract: null,    // { fileName, parsed, file1, file2 }
  preview: 'file1',
  station: { obsName: '', knownName: '', observations: new Map(), known: new Map(), selected: new Set(), solution: null, points: [], design: null },
  names: null       // { matches, unmatched, withoutHeight }
};

async function readTextFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error(file.name + ' is ' + formatBytes(file.size) + '; the limit is ' + formatBytes(MAX_FILE_BYTES) + '.');
  return decodeText(new Uint8Array(await file.arrayBuffer()));
}

/** Positive tolerance in metres from a text field (decimal comma allowed); null when invalid. */
function readTolerance(input) {
  const value = Number(String(input.value).trim().replace(',', '.'));
  const ok = Number.isFinite(value) && value > 0;
  input.setAttribute('aria-invalid', String(!ok));
  return ok ? value : null;
}

function row(cells, className = '') {
  const tr = createNode('tr', className);
  for (const cell of cells) {
    const td = typeof cell === 'object' && cell !== null ? cell : createNode('td', '', String(cell ?? ''));
    tr.append(td);
  }
  return tr;
}
const numCell = (text) => createNode('td', 'num', text);
const emptyRow = (text, span) => {
  const tr = createNode('tr', 'empty');
  const td = createNode('td', '', text);
  td.colSpan = span;
  tr.append(td);
  return tr;
};
const moreRow = (shown, total, span) => {
  const tr = createNode('tr', 'more');
  const td = createNode('td', '', 'Showing ' + shown + ' of ' + total + ' rows; the file contains all of them.');
  td.colSpan = span;
  tr.append(td);
  return tr;
};

/* ---------- tabs ---------- */

const tabs = [...document.querySelectorAll('.tab[data-tab]')];
function showTab(name, focus = false) {
  if (!tabs.some((tab) => tab.dataset.tab === name)) name = 'extract';
  for (const tab of tabs) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId('panel-' + tab.dataset.tab).hidden = !selected;
    if (selected && focus) tab.focus();
  }
  settings.tab = name;
  saveSettings();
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
   01 · Extract
   ===================================================================================================== */

function renderExtract() {
  const extract = state.extract;
  const parsed = extract?.parsed;
  byId('statObs').textContent = parsed ? parsed.measurements.length : 0;
  byId('statPoints').textContent = parsed ? parsed.points.length : 0;
  byId('statOutliers').textContent = parsed ? parsed.outliers.length : 0;
  byId('statOutliers').classList.toggle('warn', Boolean(parsed?.outliers.length));
  byId('statStation').textContent = parsed?.station ? parsed.station.id : '–';
  byId('lqpInfo').hidden = !extract;
  if (extract) byId('lqpInfo').textContent = extract.fileName + ' · ' + plural(parsed.lineCount, 'line');
  for (const id of ['downloadFile1', 'downloadFile2', 'toStation']) byId(id).disabled = !parsed;
  byId('downloadFile2').disabled = !parsed?.points.length;
  byId('checkDrop').disabled = !parsed;
  byId('useExtracted').disabled = !parsed;

  const box = byId('outlierBox');
  box.hidden = !parsed?.outliers.length;
  if (parsed?.outliers.length) {
    byId('outlierSummary').textContent = plural(parsed.outliers.length, 'point') + ' far from the site left out of File2';
    byId('outlierList').replaceChildren(...parsed.outliers.map((p) => createNode('li', '', p.id + ' · line ' + p.line + ' · ' + fixed(p.east) + ' ' + fixed(p.north) + ' ' + fixed(p.height))));
  }

  const file1 = state.preview === 'file1';
  byId('showFile1').setAttribute('aria-pressed', String(file1));
  byId('showFile2').setAttribute('aria-pressed', String(!file1));
  byId('showFile1').className = 'button small' + (file1 ? '' : ' ghost');
  byId('showFile2').className = 'button small' + (file1 ? ' ghost' : '');
  const head = byId('extractHead');
  const body = byId('extractBody');
  const columns = file1 ? ['#', 'Point', 'Hz', 'V', 'Distance', 'Ref.H'] : ['#', 'Point', 'East', 'North', 'Height', 'Source'];
  head.replaceChildren(row(columns.map((title, index) => {
    const th = createNode('th', index >= 2 && index <= (file1 ? 5 : 4) ? 'num' : '', title);
    th.scope = 'col';
    return th;
  })));
  if (!parsed) {
    body.replaceChildren(emptyRow('Drop a protocol to see File1 and File2.', columns.length));
    return;
  }
  const items = file1 ? parsed.measurements : parsed.points;
  if (!items.length) {
    body.replaceChildren(emptyRow(file1 ? 'No observations found in this file.' : 'No coordinates tied to a measured point.', columns.length));
    return;
  }
  const rows = items.slice(0, PREVIEW_ROWS).map((item, index) => file1
    ? row([index + 1, item.id, numCell(fixed(item.hz, 4)), numCell(fixed(item.v, 4)), numCell(fixed(item.dist)), numCell(fixed(item.refH))])
    : row([index + 1, item.id, numCell(fixed(item.east)), numCell(fixed(item.north)), numCell(fixed(item.height)), item.source], item.source === 'design' ? 'design' : ''));
  if (items.length > PREVIEW_ROWS) rows.push(moreRow(PREVIEW_ROWS, items.length, columns.length));
  body.replaceChildren(...rows);
}

async function loadProtocol(files) {
  const file = files[0];
  try {
    const parsed = parseProtocol(await readTextFile(file));
    if (!parsed.measurements.length) {
      state.extract = null;
      renderExtract();
      setStatus(file.name + ' has no observations in an "Anschlusspunkte(Messungen)" or "alle TS-Messungen" section. Is it a quality protocol (.lqp)?', 'error');
      return;
    }
    state.extract = { fileName: file.name, parsed, file1: formatFile1(parsed.measurements), file2: formatFile2(parsed.points) };
    resetCheck();
    renderExtract();
    const notes = [];
    if (parsed.outliers.length) notes.push(plural(parsed.outliers.length, 'outlier') + ' left out');
    if (!parsed.station) notes.push('no station block found');
    setStatus(file.name + ': ' + plural(parsed.measurements.length, 'observation') + ' (File1), ' + plural(parsed.points.length, 'point') + ' (File2)' + (notes.length ? ' · ' + notes.join(' · ') : '') + '.', parsed.outliers.length ? 'warning' : 'success');
  } catch (error) {
    setStatus('Protocol not read: ' + error.message, 'error');
  }
}
bindDropZone(byId('lqpDrop'), byId('lqpFile'), loadProtocol);

const baseName = () => (state.extract?.fileName ?? 'protocol').replace(/\.[^.]+$/, '');
byId('downloadFile1').addEventListener('click', () => {
  downloadText(state.extract.file1, baseName() + '_file1.txt');
  setStatus('File1 saved: ' + baseName() + '_file1.txt', 'success');
});
byId('downloadFile2').addEventListener('click', () => {
  downloadText(state.extract.file2, baseName() + '_file2.txt');
  setStatus('File2 saved: ' + baseName() + '_file2.txt', 'success');
});
byId('showFile1').addEventListener('click', () => {
  state.preview = 'file1';
  renderExtract();
});
byId('showFile2').addEventListener('click', () => {
  state.preview = 'file2';
  renderExtract();
});

/* ---------- check a File2 ---------- */

function resetCheck() {
  for (const id of ['checkMatches', 'checkMismatches', 'checkMissing']) byId(id).textContent = '–';
  byId('checkBox').hidden = true;
}

async function checkFile2(files) {
  const file = files[0];
  const tolerance = readTolerance(byId('checkTol'));
  if (tolerance === null) {
    setStatus('Enter a tolerance in metres, for example 0.005.', 'error');
    return;
  }
  try {
    const exported = parseFile2Text(await readTextFile(file));
    if (!exported.size) throw new Error('no "ID east north height" rows in ' + file.name + '.');
    const result = compareFile2(state.extract.parsed.points, exported, tolerance);
    byId('checkMatches').textContent = result.matches.length;
    byId('checkMismatches').textContent = result.mismatches.length;
    byId('checkMissing').textContent = result.missing.length;
    const problems = [
      ...result.mismatches.map((m) => m.id + ': protocol ' + m.original.map((v) => fixed(v)).join(' ') + ' · file ' + m.exported.map((v) => fixed(v)).join(' ')),
      ...result.missing.map((m) => m.id + ': not in the protocol · file ' + m.exported.map((v) => fixed(v)).join(' '))
    ];
    byId('checkBox').hidden = !problems.length;
    byId('checkSummary').textContent = plural(problems.length, 'row') + ' to check';
    byId('checkList').replaceChildren(...problems.map((text) => createNode('li', '', text)));
    setStatus(file.name + ': ' + result.matches.length + ' of ' + plural(result.total, 'row') + ' match the protocol within ' + tolerance + ' m' + (problems.length ? '; ' + problems.length + ' differ or are missing.' : '.'), problems.length ? 'warning' : 'success');
  } catch (error) {
    setStatus('File2 not checked: ' + error.message, 'error');
  }
}
bindDropZone(byId('checkDrop'), byId('checkFile'), checkFile2);
byId('checkTol').addEventListener('change', () => {
  if (readTolerance(byId('checkTol')) !== null) {
    settings.checkTol = byId('checkTol').value.trim();
    saveSettings();
  }
});

/* =====================================================================================================
   02 · Triangulate
   ===================================================================================================== */

const stationOptions = () => ({ units: settings.units, vertical: settings.vertical, direction: settings.direction });

function references() {
  const { observations, known, selected } = state.station;
  return [...observations.keys()].filter((id) => known.has(id) && selected.has(id)).map((id) => ({ id, ...observations.get(id), ...known.get(id) }));
}

function solve() {
  const st = state.station;
  const refs = references();
  st.solution = refs.length >= 3 ? solveStation(refs, stationOptions()) : null;
  st.points = st.solution ? computePoints(st.observations, st.known, st.solution, stationOptions()) : [];
  renderStation();
}

function renderStation() {
  const st = state.station;
  const sol = st.solution;
  const candidates = [...st.observations.keys()].filter((id) => st.known.has(id));
  byId('stationInputs').textContent = (st.obsName ? st.obsName + ': ' : '') + plural(st.observations.size, 'observed point') + ' · ' +
    (st.knownName ? st.knownName + ': ' : '') + plural(st.known.size, 'known point') + ' · ' + plural(candidates.length, 'possible reference');

  const residuals = new Map((sol?.residuals ?? []).map((r) => [r.id, r]));
  const without = new Map((sol?.leaveOneOut ?? []).map((r) => [r.id, r.rms]));
  const body = byId('refsBody');
  if (!candidates.length) {
    body.replaceChildren(emptyRow(st.observations.size && st.known.size ? 'No point is both observed (File1) and known (File2).' : 'Load File1 and File2.', 6));
  } else {
    body.replaceChildren(...candidates.map((id) => {
      const check = createNode('input');
      check.type = 'checkbox';
      check.checked = st.selected.has(id);
      check.dataset.ref = id;
      check.setAttribute('aria-label', 'Use ' + id + ' as reference');
      const tdCheck = createNode('td');
      tdCheck.append(check);
      const r = residuals.get(id);
      const flagged = r && sol && without.has(id) && without.get(id) < sol.rms / 2 && sol.rms > 0.005;
      return row([tdCheck, id, numCell(r ? mm(r.dE) : ''), numCell(r ? mm(r.dN) : ''), numCell(r ? mm(r.dH) : ''), numCell(without.has(id) ? mm(without.get(id)) : '')], flagged ? 'flagged' : '');
    }));
  }

  const refs = references().length;
  byId('solRefs').textContent = refs;
  byId('solRms').textContent = sol ? mm(sol.rms) : '–';
  byId('solOrientation').textContent = sol ? sol.orientation.toFixed(4) : '–';
  byId('solDirection').textContent = sol ? (sol.direction === 'clockwise' ? 'cw' : 'ccw') : '–';
  byId('solutionTag').textContent = sol ? 'solved' : 'no solution';
  byId('solutionTag').className = 'tag' + (sol ? ' tag-p' : '');
  const list = byId('solutionList');
  list.replaceChildren();
  if (sol) {
    const unit = settings.units === 'deg' ? '°' : ' gon';
    const items = [['East', fixed(sol.east)], ['North', fixed(sol.north)], ['Height (instrument axis)', fixed(sol.height)], ['Orientation', sol.orientation.toFixed(5) + unit]];
    const station = st.design?.station;
    if (station) {
      const axis = station.height + (station.instrumentHeight ?? 0);
      items.push(['Protocol station ' + station.id, 'Δ ' + mm(sol.east - station.east) + ' / ' + mm(sol.north - station.north) + ' / ' + mm(sol.height - axis) + ' mm (E/N/H)']);
    }
    for (const [term, value] of items) {
      const wrap = createNode('div');
      wrap.append(createNode('dt', '', term), createNode('dd', 'mono', value));
      list.append(wrap);
    }
  }
  const flagged = (sol?.leaveOneOut ?? []).filter((r) => r.rms < sol.rms / 2 && sol.rms > 0.005).map((r) => r.id);
  byId('solutionNote').textContent = !sol
    ? (refs ? 'Select at least 3 references (now ' + refs + ').' : 'Select at least 3 references with known coordinates.')
    : flagged.length ? 'Check ' + flagged.join(', ') + ': without it the RMS drops below half. A wrong point or a wrong known coordinate is likely.'
      : 'Known points keep their known coordinates in the output; "Δ known" shows computed − known.';
  byId('solutionNote').classList.toggle('warn-text', Boolean(flagged.length));

  byId('downloadComputed').disabled = !st.points.length;
  byId('toNames').disabled = !st.points.length;
  const computed = byId('computedBody');
  if (!st.points.length) {
    computed.replaceChildren(emptyRow('At least 3 references are needed.', 5));
    return;
  }
  const rows = st.points.slice(0, PREVIEW_ROWS).map((p) => row([p.id, numCell(fixed(p.east)), numCell(fixed(p.north)), numCell(fixed(p.height)),
    p.known ? 'known · Δ ' + mm(Math.hypot(p.deviation.dE, p.deviation.dN, p.deviation.dH)) + ' mm' : 'computed'], p.known ? 'design' : ''));
  if (st.points.length > PREVIEW_ROWS) rows.push(moreRow(PREVIEW_ROWS, st.points.length, 5));
  computed.replaceChildren(...rows);
}

function setObservations(name, text) {
  state.station.obsName = name;
  state.station.observations = parseObservations(text);
}
function setKnown(name, text, designIds = null) {
  const st = state.station;
  st.knownName = name;
  st.known = parseKnownPoints(text);
  // Default references: the protocol's design points when handed over from Extract, otherwise every known point.
  st.selected = new Set(designIds ?? st.known.keys());
}

async function loadStationFile(kind, files) {
  const file = files[0];
  try {
    const text = await readTextFile(file);
    if (kind === 'obs') {
      if (/anschlusspunkte\(messungen\)|alle\s+ts-?messungen/i.test(text)) {
        const parsed = parseProtocol(text);
        setObservations(file.name, formatFile1(parsed.measurements));
        state.station.design = parsed;
      } else {
        setObservations(file.name, text);
        state.station.design = null;
      }
      if (!state.station.observations.size) throw new Error('no "ID Hz V distance" rows in ' + file.name + '.');
    } else {
      setKnown(file.name, text);
      if (!state.station.known.size) throw new Error('no "ID east north height" rows in ' + file.name + '.');
    }
    solve();
    setStatus(stationSummary(), state.station.solution ? 'success' : 'info');
  } catch (error) {
    setStatus('Not loaded: ' + error.message, 'error');
  }
}
bindDropZone(byId('obsDrop'), byId('obsFile'), (files) => loadStationFile('obs', files));
bindDropZone(byId('knownDrop'), byId('knownFile'), (files) => loadStationFile('known', files));

function stationSummary() {
  const sol = state.station.solution;
  if (!sol) return 'Station: ' + plural(references().length, 'reference') + ' selected; at least 3 are needed.';
  return 'Station from ' + plural(sol.residuals.length, 'reference') + ': RMS ' + mm(sol.rms) + ' mm, orientation ' + sol.orientation.toFixed(4) + (settings.units === 'deg' ? '°' : ' gon') + '; ' + plural(state.station.points.length, 'point') + ' computed.';
}

byId('useExtracted').addEventListener('click', () => handOverExtract());
byId('toStation').addEventListener('click', () => {
  handOverExtract();
  showTab('station');
});
function handOverExtract() {
  const extract = state.extract;
  if (!extract) return;
  setObservations(extract.fileName + ' · File1', extract.file1);
  setKnown(extract.fileName + ' · File2', extract.file2, extract.parsed.points.filter((p) => p.source === 'design').map((p) => p.id));
  if (!state.station.selected.size) state.station.selected = new Set(state.station.known.keys());
  state.station.design = extract.parsed;
  solve();
  setStatus('Extracted files handed over; the protocol\'s design points are the references. ' + stationSummary(), state.station.solution ? 'success' : 'info');
}

byId('refsBody').addEventListener('change', (event) => {
  const id = event.target.dataset?.ref;
  if (!id) return;
  if (event.target.checked) state.station.selected.add(id);
  else state.station.selected.delete(id);
  solve();
  setStatus(stationSummary(), state.station.solution ? 'info' : 'warning');
});
byId('refsAll').addEventListener('click', () => {
  state.station.selected = new Set(state.station.known.keys());
  solve();
});
byId('refsNone').addEventListener('click', () => {
  state.station.selected = new Set();
  solve();
});
for (const id of ['units', 'vertical', 'direction']) {
  byId(id).value = settings[id];
  byId(id).addEventListener('change', () => {
    settings[id] = byId(id).value;
    saveSettings();
    solve();
    if (state.station.solution) setStatus(stationSummary(), 'info');
  });
}
byId('downloadComputed').addEventListener('click', () => {
  downloadText(formatComputed(state.station.points), 'computed_coords.txt');
  setStatus('computed_coords.txt saved (' + plural(state.station.points.length, 'point') + ').', 'success');
});
byId('toNames').addEventListener('click', () => {
  byId('compText').value = formatComputed(state.station.points);
  runNames();
  showTab('names');
});

/* =====================================================================================================
   03 · Name check
   ===================================================================================================== */

function runNames() {
  const fix = parsePointList(byId('fixText').value);
  const comp = parsePointList(byId('compText').value);
  byId('fixCount').textContent = plural(fix.points.length, 'point') + (fix.truncated ? ' (first 20000 lines)' : '');
  byId('compCount').textContent = plural(comp.points.length, 'point') + (comp.truncated ? ' (first 20000 lines)' : '');
  let tolerance = readTolerance(byId('nameTol'));
  if (tolerance === null) {
    state.names = null;
    renderNames();
    setStatus('Enter a tolerance in metres, for example 0.02.', 'error');
    return;
  }
  let clamped = false;
  if (tolerance > MAX_TOLERANCE) {
    tolerance = MAX_TOLERANCE;
    clamped = true;
  }
  if (!fix.points.length || !comp.points.length) {
    state.names = null;
    renderNames();
    return;
  }
  state.names = { ...matchByCoordinates(fix.points, comp.points, tolerance), tolerance };
  renderNames();
  const diff = state.names.matches.filter((m) => !m.nameMatch).length;
  const notes = [];
  if (clamped) notes.push('tolerance limited to ' + MAX_TOLERANCE + ' m');
  if (state.names.withoutHeight) notes.push(plural(state.names.withoutHeight, 'reference point') + ' without height');
  setStatus(plural(state.names.matches.length, 'pair') + ' within ' + tolerance + ' m; ' + plural(diff, 'name difference') + (notes.length ? ' · ' + notes.join(' · ') : '') + '.',
    clamped ? 'warning' : diff ? 'warning' : 'success');
}

function renderNames() {
  const result = state.names;
  const shown = result ? (settings.onlyDiff ? result.matches.filter((m) => !m.nameMatch) : result.matches) : [];
  byId('nameMatches').textContent = result ? result.matches.length : 0;
  byId('nameDiff').textContent = result ? result.matches.filter((m) => !m.nameMatch).length : 0;
  byId('nameUnmatched').textContent = result ? result.unmatched.length : 0;
  byId('exportMatches').disabled = !shown.length;
  byId('copyMatches').disabled = !shown.length;
  const body = byId('matchBody');
  if (!result) {
    body.replaceChildren(emptyRow('Paste or import both lists.', 7));
    return;
  }
  if (!shown.length) {
    body.replaceChildren(emptyRow(result.matches.length ? 'Every pair has the same name.' : 'No points with the same coordinates.', 7));
    return;
  }
  const rows = shown.slice(0, PREVIEW_ROWS).map((m, index) => row([index + 1, m.fix.name, m.comp.name, numCell(fixed(m.fix.east)), numCell(fixed(m.fix.north)), numCell(fixed(m.fix.height)),
    numCell(mm(m.comp.east - m.fix.east) + ' / ' + mm(m.comp.north - m.fix.north) + ' / ' + mm(m.comp.height - m.fix.height))], m.nameMatch ? '' : 'flagged'));
  if (shown.length > PREVIEW_ROWS) rows.push(moreRow(PREVIEW_ROWS, shown.length, 7));
  body.replaceChildren(...rows);
}

const shownMatches = () => (settings.onlyDiff ? state.names.matches.filter((m) => !m.nameMatch) : state.names.matches);
const runNamesSoon = debounce(runNames, 300);
byId('fixText').addEventListener('input', runNamesSoon);
byId('compText').addEventListener('input', runNamesSoon);
byId('nameTol').addEventListener('input', () => {
  if (readTolerance(byId('nameTol')) !== null) {
    settings.nameTol = byId('nameTol').value.trim();
    saveSettings();
  }
  runNamesSoon();
});
byId('onlyDiff').addEventListener('change', () => {
  settings.onlyDiff = byId('onlyDiff').checked;
  saveSettings();
  renderNames();
});
for (const [drop, input, area] of [['fixDrop', 'fixFile', 'fixText'], ['compDrop', 'compFile', 'compText']]) {
  bindDropZone(byId(drop), byId(input), async (files) => {
    try {
      byId(area).value = await readTextFile(files[0]);
      runNames();
    } catch (error) {
      setStatus('Not loaded: ' + error.message, 'error');
    }
  });
}
byId('exportMatches').addEventListener('click', () => {
  downloadText(formatMatches(shownMatches()), 'fixpoint_matches.txt');
  setStatus('fixpoint_matches.txt saved (' + plural(shownMatches().length, 'pair') + ').', 'success');
});
byId('copyMatches').addEventListener('click', async () => {
  try {
    await copyText(formatMatches(shownMatches()));
    setStatus('Copied ' + plural(shownMatches().length, 'pair') + ' (tab-separated, with header).', 'success');
  } catch (error) {
    setStatus('Copy failed: ' + error.message, 'error');
  }
});

/* ---------- start ---------- */

initTheme();
byId('checkTol').value = settings.checkTol;
byId('nameTol').value = settings.nameTol;
byId('onlyDiff').checked = settings.onlyDiff;
renderExtract();
renderStation();
renderNames();
showTab(settings.tab);
setStatus('Drop a quality protocol (.lqp) to extract File1 and File2, or open Triangulate or Name check with your own files.', 'info');
document.body.dataset.ready = 'true';
