/*
 * core.js — all the math, no DOM access (ES module: browser bundle and Node tests).
 *
 * Idea:
 *  1. Input: points A and B (main axis) + measured points on the edges of one carriageway.
 *  2. Least-squares plane H = h0 + a*x + b*y through the measured points (x,y relative to the centroid).
 *  3. Road direction = main axis of the point scatter (PCA); the two edges are two groups of points.
 *  4. Axes are parallel to A-B, shifted left/right by the given offsets.
 *  5. Each axis is intersected with both edges; N points are placed between the
 *     intersections, with heights taken from the plane.
 */
'use strict';

// ---------- helpers ----------

// Number from a string; decimal comma is accepted ("12,345")
const parseNum = s => Number(String(s).trim().replace(',', '.'));

const mean = arr => arr.reduce((s, v) => s + v, 0) / arr.length;

// List of positive numbers: "5 10 20" or "5;10;20"
function parseList(str) {
  return String(str).split(/[;\s]+/).map(parseNum).filter(v => isFinite(v) && v > 0);
}

// ---------- input TXT parser ----------
// Line: Nr E N H [code...]. Separator: spaces/tab, ';' or ','.
// order: 'ENH' (Easting Northing Height) or 'NEH' (Northing Easting Height).
// Empty lines and lines starting with # or // are skipped.
function parsePoints(text, order) {
  const points = [];
  const errors = [];
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim().replace(/\|/g, ';'); // '|' is also a separator (as in Universal Coordinate Converter)
    if (!line || line[0] === '#' || line.startsWith('//')) return;

    let tok;
    if (line.indexOf(';') >= 0) tok = line.split(';');
    else if (!/\s/.test(line)) tok = line.split(',');
    else if (/,\s/.test(line)) tok = line.split(/\s*,\s*/);
    else tok = line.split(/\s+/);
    tok = tok.map(s => s.trim()).filter(s => s !== '');

    let name, nums;
    if (tok.length >= 4) { name = tok[0]; nums = tok.slice(1, 4); }
    else if (tok.length === 3) { name = String(points.length + 1); nums = tok; }
    else { errors.push('line ' + (i + 1) + ': fewer than 3 numbers'); return; }

    const v = nums.map(parseNum);
    if (v.some(x => !isFinite(x))) {
      errors.push('line ' + (i + 1) + ': cannot parse ("' + line.slice(0, 40) + '")');
      return;
    }
    points.push(order === 'NEH'
      ? { name: name, e: v[1], n: v[0], h: v[2] }
      : { name: name, e: v[0], n: v[1], h: v[2] });
  });
  return { points: points, errors: errors };
}

// ---------- least-squares plane ----------
// L = points already centred on the centroid (x,y,z), hence c = 0.
function fitPlane(L) {
  let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
  for (const p of L) {
    sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y;
    sxz += p.x * p.z; syz += p.y * p.z;
  }
  const det = sxx * syy - sxy * sxy;
  if (det <= 1e-9 * (sxx + syy) * (sxx + syy)) {
    throw new Error('Points are collinear — the plane is undefined.');
  }
  return {
    a: (sxz * syy - syz * sxy) / det,
    b: (syz * sxx - sxz * sxy) / det
  };
}

// Least-squares line s = alpha + beta*t
function fitLine(ts, ss) {
  const tm = mean(ts), sm = mean(ss);
  let stt = 0, sts = 0;
  for (let i = 0; i < ts.length; i++) {
    stt += (ts[i] - tm) * (ts[i] - tm);
    sts += (ts[i] - tm) * (ss[i] - sm);
  }
  if (stt < 1e-9) throw new Error('Points of one edge have no spread along the road — spread along the road is required.');
  const beta = sts / stt;
  return { alpha: sm - beta * tm, beta: beta };
}

