// core.js — coordinate converter logic. Pure functions, no DOM; unit-tested in Node (tests/core.test.mjs).
//
//   Gauss-Krüger (Bessel 1841, Potsdam/DHDN datum, 3° zones)  ⇄  WGS84
//   SWEREF99 18 00 (EPSG:3011, GRS80 transverse Mercator)       ⇄  WGS84
//
// Datum shift DHDN ⇄ WGS84: one 7-parameter Helmert transformation (position vector convention),
// applied forward for GK → WGS84 and exactly inverted for WGS84 → GK. Formulas: TECHNICAL_SPECIFICATION.md.

const DEG = Math.PI / 180;
const SEC = DEG / 3600;

const BESSEL = Object.freeze({ a: 6377397.15508, f: 3.34277321e-3 });
const WGS84 = Object.freeze({ a: 6378137.0, f: 1 / 298.257223563 });
const GRS80 = Object.freeze({ a: 6378137.0, f: 1 / 298.257222101 });

/** DHDN (Potsdam) -> WGS84: translations in m, rotations in arc seconds, scale in ppm. */
export const DHDN_TO_WGS84 = Object.freeze({ dx: 598.1, dy: 73.7, dz: 418.2, rx: 0.202, ry: 0.045, rz: -2.455, ppm: 6.7 });

const eccentricity2 = ({ f }) => 2 * f - f * f;

function geodeticToCartesian(lat, lng, ellipsoid) {
  const e2 = eccentricity2(ellipsoid);
  const phi = lat * DEG;
  const lambda = lng * DEG;
  const n = ellipsoid.a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  return [n * Math.cos(phi) * Math.cos(lambda), n * Math.cos(phi) * Math.sin(lambda), n * (1 - e2) * Math.sin(phi)];
}

function cartesianToGeodetic([x, y, z], ellipsoid) {
  const e2 = eccentricity2(ellipsoid);
  const p = Math.sqrt(x * x + y * y);
  let phi = Math.atan2(z, p * (1 - e2));
  let previous;
  do {
    previous = phi;
    const n = ellipsoid.a / Math.sqrt(1 - e2 * Math.sin(previous) ** 2);
    phi = Math.atan2(z + e2 * n * Math.sin(previous), p);
  } while (Math.abs(phi - previous) > 1e-11);
  return { lat: phi / DEG, lng: Math.atan2(y, x) / DEG };
}

function helmertMatrix({ rx, ry, rz, ppm }) {
  const [a, b, c, m] = [rx * SEC, ry * SEC, rz * SEC, ppm / 1e6];
  return [[1 + m, -c, b], [c, 1 + m, -a], [-b, a, 1 + m]];
}

function helmertForward(point, parameters) {
  const r = helmertMatrix(parameters);
  const t = [parameters.dx, parameters.dy, parameters.dz];
  return r.map((row, i) => t[i] + row[0] * point[0] + row[1] * point[1] + row[2] * point[2]);
}

/** Exact inverse of helmertForward: solves R·p = q − t (Cramer's rule on the 3×3 matrix). */
function helmertInverse(point, parameters) {
  const r = helmertMatrix(parameters);
  const q = [point[0] - parameters.dx, point[1] - parameters.dy, point[2] - parameters.dz];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(r);
  return [0, 1, 2].map((column) => det(r.map((row, i) => row.map((value, j) => (j === column ? q[i] : value)))) / d);
}

/** Geographic coordinates on the Potsdam datum (Bessel) -> WGS84. */
export function potsdamToWgs84(lat, lng) {
  return cartesianToGeodetic(helmertForward(geodeticToCartesian(lat, lng, BESSEL), DHDN_TO_WGS84), WGS84);
}

/** WGS84 -> Potsdam datum (Bessel): the exact inverse of potsdamToWgs84. */
export function wgs84ToPotsdam(lat, lng) {
  return cartesianToGeodetic(helmertInverse(geodeticToCartesian(lat, lng, WGS84), DHDN_TO_WGS84), BESSEL);
}

