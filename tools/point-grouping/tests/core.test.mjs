import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LIMITS,
  calculateCoordinateRanges,
  collectExport,
  deduplicateAndSort,
  determineGroupName,
  escapeCsvValue,
  exportFileName,
  formatCsv,
  formatText,
  groupKey,
  groupPoints,
  isTextFile,
  isTextFileName,
  parsePoints,
  sanitizeFileBase
} from '../src/core.js';

test('parses valid points and applies documented grouping patterns', () => {
  const input = [
    'N1.169.1 500205.2918; 5400500.9387; 100.9638',
    'FP.N12.200.3 500200.1234 5400600.5678 101.1234',
    '1053 500244.7726;5400574.3683;100.9638',
    'P9123 500000 5400000 100',
    'Station A 1.0 2.0'
  ].join('\n');

  const result = parsePoints(input);
  const groups = groupPoints(result.points);

  assert.equal(result.issues.length, 0);
  assert.equal(result.points.length, 5);
  assert.deepEqual([...groups.keys()], ['N1', 'FP.N12', '1xxx', 'Pxx', 'Station A']);
  assert.equal(result.points[4].z, '');
});

test('rejects malformed coordinates and trailing data instead of truncating them', () => {
  const invalidInput = [
    'BrokenDecimal 1.2.3 2 3',
    'BrokenHyphen 1-2 3 4',
    'TrailingText 1 2 3 unexpected',
    'MissingCoordinate 1',
    'P1 10 20 30 40',
    'Valid 1 2 3'
  ].join('\n');

  const result = parsePoints(invalidInput);

  assert.equal(result.points.length, 1);
  assert.equal(result.points[0].name, 'Valid');
  assert.equal(result.issues.length, 5);
});

test('enforces the configured maximum line length', () => {
  const result = parsePoints('A'.repeat(20) + ' 1 2', { ...DEFAULT_LIMITS, maxLineLength: 10 });

  assert.equal(result.points.length, 0);
  assert.equal(result.issues[0].reason, 'Line exceeds the maximum supported length.');
});

test('uses Map-based grouping safely for special property names', () => {
  const points = [
    { name: '__proto__', x: '1', y: '2', z: '' },
    { name: 'constructor', x: '3', y: '4', z: '' }
  ];
  const groups = groupPoints(points);

  assert.ok(groups instanceof Map);
  assert.equal(groups.get('__proto__').length, 1);
  assert.equal(groups.get('constructor').length, 1);
});

test('deduplicates by name while preserving the first point and natural sorting', () => {
  const unique = deduplicateAndSort([
    { name: 'P10', x: '9', y: '9', z: '' },
    { name: 'P2', x: '2', y: '2', z: '' },
    { name: 'P2', x: '3', y: '3', z: '' }
  ]);

  assert.deepEqual(unique.map((point) => point.name), ['P2', 'P10']);
  assert.equal(unique[0].x, '2');
});

test('escapes CSV quotes and neutralizes spreadsheet formulas', () => {
  assert.equal(escapeCsvValue('A "quoted" value'), '"A ""quoted"" value"');
  assert.equal(escapeCsvValue('=SUM(1,1)'), '"\'=SUM(1,1)"');

  const csv = formatCsv(
    [{ name: '=SUM(1,1)', x: '1', y: '2', z: '3' }],
    { delimiter: ';', includeHeaders: false }
  );

  assert.equal(csv, '"\'=SUM(1,1)";"1";"2";"3";"\'=SUM(1,1)"\r\n');
});

test('formats ranges and text output without adding an empty Z column', () => {
  const points = [
    { name: 'A', x: '1', y: '2', z: '' },
    { name: 'Long', x: '10', y: '20', z: '3' }
  ];
  const ranges = calculateCoordinateRanges(points);
  const output = formatText(points, { ...DEFAULT_LIMITS, outputIndent: 0, outputColumnSpacing: 1 });

  assert.deepEqual(ranges.x, { min: 1, max: 10, hasValue: true });
  assert.deepEqual(ranges.z, { min: 3, max: 3, hasValue: true });
  assert.equal(output, '   A  1  2\nLong 10 20 3');
});

test('accepts only .txt file names', () => {
  assert.equal(isTextFileName('survey.TXT'), true);
  assert.equal(isTextFileName('survey.csv'), false);
});

