// Geopoint: pure logic for the three tabs. 01 Extract: a total-station quality protocol (.lqp) → File1
// (Hz/V/distance) and File2 (east/north/height). 02 Triangulate: free station from File1 + known points.
// 03 Name check: points of two lists that share coordinates but not names. No DOM access here.

/** Text of a file: UTF-8 when valid, otherwise Windows-1252 (SmartWorx writes .lqp files in it). */
export function decodeText(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^﻿/, '');
}

const padRight = (value, width) => String(value) + ' '.repeat(Math.max(0, width - String(value).length));
const padLeft = (value, width) => ' '.repeat(Math.max(0, width - String(value).length)) + String(value);

/* =====================================================================================================
   01 · Extract (rules and output of geopoint_extractor.html 1.x, kept byte-identical)
   ===================================================================================================== */

// "ID Hz V Distanz [Ref.H]" — accepted only inside the measurement sections, with Hz ≤ 400.
const MEASUREMENT = /^\s*(\S+)\s+([0-9]+(?:\.[0-9]+)?)\s+([0-9]+(?:\.[0-9]+)?)\s+([0-9]+(?:\.[0-9]+)?)(?:\s+([0-9]+(?:\.[0-9]+)?))?\b/;
// "[2D|3D] east north height" anywhere in a line.
const COORDINATES = /(?:(?:\b2D\b|\b3D\b)[^0-9\-]*)?(\d{5,}\.\d+)\s+(\d{5,}\.\d+)\s+(-?\d+\.?\d*)/g;
const STATION_LINE = /^\s*(\S+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(-?\d+\.\d+)(?:\s+(-?\d+\.\d+))?/;

/** Section of the protocol a line belongs to, from the section headings seen so far. */
function nextSection(line, section) {
  if (/anschlusspunkte\(messungen\)/i.test(line)) return 'station';
  if (/alle\s+ts-?messungen/i.test(line)) return 'measurements';
  if (/anschlusspunkte\(restklaffen\/.*/i.test(line)) return 'residuals';
  if (/standpkt[- ]?nr\.|berechnungsergebnis|alle\s+applikationen|programm\s+/i.test(line)) return 'other';
  return section;
}

/** Points more than max(median + 10·MAD, 100 m) from the median position (40·MAD when that keeps more). */
function outlierFilter(points) {
  if (points.length < 3) return { kept: points, removed: [] };
  const median = (sorted) => {
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const easts = points.map((point) => point.east).filter(Number.isFinite).sort((a, b) => a - b);
  const norths = points.map((point) => point.north).filter(Number.isFinite).sort((a, b) => a - b);
  if (easts.length < 3 || norths.length < 3) return { kept: points, removed: [] };
  const centerE = median(easts);
  const centerN = median(norths);
  const distances = points.map((point) => Math.hypot(point.east - centerE, point.north - centerN));
  const medianDistance = median(distances.slice().sort((a, b) => a - b));
  const mad = median(distances.map((d) => Math.abs(d - medianDistance)).sort((a, b) => a - b));
  const within = (k) => {
    const limit = Math.max(medianDistance + k * mad, 100);
    return points.filter((_, index) => distances[index] <= limit);
  };
  let kept = within(10);
  if (kept.length / points.length < 0.6) {
    const relaxed = within(40);
    kept = relaxed.length > kept.length ? relaxed : points;
  }
  return { kept, removed: points.filter((point) => !kept.includes(point)) };
}

/**
 * Reads a protocol. measurements: every observation of the measurement sections, in file order.
 * points: coordinates tied to a measured point ID (same line, or up to 6 lines above); station blocks are
 * skipped; the same ID with other coordinates gets "_1", "_2", …; gross outliers are removed.
 * source: "design" for the Soll coordinates of the residual block, "measured" for the TS list.
 */
export function parseProtocol(text) {
  const lines = String(text).split(/\r?\n/);
  const sections = [];
  const measurements = [];
  let section = 'none';
  lines.forEach((line, index) => {
    section = nextSection(line, section);
    sections.push(section);
    const match = line.match(MEASUREMENT);
    if (!match || (section !== 'station' && section !== 'measurements')) return;
    const hz = parseFloat(match[2]);
    if (Number.isNaN(hz) || hz > 400) return;
    measurements.push({ id: match[1], hz, v: parseFloat(match[3]), dist: parseFloat(match[4]), refH: match[5] === undefined ? undefined : parseFloat(match[5]), line: index + 1 });
  });

  const measured = new Set(measurements.map((m) => m.id));
  const toMeasuredId = (token) => {
    if (!token) return null;
    if (measured.has(token)) return token;
    const suffixed = token.match(/^(\d{3,})([A-Za-z][A-Za-z0-9_-]*)$/); // 200370055S → 200370055
    return suffixed && measured.has(suffixed[1]) ? token : null;
  };
  const lastMeasuredToken = (tokens) => {
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      const id = toMeasuredId(tokens[index]);
      if (id) return id;
    }
    return null;
  };

  const byId = new Map();
  lines.forEach((line, index) => {
    COORDINATES.lastIndex = 0;
    let match;
    while ((match = COORDINATES.exec(line)) !== null) {
      let inStation = false;
      for (let back = 0; back <= 2 && index - back >= 0; back += 1) {
        if (/Standpkt[- ]?Nr\./i.test(lines[index - back])) inStation = true;
      }
      if (inStation) continue;
      let id = lastMeasuredToken(line.slice(0, match.index).trim().split(/\s+/).filter(Boolean));
      for (let back = 1; !id && back <= 6 && index - back >= 0; back += 1) {
        id = lastMeasuredToken(lines[index - back].trim().split(/\s+/).filter(Boolean));
      }
      if (!id) continue;
      if (byId.has(id)) {
        const existing = byId.get(id);
        if (existing.east === Number(match[1]) && existing.north === Number(match[2]) && existing.height === Number(match[3])) continue;
        let suffix = 1;
        while (byId.has(id + '_' + suffix)) suffix += 1;
        id = id + '_' + suffix;
      }
      const source = sections[index] === 'residuals' ? 'design' : sections[index] === 'measurements' ? 'measured' : 'other';
      byId.set(id, { id, east: parseFloat(match[1]), north: parseFloat(match[2]), height: parseFloat(match[3]), source, line: index + 1 });
    }
  });
  const { kept, removed } = outlierFilter([...byId.values()]);

  let station = null;
  const header = lines.findIndex((line) => /Standpkt-Nr\.\s+Ost/i.test(line));
  for (let index = header + 1; header >= 0 && !station && index < Math.min(lines.length, header + 5); index += 1) {
    const match = lines[index].match(STATION_LINE);
    if (match) station = { id: match[1], east: Number(match[2]), north: Number(match[3]), height: Number(match[4]), instrumentHeight: match[5] === undefined ? null : Number(match[5]) };
  }
  return { measurements, points: kept, outliers: removed, station, lineCount: lines.length };
}

/** File1: "# for File 1 - …" header, then ID / Hz / V / distance / Ref.H in fixed columns, CRLF. */
export function formatFile1(measurements) {
  let out = '# for File 1 - Point-ID     Hz           V       Distance    Ref.H\r\n';
  for (const m of measurements) {
    const refH = m.refH === undefined || m.refH === null ? padLeft('', 12) : padLeft(m.refH.toFixed(3), 12);
    out += '             ' + padRight(m.id, 13) + padLeft(m.hz.toFixed(4), 12) + padLeft(m.v.toFixed(4), 13) + padLeft(m.dist.toFixed(3), 12) + refH + '\r\n';
  }
  return out;
}

/** File2: "# for File 2 - …" header, then ID / east / north / height in fixed columns, CRLF. */
export function formatFile2(points) {
  let out = '# for File 2 - Point-ID       East          North        Height\r\n';
  for (const p of points) {
    out += '             ' + padRight(p.id, 13) + ' ' + padLeft(p.east.toFixed(3), 15) + ' ' + padLeft(p.north.toFixed(3), 14) + ' ' + padLeft(p.height.toFixed(3), 12) + '\r\n';
  }
  return out;
}

/** An exported or edited File2: ID east(6+ digits) north(7+ digits) height. */
export function parseFile2Text(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(/^\s*(\S+)\s+(\d{6,}\.\d+)\s+(\d{7,}\.\d+)\s+(-?\d+\.?\d*)/);
    if (match && !/^(2D|3D|Round|Mini|None)$/i.test(match[1]) && !/^[0-9]+\.\d+$/.test(match[1])) map.set(match[1], [match[2], match[3], match[4]]);
  }
  return map;
}

/**
 * File2 against the protocol: a row matches when its ID (or the ID without "_n", or its numeric prefix)
 * has coordinates in the protocol within the tolerance on east, north and height.
 */
export function compareFile2(points, exported, tolerance) {
  const original = new Map(points.map((p) => [p.id, [p.east, p.north, p.height]]));
  const matches = [];
  const mismatches = [];
  const missing = [];
  for (const [id, values] of exported) {
    const e = values.map(Number);
    const candidates = [id];
    const base = id.replace(/_\d+$/, '');
    if (base !== id) candidates.push(base);
    const prefix = id.match(/^(\d{3,})/);
    if (prefix && prefix[1] !== base) candidates.push(prefix[1]);
    const hit = candidates.find((candidate) => {
      const o = original.get(candidate);
      return o && Math.abs(o[0] - e[0]) <= tolerance && Math.abs(o[1] - e[1]) <= tolerance && Math.abs(o[2] - e[2]) <= tolerance;
    });
    if (hit) matches.push(id);
    else if (original.has(id)) mismatches.push({ id, original: original.get(id), exported: e });
    else missing.push({ id, exported: e });
  }
  return { total: exported.size, matches, mismatches, missing };
}

/* =====================================================================================================
   02 · Triangulate: free station (east, north, height, orientation) from observations to known points
   ===================================================================================================== */

const OBSERVATION = /^\s*(\S+)\s+([0-9]+(?:\.[0-9]+)?)\s+([0-9]+(?:\.[0-9]+)?)\s+([0-9]+(?:\.[0-9]+)?)(?:\s+([0-9]+(?:\.[0-9]+)?))?.*$/;
const KNOWN = /^\s*(\S+)\s+(\d{6,}\.\d+)\s+(\d{7,}\.\d+)\s+(-?[0-9]+\.?[0-9]*).*$/;

/** File1 (or any "ID Hz V distance [Ref.H]" list): the last observation of a point wins. */
export function parseObservations(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(OBSERVATION);
    if (!match) continue;
    const [hz, v, dist] = [Number(match[2]), Number(match[3]), Number(match[4])];
    if (!Number.isFinite(hz) || !Number.isFinite(v) || !Number.isFinite(dist)) continue;
    const refH = match[5] === undefined ? undefined : Number(match[5]);
    map.set(match[1], { hz, v, dist, refH: Number.isFinite(refH) ? refH : undefined });
  }
  return map;
}