/* ---------- Gauss-Krüger on the Bessel ellipsoid ---------- */

function besselSeries() {
  const { a, f } = BESSEL;
  const c = a / (1 - f);
  const ex2 = (2 * f - f * f) / ((1 - f) * (1 - f));
  const ex4 = ex2 * ex2;
  const ex6 = ex4 * ex2;
  const ex8 = ex4 * ex4;
  return { c, ex2, ex4, ex6, ex8, e0: c * DEG * (1 - 3 * ex2 / 4 + 45 * ex4 / 64 - 175 * ex6 / 256 + 11025 * ex8 / 16384) };
}

/** GK easting/northing (zone in the first digit of the easting) -> Potsdam latitude/longitude. */
export function gkToPotsdam(easting, northing) {
  const { c, ex2, ex4, ex6, ex8, e0 } = besselSeries();
  const f2 = (180 / Math.PI) * (3 * ex2 / 8 - 3 * ex4 / 16 + 213 * ex6 / 2048 - 255 * ex8 / 4096);
  const f4 = (180 / Math.PI) * (21 * ex4 / 256 - 21 * ex6 / 256 + 533 * ex8 / 8192);
  const f6 = (180 / Math.PI) * (151 * ex6 / 6144 - 453 * ex8 / 12288);
  const sigma = northing / e0;
  const sigmaRad = sigma * DEG;
  const footLat = sigma + f2 * Math.sin(2 * sigmaRad) + f4 * Math.sin(4 * sigmaRad) + f6 * Math.sin(6 * sigmaRad);
  const br = footLat * DEG;
  const tan1 = Math.tan(br);
  const tan2 = tan1 * tan1;
  const tan4 = tan2 * tan2;
  const cos1 = Math.cos(br);
  const etasq = ex2 * cos1 * cos1;
  const nd = c / Math.sqrt(1 + etasq);
  const nd2 = nd * nd;
  const zone = Math.trunc(easting / 1e6);
  const dy = easting - (zone * 1e6 + 500000);
  const dy2 = dy * dy;
  const b2 = -tan1 * (1 + etasq) / (2 * nd2);
  const b4 = tan1 * (5 + 3 * tan2 + 6 * etasq * (1 - tan2)) / (24 * nd2 * nd2);
  const b6 = -tan1 * (61 + 90 * tan2 + 45 * tan4) / (720 * nd2 * nd2 * nd2);
  const l1 = 1 / (nd * cos1);
  const l3 = -(1 + 2 * tan2 + etasq) / (6 * nd2 * nd * cos1);
  const l5 = (5 + 28 * tan2 + 24 * tan4) / (120 * nd2 * nd2 * nd * cos1);
  return {
    lat: footLat + (180 / Math.PI) * (b2 * dy2 + b4 * dy2 * dy2 + b6 * dy2 * dy2 * dy2),
    lng: zone * 3 + (180 / Math.PI) * (l1 * dy + l3 * dy2 * dy + l5 * dy2 * dy2 * dy)
  };
}

