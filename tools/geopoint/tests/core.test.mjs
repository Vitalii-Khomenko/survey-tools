import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  MAX_TOLERANCE, compareFile2, computePoints, decodeText, formatComputed, formatFile1, formatFile2, formatMatches,
  matchByCoordinates, parseFile2Text, parseKnownPoints, parseLineToParts, parseObservations, parsePointList, parseProtocol,
  solveStation
} from '../src/core.js';

const bytes = async (name) => new Uint8Array(await readFile(new URL('../samples/' + name, import.meta.url)));
const sample = async (name) => decodeText(await bytes(name));
const close = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, label + ': ' + actual + ' vs ' + expected);

/* ---------- 01 · extract ---------- */

test('the .lqp is Windows-1252: decoded without replacement characters', async () => {
  const text = await sample('synthetic.lqp');
  assert.ok(text.includes('Höhe'));
  assert.equal(text.includes('�'), false);
});

test('File1 and File2 are byte-identical to the 1.x extractor (golden files)', async () => {
  const parsed = parseProtocol(await sample('synthetic.lqp'));
  assert.equal(formatFile1(parsed.measurements), await sample('synthetic_file1.txt'));
  assert.equal(formatFile2(parsed.points), await sample('synthetic_file2.txt'));
});

test('sections: observations only from the station and TS sections; residual and stake-out blocks ignored', async () => {
  const parsed = parseProtocol(await sample('synthetic.lqp'));
  assert.equal(parsed.measurements.length, 18, '4 station + 12 TS + a repeated KS-01 + ERR-99');
  assert.deepEqual(parsed.measurements.slice(0, 4).map((m) => m.id), ['10/1', '10/12', '11/3', 'FP-07']);
  assert.equal(parsed.measurements.find((m) => m.id === 'FP-07').refH, 1.3);
  assert.equal(parsed.measurements.some((m) => m.id === '-0.0012' || /Ost|Nord/.test(m.id)), false);
});

test('points: design coordinates under the ID, differing measured ones as ID_1; station and outlier left out', async () => {
  const parsed = parseProtocol(await sample('synthetic.lqp'));
  const byId = new Map(parsed.points.map((p) => [p.id, p]));
  assert.equal(byId.get('10/1').source, 'design');
  assert.equal(byId.get('10/1_1').source, 'measured');
  assert.equal(byId.get('10/1').east, 3500281.416);
  assert.equal(byId.get('10/1_1').east, 3500281.412);
  assert.equal(parsed.points.filter((p) => p.id.startsWith('KS-01')).length, 1, 'same coordinates twice: kept once');
  assert.equal(byId.has('001'), false, 'the station block is not a point');
  assert.deepEqual(parsed.outliers.map((p) => p.id), ['ERR-99']);
  assert.deepEqual(parsed.station, { id: '001', east: 3500250, north: 5500400, height: 310, instrumentHeight: 1.6 });
});

test('a point ID with a letter suffix on the coordinate line maps to the measured number', () => {
  const text = [
    '                               alle TS-Messungen',
    '       200370055    100.0000    100.0000   10.000  0.000',
    '      200370055S 3500100.000 5500100.000  300.000',
    '       200370056    100.0000    100.0000   10.000  0.000',
    '                 3500101.000 5500101.000  300.000',
    '       200370057    100.0000    100.0000   10.000  0.000',
    '                 3500102.000 5500102.000  300.000'
  ].join('\n');
  assert.deepEqual(parseProtocol(text).points.map((p) => p.id), ['200370055S', '200370056', '200370057']);
});

