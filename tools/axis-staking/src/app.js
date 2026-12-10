import { Geo } from './core.js';
import { bindDropZone, copyText, downloadText, initTheme, setStatus, storageGet, storageSet } from '../../../shared/ui.js';

/* app.js — connects the form to core.js. All user text is inserted via textContent. */
const $ = id => document.getElementById(id);
const KEY = 'surveyTools.axis-staking.settings';
const SEP = { space: ' ', semi: ';', comma: ',', tab: '\t' };
const MAX_BYTES = 5 * 1024 * 1024;
const FIELDS = ['order', 'offL', 'offR', 'nPts', 'width', 'insetA', 'insetB', 'startNr', 'sep', 'crlf'];

let outputText = '';
let reportText = '';
let fileBase = 'trasse';

// ---------- parameters are remembered automatically ----------
function loadParams() {
  const s = storageGet(KEY, {});
  if (!s || typeof s !== 'object') return;
  FIELDS.forEach(f => {
    if (s[f] === undefined) return;
    if ($(f).type === 'checkbox') $(f).checked = Boolean(s[f]); else $(f).value = String(s[f]);
  });
}
function saveParams() {
  const s = {};
  FIELDS.forEach(f => { s[f] = $(f).type === 'checkbox' ? $(f).checked : $(f).value; });
  storageSet(KEY, s);
}

// ---------- DOM helpers ----------
function showList(cls, items) {
  if (!items.length) return;
  const ul = document.createElement('ul');
  ul.className = cls;
  items.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
  $('msg').appendChild(ul);
}
function svgEl(name, attrs, text) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const k in attrs) {
    // colours use CSS variables (dark mode): they only work as style, not as attributes
    if ((k === 'stroke' || k === 'fill') && String(attrs[k]).indexOf('var(') === 0) e.style[k] = attrs[k];
    else e.setAttribute(k, attrs[k]);
  }
  if (text !== undefined) e.textContent = text;
  return e;
}
const f3 = v => v.toFixed(3);

// ---------- statistics ----------
function renderStats(res) {
  const dl = $('stats');
  dl.textContent = '';
  const widths = res.axes.map(a => a.widthMeasured);
  const rows = [
    ['Road azimuth', res.azimuth.toFixed(1) + '°', 2],
    ['Slope along / across', res.slopeAlong.toFixed(2) + ' % / ' + res.slopeCross.toFixed(2) + ' %', 2],
    ['Width from edges', Math.min.apply(null, widths).toFixed(2) + ' … ' + Math.max.apply(null, widths).toFixed(2) + ' m', 2],
    ['Plane σ', (res.sigma * 1000).toFixed(1) + ' mm (max ' + (Math.abs(res.maxRes.v) * 1000).toFixed(1) + ' mm, pt ' + res.maxRes.name + ')', 6],
    ['Extreme points (boundary)', res.corners.map(c => c.name).join(', '), 6],
    ['Points excluded (errors)', res.excluded.length ? res.excluded.map(x => x.name).join(', ') : 'none', 4, res.excluded.length ? 'warn' : ''],
    ['Points in output', String(res.rows.length), 2, 'key']
  ];
  rows.forEach(r => {
    const box = document.createElement('div');
    box.className = 's' + r[2] + (r[3] ? ' ' + r[3] : '');
    const dt = document.createElement('dt'); dt.textContent = r[0];
    const dd = document.createElement('dd'); dd.textContent = r[1];
    box.appendChild(dt); box.appendChild(dd); dl.appendChild(box);
  });
}