/** Potsdam latitude/longitude -> GK in the nearest 3° zone. Null outside lat 46–56°, lng 5–16°. */
export function potsdamToGk(lat, lng) {
  if (!(lat >= 46 && lat <= 56 && lng >= 5 && lng <= 16)) return null;
  const { c, ex2, ex4, ex6, ex8, e0 } = besselSeries();
  const e2 = c * (-3 * ex2 / 8 + 15 * ex4 / 32 - 525 * ex6 / 1024 + 2205 * ex8 / 4096);
  const e4 = c * (15 * ex4 / 256 - 105 * ex6 / 1024 + 2205 * ex8 / 16384);
  const e6 = c * (-35 * ex6 / 3072 + 315 * ex8 / 12288);
  const br = lat * DEG;
  const tan1 = Math.tan(br);
  const tan2 = tan1 * tan1;
  const tan4 = tan2 * tan2;
  const cos1 = Math.cos(br);
  const cos2 = cos1 * cos1;
  const etasq = ex2 * cos2;
  const nd = c / Math.sqrt(1 + etasq);
  const g = e0 * lat + e2 * Math.sin(2 * br) + e4 * Math.sin(4 * br) + e6 * Math.sin(6 * br);
  const zone = Math.trunc((lng + 1.5) / 3);
  const dl = (lng - zone * 3) * DEG;
  const dl2 = dl * dl;
  const northing = g + nd * cos2 * tan1 * dl2 / 2 + nd * cos2 * cos2 * tan1 * (5 - tan2 + 9 * etasq) * dl2 * dl2 / 24;
  const easting = nd * cos1 * dl + nd * cos2 * cos1 * (1 - tan2 + etasq) * dl2 * dl / 6 +
    nd * cos2 * cos2 * cos1 * (5 - 18 * tan2 + tan4) * dl2 * dl2 * dl / 120 + zone * 1e6 + 500000;
  return { easting, northing, zone };
}

export function gkToWgs84(easting, northing) {
  const potsdam = gkToPotsdam(easting, northing);
  return potsdamToWgs84(potsdam.lat, potsdam.lng);
}

export function wgs84ToGk(lat, lng) {
  const potsdam = wgs84ToPotsdam(lat, lng);
  return potsdamToGk(potsdam.lat, potsdam.lng);
}

/* ---------- SWEREF99 18 00 (EPSG:3011): transverse Mercator on GRS80 ---------- */

const SWEREF_18 = Object.freeze({ lon0: 18, k0: 1, falseEasting: 150000, falseNorthing: 0 });

export function sweref99ToWgs84(easting, northing) {
  const { a } = GRS80;
  const e2 = eccentricity2(GRS80);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const x = easting - SWEREF_18.falseEasting;
  const mu = (northing - SWEREF_18.falseNorthing) / SWEREF_18.k0 / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));
  const fp = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) +
    (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const sin = Math.sin(fp);
  const cos = Math.cos(fp);
  const tan2 = Math.tan(fp) ** 2;
  const n1 = a / Math.sqrt(1 - e2 * sin * sin);
  const r1 = a * (1 - e2) / Math.pow(1 - e2 * sin * sin, 1.5);
  const d = x / (n1 * SWEREF_18.k0);
  const c1 = e2 * cos * cos / (1 - e2);
  const lat = fp - (n1 * Math.tan(fp) / r1) * (d ** 2 / 2 - (5 + 3 * tan2 + 10 * c1 - 4 * c1 * c1 - 9 * e2 * cos * cos) * d ** 4 / 24 +
    (61 + 90 * tan2 + 298 * c1 + 45 * tan2 * tan2 - 252 * e2 * cos * cos - 3 * c1 * c1) * d ** 6 / 720);
  const lng = SWEREF_18.lon0 * DEG + (d - (1 + 2 * tan2 + c1) * d ** 3 / 6 +
    (5 - 2 * c1 + 28 * tan2 - 3 * c1 * c1 + 8 * e2 * cos * cos + 24 * tan2 * tan2) * d ** 5 / 120) / cos;
  return { lat: lat / DEG, lng: lng / DEG };
}

