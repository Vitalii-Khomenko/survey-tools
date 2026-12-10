// core.js — IPKT renamer logic. Pure functions, no DOM; unit-tested in Node (tests/core.test.mjs).
// The rules are described in TECHNICAL_SPECIFICATION.md (MQ planning, bridges, EX mapping, output).
'use strict';

export const LIMITS = Object.freeze({ maxFileSize: 10 * 1024 * 1024, maxIndex: 998, maxPathNumber: 10, maxTolerance: 1 });
export const TYPES = Object.freeze(['G', 'P', 'Q', 'QL']);
export const TYPE_LABELS = Object.freeze({ G: 'Rail path', P: 'Prism path', Q: 'Quadro', QL: 'Quadro line' });
export const DEFAULTS = Object.freeze({
  tolerance: 0.1, normalStep: 3, bridgeMinDistance: 9, bridgeApproachMax: 2.5, startMq: 1, heightOffset: -0.04
});
const COORDINATE_EPSILON = 1e-9;
const SAFE_PREFIX = /^[A-Za-z0-9._-]+$/;
const MARKER = [124, 89, 88, 90, 124];        // "|YXZ|"

const pad2 = (value) => String(value).padStart(2, '0');
const pad3 = (value) => String(value).padStart(3, '0');

export function isIpktFileName(name) {
  return /\.ipkt$/i.test(String(name));
}

/* ---------- bytes ---------- */

function bytesToAscii(bytes) {
  let text = '';
  for (let index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]);
  return text;
}

function asciiBytes(text) {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code > 126 || code < 32) throw new Error('"' + text + '" contains a character that is not plain ASCII.');
    bytes[index] = code;
  }
  return bytes;
}

function findMarker(bytes, start, end) {
  outer: for (let index = start; index <= end - MARKER.length; index += 1) {
    for (let offset = 0; offset < MARKER.length; offset += 1) {
      if (bytes[index + offset] !== MARKER[offset]) continue outer;
    }
    return index;
  }
  return -1;
}

function findByte(bytes, value, start, end) {
  for (let index = start; index < end; index += 1) if (bytes[index] === value) return index;
  return -1;
}

function findLastByte(bytes, value, start, end) {
  for (let index = end - 1; index >= start; index -= 1) if (bytes[index] === value) return index;
  return -1;
}

function trimField(bytes, start, end) {
  while (start < end && (bytes[start] === 32 || bytes[start] === 9)) start += 1;
  while (end > start && (bytes[end - 1] === 32 || bytes[end - 1] === 9 || bytes[end - 1] === 13)) end -= 1;
  return bytesToAscii(bytes.subarray(start, end));
}

/* ---------- parsing ---------- */

/** "<source group>.<index 1..998>"; a group ending in .EX is placed by coordinates. */
export function parseSourcePointId(pointId) {
  const match = String(pointId).match(/^(.*)\.(\d{1,3})$/);
  if (!match) return null;
  const sourceGroup = match[1];
  const sourceIndex = Number.parseInt(match[2], 10);
  if (!sourceGroup || sourceIndex < 1 || sourceIndex > LIMITS.maxIndex) return null;
  const ex = sourceGroup.match(/^(.*)\.EX$/i);
  return { sourceGroup, sourceIndex, isExplicitEx: Boolean(ex), exBaseGroup: ex ? ex[1] : null };
}

const toNumber = (text) => {
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : null;
};

/**
 * Reads every line that contains |YXZ|. Works on bytes so the output can keep every other byte.
 * records:    renameable points (Point ID ends in .<index>), with the byte positions of their fields
 * points:     every point with valid Y/X, for the duplicate check
 * groups:     source groups in file order
 */