/** File2 (or any "ID east north height" list, east 6+ and north 7+ digits). */
export function parseKnownPoints(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(KNOWN);
    if (!match) continue;
    const [east, north, height] = [Number(match[2]), Number(match[3]), Number(match[4])];
    if (Number.isFinite(east) && Number.isFinite(north)) map.set(match[1], { east, north, height: Number.isFinite(height) ? height : 0 });
  }
  return map;
}

const angleUnit = (units) => (units === 'deg' ? Math.PI / 180 : Math.PI / 200);
const fullCircle = (units) => (units === 'deg' ? 360 : 400);

/** Horizontal distance, height difference and horizontal direction (radians) of one observation. */
function reduce(observation, { units = 'gon', vertical = 'zenith', sign = 1 }) {
  const unit = angleUnit(units);
  const elevation = vertical === 'zenith' ? (fullCircle(units) / 4 - observation.v) * unit : observation.v * unit;
  return { horizontal: observation.dist * Math.cos(elevation), rise: observation.dist * Math.sin(elevation), direction: sign * observation.hz * unit };
}

/** Station of one Hz sense: closed-form least squares (rotation + translation; height separately). */
function solveSense(refs, options, sign) {
  const local = refs.map((ref) => {
    const r = reduce(ref, { ...options, sign });
    return { ref, x: r.horizontal * Math.sin(r.direction), y: r.horizontal * Math.cos(r.direction), rise: r.rise };
  });
  const mean = (pick) => local.reduce((sum, item) => sum + pick(item), 0) / local.length;
  const [mx, my, mE, mN] = [mean((l) => l.x), mean((l) => l.y), mean((l) => l.ref.east), mean((l) => l.ref.north)];
  let a = 0;
  let b = 0;
  for (const l of local) {
    const [dx, dy, dE, dN] = [l.x - mx, l.y - my, l.ref.east - mE, l.ref.north - mN];
    a += dE * dx + dN * dy;
    b += dE * dy - dN * dx;
  }
  const theta = Math.atan2(b, a);
  const [c, s] = [Math.cos(theta), Math.sin(theta)];
  const east = mE - (mx * c + my * s);
  const north = mN - (-mx * s + my * c);
  // The instrument axis height: point height + reflector height − height difference.
  const height = mean((l) => l.ref.height + (l.ref.refH ?? 0) - l.rise);
  const residuals = local.map((l) => ({
    id: l.ref.id,
    dE: east + l.x * c + l.y * s - l.ref.east,
    dN: north - l.x * s + l.y * c - l.ref.north,
    dH: height + l.rise - (l.ref.height + (l.ref.refH ?? 0))
  }));
  const rms = Math.sqrt(residuals.reduce((sum, r) => sum + r.dE ** 2 + r.dN ** 2 + r.dH ** 2, 0) / (3 * residuals.length));
  const turns = ((theta / angleUnit(options.units)) % fullCircle(options.units) + fullCircle(options.units)) % fullCircle(options.units);
  return { east, north, height, theta, orientation: turns, sign, rms, residuals };
}

