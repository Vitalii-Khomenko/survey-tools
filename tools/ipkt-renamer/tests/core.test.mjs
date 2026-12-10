import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildExChunks, buildOutputs, defaultConfigs, detectBridges, downloadBase, findDuplicateGroups, findRepeatedIds,
  formatDuplicateReport, formatRenameReport, isQuadroPrism, parseIpkt, parseNumber, parseSourcePointId, planAll, planMq,
  previewName, schematic, suffixOf, validateTolerance
} from '../src/core.js';

const sample = new Uint8Array(readFileSync(new URL('../samples/TRACK_A.ipkt', import.meta.url)));
const expectedRenamed = new Uint8Array(readFileSync(new URL('../samples/TRACK_A_renamed.ipkt', import.meta.url)));
const expectedNormalized = new Uint8Array(readFileSync(new URL('../samples/TRACK_A_normalized.ipkt', import.meta.url)));

/** The configuration the expected sample outputs were made with (by the 1.x implementation). */
function sampleConfigs(groups, changes = {}) {
  const configs = defaultConfigs(groups, '3560');
  Object.assign(configs.get('101'), { type: 'P', pathNumber: 1 });
  Object.assign(configs.get('G101'), { type: 'G', pathNumber: 2 });
  Object.assign(configs.get('2505.1'), { type: 'Q', pathNumber: 3, basePrefix: '3570' });
  for (const [name, change] of Object.entries(changes)) Object.assign(configs.get(name), change);
  return configs;
}

function run(changes) {
  const parsed = parseIpkt(sample);
  const { plans, errors } = planAll(parsed.groups, sampleConfigs(parsed.groups, changes));
  return { parsed, plans, errors, outputs: errors.length ? null : buildOutputs(sample, parsed.groups, plans) };
}

// Minimal record/group builders for the worked examples.
const record = (sourceIndex, y, x, extra = {}) => ({ sourceIndex, y, x, height: null, lineNumber: sourceIndex, ...extra });
const group = (sourceGroup, records) => ({
  sourceGroup, records, isExplicitEx: /\.EX$/i.test(sourceGroup), exBaseGroup: sourceGroup.replace(/\.EX$/i, ''),
  minIndex: Math.min(...records.map((item) => item.sourceIndex)), maxIndex: Math.max(...records.map((item) => item.sourceIndex)), count: records.length
});
const config = (type, change = {}) => ({
  enabled: true, type, pathNumber: 1, basePrefix: '3560', startMq: 1, startSourceIndex: 1, coordinateGapCheck: true,
  normalStep: 3, bridgeDetection: false, bridgeMinDistance: 9, bridgeApproachMax: 2.5, ...change
});

test('Point IDs: group = everything before the last numeric index 1..998', () => {
  assert.deepEqual(parseSourcePointId('101.7'), { sourceGroup: '101', sourceIndex: 7, isExplicitEx: false, exBaseGroup: null });
  assert.equal(parseSourcePointId('G101.19').sourceGroup, 'G101');
  assert.deepEqual(parseSourcePointId('2505.1.01'), { sourceGroup: '2505.1', sourceIndex: 1, isExplicitEx: false, exBaseGroup: null });
  assert.deepEqual(parseSourcePointId('2505.1.EX.14'), { sourceGroup: '2505.1.EX', sourceIndex: 14, isExplicitEx: true, exBaseGroup: '2505.1' });
  for (const invalid of ['101.0', '101.999', 'KP77', '.5', '101.1234', '']) assert.equal(parseSourcePointId(invalid), null, invalid);
});

