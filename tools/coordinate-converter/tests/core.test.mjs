import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanLine, convertText, escapeXml, fitView, formatKml, formatTxt, gkToPotsdam, gkToWgs84, isTextFile, normalizeImport,
  outputName, parseLine, parseStrictDecimal, parseStrictHeight, potsdamToGk, potsdamToWgs84, project, sweref99ToWgs84,
  unproject, visibleTiles, wgs84ToGk, wgs84ToPotsdam, wgs84ToSweref99
} from '../src/core.js';

const metres = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos(a.lat * Math.PI / 180));
const close = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, label + ': ' + actual + ' vs ' + expected);

// Baselines produced by the 1.x implementation (js/transformations.js of Universal-Coordinate-Converter),
// whose GK -> WGS84 and SWEREF99 formulas are kept unchanged.
test('GK -> WGS84 matches the 1.x implementation', () => {
  const a = gkToWgs84(3500000, 5500000);
  close(a.lat, 49.63671064, 5e-9, 'lat');
  close(a.lng, 8.99896357, 5e-9, 'lng');
  const b = gkToWgs84(4450000, 5600000);
  close(b.lat, 50.53361743, 5e-9, 'zone 4 lat');
  close(b.lng, 11.29328082, 5e-9, 'zone 4 lng');
});

test('SWEREF99 18 00 matches the 1.x implementation (Stockholm city centre)', () => {
  const geo = sweref99ToWgs84(153905.093, 6579354.449);
  close(geo.lat, 59.32930000483974, 1e-12, 'lat');
  close(geo.lng, 18.068600003456346, 1e-12, 'lng');
  const grid = wgs84ToSweref99(55.12345678, 18.98765432);
  close(grid.easting, 213008.7865462337, 1e-6, 'easting');
  close(grid.northing, 6111419.641371732, 1e-6, 'northing');
  // On the central meridian the easting is exactly the false easting.
  close(wgs84ToSweref99(60, 18).easting, 150000, 1e-6, 'central meridian');
});

test('WGS84 -> GK is the exact inverse of GK -> WGS84 (1 mm)', () => {
  // 1.x used a separate 3-parameter shift for this direction and missed by up to ~7 m.
  for (const [lat, lng] of [[47.5, 7.6], [48, 9], [50.5, 10.2], [52.5, 13.4], [54, 8], [55.5, 14.8]]) {
    const gk = wgs84ToGk(lat, lng);
    assert.ok(gk, lat + ',' + lng);
    assert.ok(metres(gkToWgs84(gk.easting, gk.northing), { lat, lng }) < 0.002, 'round trip at ' + lat + ',' + lng);
  }
  const gk = wgs84ToGk(49.63671064, 8.99896357);
  close(gk.easting, 3500000, 0.005, 'easting');
  close(gk.northing, 5500000, 0.005, 'northing');
  assert.equal(gk.zone, 3);
});

test('datum shift and GK projection round-trip separately', () => {
  const potsdam = wgs84ToPotsdam(51, 10);
  const back = potsdamToWgs84(potsdam.lat, potsdam.lng);
  assert.ok(metres(back, { lat: 51, lng: 10 }) < 0.002, 'heights are not carried, which costs about 1 mm');
  // The datum shift in Germany is in the order of 100 m.
  const shift = metres(potsdam, { lat: 51, lng: 10 });
  assert.ok(shift > 50 && shift < 200, 'shift ' + shift);
  const grid = potsdamToGk(51, 9);
  close(grid.easting, 3500000, 1e-6, 'central meridian of zone 3');
  const geo = gkToPotsdam(grid.easting, grid.northing);
  close(geo.lat, 51, 1e-9, 'lat');
  close(geo.lng, 9, 1e-9, 'lng');
});

test('GK is limited to lat 46–56, lng 5–16; the zone follows the longitude', () => {
  assert.equal(wgs84ToGk(59.3293, 18.0686), null);
  assert.equal(potsdamToGk(45.9, 10), null);
  assert.equal(wgs84ToGk(50, 7.4).zone, 2);
  assert.equal(wgs84ToGk(50, 7.6).zone, 3);
  assert.equal(wgs84ToGk(50, 13.6).zone, 5);
});