/**
 * Free station from at least 3 references { id, hz, v, dist, refH, east, north, height }.
 * options: units "gon" | "deg", vertical "zenith" | "elevation", direction "clockwise" | "counterclockwise" | "auto".
 * Returns the station, the orientation (Hz reading 0 → bearing), residuals, RMS and, with 4+ references,
 * the RMS without each reference (a much smaller value points at a wrong reference).
 */
export function solveStation(refs, options = {}) {
  if (refs.length < 3) return { error: 'At least 3 reference points with known coordinates are needed.' };
  const direction = options.direction ?? 'clockwise';
  const senses = direction === 'auto' ? [1, -1] : [direction === 'counterclockwise' ? -1 : 1];
  const solutions = senses.map((sign) => solveSense(refs, options, sign));
  const best = solutions.reduce((a, b) => (b.rms < a.rms ? b : a));
  best.direction = best.sign === 1 ? 'clockwise' : 'counterclockwise';
  best.leaveOneOut = refs.length >= 4
    ? refs.map((ref, index) => ({ id: ref.id, rms: solveSense(refs.filter((_, other) => other !== index), options, best.sign).rms }))
    : [];
  return best;
}

/**
 * Coordinates of every observed point. Known points keep their known coordinates unchanged (as 1.x);
 * deviation then gives computed − known, a check of the station and of the point.
 */
