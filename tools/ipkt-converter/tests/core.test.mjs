import assert from 'node:assert/strict';
import test from 'node:test';
import {
  autoDetectMapping,
  checkRecords,
  crc32,
  createZip,
  formatOutput,
  parseSelection,
  uniqueNames,
  decodeIpkt,
  decodeIpktBytes,
  detectEncoding,
  firstDataRow,
  formatTxt,
  isIpktFileName,
  normalizeCoordinate,
  normalizePointName,
  parseIpkt,
  sanitizeDownloadName,
  validateMapping
} from '../src/core.js';

const MAPPING = { point: 6, x: 8, y: 9, z: 10 };
const SAMPLE = [
  '# Header rows are ignored',
  '000001| | | | | | 2970CV 2069 |YXZ|3508253.31900|5709675.01100|209.22400|',
  '000002| | | | | | 2970CV 2073 |YXZ|3508249.62228|5709667.06853| |',
  '000003| | | | | | Broken point |YXZ|not-a-number|5709667.06853|209.00000|'
].join('\n');

test('validates complete, unique, non-negative mappings', () => {
  assert.equal(validateMapping(MAPPING).valid, true);
  assert.equal(validateMapping({ point: 0, x: 0, y: 1, z: 2 }).valid, false);
  assert.equal(validateMapping({ point: 0, x: -1, y: 1, z: 2 }).valid, false);
  assert.equal(validateMapping({ point: 0, x: 1.5, y: 2, z: 3 }).valid, false);
});

test('normalizes point names and strict decimal coordinates', () => {
  assert.equal(normalizePointName('  2970CV  2069  '), '2970CV-2069');
  assert.equal(normalizePointName('2970CV' + String.fromCharCode(9) + '2069'), '2970CV-2069');
  assert.equal(normalizePointName('A\u0000 B'), 'A-B');
  assert.equal(normalizeCoordinate(' 12,50 '), '12.50');
  assert.equal(normalizeCoordinate('12.5.6'), null);
  assert.equal(normalizeCoordinate('1e5'), null);
});

test('parses valid IPKT records, skips comments, and omits an empty Z field', () => {
  const result = parseIpkt(SAMPLE, MAPPING);

  assert.equal(result.records.length, 2);
  assert.equal(result.issues.length, 1);
  assert.deepEqual(result.records[0], {
    point: '2970CV-2069',
    x: '3508253.31900',
    y: '5709675.01100',
    z: '209.22400'
  });
  assert.equal(formatTxt(result.records), [
    '2970CV-2069 3508253.31900 5709675.01100 209.22400',
    '2970CV-2073 3508249.62228 5709667.06853'
  ].join('\n'));
});

test('rejects missing mapped columns and malformed Z values', () => {
  const text = [
    '1|2|3',
    '0| | | | | | Point |YXZ|1|2|invalid-z|'
  ].join('\n');
  const result = parseIpkt(text, MAPPING);

  assert.equal(result.records.length, 0);
  assert.equal(result.issues.length, 2);
});

test('auto-detects the conventional YXZ marker layout', () => {
  assert.deepEqual(autoDetectMapping(SAMPLE), MAPPING);
  assert.deepEqual(firstDataRow(SAMPLE).slice(6, 11), [
    '2970CV 2069',
    'YXZ',
    '3508253.31900',
    '5709675.01100',
    '209.22400'
  ]);
});

test('decodes UTF-8 input and sanitizes download file names', () => {
  const bytes = new TextEncoder().encode('Punkt 1');

  assert.equal(decodeIpktBytes(bytes, 'auto'), 'Punkt 1');
  assert.equal(sanitizeDownloadName('../unsafe:name'), '.._unsafe_name.txt');
  assert.equal(sanitizeDownloadName('already.txt'), 'already.txt');
  assert.equal(isIpktFileName('survey.IPKT'), true);
  assert.equal(isIpktFileName('survey.txt'), false);
});

test('auto-detects legacy encodings: Western (German) vs Cyrillic', () => {
  // "Höhe Straße" in Windows-1252
  const german = Uint8Array.from([0x48, 0xF6, 0x68, 0x65, 0x20, 0x53, 0x74, 0x72, 0x61, 0xDF, 0x65]);
  assert.equal(detectEncoding(german), 'windows-1252');
  assert.equal(decodeIpktBytes(german), 'Höhe Straße');

  // "Точка" in Windows-1251
  const cyrillic = Uint8Array.from([0xD2, 0xEE, 0xF7, 0xEA, 0xE0]);
  assert.equal(detectEncoding(cyrillic), 'windows-1251');
  assert.equal(decodeIpktBytes(cyrillic), 'Точка');

  assert.equal(detectEncoding(new TextEncoder().encode('Höhe')), 'utf-8');
  // A UTF-8 character cut at a sample boundary is still UTF-8.
  assert.equal(detectEncoding(new TextEncoder().encode('ab ö').slice(0, 4)), 'utf-8');
  assert.equal(decodeIpkt(new TextEncoder().encode('\uFEFFP1'), 'utf-8').text, 'P1');
  assert.throws(() => decodeIpkt(german, 'utf-8'));
});