test('strict numbers: digits and one decimal point, signed heights', () => {
  assert.equal(parseStrictDecimal('3500000.125'), 3500000.125);
  assert.equal(parseStrictDecimal(' 12 '), 12);
  for (const bad of ['3,5', '-1', '1e5', '1.', '.5', '1.2.3', '']) assert.equal(parseStrictDecimal(bad), null, bad);
  assert.equal(parseStrictHeight('-2.5'), -2.5);
  assert.equal(parseStrictHeight('+2'), null);
});

test('comment, blank and BOM handling', () => {
  assert.deepEqual(cleanLine('   '), { content: '', kind: 'blank' });
  assert.deepEqual(cleanLine('# header'), { content: '', kind: 'comment' });
  assert.deepEqual(cleanLine('// note'), { content: '', kind: 'comment' });
  assert.deepEqual(cleanLine('﻿A1 1 2 # tail'), { content: 'A1 1 2', kind: 'data' });
  assert.deepEqual(cleanLine('A1 1 2 // tail'), { content: 'A1 1 2', kind: 'data' });
});

test('lines: multi-part IDs, separators, default height, extra fields', () => {
  const gk = parseLine('Station 12 3500000.000;5500000.000|100.5 extra', 'gk', 1);
  assert.equal(gk.pointId, 'Station 12');
  assert.equal(gk.first, 3500000);
  assert.equal(gk.height, 100.5);
  assert.equal(gk.multiPartId, true);
  assert.equal(gk.extraFields, 1);
  const noHeight = parseLine('A1\t3500000\t5500000', 'gk', 2);
  assert.equal(noHeight.heightText, '0.000');
  assert.equal(noHeight.defaultedHeight, true);
  // "12" in the ID is not a plausible latitude pair with "50.1"; the real pair wins.
  const wgs = parseLine('Mast 12 50.1 9.2', 'wgs', 3);
  assert.deepEqual([wgs.pointId, wgs.first, wgs.second], ['Mast 12', 50.1, 9.2]);
  assert.equal(wgs.heightText, null);
  // Outside the plausible area the standard columns are still used.
  assert.deepEqual([parseLine('Far 10.5 20.5', 'wgs', 4).first, parseLine('Far 10.5 20.5', 'wgs', 4).second], [10.5, 20.5]);
});

test('unreadable lines explain what is wrong', () => {
  assert.match(parseLine('A1 3500000,0 5500000', 'gk', 7).error, /^Line 7: Easting must be digits/);
  assert.match(parseLine('A1 3500000', 'gk', 8).error, /^Line 8: could not find Easting and Northing/);
  assert.match(parseLine('A1 x y', 'wgs', 9).error, /Latitude and Longitude must be digits/);
  assert.deepEqual(parseLine('# only a comment', 'gk', 1), { skip: true, skipKind: 'comment' });
});

test('convertText: valid rows survive next to bad ones, with per-line notes', () => {
  const text = '# header\nA1 3500000.000 5500000.000 100\nbad line\nA2 3500150 5500020\n\nX 9500000 5500000 1';
  const { rows, errors, warnings } = convertText(text, 'gk');
  assert.deepEqual(rows.map((row) => [row.line, row.pointId]), [[2, 'A1'], [4, 'A2'], [6, 'X']]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^Line 3:/);
  assert.ok(warnings.some((message) => /^Line 4 \(A2\): no height/.test(message)));
  assert.ok(warnings.some((message) => /^Line 6 \(X\): the result lies outside/.test(message)), 'zone 9 is outside Germany');
});

test('convertText: WGS84 to GK and SWEREF99, with area checks', () => {
  const gk = convertText('W1 50 9\nW2 59.3293 18.0686\nW3 95 10', 'wgs', 'gk');
  assert.deepEqual(gk.rows.map((row) => row.pointId), ['W1']);
  assert.equal(gk.errors.length, 2);
  assert.match(gk.errors[0], /W2\): outside the Gauss-Krüger area/);
  assert.match(gk.errors[1], /W3\): latitude must be at most 90/);
  const sweref = convertText('W2 59.3293 18.0686\nW1 50 9', 'wgs', 'sweref');
  assert.equal(sweref.rows.length, 2);
  close(sweref.rows[0].easting, 153905.093, 0.001, 'Stockholm easting');
  close(sweref.rows[0].northing, 6579354.449, 0.001, 'Stockholm northing');
  assert.equal(sweref.warnings.length, 1, 'W1 is far outside the SWEREF99 18 00 strip');
});