test('the synthetic sample parses into four groups with byte positions', () => {
  const parsed = parseIpkt(sample);
  assert.equal(parsed.yxzLines, 102);
  assert.equal(parsed.records.length, 100);
  assert.equal(parsed.skippedRecords, 2, 'KP77 and BASIS have no index');
  assert.equal(parsed.points.length, 102, 'every point takes part in the duplicate check');
  assert.deepEqual(parsed.groups.map((item) => [item.sourceGroup, item.count, item.minIndex, item.maxIndex]),
    [['101', 38, 1, 40], ['G101', 28, 1, 28], ['2505.1', 24, 1, 24], ['101.EX', 10, 1, 10]]);
  const first = parsed.records[0];
  assert.equal(first.fieldWidth, 20);
  assert.equal(String.fromCharCode(...sample.subarray(first.fieldStart, first.fieldEnd)).trim(), '101.1');
  assert.equal(first.lineNumber, 3);
});

test('suffix orders and quadro prism positions per type', () => {
  assert.deepEqual([1, 2].map((index) => suffixOf('G', index)), ['3', '4']);
  assert.deepEqual([1, 2].map((index) => suffixOf('P', index)), ['1', '2']);
  assert.deepEqual([1, 2, 3, 4].map((index) => suffixOf('Q', index)), ['3', '4', '1', '2']);
  assert.deepEqual([1, 2, 3, 4].map((index) => suffixOf('QL', index)), ['1', '3', '4', '2']);
  assert.deepEqual([1, 2, 3, 4].map((index) => isQuadroPrism('Q', index)), [false, false, true, true]);
  assert.deepEqual([1, 2, 3, 4].map((index) => isQuadroPrism('QL', index)), [true, false, false, true]);
  assert.equal(isQuadroPrism('P', 3), false);
});

test('MQ numbers follow the source index, not the row count', () => {
  // G, start index 1, start MQ 1: 001 -> MQ01, 016 -> MQ08, 071 -> MQ36, 088 -> MQ44 (no coordinates).
  const rail = group('G1', [1, 16, 71, 88].map((index) => record(index, null, null)));
  const plan = planMq(rail, config('G'));
  assert.deepEqual([0, 7, 35, 43].map((section) => plan.mqBySection.get(section)), [1, 8, 36, 44]);
  // Q/QL: 001..004 -> MQ01, 005..008 -> MQ02, 037..040 -> MQ10, 045..048 -> MQ12.
  const quadro = group('Q1', [1, 5, 37, 45].map((index) => record(index, null, null)));
  const quadroPlan = planMq(quadro, config('Q'));
  assert.deepEqual([0, 1, 9, 11].map((section) => quadroPlan.mqBySection.get(section)), [1, 2, 10, 12]);
});

test('a coordinate gap reserves MQs; it never compresses a source gap', () => {
  // Consecutive indexes, but 9.1 m between section centres with a 3 m step: advance round(3.03) = 3.
  const path = group('101', [record(1, 0, 0), record(2, 0, 0), record(3, 0, 9.1), record(4, 0, 9.1)]);
  const plan = planMq(path, config('P'));
  assert.equal(plan.mqBySection.get(1), 4);
  assert.deepEqual(plan.gaps.map((gap) => gap.skippedMqCount), [2]);
  assert.equal(planMq(path, config('P', { coordinateGapCheck: false })).mqBySection.get(1), 2);
  // Index gap of 3 sections with points only 3 m apart: the source gap wins.
  const sparse = group('102', [record(1, 0, 0), record(7, 0, 3)]);
  assert.equal(planMq(sparse, config('P')).mqBySection.get(3), 4);
});

test('a bridge (long spans between short approaches) suppresses coordinate skipping', () => {
  // Spans 3, 2.4, 14, 2.3, 3 m: with Bridge min 9 m and approach max 2.5 m the 14 m span is a bridge.
  const stations = [0, 3, 5.4, 19.4, 21.7, 24.7];
  const rail = group('G1', stations.flatMap((station, section) => [record(2 * section + 1, 0, station), record(2 * section + 2, 0, station)]));
  const off = planMq(rail, config('G'));
  assert.equal(off.mqBySection.get(3) - off.mqBySection.get(2), 5, 'round(14 / 3) = 5 without bridge detection');
  const on = planMq(rail, config('G', { bridgeDetection: true }));
  assert.equal(on.mqBySection.get(3) - on.mqBySection.get(2), 1);
  assert.equal(on.bridges.length, 1);
  assert.deepEqual([on.bridges[0].approachBefore, on.bridges[0].approachAfter].map((value) => value.toFixed(1)), ['2.4', '2.3']);
  // Approaches longer than the maximum: not a bridge.
  assert.equal(detectBridges(on.sections, config('G', { bridgeDetection: true, bridgeApproachMax: 2 })).bridges.length, 0);
});