test('keeps special characters as data rather than changing group logic', () => {
  assert.equal(determineGroupName('<svg/onload=alert(1)>'), '<svg/onload=alert(1)>');

});

test('groups spaced names by their first dot or dash separator', () => {
  const groups = groupPoints([
    { name: 'Station A.1', x: '1', y: '2', z: '' },
    { name: 'Station A.2', x: '3', y: '4', z: '' },
    { name: 'Station-B.1', x: '5', y: '6', z: '' }
  ]);

  assert.equal(groups.get('Station A').length, 2);
  assert.equal(groups.get('Station').length, 1);
});

test('preserves explicitly supported numeric point names with three coordinates', () => {
  const result = parsePoints('1053 10 20 30');

  assert.equal(result.issues.length, 0);
  assert.equal(result.points[0].name, '1053');
});

test('accepts text/plain files without a .txt extension (mobile pickers)', () => {
  assert.equal(isTextFile('points', 'text/plain'), true);
  assert.equal(isTextFile('points.TXT', ''), true);
  assert.equal(isTextFile('points.csv', 'text/csv'), false);
});

test('collectExport deduplicates, sorts and reports dropped duplicate names', () => {
  const result = collectExport([
    { name: 'P10', x: '1', y: '1', z: '' },
    { name: 'P2', x: '2', y: '2', z: '' },
    { name: 'P10', x: '3', y: '3', z: '' }
  ]);

  assert.deepEqual(result.points.map((point) => point.name), ['P2', 'P10']);
  assert.equal(result.points[1].x, '1');
  assert.deepEqual(result.duplicateNames, ['P10']);
});

test('group keys keep equal group names from different files apart', () => {
  assert.notEqual(groupKey('file-1', 'Pxx'), groupKey('file-2', 'Pxx'));
  assert.notEqual(groupKey('file-1', 'a'), groupKey('file-1a', ''));
});

test('download names are sanitised and keep a single extension', () => {
  assert.equal(sanitizeFileBase('Site North (2026).txt'), 'Site_North_2026');
  assert.equal(sanitizeFileBase('../../etc/passwd'), 'etc_passwd');
  assert.equal(sanitizeFileBase('.txt'), 'points');
  assert.equal(exportFileName('', ['site-a.txt'], 'txt'), 'site-a_groups.txt');
  assert.equal(exportFileName('', ['a.txt', 'b.txt'], 'csv'), 'points-merged_groups.csv');
  assert.equal(exportFileName('my export.csv', ['a.txt'], 'csv'), 'my_export.csv');
  assert.equal(exportFileName('result.txt', [], 'csv'), 'result.csv');
  assert.equal(exportFileName('<>:"/\\|?*', [], 'txt'), 'points.txt');
  assert.ok(exportFileName('x'.repeat(500), [], 'txt').length <= 120);
});

test('accepts a semicolon directly after the point name', () => {
  const result = parsePoints('2001;500049.000;5399981.000;101.040\nMP-1 ; 500225.5 ; 5400044.5');

  assert.equal(result.issues.length, 0);
  assert.deepEqual(result.points[0], { name: '2001', x: '500049.000', y: '5399981.000', z: '101.040' });
  assert.deepEqual(result.points[1], { name: 'MP-1', x: '500225.5', y: '5400044.5', z: '' });
  assert.equal(determineGroupName(result.points[0].name), '2xxx');
});

test('files with different separators merge into one export', () => {
  const files = [
    '1001 500012.098 5400007.668 100.041\n1002   500023.806   5400016.166   100.107',
    '1003;500036.275;5400023.711;100.147\r\n1004;500047.671;5400031.803;100.200',
    '1005 500059.669; 5400039.789; 100.256\nP101 ; 499999.9 ; 5400093.6',
    '1006\t500072.031\t5400047.804\t100.304\nP102\t500001.0\t5400094.0\t99.9'
  ];
  const all = [];
  files.forEach((text) => {
    const result = parsePoints(text);
    assert.equal(result.issues.length, 0);
    groupPoints(result.points).forEach((points) => all.push(...points));
  });
  const { points } = collectExport(all);

  assert.deepEqual(points.map((point) => point.name), ['1001', '1002', '1003', '1004', '1005', '1006', 'P101', 'P102']);
  assert.deepEqual(points[2], { name: '1003', x: '500036.275', y: '5400023.711', z: '100.147' });
  assert.equal(formatText(points).split('\n').every((line) => !line.includes(';') && !line.includes('\t')), true);
});