test('import normalises to clean tab-separated rows with a summary', () => {
  const { text, summary } = normalizeImport('﻿# exported\r\nP 1;3500000;5500000;12.5;x\r\n\r\nnonsense\r\nP2 3500100 5500100\r\n', 'gk');
  assert.equal(text, 'P 1\t3500000\t5500000\t12.5\nP2\t3500100\t5500100\t0.000');
  assert.deepEqual(summary, { imported: 2, blank: 2, comments: 1, invalid: 1, defaultedHeights: 1, multiPartIds: 1, extraFields: 1 });
  assert.equal(normalizeImport('W1 50 9 5', 'wgs').text, 'W1\t50\t9', 'no height column for WGS84');
});

test('TXT and KML output', () => {
  const { rows } = convertText('A1 3500000 5500000 100', 'gk');
  assert.equal(formatTxt(rows, 'gk'),
    'PointID\tEasting_GK\tNorthing_GK\tHeight\tLatitude_WGS84\tLongitude_WGS84\nA1\t3500000.000\t5500000.000\t100.000\t49.63671064\t8.99896357\n');
  const wgs = convertText('W1 59.3293 18.0686', 'wgs', 'sweref');
  assert.equal(formatTxt(wgs.rows, 'wgs', 'sweref'),
    'PointID\tLatitude_WGS84\tLongitude_WGS84\tEasting_SWEREF99\tNorthing_SWEREF99\nW1\t59.32930000\t18.06860000\t153905.093\t6579354.449\n');
  const kml = formatKml([{ pointId: 'A&<1>', lat: 49.5, lng: 9.25 }], 'Run "1"');
  assert.match(kml, /<name>Run &quot;1&quot;<\/name>/);
  assert.match(kml, /<Placemark><name>A&amp;&lt;1&gt;<\/name><Point><coordinates>9\.25000000,49\.50000000,0<\/coordinates>/);
  assert.equal(escapeXml("'"), '&apos;');
});

test('file names', () => {
  const date = new Date(2026, 0, 5);
  assert.equal(outputName('Site A (1).txt', 'wgs84', 'gk_to_wgs84', 'txt', date), 'Site_A_1__wgs84.txt');
  assert.equal(outputName(null, 'wgs84', 'gk_to_wgs84', 'kml', date), 'gk_to_wgs84_20260105.kml');
  assert.equal(outputName('../x.txt', 'gk', 'f', 'txt', date), 'x_gk.txt');
  assert.ok(isTextFile('a.TXT'));
  assert.ok(isTextFile('points', 'text/plain'));
  assert.ok(!isTextFile('a.csv'));
});

test('map maths: projection, fit and tiles', () => {
  const pixel = project(0, 0, 1);
  assert.deepEqual(pixel, { x: 256, y: 256 });
  const back = unproject(...Object.values(project(51.5, 9.25, 12)), 12);
  close(back.lat, 51.5, 1e-9, 'lat');
  close(back.lng, 9.25, 1e-9, 'lng');
  const points = [{ lat: 49.6, lng: 8.9 }, { lat: 49.7, lng: 9.1 }];
  const view = fitView(points, 800, 440);
  assert.ok(view.zoom >= 10 && view.zoom <= 12, 'zoom ' + view.zoom);
  close(view.center.lng, 9, 1e-9, 'centre');
  assert.equal(fitView([points[0]], 800, 440).zoom, 17, 'one point: the maximum zoom');
  const tiles = visibleTiles({ lat: 0, lng: 0 }, 1, 512, 512);
  assert.equal(tiles.length, 4);
  assert.ok(visibleTiles({ lat: 0, lng: 179.9 }, 2, 600, 300).every((tile) => tile.x >= 0 && tile.x < 4), 'x wraps');
  assert.ok(visibleTiles({ lat: 85, lng: 0 }, 2, 600, 600).every((tile) => tile.y >= 0), 'y is clipped');
});