export function parseIpkt(bytes) {
  const records = [];
  const points = [];
  const groupsByName = new Map();
  let yxzLines = 0;
  let skippedRecords = 0;
  let invalidCoordinates = 0;
  let lineStart = 0;
  let lineNumber = 1;

  while (lineStart < bytes.length) {
    let lineEnd = bytes.indexOf(10, lineStart);
    if (lineEnd === -1) lineEnd = bytes.length;
    const yxz = findMarker(bytes, lineStart, lineEnd);

    if (yxz !== -1) {
      yxzLines += 1;
      const valueStart = yxz + MARKER.length;
      const idPipe = findLastByte(bytes, 124, lineStart, yxz);
      const pointId = idPipe === -1 ? '' : trimField(bytes, idPipe + 1, yxz);
      const lfnrEnd = findByte(bytes, 124, lineStart, yxz);
      const lfnr = lfnrEnd === -1 ? '' : trimField(bytes, lineStart, lfnrEnd);
      const yEnd = findByte(bytes, 124, valueStart, lineEnd);
      const xEnd = yEnd === -1 ? -1 : findByte(bytes, 124, yEnd + 1, lineEnd);
      const heightEnd = xEnd === -1 ? -1 : findByte(bytes, 124, xEnd + 1, lineEnd);
      const y = yEnd === -1 ? null : toNumber(trimField(bytes, valueStart, yEnd));
      const x = xEnd === -1 ? null : toNumber(trimField(bytes, yEnd + 1, xEnd));
      const height = heightEnd === -1 ? null : toNumber(trimField(bytes, xEnd + 1, heightEnd));

      if (pointId && y !== null && x !== null) {
        points.push({ pointId, lfnr, lineNumber, y, x, height });
      } else {
        invalidCoordinates += 1;
      }

      const parsed = parseSourcePointId(pointId);
      if (!parsed) {
        skippedRecords += 1;
      } else {
        const record = {
          ...parsed, pointId, lfnr, lineNumber, y, x, height,
          fieldStart: idPipe + 1,
          fieldEnd: yxz,
          fieldWidth: yxz - idPipe - 1,
          heightStart: xEnd === -1 ? null : xEnd + 1,
          heightEnd: heightEnd === -1 ? null : heightEnd
        };
        records.push(record);
        let group = groupsByName.get(parsed.sourceGroup);
        if (!group) {
          group = {
            sourceGroup: parsed.sourceGroup,
            isExplicitEx: parsed.isExplicitEx,
            exBaseGroup: parsed.exBaseGroup,
            count: 0,
            minIndex: parsed.sourceIndex,
            maxIndex: parsed.sourceIndex,
            records: []
          };
          groupsByName.set(parsed.sourceGroup, group);
        }
        group.count += 1;
        group.minIndex = Math.min(group.minIndex, parsed.sourceIndex);
        group.maxIndex = Math.max(group.maxIndex, parsed.sourceIndex);
        group.records.push(record);
      }
    }
    lineStart = lineEnd + 1;
    lineNumber += 1;
  }
  return { records, points, groups: [...groupsByName.values()], yxzLines, skippedRecords, invalidCoordinates };
}

/** The same Point ID more than once inside a group: those records would get the same new name. */
export function findRepeatedIds(groups) {
  const repeated = [];
  for (const group of groups) {
    const byIndex = new Map();
    for (const record of group.records) {
      if (!byIndex.has(record.sourceIndex)) byIndex.set(record.sourceIndex, []);
      byIndex.get(record.sourceIndex).push(record);
    }
    byIndex.forEach((list) => { if (list.length > 1) repeated.push(list); });
  }
  return repeated;
}

/* ---------- duplicate coordinates ---------- */

function createDisjointSet(size) {
  const parent = Array.from({ length: size }, (_, index) => index);
  const rank = new Array(size).fill(0);
  function find(index) {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== index) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  }
  function union(left, right) {
    let leftRoot = find(left);
    let rightRoot = find(right);
    if (leftRoot === rightRoot) return;
    if (rank[leftRoot] < rank[rightRoot]) [leftRoot, rightRoot] = [rightRoot, leftRoot];
    parent[rightRoot] = leftRoot;
    if (rank[leftRoot] === rank[rightRoot]) rank[leftRoot] += 1;
  }
  return { find, union };
}

const withinTolerance = (left, right, tolerance) =>
  Math.abs(left.y - right.y) <= tolerance + COORDINATE_EPSILON && Math.abs(left.x - right.x) <= tolerance + COORDINATE_EPSILON;

/**
 * Groups of points whose Y and X each differ by at most `tolerance` (transitively, union-find over a
 * grid of tolerance-sized cells). Tolerance 0 compares exact values. Groups are ordered by first line.
 */
export function findDuplicateGroups(points, tolerance) {
  if (points.length < 2) return [];
  let groups;
  if (tolerance === 0) {
    const exact = new Map();
    points.forEach((point) => {
      const key = point.y + '|' + point.x;
      if (!exact.has(key)) exact.set(key, []);
      exact.get(key).push(point);
    });
    groups = [...exact.values()];
  } else {
    const sets = createDisjointSet(points.length);
    const buckets = new Map();
    points.forEach((point, pointIndex) => {
      const cellY = Math.floor(point.y / tolerance);
      const cellX = Math.floor(point.x / tolerance);
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          for (const candidate of buckets.get((cellY + offsetY) + ':' + (cellX + offsetX)) ?? []) {
            if (withinTolerance(point, points[candidate], tolerance)) sets.union(pointIndex, candidate);
          }
        }
      }
      const key = cellY + ':' + cellX;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(pointIndex);
    });
    const connected = new Map();
    points.forEach((point, index) => {
      const root = sets.find(index);
      if (!connected.has(root)) connected.set(root, []);
      connected.get(root).push(point);
    });
    groups = [...connected.values()];
  }
  return groups.filter((group) => group.length > 1).sort((left, right) => left[0].lineNumber - right[0].lineNumber);
}

export function duplicateRange(group) {
  const ys = group.map((point) => point.y);
  const xs = group.map((point) => point.x);
  return { y: Math.max(...ys) - Math.min(...ys), x: Math.max(...xs) - Math.min(...xs) };
}