test('converts a Leica-style IPKT export with padded columns and CRLF', () => {
  const text = [
    '# @Kommentar=',
    '#<LfNr>+BC+<-OS->+GC+<GDim>+<GExz>+<---Punktnummer---->+<K>+<-RechtsWert->+<--HochWert-->+<----H\u00f6he---->',
    ' 000001|  |      |  |      |      |                1001|YXZ|  500123.45678| 5400456.78901|     101.23456|2026-01-15T09:01:00|      |',
    ' 000002|  |      |  |      |      |      MQ1.8-BODEN.15|YXZ|  500200.10000| 5400300.20000|      99.90000|2026-01-15T09:02:00|      |',
    ''
  ].join('\r\n');

  assert.deepEqual(autoDetectMapping(text), MAPPING);
  const result = parseIpkt(text, MAPPING);
  assert.equal(result.issues.length, 0);
  assert.equal(formatTxt(result.records), [
    '1001 500123.45678 5400456.78901 101.23456',
    'MQ1.8-BODEN.15 500200.10000 5400300.20000 99.90000'
  ].join('\n'));
});

test('parses point selections: ranges, lists, open ends, and errors', () => {
  assert.equal(parseSelection('', 57).positions, null);
  assert.deepEqual(parseSelection('1-3', 57).positions, [1, 2, 3]);
  assert.deepEqual(parseSelection('21-23', 57).positions, [21, 22, 23]);
  assert.deepEqual(parseSelection('1, 5,9', 57).positions, [1, 5, 9]);
  assert.deepEqual(parseSelection('9, 1 - 2 ; 5..6', 57).positions, [1, 2, 5, 6, 9]);
  assert.deepEqual(parseSelection('55-', 57).positions, [55, 56, 57]);
  assert.deepEqual(parseSelection('-2', 57).positions, [1, 2]);
  assert.deepEqual(parseSelection('2,2,1-2', 57).positions, [1, 2]);
  assert.deepEqual(parseSelection('100-200', 57).positions, []);
  assert.equal(parseSelection('5-2', 57).valid, false);
  assert.equal(parseSelection('0', 57).valid, false);
  assert.equal(parseSelection('abc', 57).valid, false);
  assert.equal(parseSelection('1--3', 57).valid, false);
});

test('formats output with separator, column order, and line-ending options', () => {
  const records = [
    { point: 'A,1', x: '10.5', y: '20.25', z: '1.0' },
    { point: 'B', x: '11', y: '21', z: '' }
  ];
  assert.equal(formatOutput(records), 'A,1 10.5 20.25 1.0\nB 11 21\n');
  assert.equal(formatOutput(records, { separator: 'comma', order: 'pyxz', lineEnding: 'crlf' }), 'A_1,20.25,10.5,1.0\r\nB,21,11\r\n');
  assert.equal(formatOutput(records, { separator: 'tab' }), 'A,1\t10.5\t20.25\t1.0\nB\t11\t21\n');
  assert.equal(formatOutput(records, { separator: 'bogus' }), formatOutput(records));
  assert.equal(formatOutput([]), '');
});

test('flags duplicate point names and coordinates outside the chosen zone', () => {
  const records = [
    { position: 1, point: 'P1', x: '3500000.1', y: '5500000.2', z: '' },
    { position: 2, point: 'P2', x: '500123.4', y: '5400456.7', z: '' },
    { position: 3, point: 'P1', x: '3500001.1', y: '5500001.2', z: '' }
  ];
  const duplicates = checkRecords(records);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].type, 'duplicate');
  assert.match(duplicates[0].reason, /#1, #3/);

  const gk = checkRecords(records, { zone: 'gk' }).filter((warning) => warning.type === 'range');
  assert.deepEqual(gk.map((warning) => warning.position), [2]);
  const utm = checkRecords(records, { zone: 'utm' }).filter((warning) => warning.type === 'range');
  assert.deepEqual(utm.map((warning) => warning.position), [1, 3]);
  const custom = checkRecords(records, { zone: 'custom', bounds: { x: [Number.NaN, 1000000], y: [Number.NaN, Number.NaN] } });
  assert.deepEqual(custom.filter((warning) => warning.type === 'range').map((warning) => warning.position), [1, 3]);
});

test('creates a valid stored ZIP with unique UTF-8 names', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  assert.deepEqual(uniqueNames(['a.txt', 'A.txt', 'b', 'a.txt']), ['a.txt', 'A (2).txt', 'b', 'a (3).txt']);

  const zip = createZip([{ name: 'Höhe.txt', data: 'P 1 2\n' }, { name: 'b.txt', data: '' }], new Date(2026, 0, 15, 9, 30));
  const view = new DataView(zip.buffer);
  assert.equal(view.getUint32(0, true), 0x04034B50);
  const end = zip.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054B50);
  assert.equal(view.getUint16(end + 10, true), 2);
  const nameLength = view.getUint16(26, true);
  assert.equal(new TextDecoder().decode(zip.slice(30, 30 + nameLength)), 'Höhe.txt');
  assert.equal(new TextDecoder().decode(zip.slice(30 + nameLength, 30 + nameLength + 6)), 'P 1 2\n');
});