export function computePoints(observations, known, solution, options = {}) {
  const [c, s] = [Math.cos(solution.theta), Math.sin(solution.theta)];
  const out = [];
  for (const [id, observation] of observations) {
    const r = reduce(observation, { ...options, sign: solution.sign });
    const x = r.horizontal * Math.sin(r.direction);
    const y = r.horizontal * Math.cos(r.direction);
    const point = {
      id,
      east: solution.east + x * c + y * s,
      north: solution.north - x * s + y * c,
      height: solution.height + r.rise - (observation.refH ?? 0),
      known: false
    };
    if (known.has(id)) {
      const k = known.get(id);
      out.push({ id, east: k.east, north: k.north, height: k.height, known: true, deviation: { dE: point.east - k.east, dN: point.north - k.north, dH: point.height - k.height } });
    } else {
      out.push(point);
    }
  }
  return out;
}

/** computed_coords.txt: tab-separated with a header, LF (as 1.x). */
export function formatComputed(points) {
  return 'Point-ID\tEast\tNorth\tHeight\n' + points.map((p) => p.id + '\t' + p.east.toFixed(3) + '\t' + p.north.toFixed(3) + '\t' + p.height.toFixed(3) + '\n').join('');
}

/* =====================================================================================================
   03 · Name check: same coordinates (east, north and height within a tolerance), different names
   ===================================================================================================== */

export const MAX_TOLERANCE = 0.075;
export const MAX_LINES = 20000;