export function matchingPairs(group, tolerance) {
  const pairs = [];
  for (let left = 0; left < group.length - 1; left += 1) {
    for (let right = left + 1; right < group.length; right += 1) {
      if (withinTolerance(group[left], group[right], tolerance)) {
        pairs.push({
          left: group[left],
          right: group[right],
          deltaY: Math.abs(group[left].y - group[right].y),
          deltaX: Math.abs(group[left].x - group[right].x)
        });
      }
    }
  }
  return pairs;
}

export function validateTolerance(value) {
  const tolerance = typeof value === 'number' ? value : Number.parseFloat(String(value).trim().replace(',', '.'));
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > LIMITS.maxTolerance) {
    return { valid: false, message: 'Duplicate tolerance must be a number from 0 to 1 m.' };
  }
  return { valid: true, tolerance };
}

/* ---------- MQ numbering ---------- */

export const typeSize = (type) => (type === 'Q' || type === 'QL' ? 4 : 2);
export const sectionOf = (type, sourceIndex) => Math.floor((sourceIndex - 1) / typeSize(type));

/** Point inside the MQ: G 3,4 · P 1,2 · Q 3,4,1,2 · QL 1,3,4,2. */
export function suffixOf(type, sourceIndex) {
  if (type === 'Q') return ['3', '4', '1', '2'][(sourceIndex - 1) % 4];
  if (type === 'QL') return ['1', '3', '4', '2'][(sourceIndex - 1) % 4];
  if (type === 'P') return sourceIndex % 2 === 1 ? '1' : '2';
  return sourceIndex % 2 === 1 ? '3' : '4';
}

/** Quadro prism positions get the height correction: Q positions 3 and 4, QL positions 1 and 4. */
export function isQuadroPrism(type, sourceIndex) {
  const position = (sourceIndex - 1) % 4;
  if (type === 'Q') return position >= 2;
  if (type === 'QL') return position === 0 || position === 3;
  return false;
}

/** Records grouped by source section; the section point is the mean of its records with Y/X. */
export function buildSections(group, type) {
  const bySection = new Map();
  group.records.forEach((record) => {
    const section = sectionOf(type, record.sourceIndex);
    if (!bySection.has(section)) bySection.set(section, []);
    bySection.get(section).push(record);
  });
  return [...bySection].map(([sectionIndex, records]) => {
    const located = records.filter((record) => record.y !== null && record.x !== null);
    return {
      sectionIndex,
      records,
      y: located.length ? located.reduce((sum, record) => sum + record.y, 0) / located.length : null,
      x: located.length ? located.reduce((sum, record) => sum + record.x, 0) / located.length : null
    };
  }).sort((left, right) => left.sectionIndex - right.sectionIndex);
}

function distance(left, right) {
  if (left.y === null || left.x === null || right.y === null || right.x === null) return null;
  return Math.hypot(right.y - left.y, right.x - left.x);
}

/**
 * A bridge is a run of transitions of at least bridgeMinDistance with a measured approach of at most
 * bridgeApproachMax right before and right after the run.
 */
export function detectBridges(sections, config) {
  const transitions = new Set();
  const bridges = [];
  if (!config.coordinateGapCheck || !config.bridgeDetection || sections.length < 4) return { transitions, bridges };

  const spans = sections.slice(1).map((section, index) => distance(sections[index], section));
  let index = 0;
  while (index < spans.length) {
    if (spans[index] === null || spans[index] < config.bridgeMinDistance) {
      index += 1;
      continue;
    }
    const runStart = index;
    while (index + 1 < spans.length && spans[index + 1] !== null && spans[index + 1] >= config.bridgeMinDistance) index += 1;
    const runEnd = index;
    const approachBefore = runStart > 0 ? spans[runStart - 1] : null;
    const approachAfter = runEnd + 1 < spans.length ? spans[runEnd + 1] : null;
    if (approachBefore !== null && approachAfter !== null &&
      approachBefore <= config.bridgeApproachMax && approachAfter <= config.bridgeApproachMax) {
      for (let transition = runStart; transition <= runEnd; transition += 1) transitions.add(transition);
      bridges.push({
        fromSectionIndex: sections[runStart].sectionIndex,
        toSectionIndex: sections[runEnd + 1].sectionIndex,
        distances: spans.slice(runStart, runEnd + 1),
        approachBefore,
        approachAfter
      });
    }
    index += 1;
  }
  return { transitions, bridges };
}

/**
 * MQ per measured section: the larger of the source-index advance and the coordinate advance
 * round(distance / normalStep). Coordinates can add missing MQs but never remove a source gap.
 * Bridge transitions advance by the source index only.
 */