export function wgs84ToSweref99(lat, lng) {
  const { a } = GRS80;
  const e2 = eccentricity2(GRS80);
  const phi = lat * DEG;
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const tan2 = Math.tan(phi) ** 2;
  const n = a / Math.sqrt(1 - e2 * sin * sin);
  const c = e2 * cos * cos / (1 - e2);
  const A = (lng - SWEREF_18.lon0) * DEG * cos;
  const m = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) +
    (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const easting = SWEREF_18.k0 * n * (A + (1 - tan2 + c) * A ** 3 / 6 + (5 - 18 * tan2 + tan2 * tan2 + 72 * c - 58 * e2 * cos * cos) * A ** 5 / 120);
  const northing = SWEREF_18.k0 * (m + n * Math.tan(phi) * (A * A / 2 + (5 - tan2 + 9 * c + 4 * c * c) * A ** 4 / 24 +
    (61 - 58 * tan2 + tan2 * tan2 + 600 * c - 330 * e2 * cos * cos) * A ** 6 / 720));
  return { easting: easting + SWEREF_18.falseEasting, northing: northing + SWEREF_18.falseNorthing };
}

/* ---------- areas of use (warnings, not errors) ---------- */

export const inGkArea = (lat, lng) => lat >= 46 && lat <= 56 && lng >= 5 && lng <= 16;
export const inSweref18Area = (lat, lng) => lat >= 54.5 && lat <= 70 && lng >= 16.5 && lng <= 19.5;

/* ---------- text input ---------- */

const DECIMAL = /^\d+(?:\.\d+)?$/;
const SIGNED_DECIMAL = /^-?\d+(?:\.\d+)?$/;

/** Digits with one optional decimal point. Coordinates are never negative in the supported areas. */
export function parseStrictDecimal(value) {
  const text = String(value).trim();
  return DECIMAL.test(text) ? Number(text) : null;
}

/** Heights may be negative (below sea level). */
export function parseStrictHeight(value) {
  const text = String(value).trim();
  return SIGNED_DECIMAL.test(text) ? Number(text) : null;
}

export const MODES = Object.freeze({
  gk: {
    label: 'Gauss-Krüger', first: 'Easting', second: 'Northing', requiresHeight: true,
    plausible: (first, second) => first >= 2000000 && first <= 6000000 && second >= 4500000 && second <= 6500000
  },
  sweref: {
    label: 'SWEREF99 18 00', first: 'Easting', second: 'Northing', requiresHeight: true,
    plausible: (first, second) => first >= 0 && first <= 1500000 && second >= 5000000 && second <= 8000000
  },
  wgs: {
    // The practical area (Germany to Sweden) keeps numeric parts of a point ID, such as "Station 12",
    // from being read as a latitude. Points outside it still import through the standard layout.
    label: 'WGS84', first: 'Latitude', second: 'Longitude', requiresHeight: false,
    plausible: (first, second) => first >= 45 && first <= 72 && second >= 4 && second <= 32
  }
});

