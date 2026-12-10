// Unit tests of src/core.js (geometry, parser, output). Run: npm run test:unit
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Geo } from '../src/core.js';

// --- synthetic data: known plane, road at azimuth 35°, 8 m wide, 50 m long ---
const E0 = 500000, N0 = 5400000, H0 = 100;
const az = 35 * Math.PI / 180;
const r = { x: Math.sin(az), y: Math.cos(az) };      // along the road
const q = { x: -r.y, y: r.x };                       // across
const PA = 0.01, PB = -0.025;                        // slopes in E and N (m/m)
const hAt = (e, n) => H0 + PA * (e - E0) + PB * (n - N0);
const at = (t, s) => { const e = E0 + t * r.x + s * q.x, n = N0 + t * r.y + s * q.y; return { e, n, h: hAt(e, n) }; };

const pts = [];
// axis A-B across the road, through t=0 (middle of the section)
const A = at(0, -12), B = at(0, 12);
pts.push({ name: 'A', ...A }, { name: 'B', ...B });
let k = 1;
for (let t = -25; t <= 25.001; t += 5) {
  [-4, 4].forEach(s => pts.push({ name: String(k++), ...at(t, s) }));
}

const res = Geo.compute(pts, { startNr: 1 });
// main axis A-B, shared by the offset and side checks
const ab = { x: B.e - A.e, y: B.n - A.n }, abl = Math.hypot(ab.x, ab.y);

test('1) plane recovered', () => {
  assert(Math.abs(res.plane.a - PA) < 1e-9 && Math.abs(res.plane.b - PB) < 1e-9, 'plane slopes');
  assert(res.sigma < 1e-9, 'residuals are zero');
});

test('2) 7 axes × 5 points = 35', () => {
  assert.strictEqual(res.rows.length, 35);
  assert.deepStrictEqual(res.axes.map(a => a.label), ['L20', 'L10', 'L5', '0', 'R5', 'R10', 'R20']);
});

test('3) width from edges = 8 m, spacing 2 m, heights from the plane', () => {
  res.axes.forEach(ax => {
    assert(Math.abs(ax.widthMeasured - 8) < 1e-6, 'width ' + ax.label);
    for (let i = 1; i < ax.pts.length; i++) {
      const d = Math.hypot(ax.pts[i].e - ax.pts[i - 1].e, ax.pts[i].n - ax.pts[i - 1].n);
      assert(Math.abs(d - 2) < 1e-6, 'spacing 2 m ' + ax.label);
    }
    ax.pts.forEach(p => assert(Math.abs(p.h - hAt(p.e, p.n)) < 1e-9, 'height ' + ax.label));
  });
});

test('4) axis offset from the main axis: distance between parallel lines', () => {
  function distToMain(p) { return Math.abs((p.e - A.e) * ab.y - (p.n - A.n) * ab.x) / abl; }
  const expected = { L20: 20, L10: 10, L5: 5, '0': 0, R5: 5, R10: 10, R20: 20 };
  res.axes.forEach(ax => assert(Math.abs(distToMain(ax.pts[0]) - expected[ax.label]) < 1e-6, 'offset ' + ax.label));
});

test('5) left/right: L is the positive side of the normal (-uy, ux)', () => {
  const u = { x: ab.x / abl, y: ab.y / abl }, nL = { x: -u.y, y: u.x };
  const side = p => (p.e - A.e) * nL.x + (p.n - A.n) * nL.y;
  assert(side(res.axes[0].pts[0]) > 0 && side(res.axes[6].pts[0]) < 0, 'left/right side');
});

test('6) warnings: axis at 20 m — section is ±25 m, axis inside, so no warnings', () => {
  assert.strictEqual(res.warnings.length, 0, 'warnings: ' + res.warnings.join('; '));
});

test('7) outside the section -> warning', () => {
  const far = Geo.compute(pts, { offL: [40], offR: [5] });
  assert(far.warnings.some(w => w.includes('outside the measured')), 'extrapolation');
});

test('8) fixed width 8 m matches; 6 m gives a warning', () => {
  assert.strictEqual(Geo.compute(pts, { width: 8 }).warnings.length, 0);
  assert(Geo.compute(pts, { width: 6 }).warnings.some(w => w.includes('width')));
});