test('EX points: four positions per MQ, two beside a bridge, one MQ reserved across it', () => {
  const ex = [1, 2, 3, 4, 5, 6, 8, 9, 10].map((index) => record(index, 0, index + (index > 6 ? 10 : 0)));
  const chunks = buildExChunks(ex, 9);
  // A segment starts at its first measured index: EX.07, missing right at the bridge, has no position.
  assert.deepEqual(chunks.map((chunk) => chunk.sourceIndexes), [[1, 2, 3, 4], [5, 6], [8, 9], [10]]);
  assert.deepEqual(chunks.map((chunk) => chunk.bridgeSide ?? '-'), ['-', 'before', 'after', '-']);
  assert.equal(chunks[1].bridgeAfterDistance, 12, 'from EX.06 to EX.08');
  // Inside a segment a missing index keeps its position.
  const inner = buildExChunks([1, 2, 4, 5].map((index) => record(index, 0, index)), 9);
  assert.deepEqual(inner.map((chunk) => chunk.sourceIndexes), [[1, 2, 3, 4], [5]]);
  assert.deepEqual(inner[0].records.map((item) => item.sourceIndex), [1, 2, 4]);
});

test('EX groups anchor to the nearest P/G section and use <prefix>.MQ<n>-<position>', () => {
  // A prism path along x = 0..60 (3 m per MQ); EX points start beside MQ12 (x = 33).
  const prism = group('101', Array.from({ length: 42 }, (_, i) => record(i + 1, 0, 3 * Math.floor(i / 2))));
  const exGroup = group('101.EX', [1, 4, 5].map((index) => record(index, 1, 33 + (index - 1) * 0.5)));
  const configs = new Map([['101', config('P')], ['101.EX', config('G', { bridgeDetection: true })]]);
  const { plans, errors } = planAll([prism, exGroup], configs);
  assert.deepEqual(errors, []);
  const exPlan = plans.get('101.EX').exPlan;
  assert.equal(exPlan.anchor.sourceGroup, '101');
  assert.equal(exPlan.anchor.mqIndex, 12);
  const names = exGroup.records.map((item) => {
    const mapping = exPlan.mappingByRecord.get(item);
    return '3560.MQ' + mapping.mqIndex + '-' + mapping.position;
  });
  assert.deepEqual(names, ['3560.MQ12-1', '3560.MQ12-4', '3560.MQ13-1']);
  // Without a P or G group there is no anchor: rejected, never silently MQ01.
  const alone = planAll([exGroup], new Map([['101.EX', config('G', { bridgeDetection: true })]]));
  assert.match(alone.errors[0], /101\.EX: no valid prism \(P\) or rail \(G\) group/);
});

test('golden: the sample renames exactly as the 1.x implementation did', () => {
  const { errors, outputs } = run();
  assert.deepEqual(errors, []);
  assert.deepEqual(outputs.renamedBytes, expectedRenamed);
  assert.deepEqual(outputs.normalizedBytes, expectedNormalized);
  assert.equal(outputs.replacements.length, 100);
  assert.equal(outputs.correctedHeights, 12);
  assert.equal(outputs.skippedMqs, 6, '2 for the 101 coordinate gap + 4 for the undetected G101 bridge');
});