// ---------- main computation ----------
// points[0]=A, points[1]=B, the rest are measured points on the edges.
// opt: offL, offR (offset arrays, m), nPts, width (null = from the edges), startNr,
//      insetA / insetB (m): how far the first / last point of every axis stays inside the asphalt
//      edge on the A side / B side (0 = point exactly on the edge)
function compute(points, opt) {
  const o = Object.assign({ offL: [5, 10, 20], offR: [5, 10, 20], nPts: 5, width: null, insetA: 0, insetB: 0, startNr: 1001 }, opt || {});
  if (points.length < 6) {
    throw new Error('At least 6 points required: 2 axis points + 4 edge points (more is better).');
  }
  if (!(o.nPts >= 2)) throw new Error('At least 2 points per axis are required.');
  // Sanity limits: protect against absurd parameters (huge loops / memory).
  if (o.nPts > 1000) throw new Error('At most 1000 points per axis.');
  if (o.offL.length + o.offR.length > 100) throw new Error('At most 100 axes.');
  if (!(o.insetA >= 0 && o.insetA < 100 && o.insetB >= 0 && o.insetB < 100)) {
    throw new Error('Edge insets must be numbers from 0 to 100 m.');
  }
  if (o.width !== null && !(o.width > 0 && o.width < 1000)) throw new Error('Width must be a positive number below 1000 m.');

  const warnings = [];
  const A = points[0], B = points[1];
  const allM = points.slice(2);
  let M = allM.slice();
  const excluded = [];

  // At most 20 % of the points (min. 2) may be dropped in total; more means the data set itself is bad.
  const maxExcl = Math.max(2, Math.floor(allM.length * 0.2));

  // --- plan position (E/N) check: a point far off its edge line is a typo or a wrong point ---
  // Each edge is a straight line in plan view. The worst point of each edge is tested against the
  // line fitted WITHOUT it (same idea as for heights: a wrong point must not hide itself by
  // bending the line). Limit = max(tolerance, 3.5 * sigma of the clean line). The default
  // tolerance is 0.5 m because hand-measured asphalt edges are not perfectly straight.
  // A single point alone on one side of the road is far from both edges and is rejected directly.
  const tolPlan = o.outlierTolPlan === undefined ? 0.5 : o.outlierTolPlan;
  const planScan = list => {
    const ce = mean(list.map(p => p.e)), cn = mean(list.map(p => p.n));
    const lc = list.map(p => ({ x: p.e - ce, y: p.n - cn }));
    let cxx = 0, cyy = 0, cxy = 0;
    for (const p of lc) { cxx += p.x * p.x; cyy += p.y * p.y; cxy += p.x * p.y; }
    const t2 = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const rr = { x: Math.cos(t2), y: Math.sin(t2) }, qq = { x: -rr.y, y: rr.x };
    const TT = lc.map(p => p.x * rr.x + p.y * rr.y), SS = lc.map(p => p.x * qq.x + p.y * qq.y);
    const lo = Math.min.apply(null, SS), hi = Math.max.apply(null, SS);
    if (hi - lo < 0.5) return null;
    const grp = [[], []];
    SS.forEach((v, i) => grp[v < (lo + hi) / 2 ? 0 : 1].push(i));
    let best = null;
    grp.forEach((g, k) => {
      if (g.length === 1) {
        const other = grp[1 - k];
        const dev = SS[g[0]] - mean(other.map(i => SS[i]));
        best = { wi: g[0], dev: dev, limit: tolPlan, ratio: Infinity };
        return;
      }
      if (g.length < 4) return;
      const ln = fitLine(g.map(i => TT[i]), g.map(i => SS[i]));
      let wi = g[0], wr = 0;
      g.forEach(i => { const v = Math.abs(SS[i] - (ln.alpha + ln.beta * TT[i])); if (v > wr) { wr = v; wi = i; } });
      const rest = g.filter(i => i !== wi);
      const cl = fitLine(rest.map(i => TT[i]), rest.map(i => SS[i]));
      const sig = Math.sqrt(rest.reduce((sum, i) => sum + Math.pow(SS[i] - (cl.alpha + cl.beta * TT[i]), 2), 0) / Math.max(1, rest.length - 2));
      const dev = SS[wi] - (cl.alpha + cl.beta * TT[wi]);
      const limit = Math.max(tolPlan, 3.5 * sig);
      const ratio = Math.abs(dev) / limit;
      if (ratio > 1 && (!best || ratio > best.ratio)) best = { wi: wi, dev: dev, limit: limit, ratio: ratio };
    });
    return best;
  };
  while (tolPlan > 0 && M.length > 4 && excluded.length < maxExcl) {
    let c;
    try { c = planScan(M); } catch (e) { break; }
    if (!c) break;
    const bad = M[c.wi];
    excluded.push({ name: bad.name, e: bad.e, n: bad.n, h: bad.h, kind: 'position', residual: c.dev, limit: c.limit });
    warnings.push('Point ' + bad.name + ' excluded: position is ' + Math.abs(c.dev).toFixed(2) +
      ' m off its edge line (limit ' + c.limit.toFixed(2) + ' m) — probable E/N error.');
    M = M.filter((x, i) => i !== c.wi);
  }

  // --- plane, with automatic rejection of bad height measurements ---
  // Take the point with the largest residual and refit the plane WITHOUT it. The point is a
  // gross error when its deviation from that clean plane is larger than
  //   limit = max(tolerance, 3.5 * sigma of the clean fit).
  // (Testing against the plane that includes the point would not work: one wrong height bends
  // the plane and inflates sigma, so the outlier hides itself.) Repeat, one point at a time.
  // Never drops below 4 edge points (2 per edge are the minimum).
  const tol = o.outlierTol === undefined ? 0.02 : o.outlierTol;
  const fitAll = list => {
    const e = mean(list.map(p => p.e)), n = mean(list.map(p => p.n)), h = mean(list.map(p => p.h));
    const lc = list.map(p => ({ x: p.e - e, y: p.n - n, z: p.h - h }));
    const f = fitPlane(lc);
    const rs = lc.map(p => p.z - (f.a * p.x + f.b * p.y));
    return { e0: e, n0: n, h0: h, L: lc, pl: f, res: rs };
  };
  let fit = fitAll(M);
  while (tol > 0 && M.length > 4) {
    let wi = 0;
    fit.res.forEach((v, i) => { if (Math.abs(v) > Math.abs(fit.res[wi])) wi = i; });
    const rest = M.filter((p, i) => i !== wi);
    let clean;
    try { clean = fitAll(rest); } catch (e) { break; }
    const bad = M[wi];
    const sig = Math.sqrt(clean.res.reduce((sum, v) => sum + v * v, 0) / Math.max(1, rest.length - 3));
    // deviation of the candidate from the clean plane (local coordinates of the clean fit)
    const dev = (bad.h - clean.h0) - (clean.pl.a * (bad.e - clean.e0) + clean.pl.b * (bad.n - clean.n0));
    const limit = Math.max(tol, 3.5 * sig);
    if (Math.abs(dev) <= limit) break;
    if (excluded.length >= maxExcl) {
      warnings.push('Too many suspicious points (more than ' + maxExcl + ') — check the measurements; point ' + bad.name + ' deviates ' + (dev * 1000).toFixed(0) + ' mm.');
      break;
    }
    excluded.push({ name: bad.name, e: bad.e, n: bad.n, h: bad.h, kind: 'height', residual: dev, limit: limit });
    warnings.push('Point ' + bad.name + ' excluded: height deviates ' + (dev * 1000).toFixed(0) +
      ' mm from the plane of the other points (limit ' + (limit * 1000).toFixed(0) + ' mm) — probable measurement error.');
    M = rest;
    fit = clean;
  }
  const e0 = fit.e0, n0 = fit.n0, h0 = fit.h0, L = fit.L, pl = fit.pl, res = fit.res;
  const loc = p => ({ x: p.e - e0, y: p.n - n0, z: p.h - h0 });
  let maxI = 0;
  res.forEach((v, i) => { if (Math.abs(v) > Math.abs(res[maxI])) maxI = i; });
  const ssq = res.reduce((s, v) => s + v * v, 0);
  const sigma = Math.sqrt(ssq / Math.max(1, L.length - 3));
  if (Math.abs(res[maxI]) > 0.02) {
    warnings.push('Plane residual at point ' + M[maxI].name + ' = ' +
      (res[maxI] * 1000).toFixed(0) + ' mm — check the measurement.');
  }

  // --- road direction (PCA in plan view) ---
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of L) { sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const r = { x: Math.cos(th), y: Math.sin(th) };   // along the road
  const q = { x: -r.y, y: r.x };                    // across the road
  const T = L.map(p => p.x * r.x + p.y * r.y);
  const S = L.map(p => p.x * q.x + p.y * q.y);

  // --- two edges: split at the middle of the cross-road spread ---
  const smin = Math.min.apply(null, S), smax = Math.max.apply(null, S);
  if (smax - smin < 0.5) throw new Error('Cannot split the points into two edges (cross-road spread < 0.5 m).');
  const mid = (smin + smax) / 2;
  const groups = [[], []];
  S.forEach((s, i) => groups[s < mid ? 0 : 1].push(i));
  if (groups[0].length < 2 || groups[1].length < 2) {
    throw new Error('Each edge needs at least 2 points.');
  }
  const edges = groups.map(g => {
    const ln = fitLine(g.map(i => T[i]), g.map(i => S[i]));
    const ts = g.map(i => T[i]);
    const tmin = Math.min.apply(null, ts), tmax = Math.max.apply(null, ts);
    return {
      idx: g, alpha: ln.alpha, beta: ln.beta, tmin: tmin, tmax: tmax,
      // direction vector of the edge line in plan view
      w: { x: r.x + ln.beta * q.x, y: r.y + ln.beta * q.y },
      // 4 extreme points = plane boundary
      cornerMin: M[g[ts.indexOf(tmin)]], cornerMax: M[g[ts.indexOf(tmax)]]
    };
  });
  const tLo = Math.max(edges[0].tmin, edges[1].tmin);
  const tHi = Math.min(edges[0].tmax, edges[1].tmax);

  // --- axis A-B ---
  const a = loc(A), b = loc(B);
  const dl = Math.hypot(b.x - a.x, b.y - a.y);
  if (dl < 0.01) throw new Error('Points A and B coincide.');
  const u = { x: (b.x - a.x) / dl, y: (b.y - a.y) / dl };  // A -> B
  const n = { x: -u.y, y: u.x };                           // "left" of A -> B

  // Intersection of the axis (P + tau*u) with an edge: tau*u - t*w = alpha*q - P
  function intersect(P, edge) {
    const rx = edge.alpha * q.x - P.x, ry = edge.alpha * q.y - P.y;
    const det = -u.x * edge.w.y + u.y * edge.w.x;
    if (Math.abs(det) < 1e-6) throw new Error('Axis is parallel to the edge — check points A and B.');
    return {
      tau: (-rx * edge.w.y + edge.w.x * ry) / det,
      t: (u.x * ry - u.y * rx) / det
    };
  }

  // Axis list: left (farthest -> nearest), main, right (nearest -> farthest)
  const axesDef = [];
  o.offL.slice().sort((p, c) => c - p).forEach(d => axesDef.push({ label: 'L' + d, d: +d }));
  axesDef.push({ label: '0', d: 0 });
  o.offR.slice().sort((p, c) => p - c).forEach(d => axesDef.push({ label: 'R' + d, d: -d }));

  const rows = [];
  let nr = o.startNr;
  const axes = axesDef.map(def => {
    const P = { x: a.x + n.x * def.d, y: a.y + n.y * def.d };
    const i1 = intersect(P, edges[0]), i2 = intersect(P, edges[1]);
    const lo = Math.min(i1.tau, i2.tau), hi = Math.max(i1.tau, i2.tau);
    const widthMeasured = hi - lo;
    let end = hi;
    if (o.width) {
      end = lo + o.width;
      if (Math.abs(o.width - widthMeasured) > 0.3) {
        warnings.push('Axis ' + def.label + ': width from edges ' + widthMeasured.toFixed(2) +
          ' m, given ' + o.width + ' m.');
      }
    }
    if (Math.min(i1.t, i2.t) < tLo - 0.5 || Math.max(i1.t, i2.t) > tHi + 0.5) {
      warnings.push('Axis ' + def.label + ' is outside the measured section — plane is extrapolated.');
    }
    // Insets: first point is insetA inside the edge on the A side, last point insetB inside the B side.
    const first = lo + o.insetA, last = end - o.insetB;
    if (!(last > first)) {
      throw new Error('Axis ' + def.label + ': edge insets (' + o.insetA + ' + ' + o.insetB +
        ' m) do not fit into the width of ' + (end - lo).toFixed(2) + ' m.');
    }
    const pts = [];
    for (let k = 0; k < o.nPts; k++) {
      const tau = first + (last - first) * k / (o.nPts - 1);
      const x = P.x + tau * u.x, y = P.y + tau * u.y;
      const pt = {
        x: x, y: y,
        e: e0 + x, n: n0 + y,
        h: h0 + pl.a * x + pl.b * y
      };
      pts.push(pt);
      rows.push({ nr: nr++, axis: def.label, idx: k + 1, e: pt.e, n: pt.n, h: pt.h });
    }
    return { label: def.label, d: def.d, widthMeasured: widthMeasured, span: last - first, pts: pts };
  });

  // --- drawing data ---
  const edgeLine = (edge, t) => ({ x: t * r.x + (edge.alpha + edge.beta * t) * q.x,
                                   y: t * r.y + (edge.alpha + edge.beta * t) * q.y });
  const draw = {
    meas: L.map((p, i) => ({ x: p.x, y: p.y, name: M[i].name })),
    excluded: excluded.map(x => ({ x: x.e - e0, y: x.n - n0, name: x.name })),
    A: a, B: b,
    edgeLines: edges.map(ed => [edgeLine(ed, ed.tmin), edgeLine(ed, ed.tmax)]),
    axes: axes
  };

  // --- data for the report ---
  const deg = 180 / Math.PI;
  const mod = (v, m) => ((v % m) + m) % m;
  const azRoad = mod(Math.atan2(r.x, r.y) * deg, 360);          // direction of r, 0..360
  const slopeAlong = (pl.a * r.x + pl.b * r.y) * 100;           // %
  const slopeCross = (pl.a * q.x + pl.b * q.y) * 100;           // % (positive = rises towards q)
  // Azimuth of q = azimuth of r minus 90° (q is r rotated counter-clockwise).
  const azQ = mod(azRoad - 90, 360);
  const grad = Math.hypot(pl.a, pl.b);                          // steepest gradient, m/m
  const pointInfo = M.map((p, i) => ({ name: p.name, e: p.e, n: p.n, h: p.h, residual: res[i] }));
  const edgeInfo = edges.map((ed, k) => {
    const g = ed.idx;
    const rms = Math.sqrt(g.reduce((sum, i) => sum + Math.pow(S[i] - (ed.alpha + ed.beta * T[i]), 2), 0) / g.length);
    return { count: g.length, length: ed.tmax - ed.tmin, rmsPlan: rms,
             headingOffset: Math.atan(ed.beta) * deg, names: g.map(i => M[i].name) };
  });

  return {
    plane: { a: pl.a, b: pl.b, h0: h0, e0: e0, n0: n0 },
    sigma: sigma,
    maxRes: { name: M[maxI].name, v: res[maxI] },
    slopeAlong: slopeAlong,
    slopeCross: slopeCross,
    azimuth: mod(azRoad, 180),
    report: {
      azimuthRoad: azRoad,
      azimuthRiseAcross: slopeCross >= 0 ? azQ : mod(azQ + 180, 360),
      gradientPercent: grad * 100,
      gradientDeg: Math.atan(grad) * deg,
      azimuthSteepestRise: mod(Math.atan2(pl.a, pl.b) * deg, 360),
      slopeAlongDeg: Math.atan(slopeAlong / 100) * deg,
      slopeCrossDeg: Math.atan(slopeCross / 100) * deg,
      abLength: dl,
      sectionLength: tHi - tLo,
      edgeSeparation: Math.abs(edges[1].alpha - edges[0].alpha),
      edges: edgeInfo,
      points: pointInfo,
      pointsTotal: allM.length
    },
    excluded: excluded,
    insets: { a: o.insetA, b: o.insetB },
    corners: [edges[0].cornerMin, edges[0].cornerMax, edges[1].cornerMin, edges[1].cornerMax],
    axes: axes, rows: rows, warnings: warnings, draw: draw
  };
}