/** One line → { name, east, north, height } (decimal comma allowed; rules of the 1.x name checker). */
export function parseLineToParts(line) {
  const tokens = line.split(/\s+/).filter((token) => token !== '');
  const meta = tokens.map((token, i) => {
    const raw = token.replace(/,/g, '.');
    const value = Number(raw);
    return { i, value, isNum: Number.isFinite(value), hasDot: raw.includes('.') };
  });
  let eastIdx = -1;
  let northIdx = -1;
  let heightIdx = -1;
  const decimals = meta.filter((m) => m.isNum && m.hasDot);
  if (decimals.length >= 1) {
    eastIdx = decimals[0].i;
    if (decimals.length >= 2) northIdx = decimals[1].i;
    for (const m of meta) {
      if (m.isNum && m.i > (northIdx !== -1 ? northIdx : eastIdx) && Math.abs(m.value) < 10000) {
        heightIdx = m.i;
        break;
      }
    }
  } else {
    const numeric = meta.filter((m) => m.isNum);
    if (numeric.length >= 1) eastIdx = numeric[0].i;
    if (numeric.length >= 2) northIdx = numeric[1].i;
    if (numeric.length >= 3) heightIdx = numeric[2].i;
  }
  const name = tokens.filter((_, i) => i !== eastIdx && i !== northIdx && i !== heightIdx && (eastIdx === -1 || i < eastIdx)).join(' ').trim();
  const number = (i) => (i !== -1 ? parseFloat(tokens[i].replace(/,/g, '.')) : NaN);
  return { name, east: number(eastIdx), north: number(northIdx), height: number(heightIdx) };
}

/** Point list (reference or computed): header lines skipped, lines without east and north ignored. */
export function parsePointList(text) {
  const lines = String(text).split(/\r?\n/).map((line) => line.replace(/\t+/g, ' ').trim()).filter(Boolean);
  const points = [];
  let skipped = 0;
  lines.slice(0, MAX_LINES).forEach((line, index) => {
    // Comments and header lines ("Point-ID East North Height").
    if (/^(#|\/\/)/.test(line) || /\bEast\b/i.test(line)) {
      skipped += 1;
      return;
    }
    const p = parseLineToParts(line);
    if (Number.isFinite(p.east) && Number.isFinite(p.north)) points.push({ ...p, line: index + 1 });
    else skipped += 1;
  });
  return { points, skipped, truncated: lines.length > MAX_LINES };
}

/**
 * Every pair (reference, computed) within the tolerance on east, north and height (height must be
 * present in both). Grid index on east/north; candidates in file order.
 */
export function matchByCoordinates(reference, computed, tolerance) {
  const tol = Math.abs(tolerance);
  const near = (a, b) => Math.abs(a - b) <= tol + 1e-9;
  const cell = (value) => Math.floor(value / tol);
  const grid = new Map();
  computed.forEach((point, index) => {
    const key = cell(point.east) + '|' + cell(point.north);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(index);
  });
  const matches = [];
  const unmatched = [];
  let withoutHeight = 0;
  for (const fix of reference) {
    if (!Number.isFinite(fix.height)) {
      withoutHeight += 1;
      unmatched.push(fix);
      continue;
    }
    const indices = [];
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) indices.push(...(grid.get((cell(fix.east) + dx) + '|' + (cell(fix.north) + dy)) ?? []));
    }
    const seen = new Set();
    const found = indices.sort((a, b) => a - b).map((index) => computed[index]).filter((comp) => {
      const key = comp.name + '|' + comp.east + '|' + comp.north + '|' + comp.height;
      if (seen.has(key)) return false;
      seen.add(key);
      return Number.isFinite(comp.height) && near(fix.east, comp.east) && near(fix.north, comp.north) && near(fix.height, comp.height);
    });
    if (!found.length) unmatched.push(fix);
    for (const comp of found) matches.push({ fix, comp, nameMatch: fix.name.trim() === comp.name.trim() });
  }
  return { matches, unmatched, withoutHeight };
}

const f3 = (value) => (Number.isFinite(value) ? value.toFixed(3) : '');

/** Tab-separated report, CRLF (as 1.x "Export TXT"). */
export function formatMatches(matches) {
  const lines = [['Fix name', 'Fix E', 'Fix N', 'Fix H', 'Computed name', 'Comp E', 'Comp N', 'Comp H', 'NameMatch'].join('\t')];
  for (const m of matches) {
    lines.push([m.fix.name, f3(m.fix.east), f3(m.fix.north), f3(m.fix.height), m.comp.name, f3(m.comp.east), f3(m.comp.north), f3(m.comp.height), m.nameMatch ? 'Yes' : 'No'].join('\t'));
  }
  return lines.join('\r\n');
}