export function planMq(group, config) {
  const sections = buildSections(group, config.type);
  const startSection = sectionOf(config.type, config.startSourceIndex);
  const mqBySection = new Map([[startSection, config.startMq]]);
  const gaps = [];
  const bridgePlan = detectBridges(sections, config);

  const advance = (left, right, transition) => {
    const sourceAdvance = right.sectionIndex - left.sectionIndex;
    const span = distance(left, right);
    const coordinateAdvance = config.coordinateGapCheck && span !== null && !bridgePlan.transitions.has(transition)
      ? Math.max(1, Math.round(span / config.normalStep))
      : 1;
    return { sourceAdvance, span, mqAdvance: Math.max(sourceAdvance, coordinateAdvance) };
  };

  for (let index = 1; index < sections.length; index += 1) {
    const step = advance(sections[index - 1], sections[index], index - 1);
    if (step.mqAdvance > step.sourceAdvance) {
      gaps.push({
        fromSectionIndex: sections[index - 1].sectionIndex,
        toSectionIndex: sections[index].sectionIndex,
        distance: step.span,
        sourceAdvance: step.sourceAdvance,
        mqAdvance: step.mqAdvance,
        skippedMqCount: step.mqAdvance - step.sourceAdvance
      });
    }
  }

  const anchor = sections.findIndex((section) => section.sectionIndex >= startSection);
  if (anchor === -1) return { sections, mqBySection, gaps, bridges: bridgePlan.bridges };
  mqBySection.set(sections[anchor].sectionIndex, config.startMq + sections[anchor].sectionIndex - startSection);
  for (let index = anchor + 1; index < sections.length; index += 1) {
    const step = advance(sections[index - 1], sections[index], index - 1);
    mqBySection.set(sections[index].sectionIndex, mqBySection.get(sections[index - 1].sectionIndex) + step.mqAdvance);
  }
  for (let index = anchor - 1; index >= 0; index -= 1) {
    const step = advance(sections[index], sections[index + 1], index);
    mqBySection.set(sections[index].sectionIndex, mqBySection.get(sections[index + 1].sectionIndex) - step.mqAdvance);
  }
  return { sections, mqBySection, gaps, bridges: bridgePlan.bridges };
}

/* ---------- EX groups ---------- */

/**
 * EX records sorted by index, split into segments at gaps of at least bridgeMinDistance. A segment
 * fills MQs of four positions; the MQ before a bridge and the MQ after it take up to two positions.
 * Missing indexes keep their position.
 */
export function buildExChunks(records, bridgeMinDistance) {
  const sorted = [...records].sort((left, right) => left.sourceIndex - right.sourceIndex);
  const segments = [];
  let segmentStart = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    const span = distance(sorted[index - 1], sorted[index]);
    if (span !== null && span >= bridgeMinDistance) {
      segments.push({ records: sorted.slice(segmentStart, index), bridgeAfterDistance: span });
      segmentStart = index;
    }
  }
  segments.push({ records: sorted.slice(segmentStart), bridgeAfterDistance: null });

  const chunks = [];
  const appendChunk = (sourceIndexes, segmentRecords, bridgeSide) => {
    const wanted = new Set(sourceIndexes);
    chunks.push({ sourceIndexes, records: segmentRecords.filter((record) => wanted.has(record.sourceIndex)), bridgeSide });
  };

  segments.forEach((segment, segmentIndex) => {
    const startsAfterBridge = segmentIndex > 0;
    const endsBeforeBridge = segment.bridgeAfterDistance !== null;
    const first = segment.records[0].sourceIndex;
    const last = segment.records[segment.records.length - 1].sourceIndex;
    const sourceIndexes = [];
    for (let sourceIndex = first; sourceIndex <= last; sourceIndex += 1) sourceIndexes.push(sourceIndex);
    let cursor = 0;
    let remaining = sourceIndexes.length;

    if (startsAfterBridge && remaining > 0) {
      const size = Math.min(2, remaining);
      appendChunk(sourceIndexes.slice(cursor, cursor + size), segment.records, 'after');
      cursor += size;
      remaining -= size;
    }
    const reservedBeforeBridge = endsBeforeBridge && remaining > 0 ? Math.min(2, remaining) : 0;
    const middleEnd = sourceIndexes.length - reservedBeforeBridge;
    while (cursor < middleEnd) {
      const size = Math.min(4, middleEnd - cursor);
      appendChunk(sourceIndexes.slice(cursor, cursor + size), segment.records, null);
      cursor += size;
    }
    if (reservedBeforeBridge > 0) appendChunk(sourceIndexes.slice(cursor), segment.records, 'before');
    if (endsBeforeBridge && chunks.length > 0) chunks[chunks.length - 1].bridgeAfterDistance = segment.bridgeAfterDistance;
  });
  return chunks;
}

/** Nearest planned P or G section to the first located EX record; ties prefer the same source family. */
export function findExAnchor(group, groups, plans) {
  const first = [...group.records].sort((left, right) => left.sourceIndex - right.sourceIndex)
    .find((record) => record.y !== null && record.x !== null);
  if (!first) return null;
  const candidates = [];
  for (const candidate of groups) {
    if (candidate.isExplicitEx) continue;
    const plan = plans.get(candidate.sourceGroup);
    if (!plan || !['P', 'G'].includes(plan.config.type)) continue;
    for (const section of plan.sections) {
      const mqIndex = plan.mqBySection.get(section.sectionIndex);
      if (!Number.isInteger(mqIndex) || section.y === null || section.x === null) continue;
      candidates.push({
        sourceGroup: candidate.sourceGroup,
        mqIndex,
        distance: Math.hypot(first.y - section.y, first.x - section.x),
        sameFamily: candidate.sourceGroup === group.exBaseGroup
      });
    }
  }
  candidates.sort((left, right) => left.distance - right.distance || Number(right.sameFamily) - Number(left.sameFamily));
  return candidates[0] ?? null;
}