// ---------- table ----------
function renderTable(rows) {
  const tb = $('tbody');
  tb.textContent = '';
  rows.forEach(r => {
    const tr = document.createElement('tr');
    [r.nr, r.axis, r.idx, f3(r.e), f3(r.n), f3(r.h)].forEach((v, i) => {
      const td = document.createElement('td'); td.textContent = v;
      if (i === 1) td.className = r.axis === '0' ? 'axis-0' : r.axis[0] === 'L' ? 'axis-l' : 'axis-r';
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  });
  $('rowCount').textContent = rows.length + ' point(s)';
}

// ---------- plan view (SVG), north up ----------
function renderPlan(res) {
  const svg = $('svg');
  svg.textContent = '';
  const D = res.draw;
  const all = D.meas.concat(D.excluded, [D.A, D.B]);
  D.axes.forEach(a => a.pts.forEach(p => all.push(p)));
  const xs = all.map(p => p.x), ys = all.map(p => -p.y);
  const minx = Math.min.apply(null, xs), maxx = Math.max.apply(null, xs);
  const miny = Math.min.apply(null, ys), maxy = Math.max.apply(null, ys);
  const span = Math.max(maxx - minx, maxy - miny) || 1;
  const pad = span * 0.08, fs = span * 0.03, rad = span * 0.006;
  svg.setAttribute('viewBox', [minx - pad, miny - pad, maxx - minx + 2 * pad, maxy - miny + 2 * pad].join(' '));

  const line = (p1, p2, stroke, w, dash) => svg.appendChild(svgEl('line', {
    x1: p1.x, y1: -p1.y, x2: p2.x, y2: -p2.y, stroke: stroke, 'stroke-width': w,
    'stroke-dasharray': dash || 'none', 'vector-effect': 'non-scaling-stroke'
  }));
  D.edgeLines.forEach(e => line(e[0], e[1], 'var(--meas)', 1.5));
  line(D.A, D.B, 'var(--ab)', 1, '4 3');
  D.axes.forEach(a => {
    const p0 = a.pts[0], p1 = a.pts[a.pts.length - 1];
    const side = a.label === '0' ? 'var(--ab)' : a.label[0] === 'L' ? 'var(--c-l)' : 'var(--c-r)';
    line(p0, p1, side, a.label === '0' ? 2 : 1);
    a.pts.forEach(p => svg.appendChild(svgEl('circle', { cx: p.x, cy: -p.y, r: rad, fill: 'var(--pt)' })));
    svg.appendChild(svgEl('text', { x: p0.x, y: -p0.y - rad * 2, 'font-size': fs, fill: side, 'text-anchor': 'middle' }, a.label));
  });
  D.meas.forEach(p => svg.appendChild(svgEl('rect', {
    x: p.x - rad, y: -p.y - rad, width: rad * 2, height: rad * 2, fill: 'var(--meas)'
  })));
  // excluded points: red cross + name, so the surveyor sees what was dropped
  D.excluded.forEach(p => {
    const k = rad * 1.6;
    [[-k, -k, k, k], [-k, k, k, -k]].forEach(d => svg.appendChild(svgEl('line', {
      x1: p.x + d[0], y1: -p.y + d[1], x2: p.x + d[2], y2: -p.y + d[3], stroke: 'var(--ex)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke'
    })));
    svg.appendChild(svgEl('text', { x: p.x, y: -p.y - rad * 3, 'font-size': fs, fill: 'var(--ex)', 'text-anchor': 'middle' }, p.name));
  });
  [['A', D.A], ['B', D.B]].forEach(t => svg.appendChild(
    svgEl('text', { x: t[1].x, y: -t[1].y - rad * 2, 'font-size': fs * 1.3, fill: 'var(--ab)', 'text-anchor': 'middle', 'font-weight': 'bold' }, t[0])));
}

// ---------- main run ----------
function run() {
  saveParams();
  $('msg').textContent = '';
  $('out').hidden = true;
  $('empty').hidden = false;
  outputText = '';
  reportText = '';
  const text = $('input').value;
  $('drop').classList.toggle('has-file', Boolean(text.trim()));
  if (!text.trim()) { setStatus('Load or paste the measured points to begin.', 'info'); return; }
  if (text.length > MAX_BYTES) { showList('err', ['Input is larger than 5 MB.']); setStatus('Input is larger than 5 MB.', 'error'); return; }
  try {
    const order = $('order').value;
    const parsed = Geo.parsePoints(text, order);
    const w = $('width').value.trim();
    const res = Geo.compute(parsed.points, {
      offL: Geo.parseList($('offL').value),
      offR: Geo.parseList($('offR').value),
      nPts: parseInt($('nPts').value, 10),
      width: w ? Geo.parseNum(w) : null,
      insetA: $('insetA').value.trim() ? Geo.parseNum($('insetA').value) : 0,
      insetB: $('insetB').value.trim() ? Geo.parseNum($('insetB').value) : 0,
      startNr: parseInt($('startNr').value, 10) || 1
    });
    const warnings = parsed.errors.concat(res.warnings);
    showList('warn', warnings);
    outputText = Geo.formatOutput(res.rows, { order: order, sep: SEP[$('sep').value], crlf: $('crlf').checked });
    reportText = Geo.formatReport(res, { name: fileBase, date: new Date().toISOString().slice(0, 10), crlf: $('crlf').checked });
    renderStats(res);
    renderPlan(res);
    renderTable(res.rows);
    $('out').hidden = false;
    $('empty').hidden = true;
    setStatus('Computed ' + res.rows.length + ' point(s) on ' + res.axes.length + ' axes · plane σ ' +
      (res.sigma * 1000).toFixed(1) + ' mm' +
      (res.excluded.length ? ' · ' + res.excluded.length + ' point(s) excluded' : '') +
      (warnings.length ? ' · ' + warnings.length + ' warning(s)' : '') + '. Ready to download.',
      warnings.length || res.excluded.length ? 'warning' : 'success');
  } catch (e) {
    showList('err', [e.message]);
    setStatus(e.message, 'error');
  }
}

// ---------- buttons ----------
function save(text, filename) {
  if (!text) return;
  downloadText(text, filename);
}
const download = () => { save(outputText, fileBase + '_out.txt'); if (outputText) setStatus('Download started: ' + fileBase + '_out.txt', 'success'); };
const downloadReport = () => { save(reportText, fileBase + '_report.txt'); if (reportText) setStatus('Download started: ' + fileBase + '_report.txt', 'success'); };
async function copy() {
  if (!outputText) return;
  try {
    await copyText(outputText);
    setStatus('Copied ' + outputText.split(/\r?\n/).filter(Boolean).length + ' row(s) to the clipboard.', 'success');
  } catch {
    setStatus('The browser blocked the clipboard. Use Download instead.', 'error');
  }
}

// ---------- start ----------
initTheme();
loadParams();
let timer = null;
const later = () => { clearTimeout(timer); timer = setTimeout(run, 200); };
FIELDS.concat(['input']).forEach(id => { $(id).addEventListener('input', later); $(id).addEventListener('change', later); });
function loadFile(f) {
  if (f.size > MAX_BYTES) {
    $('msg').textContent = '';
    showList('err', ['File is larger than 5 MB — not loaded.']);
    setStatus('File is larger than 5 MB — not loaded.', 'error');
    return;
  }
  // Only a safe subset of the file name is used for the download names.
  fileBase = f.name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'trasse';
  const rd = new FileReader();
  rd.onload = () => { $('input').value = String(rd.result); run(); };
  rd.readAsText(f);
}
// The drop zone is a button: click opens the picker, files can also be dropped on it.
bindDropZone($('drop'), $('file'), files => loadFile(files[0]));
$('clear').addEventListener('click', () => { $('input').value = ''; $('file').value = ''; fileBase = 'trasse'; run(); $('input').focus(); });
$('dl').addEventListener('click', download);
$('report').addEventListener('click', downloadReport);
$('copy').addEventListener('click', copy);
run();