test('9) 2 mm noise -> sigma on the order of mm, heights within a few mm', () => {
  const noisy = pts.map((p, i) => i < 2 ? p : { ...p, h: p.h + (i % 2 ? 0.002 : -0.002) });
  const rn = Geo.compute(noisy, {});
  assert(rn.sigma < 0.01);
  rn.axes.forEach(ax => ax.pts.forEach(p => assert(Math.abs(p.h - hAt(p.e, p.n)) < 0.005)));
});

test('10) parser: various separators, decimal comma, NEH order, garbage', () => {
  const txt = [
    '# header', 'A 100,5 200,25 50,125', 'B;1;2;3', '3, 10.5, 20.5, 30.5', '4\t1\t2\t3', 'Nr E N H', '5 1'
  ].join('\n');
  const pp = Geo.parsePoints(txt, 'ENH');
  assert.strictEqual(pp.points.length, 4);
  assert.deepStrictEqual(pp.points[0], { name: 'A', e: 100.5, n: 200.25, h: 50.125 });
  assert.strictEqual(pp.errors.length, 2);
  assert.deepStrictEqual(Geo.parsePoints('1 10 20 30', 'NEH').points[0], { name: '1', e: 20, n: 10, h: 30 });

  assert.strictEqual(Geo.parsePoints('P1 | 1.5 | 2.5 | 3.5', 'ENH').points[0].h, 3.5); // separator |
});

test('11) output', () => {
  const out = Geo.formatOutput([{ nr: 7, e: 1.5, n: 2.25, h: 3 }], { sep: ';', crlf: true });
  assert.strictEqual(out, '7;1.500;2.250;3.000\r\n');
  assert.deepStrictEqual(Geo.parseList('5 10;7,5'), [5, 10, 7.5]);
});

test('12) errors', () => {
  assert.throws(() => Geo.compute(pts.slice(0, 5), {}), /At least 6/);
});

test('13) automatic rejection of a gross height error (plus clean data is never touched), 14) report', () => {
  assert.strictEqual(res.excluded.length, 0, 'clean data: nothing excluded');
  const bad = pts.map(p => ({ ...p }));
  bad[7].h += 0.75;                                   // one wrong height, 750 mm
  const rb = Geo.compute(bad, { startNr: 1 });
  assert.strictEqual(rb.excluded.length, 1, 'one point excluded');
  assert.strictEqual(rb.excluded[0].name, bad[7].name, 'the right point excluded');
  assert(Math.abs(rb.excluded[0].residual - 0.75) < 1e-6, 'deviation reported');
  assert(rb.warnings.some(w => w.includes('excluded')), 'exclusion warning');
  assert(rb.sigma < 1e-9 && Math.abs(rb.plane.a - PA) < 1e-9, 'plane unaffected by the bad point');
  assert.strictEqual(rb.rows.length, 35, 'output still complete');
  // two bad points on different edges
  const bad2 = bad.map(p => ({ ...p })); bad2[12].h -= 0.3;
  assert.strictEqual(Geo.compute(bad2, { startNr: 1 }).excluded.length, 2, 'two excluded');
  // switched off
  assert.strictEqual(Geo.compute(bad, { outlierTol: 0 }).excluded.length, 0, 'rejection can be disabled');

  // heavily corrupted data: at most 20 % dropped, and the bad quality is still visible
  const many = pts.map((p, i) => ([4, 7, 10, 13, 16, 19].includes(i)) ? { ...p, h: p.h + (i % 2 ? 1 : -1) * (0.4 + i * 0.1) } : { ...p });
  const rm = Geo.compute(many, { startNr: 1 });
  assert(rm.excluded.length <= Math.floor((pts.length - 2) * 0.2), 'exclusion cap');
  assert(rm.warnings.length > 0 && rm.sigma > 0.1, 'garbage data is flagged, not silently cleaned');

  // 14) report
  const rep = Geo.formatReport(rb, { name: 'x.txt', date: '2026-01-01' });
  ['AXIS STAKING REPORT', 'excluded: 1', bad[7].name, 'Road azimuth', 'Along the road', 'Across the road',
   'Steepest gradient', 'Distance between the two edge lines', 'Residuals of used points'].forEach(t =>
    assert(rep.includes(t), 'report contains: ' + t));
  assert(rep.includes('Along the road: ' + rb.slopeAlong.toFixed(3) + ' %'), 'report slope value');
  assert(Geo.formatReport(rb, { crlf: true }).includes('\r\n'), 'report CRLF');
});