/** Removes a BOM, control characters, comment lines (# or //) and trailing comments. */
export function cleanLine(line) {
  const trimmed = String(line).replace(/^﻿/, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').trim();
  if (!trimmed) return { content: '', kind: 'blank' };
  if (trimmed.startsWith('#') || trimmed.startsWith('//')) return { content: '', kind: 'comment' };
  const content = trimmed.replace(/\s+#.*$/, '').replace(/\s+\/\/.*$/, '').trim();
  return content ? { content, kind: 'data' } : { content: '', kind: 'comment' };
}

/**
 * One input line: PointID (may contain spaces), two coordinates, optional height. Separators: spaces,
 * tabs, ";" or "|". The first plausible coordinate pair after the ID wins; otherwise columns 2 and 3.
 */
export function parseLine(line, mode, lineNumber) {
  const config = MODES[mode];
  if (!config) return { error: 'Line ' + lineNumber + ': unsupported mode.' };
  const cleaned = cleanLine(line);
  if (cleaned.kind !== 'data') return { skip: true, skipKind: cleaned.kind };

  const tokens = cleaned.content.split(/[\s;|]+/).filter(Boolean);
  let at = -1;
  for (let index = 1; index < tokens.length - 1; index += 1) {
    const first = parseStrictDecimal(tokens[index]);
    const second = parseStrictDecimal(tokens[index + 1]);
    if (first !== null && second !== null && config.plausible(first, second)) {
      at = index;
      break;
    }
  }
  if (at === -1 && tokens.length >= 3 && parseStrictDecimal(tokens[1]) !== null && parseStrictDecimal(tokens[2]) !== null) at = 1;
  if (at === -1) {
    if (tokens.length >= 3) {
      const invalid = [[config.first, tokens[1]], [config.second, tokens[2]]].filter(([, value]) => parseStrictDecimal(value) === null).map(([name]) => name);
      if (invalid.length) {
        return { error: 'Line ' + lineNumber + ': ' + invalid.join(' and ') + ' must be digits with one optional decimal point (no comma, no sign).' };
      }
    }
    return { error: 'Line ' + lineNumber + ': could not find ' + config.first + ' and ' + config.second + '. Write: PointID ' + config.first + ' ' + config.second + (config.requiresHeight ? ' [Height]' : '') + '.' };
  }

  const pointId = tokens.slice(0, at).join(' ');
  let used = at + 2;
  let heightText = null;
  let defaultedHeight = false;
  if (config.requiresHeight) {
    if (tokens.length > used && parseStrictHeight(tokens[used]) !== null) {
      heightText = tokens[used];
      used += 1;
    } else {
      heightText = '0.000';
      defaultedHeight = true;
    }
  }
  return {
    pointId,
    firstText: tokens[at],
    secondText: tokens[at + 1],
    first: parseStrictDecimal(tokens[at]),
    second: parseStrictDecimal(tokens[at + 1]),
    heightText,
    height: heightText === null ? null : parseStrictHeight(heightText),
    defaultedHeight,
    multiPartId: at > 1,
    extraFields: Math.max(0, tokens.length - used)
  };
}

/** Imported TXT -> clean tab-separated rows for the input box, plus a summary of what was removed. */
export function normalizeImport(text, mode) {
  const lines = [];
  const summary = { imported: 0, blank: 0, comments: 0, invalid: 0, defaultedHeights: 0, multiPartIds: 0, extraFields: 0 };
  String(text).split(/\r?\n/).forEach((line, index) => {
    const parsed = parseLine(line, mode, index + 1);
    if (parsed.skip) {
      if (parsed.skipKind === 'comment') summary.comments += 1;
      else summary.blank += 1;
      return;
    }
    if (parsed.error) {
      summary.invalid += 1;
      return;
    }
    const fields = [parsed.pointId, parsed.firstText, parsed.secondText];
    if (MODES[mode].requiresHeight) fields.push(parsed.heightText);
    lines.push(fields.join('\t'));
    summary.imported += 1;
    if (parsed.defaultedHeight) summary.defaultedHeights += 1;
    if (parsed.multiPartId) summary.multiPartIds += 1;
    summary.extraFields += parsed.extraFields;
  });
  return { text: lines.join('\n'), summary };
}

/* ---------- conversion ---------- */

/**
 * Converts every data line of `text`.
 *   mode gk | sweref: rows carry the input easting/northing/height and the WGS84 result
 *   mode wgs:         rows carry the input latitude/longitude and easting/northing in `target` (gk | sweref)
 * Rows keep their line number. Problems are reported per line; valid rows are still converted.
 */
export function convertText(text, mode, target = 'gk') {
  const rows = [];
  const errors = [];
  const warnings = [];
  String(text).split('\n').forEach((line, index) => {
    const lineNumber = index + 1;
    const parsed = parseLine(line, mode, lineNumber);
    if (parsed.skip) return;
    if (parsed.error) {
      errors.push(parsed.error);
      return;
    }
    const prefix = 'Line ' + lineNumber + ' (' + parsed.pointId + '): ';
    if (parsed.defaultedHeight) warnings.push(prefix + 'no height; 0.000 was used.');
    if (parsed.extraFields) warnings.push(prefix + parsed.extraFields + ' extra field(s) ignored.');

    if (mode === 'wgs') {
      const lat = parsed.first;
      const lng = parsed.second;
      if (lat > 90 || lng > 180) {
        errors.push(prefix + 'latitude must be at most 90 and longitude at most 180.');
        return;
      }
      if (target === 'sweref') {
        if (!inSweref18Area(lat, lng)) warnings.push(prefix + 'outside the practical SWEREF99 18 00 area (lat 54.5–70, lng 16.5–19.5). Check the result.');
        const result = wgs84ToSweref99(lat, lng);
        rows.push({ line: lineNumber, pointId: parsed.pointId, lat, lng, easting: result.easting, northing: result.northing, height: null, system: 'SWEREF99' });
      } else {
        const result = wgs84ToGk(lat, lng);
        if (!result) {
          errors.push(prefix + 'outside the Gauss-Krüger area of this tool (lat 46–56, lng 5–16).');
          return;
        }
        rows.push({ line: lineNumber, pointId: parsed.pointId, lat, lng, easting: result.easting, northing: result.northing, height: null, system: 'GK' });
      }
      return;
    }

    const result = mode === 'gk' ? gkToWgs84(parsed.first, parsed.second) : sweref99ToWgs84(parsed.first, parsed.second);
    if (!Number.isFinite(result.lat) || !Number.isFinite(result.lng)) {
      errors.push(prefix + 'the conversion gave no valid position.');
      return;
    }
    if (mode === 'gk' && !inGkArea(result.lat, result.lng)) {
      warnings.push(prefix + 'the result lies outside the Gauss-Krüger area (lat 46–56, lng 5–16). Check the zone digit of the easting.');
    }
    if (mode === 'sweref' && !inSweref18Area(result.lat, result.lng)) {
      warnings.push(prefix + 'outside the practical SWEREF99 18 00 area (lat 54.5–70, lng 16.5–19.5). Check the result.');
    }
    rows.push({
      line: lineNumber, pointId: parsed.pointId, lat: result.lat, lng: result.lng,
      easting: parsed.first, northing: parsed.second, height: parsed.height, system: mode === 'gk' ? 'GK' : 'SWEREF99'
    });
  });
  return { rows, errors, warnings };
}

/* ---------- output ---------- */

export const formatLatLng = (value) => value.toFixed(8);
export const formatMetres = (value) => value.toFixed(3);

/** Tab-separated TXT with a header row (the column names say the system). */
export function formatTxt(rows, mode, target = 'gk') {
  const system = mode === 'gk' || (mode === 'wgs' && target === 'gk') ? 'GK' : 'SWEREF99';
  const lines = mode === 'wgs'
    ? [['PointID', 'Latitude_WGS84', 'Longitude_WGS84', 'Easting_' + system, 'Northing_' + system].join('\t'),
      ...rows.map((row) => [row.pointId, formatLatLng(row.lat), formatLatLng(row.lng), formatMetres(row.easting), formatMetres(row.northing)].join('\t'))]
    : [['PointID', 'Easting_' + system, 'Northing_' + system, 'Height', 'Latitude_WGS84', 'Longitude_WGS84'].join('\t'),
      ...rows.map((row) => [row.pointId, formatMetres(row.easting), formatMetres(row.northing), formatMetres(row.height), formatLatLng(row.lat), formatLatLng(row.lng)].join('\t'))];
  return lines.join('\n') + '\n';
}

export function escapeXml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** KML placemarks for WGS84 points (longitude, latitude, 0). */
export function formatKml(points, name = 'Converted points') {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '<Document>',
    '<name>' + escapeXml(name) + '</name>',
    ...points.map((point) => '<Placemark><name>' + escapeXml(point.pointId) + '</name><Point><coordinates>' +
      point.lng.toFixed(8) + ',' + point.lat.toFixed(8) + ',0</coordinates></Point></Placemark>'),
    '</Document>',
    '</kml>',
    ''
  ].join('\n');
}

const dateStamp = (date) => date.getFullYear() + String(date.getMonth() + 1).padStart(2, '0') + String(date.getDate()).padStart(2, '0');

/** "<import name>_<suffix>.<ext>" when a TXT was imported, otherwise "<fallback>_<YYYYMMDD>.<ext>". */
export function outputName(sourceName, suffix, fallback, extension, date = new Date()) {
  const base = sourceName ? String(sourceName).replace(/\.[A-Za-z0-9]{1,8}$/, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 60) : '';
  return (base ? base + (suffix ? '_' + suffix : '') : fallback + '_' + dateStamp(date)) + '.' + extension;
}

export function isTextFile(name, type = '') {
  return /\.txt$/i.test(String(name)) || type === 'text/plain';
}

/* ---------- map (Web Mercator, 256 px tiles) ---------- */

export const TILE_SIZE = 256;
export const MAX_ZOOM = 19;

export const TILE_SOURCES = Object.freeze([
  // Esri works for pages opened from disk (no Referer); OpenStreetMap needs a Referer and is the fallback.
  { name: 'Esri World Street Map', attribution: 'Tiles © Esri', url: (z, x, y) => 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/' + z + '/' + y + '/' + x },
  { name: 'OpenStreetMap', attribution: '© OpenStreetMap contributors', url: (z, x, y) => 'https://tile.openstreetmap.org/' + z + '/' + x + '/' + y + '.png' }
]);

/** World pixel position of a latitude/longitude at a zoom level. */
export function project(lat, lng, zoom) {
  const scale = TILE_SIZE * 2 ** zoom;
  const sin = Math.min(Math.max(Math.sin(lat * DEG), -0.9999), 0.9999);
  return { x: (lng + 180) / 360 * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
}

export function unproject(x, y, zoom) {
  const scale = TILE_SIZE * 2 ** zoom;
  const n = Math.PI - 2 * Math.PI * y / scale;
  return { lat: Math.atan(Math.sinh(n)) / DEG, lng: x / scale * 360 - 180 };
}

/** Centre and the largest zoom (≤ maxZoom) that shows every point inside width × height minus padding. */
export function fitView(points, width, height, padding = 40, maxZoom = 17) {
  if (!points.length) return { center: { lat: 51, lng: 10 }, zoom: 5 };
  const lats = points.map((point) => point.lat);
  const lngs = points.map((point) => point.lng);
  const box = { north: Math.max(...lats), south: Math.min(...lats), east: Math.max(...lngs), west: Math.min(...lngs) };
  let zoom = maxZoom;
  for (; zoom > 1; zoom -= 1) {
    const ne = project(box.north, box.east, zoom);
    const sw = project(box.south, box.west, zoom);
    if (ne.x - sw.x <= width - 2 * padding && sw.y - ne.y <= height - 2 * padding) break;
  }
  const ne = project(box.north, box.east, zoom);
  const sw = project(box.south, box.west, zoom);
  return { center: unproject((ne.x + sw.x) / 2, (ne.y + sw.y) / 2, zoom), zoom };
}

/** Tiles covering a viewport of width × height around `center` (wrapped in x, clipped in y). */
export function visibleTiles(center, zoom, width, height) {
  const middle = project(center.lat, center.lng, zoom);
  const left = middle.x - width / 2;
  const top = middle.y - height / 2;
  const count = 2 ** zoom;
  const tiles = [];
  for (let ty = Math.floor(top / TILE_SIZE); ty < Math.ceil((top + height) / TILE_SIZE); ty += 1) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / TILE_SIZE); tx < Math.ceil((left + width) / TILE_SIZE); tx += 1) {
      tiles.push({ z: zoom, x: ((tx % count) + count) % count, y: ty, left: tx * TILE_SIZE - left, top: ty * TILE_SIZE - top });
    }
  }
  return tiles;
}