export function planEx(group, config, groups, plans) {
  const anchor = findExAnchor(group, groups, plans);
  if (!anchor) return { error: group.sourceGroup + ': no valid prism (P) or rail (G) group to anchor the EX points to yet.' };
  const chunks = buildExChunks(group.records, config.bridgeMinDistance);
  const mappingByRecord = new Map();
  const bridges = [];
  let mqIndex = anchor.mqIndex;
  chunks.forEach((chunk, chunkIndex) => {
    chunk.records.forEach((record) => {
      mappingByRecord.set(record, { mqIndex, position: chunk.sourceIndexes.indexOf(record.sourceIndex) + 1 });
    });
    if (chunk.bridgeAfterDistance !== undefined) {
      bridges.push({
        afterSourceIndex: chunk.sourceIndexes[chunk.sourceIndexes.length - 1],
        beforeSourceIndex: chunks[chunkIndex + 1]?.sourceIndexes[0] ?? null,
        distance: chunk.bridgeAfterDistance,
        reservedMqIndex: mqIndex + 1
      });
      mqIndex += 2;
    } else {
      mqIndex += 1;
    }
  });
  return { anchor, chunks, mappingByRecord, bridges };
}

/* ---------- configuration ---------- */

/** Rail groups are usually named G…; everything else starts as a prism path. The user confirms each type. */
export function guessType(sourceGroup) {
  return /^G/i.test(sourceGroup) ? 'G' : 'P';
}

/** Starting configuration per group: guessed type, path numbers 1, 2, … per type, shared prefix. */
export function defaultConfigs(groups, defaultPrefix = '') {
  const nextPath = { G: 1, P: 1, Q: 1, QL: 1 };
  const configs = new Map();
  for (const group of groups) {
    const type = guessType(group.sourceGroup);
    const pathNumber = group.isExplicitEx ? 1 : Math.min(nextPath[type]++, LIMITS.maxPathNumber);
    configs.set(group.sourceGroup, {
      enabled: true,
      type,
      pathNumber,
      basePrefix: group.isExplicitEx ? (defaultPrefix || group.exBaseGroup) : defaultPrefix,
      startMq: DEFAULTS.startMq,
      startSourceIndex: group.minIndex,
      coordinateGapCheck: true,
      normalStep: DEFAULTS.normalStep,
      bridgeDetection: group.isExplicitEx,
      bridgeMinDistance: DEFAULTS.bridgeMinDistance,
      bridgeApproachMax: DEFAULTS.bridgeApproachMax
    });
  }
  return configs;
}

/** Number from a form field; accepts a decimal comma. Returns NaN for empty or invalid text. */
export function parseNumber(text) {
  const value = String(text).trim().replace(',', '.');
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(value) ? Number(value) : Number.NaN;
}

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

function checkConfig(group, config) {
  const errors = [];
  const name = group.sourceGroup + ': ';
  if (!config.basePrefix) errors.push(name + 'enter a final prefix (for example 3560).');
  else if (!SAFE_PREFIX.test(config.basePrefix)) errors.push(name + 'the prefix may contain only letters, digits, dot, underscore and hyphen.');
  if (!finite(config.bridgeMinDistance) || config.bridgeMinDistance <= 0) errors.push(name + 'bridge minimum must be greater than 0 m.');
  if (group.isExplicitEx) return errors;

  if (!TYPES.includes(config.type)) errors.push(name + 'choose a type: G, P, Q or QL.');
  if (!Number.isInteger(config.pathNumber) || config.pathNumber < 1 || config.pathNumber > LIMITS.maxPathNumber) {
    errors.push(name + 'path number must be from 1 to 10.');
  }
  if (!Number.isInteger(config.startMq) || config.startMq < 1) errors.push(name + 'start MQ must be a whole number of at least 1.');
  if (!finite(config.normalStep) || config.normalStep <= 0) errors.push(name + 'MQ step must be greater than 0 m.');
  if (!finite(config.bridgeApproachMax) || config.bridgeApproachMax <= 0) errors.push(name + 'bridge approach maximum must be greater than 0 m.');
  else if (finite(config.bridgeMinDistance) && config.bridgeApproachMax >= config.bridgeMinDistance) {
    errors.push(name + 'bridge approach maximum must be less than the bridge minimum.');
  }
  if (TYPES.includes(config.type) && !group.records.some((record) =>
    sectionOf(config.type, record.sourceIndex) === sectionOf(config.type, config.startSourceIndex))) {
    errors.push(name + 'the start index must belong to a measured section.');
  }
  return errors;
}

/**
 * Validates every enabled group and plans its MQ numbers.
 * Returns plans (Map sourceGroup -> { group, config, sections, mqBySection, gaps, bridges, exPlan }) and errors.
 */