test('15) slopes and azimuth in the report data match the synthetic truth (sign depends on PCA direction)', () => {
  assert(Math.abs(Math.abs(res.slopeAlong) - Math.abs(PA * r.x + PB * r.y) * 100) < 1e-6, 'slope along');
  assert(Math.abs(Math.abs(res.slopeCross) - Math.abs(PA * q.x + PB * q.y) * 100) < 1e-6, 'slope across');
  assert(Math.abs(res.report.gradientPercent - Math.hypot(PA, PB) * 100) < 1e-6, 'steepest gradient');
  assert(Math.abs(res.azimuth - 35) < 1e-6, 'road azimuth');
});

test('16) plan position (E/N) check', () => {
  const pe = pts.map(p => ({ ...p }));
  pe[9].e += 1.2;                                     // typo of 1.2 m in E (height consistent with true place is irrelevant)
  const rp = Geo.compute(pe, { startNr: 1 });
  assert(rp.excluded.some(x => x.name === pe[9].name && x.kind === 'position'), 'position error excluded');
  assert(rp.rows.length === 35, 'output complete after position exclusion');
  // the straight edges are recovered again: widths 8 m
  rp.axes.forEach(ax => assert(Math.abs(ax.widthMeasured - 8) < 1e-3, 'width after position exclusion'));
  const farPt = pts.map(p => ({ ...p })); farPt[5].n += 80;           // far away typo
  const rf = Geo.compute(farPt, { startNr: 1 });
  assert(rf.excluded.some(x => x.name === farPt[5].name), 'far typo excluded');
  assert.strictEqual(Geo.compute(pe, { outlierTolPlan: 0 }).excluded.filter(x => x.kind === 'position').length, 0, 'plan check can be disabled');
  // small natural edge wobble (10 cm) is NOT rejected
  const wob = pts.map((p, i) => i > 1 && i % 3 === 0 ? { ...p, e: p.e + 0.1 * Math.cos(az), n: p.n - 0.1 * Math.sin(az) } : { ...p });
  assert.strictEqual(Geo.compute(wob, { startNr: 1 }).excluded.length, 0, 'natural wobble kept');
});

test('17) parameter sanity limits', () => {
  assert.throws(() => Geo.compute(pts, { nPts: 100000 }), /At most 1000/);
  assert.throws(() => Geo.compute(pts, { offL: new Array(200).fill(1) }), /At most 100/);
  assert.throws(() => Geo.compute(pts, { width: -3 }), /Width/);
});

test('18) edge insets: first/last point stay inside the edge by the given distance, per side', () => {
  const ri = Geo.compute(pts, { startNr: 1, insetA: 0.5, insetB: 1.0 });
  ri.axes.forEach(ax => {
    const first = ax.pts[0], last = ax.pts[ax.pts.length - 1];
    assert(Math.abs(Math.hypot(last.e - first.e, last.n - first.n) - (8 - 0.5 - 1.0)) < 1e-6, 'span with insets');
    const base = res.axes.find(a => a.label === ax.label);
    // 0.5 m from the first edge point (A side), 1.0 m before the last one
    assert(Math.abs(Math.hypot(first.e - base.pts[0].e, first.n - base.pts[0].n) - 0.5) < 1e-6, 'inset A');
    assert(Math.abs(Math.hypot(last.e - base.pts[4].e, last.n - base.pts[4].n) - 1.0) < 1e-6, 'inset B');
    assert.strictEqual(ax.pts.length, 5);
  });
  assert.strictEqual(ri.rows.length, 35);
  assert.strictEqual(res.insets.a, 0, 'default inset 0');
  assert.throws(() => Geo.compute(pts, { insetA: 5, insetB: 4 }), /do not fit/);
  assert.throws(() => Geo.compute(pts, { insetA: -1 }), /insets/);
  assert(Geo.formatReport(ri, {}).includes('Edge inset: 0.50 m on the A side, 1.00 m on the B side'), 'inset in report');
});

test('19) samples/input.txt with the default parameters gives exactly samples/output_example.txt', () => {
  const read = name => readFileSync(new URL('../samples/' + name, import.meta.url), 'utf8');
  const parsed = Geo.parsePoints(read('input.txt'), 'ENH');
  const result = Geo.compute(parsed.points, { offL: [5, 10, 20], offR: [5, 10, 20], nPts: 5, startNr: 1001, insetA: 0, insetB: 0, width: null });
  assert.strictEqual(Geo.formatOutput(result.rows, { order: 'ENH', sep: ' ', crlf: false }), read('output_example.txt'));
});