test('only Point ID fields and quadro prism heights change', () => {
  const { parsed, outputs } = run();
  const changed = new Set();
  for (const item of parsed.records) {
    for (let index = item.fieldStart; index < item.fieldEnd; index += 1) changed.add(index);
    if (isQuadroPrism('Q', item.sourceIndex) && item.sourceGroup === '2505.1') {
      for (let index = item.heightStart; index < item.heightEnd; index += 1) changed.add(index);
    }
  }
  assert.equal(outputs.renamedBytes.length, sample.length);
  for (let index = 0; index < sample.length; index += 1) {
    if (!changed.has(index)) assert.equal(outputs.renamedBytes[index], sample[index], 'byte ' + index + ' changed');
  }
  const text = new TextDecoder('latin1').decode(outputs.renamedBytes);
  assert.match(text, /   3570\.MQ01\.1\|YXZ\|.*\|     100\.59268\|/, '100.63268 - 0.04 at position 3');
  assert.match(text, /   3570\.MQ01\.3\|YXZ\|.*\|     100\.63268\|/, 'position 1 keeps its height');
  assert.match(text, /                KP77\|YXZ\|/, 'lines without an index are unchanged');
});

test('enabling bridge detection on G101 releases the four reserved MQs', () => {
  const { outputs } = run({ G101: { bridgeDetection: true } });
  assert.equal(outputs.skippedMqs, 2);
  assert.equal(outputs.bridgeCount, 2, 'G101 bridge + EX bridge');
});

test('invalid setups are rejected with a reason', () => {
  const check = (changes, pattern) => {
    const { errors } = run(changes);
    assert.ok(errors.some((message) => pattern.test(message)), pattern + ' not in ' + JSON.stringify(errors));
  };
  check({ 101: { basePrefix: '' } }, /^101: enter a final prefix/);
  check({ 101: { basePrefix: '35 60' } }, /^101: the prefix may contain only/);
  check({ G101: { type: 'P', pathNumber: 1 } }, /^G101: path P01 is already used by 101/);
  check({ 101: { pathNumber: 11 } }, /path number must be from 1 to 10/);
  check({ 101: { bridgeApproachMax: 9 } }, /approach maximum must be less than the bridge minimum/);
  check({ 101: { normalStep: Number.NaN } }, /MQ step must be greater than 0 m/);
  check({ 101: { startSourceIndex: 15 } }, /start index must belong to a measured section/);
  check({ 101: { startSourceIndex: 21, startMq: 2 } }, /below MQ01/);
  check({ 101: { enabled: false }, G101: { enabled: false } }, /^101\.EX: no valid prism/);
  const allOff = planAll([], new Map());
  assert.deepEqual(allOff.errors, ['Enable at least one source group.']);
});

test('a name that two groups would share, or that does not fit, stops the export', () => {
  const parsed = parseIpkt(sample);
  const { plans } = planAll(parsed.groups, sampleConfigs(parsed.groups, { '2505.1': { basePrefix: '3560' } }));
  assert.throws(() => buildOutputs(sample, parsed.groups, plans), /3560\.MQ01\.3 would be given to both G101 and 2505\.1/);
  const long = planAll(parsed.groups, sampleConfigs(parsed.groups, { 101: { basePrefix: 'ABCDEFGHIJKLMNO' } }));
  assert.throws(() => buildOutputs(sample, parsed.groups, long.plans), /does not fit the 20-character point field/);
});

test('duplicate coordinates: per-component tolerance, union-find groups', () => {
  const { points } = parseIpkt(sample);
  const pair = (tolerance) => findDuplicateGroups(points, tolerance).map((items) => items.map((item) => item.pointId));
  assert.deepEqual(pair(0.1), [['101.3', 'KP77']]);
  assert.deepEqual(pair(0.03), [['101.3', 'KP77']], 'KP77 is 0.03 m off in Y and X');
  assert.deepEqual(pair(0.02), []);
  assert.deepEqual(pair(0), []);
  const exact = [{ y: 1, x: 2, lineNumber: 1 }, { y: 1, x: 2, lineNumber: 2 }, { y: 1.05, x: 2, lineNumber: 3 }];
  assert.equal(findDuplicateGroups(exact, 0)[0].length, 2);
  assert.equal(findDuplicateGroups(exact, 0.1)[0].length, 3, 'transitive within tolerance');
});