export function planAll(groups, configs) {
  const plans = new Map();
  const errors = [];
  const targets = new Map();

  for (const group of groups) {
    const config = configs.get(group.sourceGroup);
    if (!config?.enabled) continue;
    const problems = checkConfig(group, config);
    if (problems.length) {
      errors.push(...problems);
      continue;
    }
    if (group.isExplicitEx) {
      plans.set(group.sourceGroup, { group, config, sections: [], mqBySection: new Map(), gaps: [], bridges: [], exPlan: null });
      continue;
    }
    const target = config.type + pad2(config.pathNumber);
    if (targets.has(target)) {
      errors.push(group.sourceGroup + ': path ' + target + ' is already used by ' + targets.get(target) + '. Change the type or path number.');
      continue;
    }
    targets.set(target, group.sourceGroup);
    const plan = planMq(group, config);
    if (Math.min(...plan.mqBySection.values()) < 1) {
      errors.push(group.sourceGroup + ': some records would get an MQ below MQ01. Raise the start MQ.');
      continue;
    }
    plans.set(group.sourceGroup, { group, config, ...plan, exPlan: null });
  }

  for (const plan of plans.values()) {
    if (!plan.group.isExplicitEx) continue;
    const exPlan = planEx(plan.group, plan.config, groups, plans);
    if (exPlan.error) {
      errors.push(exPlan.error);
      plans.delete(plan.group.sourceGroup);
      continue;
    }
    plan.exPlan = exPlan;
    plan.bridges = exPlan.bridges;
  }
  if (plans.size === 0 && errors.length === 0) errors.push('Enable at least one source group.');
  return { plans, errors };
}

/* ---------- names ---------- */

export function normalizedName(config, sourceIndex) {
  return config.type + pad2(config.pathNumber) + '.' + pad3(sourceIndex);
}

export function finalName(plan, record) {
  if (plan.group.isExplicitEx) {
    const mapping = plan.exPlan.mappingByRecord.get(record);
    return plan.config.basePrefix + '.MQ' + mapping.mqIndex + '-' + mapping.position;
  }
  const section = sectionOf(plan.config.type, record.sourceIndex);
  return plan.config.basePrefix + '.MQ' + pad2(plan.mqBySection.get(section)) + '.' + suffixOf(plan.config.type, record.sourceIndex);
}

/** One-line preview for a group card: first normalized and final name. */
export function previewName(group, config) {
  if (!config.enabled) return 'Not renamed';
  if (group.isExplicitEx) return (config.basePrefix || group.exBaseGroup) + '.MQ…-n (placed by coordinates)';
  const index = group.minIndex;
  if (!TYPES.includes(config.type) || !Number.isInteger(config.pathNumber) || !Number.isInteger(config.startMq)) return '—';
  const mq = config.startMq + sectionOf(config.type, index) - sectionOf(config.type, config.startSourceIndex);
  return normalizedName(config, index) + ' → ' + (config.basePrefix || '…') + '.MQ' + pad2(mq) + '.' + suffixOf(config.type, index);
}

/* ---------- output ---------- */

function replaceFields(bytes, replacements) {
  const output = bytes.slice();
  for (const { record, newName } of replacements) {
    const encoded = asciiBytes(newName);
    if (encoded.length > record.fieldWidth) {
      throw new Error('Line ' + record.lineNumber + ': ' + newName + ' does not fit the ' + record.fieldWidth + '-character point field.');
    }
    output.fill(32, record.fieldStart, record.fieldEnd);
    output.set(encoded, record.fieldEnd - encoded.length);
  }
  return output;
}

/** -0.04 m on quadro prism heights, right-aligned in the same field, at least the original decimals. */
function applyHeightCorrection(bytes, replacements) {
  const output = bytes.slice();
  let corrected = 0;
  for (const { record, plan } of replacements) {
    if (plan.group.isExplicitEx || !isQuadroPrism(plan.config.type, record.sourceIndex)) continue;
    if (record.heightStart === null || record.heightEnd === null) continue;
    const text = bytesToAscii(output.subarray(record.heightStart, record.heightEnd)).trim();
    const height = Number.parseFloat(text);
    if (!Number.isFinite(height)) continue;
    const decimals = text.includes('.') ? Math.max(text.split('.')[1].length, 2) : 2;
    const updated = (height + DEFAULTS.heightOffset).toFixed(decimals);
    const width = record.heightEnd - record.heightStart;
    if (updated.length > width) {
      throw new Error('Line ' + record.lineNumber + ': corrected height ' + updated + ' does not fit its ' + width + '-character field.');
    }
    output.fill(32, record.heightStart, record.heightEnd);
    output.set(asciiBytes(updated), record.heightEnd - updated.length);
    corrected += 1;
  }
  return { bytes: output, corrected };
}

/**
 * Renamed and normalized IPKT. Both start as byte copies of the source; only Point ID fields (and
 * quadro prism heights in the renamed file) change. Throws when a name is taken by two groups or does
 * not fit its field.
 */