// ---------- separate report (asphalt / plane information) ----------
// opt: name (input file name), date (string), crlf
function formatReport(res, opt) {
  const o = Object.assign({ name: '', date: '', crlf: false }, opt || {});
  const R = res.report, pl = res.plane;
  const f = (v, d) => v.toFixed(d);
  const mm = v => (v * 1000).toFixed(1);
  const L = [];
  const h = t => { L.push(''); L.push(t); L.push('-'.repeat(t.length)); };
  L.push('AXIS STAKING REPORT');
  if (o.name) L.push('Input: ' + o.name);
  if (o.date) L.push('Date: ' + o.date);

  h('Input points');
  L.push('Measured edge points: ' + R.pointsTotal + ', used: ' + R.points.length + ', excluded: ' + res.excluded.length);
  if (res.excluded.length) {
    L.push('Excluded as probable measurement errors (height off the plane or position off the edge line):');
    res.excluded.forEach(x => L.push('  ' + x.name + '  E ' + f(x.e, 4) + '  N ' + f(x.n, 4) + '  H ' + f(x.h, 4) + '  ' +
      (x.kind === 'position'
        ? 'position ' + f(Math.abs(x.residual), 3) + ' m off the edge line (limit ' + f(x.limit, 3) + ' m)'
        : 'height deviation ' + mm(x.residual) + ' mm (limit ' + mm(x.limit) + ' mm)')));
  }

  h('Road direction');
  L.push('Road azimuth (direction of the road line): ' + f(R.azimuthRoad, 2) + '° (reverse direction ' + f((R.azimuthRoad + 180) % 360, 2) + '°)');
  L.push('Length of the measured section (common to both edges): ' + f(R.sectionLength, 2) + ' m');
  L.push('Axis A-B length: ' + f(R.abLength, 2) + ' m');

  h('Asphalt width');
  L.push('Distance between the two edge lines: ' + f(R.edgeSeparation, 2) + ' m');
  const w = res.axes.map(a => a.widthMeasured);
  L.push('Width along the axes: ' + f(Math.min.apply(null, w), 2) + ' ... ' + f(Math.max.apply(null, w), 2) + ' m');
  R.edges.forEach((e, k) => L.push('Edge ' + (k + 1) + ': ' + e.count + ' points, length ' + f(e.length, 2) + ' m, scatter across ' +
    mm(e.rmsPlan) + ' mm rms, angle to road direction ' + f(e.headingOffset, 3) + '°'));

  h('Road plane  H = h0 + a*(E - E0) + b*(N - N0)');
  L.push('E0 = ' + f(pl.e0, 4) + '   N0 = ' + f(pl.n0, 4) + '   h0 = ' + f(pl.h0, 4));
  L.push('a (slope in E) = ' + f(pl.a * 100, 4) + ' %     b (slope in N) = ' + f(pl.b * 100, 4) + ' %');
  L.push('Plane sigma: ' + mm(res.sigma) + ' mm, largest residual ' + mm(Math.abs(res.maxRes.v)) + ' mm (point ' + res.maxRes.name + ')');

  h('Slopes');
  L.push('Along the road: ' + f(res.slopeAlong, 3) + ' %  (' + f(R.slopeAlongDeg, 3) + '°, ' + f(res.slopeAlong * 10, 2) + ' per mille)  positive = rises in road azimuth ' + f(R.azimuthRoad, 1) + '°');
  L.push('Across the road: ' + f(res.slopeCross, 3) + ' %  (' + f(R.slopeCrossDeg, 3) + '°, ' + f(res.slopeCross * 10, 2) + ' per mille)  rises towards azimuth ' + f(R.azimuthRiseAcross, 1) + '°');
  L.push('Steepest gradient: ' + f(R.gradientPercent, 3) + ' %  (' + f(R.gradientDeg, 3) + '°) rising towards azimuth ' + f(R.azimuthSteepestRise, 1) + '°');

  h('Axes');
  L.push('Axis   offset (m, + = left of A->B)   width (m)   first point            last point');
  res.axes.forEach(a => {
    const p0 = a.pts[0], p1 = a.pts[a.pts.length - 1];
    L.push(pad(a.label, 6) + ' ' + pad(f(a.d, 2), 29) + ' ' + pad(f(a.widthMeasured, 2), 11) + ' ' +
      pad(f(p0.e, 3) + ' ' + f(p0.n, 3), 22) + ' ' + f(p1.e, 3) + ' ' + f(p1.n, 3));
  });
  L.push('Edge inset: ' + f(res.insets.a, 2) + ' m on the A side, ' + f(res.insets.b, 2) + ' m on the B side; spacing between points ' +
    f(res.axes[0].span / (res.axes[0].pts.length - 1), 3) + ' m (axis 1)');
  L.push('Points per axis: ' + res.axes[0].pts.length + ', total points in output: ' + res.rows.length);

  h('Boundary (extreme measured points)');
  L.push(res.corners.map(c => c.name).join(', '));

  h('Residuals of used points (mm, measured - plane)');
  R.points.forEach(p => L.push('  ' + pad(p.name, 18) + ' ' + (p.residual >= 0 ? '+' : '') + mm(p.residual)));

  h('Warnings');
  if (res.warnings.length) res.warnings.forEach(x => L.push('  ' + x)); else L.push('  none');

  return L.join(o.crlf ? '\r\n' : '\n') + (o.crlf ? '\r\n' : '\n');
}
  const pad = (s, n) => { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); };

// ---------- TXT output ----------
// Line: Nr<sep>E<sep>N<sep>H (E/N order as on input)
function formatOutput(rows, opt) {
  const o = Object.assign({ order: 'ENH', sep: ' ', crlf: false, dec: 3 }, opt || {});
  const nl = o.crlf ? '\r\n' : '\n';
  return rows.map(r => {
    const c = o.order === 'NEH' ? [r.n, r.e, r.h] : [r.e, r.n, r.h];
    return [r.nr].concat(c.map(v => v.toFixed(o.dec))).join(o.sep);
  }).join(nl) + nl;
}

export const Geo = Object.freeze({
  parseNum, parseList, parsePoints, fitPlane, compute, formatOutput, formatReport
});