test('compare: rows within the tolerance match, also via ID_n and a numeric prefix', async () => {
  const parsed = parseProtocol(await sample('synthetic.lqp'));
  const edited = (await sample('synthetic_file2.txt'))
    .replace('3500262.930', '3500262.950')          // 20-05 moved by 20 mm
    .replace('             10/12 ', '             10/12_7 ') + '             NEW-1             3500100.000    5500100.000      300.000\r\n';
  const exported = parseFile2Text(edited);
  const result = compareFile2(parsed.points, exported, 0.005);
  assert.equal(result.total, 17);
  assert.deepEqual(result.mismatches.map((m) => m.id), ['20-05']);
  assert.deepEqual(result.missing.map((m) => m.id), ['NEW-1']);
  assert.ok(result.matches.includes('10/12_7'), 'ID_n compares with the base ID');
  assert.equal(compareFile2(parsed.points, exported, 0.05).mismatches.length, 0);
});

/* ---------- 02 · triangulate ---------- */

const options = { units: 'gon', vertical: 'zenith' };
async function stationInput() {
  const observations = parseObservations(await sample('synthetic_file1.txt'));
  const known = parseKnownPoints(await sample('synthetic-known.txt'));
  const refs = [...observations.keys()].filter((id) => known.has(id)).map((id) => ({ id, ...observations.get(id), ...known.get(id) }));
  return { observations, known, refs };
}

test('file parsers: header lines skipped, the last observation of a point wins', async () => {
  const { observations, known } = await stationInput();
  assert.equal(observations.size, 13);
  assert.equal(known.size, 5);
  assert.equal(known.has('#'), false);
  assert.deepEqual(parseObservations('A 1 2 3\nA 4 5 6 0.5').get('A'), { hz: 4, v: 5, dist: 6, refH: 0.5 });
});

test('free station recovers the synthetic station (design coordinates are a few mm off)', async () => {
  const { refs } = await stationInput();
  const solution = solveStation(refs, options);
  close(solution.east, 3500250, 0.005, 'east');
  close(solution.north, 5500400, 0.005, 'north');
  close(solution.height, 311.6, 0.005, 'instrument axis');
  close(solution.orientation, 37.4521, 0.005, 'orientation gon');
  assert.equal(solution.direction, 'clockwise');
  assert.ok(solution.rms < 0.004);
  assert.equal(solution.leaveOneOut.length, 4);
});

test('computed coordinates equal the 1.x triangulator (golden), in file order', async () => {
  const { observations, known, refs } = await stationInput();
  const points = computePoints(observations, known, solveStation(refs, options), options);
  assert.equal(formatComputed(points), await sample('synthetic_computed_coords.txt'));
  const kept = points.find((p) => p.id === '10/1');
  assert.equal(kept.known, true);
  assert.ok(Math.hypot(kept.deviation.dE, kept.deviation.dN) < 0.01);
});

/** Exact observations from a station with any orientation, both Hz senses, degrees or gon. */
function observe(station, orientation, points, { units = 'gon', sign = 1, vertical = 'zenith' } = {}) {
  const unit = units === 'deg' ? Math.PI / 180 : Math.PI / 200;
  const quarter = units === 'deg' ? 90 : 100;
  return points.map(([id, east, north, height]) => {
    const horizontal = Math.hypot(east - station.east, north - station.north);
    const bearing = Math.atan2(east - station.east, north - station.north) / unit;
    const hz = ((sign * (bearing - orientation)) % (4 * quarter) + 4 * quarter) % (4 * quarter);
    const elevation = Math.atan2(height - station.height, horizontal) / unit;
    return { id, hz, v: vertical === 'zenith' ? quarter - elevation : elevation, dist: Math.hypot(horizontal, height - station.height), east, north, height };
  });
}
const site = [['A', 1000.0, 2000.0, 50.0], ['B', 1060.0, 2010.0, 52.0], ['C', 1030.0, 1950.0, 49.0], ['D', 980.0, 2040.0, 51.5], ['E', 1010.0, 2005.0, 50.2]];
const station = { east: 1020.0, north: 2000.0, height: 51.0 };