export function buildOutputs(bytes, groups, plans) {
  const replacements = [];
  for (const group of groups) {
    const plan = plans.get(group.sourceGroup);
    if (!plan) continue;
    for (const record of group.records) {
      const newName = finalName(plan, record);
      const normalized = group.isExplicitEx ? newName : normalizedName(plan.config, record.sourceIndex);
      replacements.push({ record, plan, newName, normalized });
    }
  }
  const owners = new Map();
  for (const { record, newName } of replacements) {
    const owner = owners.get(newName);
    if (owner !== undefined && owner !== record.sourceGroup) {
      throw new Error(newName + ' would be given to both ' + owner + ' and ' + record.sourceGroup + '. Change a prefix, path or start MQ.');
    }
    owners.set(newName, record.sourceGroup);
  }
  const renamed = applyHeightCorrection(replaceFields(bytes, replacements), replacements);
  const normalizedBytes = replaceFields(bytes, replacements.map((item) => ({ record: item.record, newName: item.normalized })));
  replacements.sort((left, right) => left.record.lineNumber - right.record.lineNumber);
  let skippedMqs = 0;
  let bridgeCount = 0;
  plans.forEach((plan) => {
    skippedMqs += plan.gaps.reduce((sum, gap) => sum + gap.skippedMqCount, 0);
    bridgeCount += plan.bridges.length;
  });
  return { renamedBytes: renamed.bytes, normalizedBytes, replacements, correctedHeights: renamed.corrected, skippedMqs, bridgeCount };
}

/* ---------- MQ line (schematic) ---------- */

/** Nodes for the MQ line of one plan: measured, inferred missing, bridge. */
export function schematic(plan) {
  const { group, config } = plan;
  if (group.isExplicitEx) {
    const measured = new Set(group.records.map((record) => record.sourceIndex));
    const nodes = [];
    let mqIndex = plan.exPlan.anchor.mqIndex;
    for (const chunk of plan.exPlan.chunks) {
      chunk.sourceIndexes.forEach((sourceIndex, positionIndex) => {
        const label = 'MQ' + pad2(mqIndex) + '-' + (positionIndex + 1);
        const present = measured.has(sourceIndex);
        nodes.push({
          label,
          title: config.basePrefix + '.MQ' + mqIndex + '-' + (positionIndex + 1) + (present ? ' ← EX.' + pad2(sourceIndex) : ': EX.' + pad2(sourceIndex) + ' missing'),
          missing: !present,
          bridge: false
        });
      });
      if (chunk.bridgeAfterDistance !== undefined) {
        nodes.push({ label: 'MQ' + pad2(mqIndex + 1), title: 'MQ' + pad2(mqIndex + 1) + ': reserved across the bridge', missing: true, bridge: true });
        mqIndex += 2;
      } else {
        mqIndex += 1;
      }
    }
    const positions = nodes.filter((node) => !node.missing).length;
    const missing = nodes.filter((node) => node.missing && !node.bridge).length;
    return {
      name: group.sourceGroup + ' → ' + config.basePrefix + '.MQ…',
      summary: 'anchor ' + plan.exPlan.anchor.sourceGroup + ' MQ' + pad2(plan.exPlan.anchor.mqIndex) + ' · positions ' + positions +
        ' · missing ' + missing + ' · bridges ' + plan.bridges.length,
      nodes
    };
  }
  const measured = new Set();
  plan.sections.forEach((section) => measured.add(plan.mqBySection.get(section.sectionIndex)));
  const onBridge = new Set();
  plan.bridges.forEach((bridge) => {
    plan.sections.forEach((section) => {
      if (section.sectionIndex >= bridge.fromSectionIndex && section.sectionIndex <= bridge.toSectionIndex) {
        onBridge.add(plan.mqBySection.get(section.sectionIndex));
      }
    });
  });
  const minimum = Math.min(...measured);
  const maximum = Math.max(...measured);
  const nodes = [];
  for (let mq = minimum; mq <= maximum; mq += 1) {
    const present = measured.has(mq);
    nodes.push({
      label: 'MQ' + pad2(mq),
      title: 'MQ' + pad2(mq) + ': ' + (onBridge.has(mq) ? 'bridge end, measured' : present ? 'measured' : 'not measured (reserved)'),
      missing: !present,
      bridge: onBridge.has(mq)
    });
  }
  return {
    name: group.sourceGroup + ' → ' + config.type + pad2(config.pathNumber) + ' · ' + config.basePrefix,
    summary: 'MQ' + pad2(minimum) + '…MQ' + pad2(maximum) + ' · measured ' + measured.size + ' · missing ' +
      (maximum - minimum + 1 - measured.size) + ' · bridges ' + plan.bridges.length,
    nodes
  };
}

/* ---------- reports ---------- */

const fixed = (value, digits = 5) => (Number.isFinite(value) ? value.toFixed(digits) : '-');