test('default configuration: guessed type, unique path per type, shared prefix', () => {
  const { groups } = parseIpkt(sample);
  const configs = defaultConfigs(groups, '3560');
  assert.deepEqual(groups.map((item) => [configs.get(item.sourceGroup).type, configs.get(item.sourceGroup).pathNumber]),
    [['P', 1], ['G', 1], ['P', 2], ['P', 1]]);
  assert.equal(configs.get('101.EX').bridgeDetection, true);
  assert.equal(defaultConfigs(groups, '').get('101.EX').basePrefix, '101', 'EX falls back to its base group');
  assert.equal(previewName(groups[0], configs.get('101')), 'P01.001 → 3560.MQ01.1');
});

test('repeated Point IDs inside a group are reported', () => {
  const items = [record(1, 0, 0, { pointId: '9.1' }), record(1, 0, 0, { pointId: '9.1', lineNumber: 7 })];
  assert.equal(findRepeatedIds([group('9', items)]).length, 1);
  assert.equal(findRepeatedIds(parseIpkt(sample).groups).length, 0);
});

test('MQ line nodes and reports describe every decision', () => {
  const { plans, outputs } = run();
  const line = schematic(plans.get('101'));
  assert.match(line.summary, /MQ01…MQ22 · measured 19 · missing 3 · bridges 0/);
  assert.deepEqual(line.nodes.filter((node) => node.missing).map((node) => node.label), ['MQ08', 'MQ14', 'MQ15']);
  const exLine = schematic(plans.get('101.EX'));
  assert.ok(exLine.nodes.some((node) => node.bridge && node.label === 'MQ07'));

  const report = formatRenameReport({ fileName: 'TRACK_A.ipkt', generatedAt: 'T', plans, outputs });
  assert.match(report, /Renamed records: 100\r\n/);
  assert.match(report, /101 -> P01 \(Prism path\) \| prefix 3560 \| start MQ 1/);
  assert.match(report, /Coordinate gap: section 13 -> 14 \| distance 9\.000 m \| MQ advance 3 \| additional skipped MQs 2/);
  assert.match(report, /101\.EX -> EX placed by coordinates \| anchor 101 MQ5/);
  assert.match(report, /Line 3: 101\.1 -> P01\.001 -> 3560\.MQ01\.1\r\n/);

  const { points } = parseIpkt(sample);
  const duplicates = formatDuplicateReport({ fileName: 'TRACK_A.ipkt', generatedAt: 'T', tolerance: 0.1, points, invalidCoordinates: 0, groups: findDuplicateGroups(points, 0.1) });
  assert.match(duplicates, /Duplicate groups: 1\r\n/);
  assert.match(duplicates, /101\.3 \(line 5\) <-> KP77 \(line 103\) \| delta Y 0\.03000 m \| delta X 0\.03000 m/);
});

test('form values: decimal comma, tolerance range, safe download names', () => {
  assert.equal(parseNumber('2,5'), 2.5);
  assert.ok(Number.isNaN(parseNumber('')));
  assert.ok(Number.isNaN(parseNumber('3 m')));
  assert.deepEqual(validateTolerance('0,05'), { valid: true, tolerance: 0.05 });
  assert.equal(validateTolerance('1.5').valid, false);
  assert.equal(validateTolerance('-1').valid, false);
  assert.equal(downloadBase('Site A (copy).IPKT'), 'Site_A_copy_');
  assert.equal(downloadBase('../../etc.ipkt'), 'etc');
  assert.equal(downloadBase('.ipkt'), 'ipkt');
});