test('any orientation (where a Gauss-Newton start at 0 can fail), degrees, elevation angles, Hz sense auto', () => {
  for (const [orientation, settings] of [[200, {}], [250, {}], [399.9, {}], [123.4, { units: 'deg' }], [300, { vertical: 'elevation' }], [80, { sign: -1 }]]) {
    const refs = observe(station, orientation, site, settings);
    const solution = solveStation(refs, { units: settings.units ?? 'gon', vertical: settings.vertical ?? 'zenith', direction: settings.sign === -1 ? 'auto' : 'clockwise' });
    close(solution.east, 1020, 1e-6, 'east ' + orientation);
    close(solution.north, 2000, 1e-6, 'north ' + orientation);
    close(solution.height, 51, 1e-6, 'height ' + orientation);
    close(solution.orientation, orientation, 1e-6, 'orientation ' + orientation);
    assert.equal(solution.direction, settings.sign === -1 ? 'counterclockwise' : 'clockwise');
  }
});

test('a wrong reference stands out in the leave-one-out RMS', () => {
  const refs = observe(station, 250, site);
  refs[2] = { ...refs[2], east: refs[2].east + 0.25 };
  const solution = solveStation(refs, options);
  const worst = solution.leaveOneOut.reduce((a, b) => (b.rms < a.rms ? b : a));
  assert.equal(worst.id, 'C');
  assert.ok(worst.rms < solution.rms / 10);
  assert.match(solveStation(refs.slice(0, 2), options).error, /At least 3/);
});

/* ---------- 03 · name check ---------- */

test('line parsing: names with spaces, decimal commas, integer IDs, no height', () => {
  assert.deepEqual(parseLineToParts('Kirche Nord 3500100,123 5500100,456 300,5'), { name: 'Kirche Nord', east: 3500100.123, north: 5500100.456, height: 300.5 });
  assert.deepEqual(parseLineToParts('  1001  3500100.000  5500100.000'), { name: '1001', east: 3500100, north: 5500100, height: NaN });
  const list = parsePointList('Point-ID\tEast\tNorth\tHeight\n# note\nA\t1.5\t2.5\t3.5\nnothing here\n');
  assert.equal(list.points.length, 1);
  assert.equal(list.skipped, 3);
});

test('name check on the samples: renamed points found, no partner and no height reported', async () => {
  const fix = parsePointList(await sample('synthetic-fixpoints.txt')).points;
  const comp = parsePointList(await sample('synthetic_computed_coords.txt')).points;
  const result = matchByCoordinates(fix, comp, 0.02);
  const differ = result.matches.filter((m) => !m.nameMatch).map((m) => m.fix.name + '→' + m.comp.name);
  assert.deepEqual(differ, ['100370055S→100370055', '20-5→20-05', 'KS-1→KS-01']);
  assert.equal(result.matches.length, 11);
  assert.deepEqual(result.unmatched.map((p) => p.name), ['FP-50', 'FP-51']);
  assert.equal(result.withoutHeight, 1);
  assert.equal(matchByCoordinates(fix, comp, 0.004).matches.length, 0, 'offsets of 4–5 mm on every axis');
  assert.equal(MAX_TOLERANCE, 0.075);
});

test('a tolerance boundary is inclusive and a grid-cell edge does not lose pairs', () => {
  const fix = [{ name: 'A', east: 100.0199, north: 200.0, height: 1 }];
  const comp = [{ name: 'B', east: 99.9999, north: 200.0, height: 1 }, { name: 'C', east: 100.0400, north: 200.0, height: 1 }];
  assert.deepEqual(matchByCoordinates(fix, comp, 0.02).matches.map((m) => m.comp.name), ['B']);
  const text = formatMatches(matchByCoordinates(fix, comp, 0.0201).matches);
  assert.equal(text, 'Fix name\tFix E\tFix N\tFix H\tComputed name\tComp E\tComp N\tComp H\tNameMatch\r\n' +
    'A\t100.020\t200.000\t1.000\tB\t100.000\t200.000\t1.000\tNo\r\nA\t100.020\t200.000\t1.000\tC\t100.040\t200.000\t1.000\tNo');
});