export function formatRenameReport({ fileName, generatedAt, plans, outputs }) {
  const lines = [
    'IPKT renamer — rename report',
    'Generated: ' + generatedAt,
    'File: ' + fileName,
    'Renamed records: ' + outputs.replacements.length,
    'Quadro prism heights corrected (' + DEFAULTS.heightOffset.toFixed(2) + ' m): ' + outputs.correctedHeights,
    ''
  ];
  plans.forEach((plan, sourceGroup) => {
    const { config } = plan;
    if (plan.group.isExplicitEx) {
      const { anchor, bridges } = plan.exPlan;
      lines.push(sourceGroup + ' -> EX placed by coordinates | anchor ' + anchor.sourceGroup + ' MQ' + anchor.mqIndex +
        ' | anchor distance ' + anchor.distance.toFixed(3) + ' m | 4 positions per MQ, 2 beside a bridge');
      lines.push('  Prefix: ' + config.basePrefix);
      lines.push('  EX bridges: ' + bridges.length);
      bridges.forEach((bridge, index) => {
        lines.push('  EX bridge ' + (index + 1) + ': after EX.' + pad2(bridge.afterSourceIndex) + ' before EX.' + pad2(bridge.beforeSourceIndex) +
          ' | distance ' + bridge.distance.toFixed(3) + ' m | reserved MQ' + pad2(bridge.reservedMqIndex));
      });
      return;
    }
    lines.push(sourceGroup + ' -> ' + config.type + pad2(config.pathNumber) + ' (' + TYPE_LABELS[config.type] + ') | prefix ' + config.basePrefix +
      ' | start MQ ' + config.startMq + ' | start index ' + config.startSourceIndex +
      ' | coordinate gap check ' + (config.coordinateGapCheck ? 'on (' + config.normalStep + ' m step)' : 'off'));
    lines.push('  Bridge detection: ' + (config.bridgeDetection
      ? 'on (span >= ' + config.bridgeMinDistance + ' m, approaches <= ' + config.bridgeApproachMax + ' m)' : 'off'));
    lines.push('  Bridges: ' + plan.bridges.length);
    plan.bridges.forEach((bridge, index) => {
      lines.push('  Bridge ' + (index + 1) + ': section ' + (bridge.fromSectionIndex + 1) + ' -> ' + (bridge.toSectionIndex + 1) +
        ' | spans ' + bridge.distances.map((value) => value.toFixed(3)).join(', ') + ' m | approaches ' +
        bridge.approachBefore.toFixed(3) + ' / ' + bridge.approachAfter.toFixed(3) + ' m | coordinate MQ skipping suppressed');
    });
    plan.gaps.forEach((gap) => {
      lines.push('  Coordinate gap: section ' + (gap.fromSectionIndex + 1) + ' -> ' + (gap.toSectionIndex + 1) + ' | distance ' +
        gap.distance.toFixed(3) + ' m | MQ advance ' + gap.mqAdvance + ' | additional skipped MQs ' + gap.skippedMqCount);
    });
  });
  lines.push('', 'Renames (line: source -> normalized -> final):');
  for (const item of outputs.replacements) {
    lines.push('Line ' + item.record.lineNumber + ': ' + item.record.pointId + ' -> ' + item.normalized + ' -> ' + item.newName);
  }
  return lines.join('\r\n') + '\r\n';
}

export function formatDuplicateReport({ fileName, generatedAt, tolerance, points, invalidCoordinates, groups }) {
  const inGroups = groups.reduce((sum, group) => sum + group.length, 0);
  const lines = [
    'IPKT renamer — duplicate coordinate report',
    'Generated: ' + generatedAt,
    'File: ' + fileName,
    'Tolerance: ' + tolerance + ' m per Y/X component',
    'Valid YXZ records: ' + points.length,
    'YXZ records without valid Y/X: ' + invalidCoordinates,
    'Duplicate groups: ' + groups.length,
    'Points in duplicate groups: ' + inGroups,
    ''
  ];
  if (groups.length === 0) {
    lines.push('No duplicate coordinates were found.');
    return lines.join('\r\n') + '\r\n';
  }
  groups.forEach((group, index) => {
    const range = duplicateRange(group);
    const pairs = matchingPairs(group, tolerance);
    lines.push('Group ' + (index + 1) + ' (' + group.length + ' records, ' + pairs.length + ' direct matches, Y range ' +
      fixed(range.y) + ' m, X range ' + fixed(range.x) + ' m)');
    group.forEach((point) => {
      lines.push('  ' + point.pointId + ' | LfNr ' + (point.lfnr || '-') + ' | line ' + point.lineNumber + ' | Y ' + fixed(point.y) +
        ' | X ' + fixed(point.x) + ' | H ' + fixed(point.height));
    });
    lines.push('  Direct matching pairs:');
    pairs.forEach((pair) => {
      lines.push('    ' + pair.left.pointId + ' (line ' + pair.left.lineNumber + ') <-> ' + pair.right.pointId + ' (line ' +
        pair.right.lineNumber + ') | delta Y ' + fixed(pair.deltaY) + ' m | delta X ' + fixed(pair.deltaX) + ' m');
    });
    lines.push('');
  });
  return lines.join('\r\n') + '\r\n';
}

/** Safe download base: source name without .ipkt, unsafe characters replaced, at most 60 characters. */
export function downloadBase(fileName) {
  const base = String(fileName).replace(/\.ipkt$/i, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 60);
  return base || 'ipkt';
}
