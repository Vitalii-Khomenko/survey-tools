export const DEFAULT_LIMITS = Object.freeze({
  maxFileSize: 10 * 1024 * 1024,
  maxSampleBytes: 512 * 1024,
  maxSampleRows: 400,
  maxPreviewRows: 50,
  maxOutputRows: 100000,
  maxLineLength: 8192
});

const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
const DATA_ROW_SEPARATOR = '|';

export function validateMapping(mapping) {
  const keys = ['point', 'x', 'y', 'z'];
  const normalized = {};

  for (const key of keys) {
    const value = mapping?.[key];
    if (!Number.isSafeInteger(value) || value < 0) {
      return { valid: false, error: 'Every column index must be a non-negative integer.', mapping: null };
    }
    normalized[key] = value;
  }

  if (new Set(Object.values(normalized)).size !== keys.length) {
    return { valid: false, error: 'Column indexes must be unique.', mapping: null };
  }

  return { valid: true, error: null, mapping: normalized };
}

export function normalizePointName(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/^-+|-+$/g, '');
}

export function normalizeCoordinate(value) {
  const compact = String(value ?? '').replace(/\s+/g, '');
  if (!DECIMAL_PATTERN.test(compact)) {
    return null;
  }
  return compact.replace(',', '.');
}

export function dataRowsFromText(text, limits = DEFAULT_LIMITS) {
  if (typeof text !== 'string') {
    throw new TypeError('IPKT content must be text.');
  }

  return text.split(/\r\n?|\n/).reduce((rows, rawLine, index) => {
    const line = rawLine.trimEnd();
    const trimmed = line.trimStart();
    if (line && !trimmed.startsWith('#') && line.includes(DATA_ROW_SEPARATOR)) {
      rows.push({ line, lineNumber: index + 1 });
    }
    return rows;
  }, []);
}

export function firstDataRow(text) {
  const row = dataRowsFromText(text)[0];
  return row ? row.line.split(DATA_ROW_SEPARATOR).map((value) => value.trim()) : [];
}

export function parseIpkt(text, mapping, limits = DEFAULT_LIMITS) {
  const mappingValidation = validateMapping(mapping);
  if (!mappingValidation.valid) {
    return { records: [], issues: [{ lineNumber: 0, reason: mappingValidation.error }] };
  }

  const records = [];
  const issues = [];
  const maximumIndex = Math.max(...Object.values(mappingValidation.mapping));

  for (const row of dataRowsFromText(text, limits)) {
    if (row.line.length > limits.maxLineLength) {
      issues.push({ lineNumber: row.lineNumber, reason: 'Line exceeds the supported length.' });
      continue;
    }

    const columns = row.line.split(DATA_ROW_SEPARATOR).map((value) => value.trim());
    if (columns.length <= maximumIndex) {
      issues.push({ lineNumber: row.lineNumber, reason: 'Line does not contain every mapped column.' });
      continue;
    }

    const point = normalizePointName(columns[mappingValidation.mapping.point]);
    const x = normalizeCoordinate(columns[mappingValidation.mapping.x]);
    const y = normalizeCoordinate(columns[mappingValidation.mapping.y]);
    const rawZ = columns[mappingValidation.mapping.z];
    const z = rawZ ? normalizeCoordinate(rawZ) : '';

    if (!point || !x || !y || (rawZ && !z)) {
      issues.push({ lineNumber: row.lineNumber, reason: 'Point name or coordinate values are invalid.' });
      continue;
    }

    records.push({ point, x, y, z });
    if (records.length >= limits.maxOutputRows) {
      issues.push({ lineNumber: row.lineNumber, reason: 'Output row limit was reached.' });
      break;
    }
  }

  return { records, issues };
}

export function formatTxt(records) {
  return records.map((record) => {
    const fields = [record.point, record.x, record.y];
    if (record.z) {
      fields.push(record.z);
    }
    return fields.join(' ');
  }).join('\n');
}

export function autoDetectMapping(text, limits = DEFAULT_LIMITS) {
  const rows = dataRowsFromText(text, limits).slice(0, limits.maxSampleRows);
  if (rows.length === 0) {
    return null;
  }

  for (const row of rows) {
    const columns = row.line.split(DATA_ROW_SEPARATOR).map((value) => value.trim());
    for (let index = 0; index < columns.length; index += 1) {
      if (/^(YXZ|XYZ|YX|XY)$/i.test(columns[index]) && index > 0 && columns.length > index + 3) {
        const mapping = { point: index - 1, x: index + 1, y: index + 2, z: index + 3 };
        if (validateMapping(mapping).valid) {
          return mapping;
        }
      }
    }
  }

  const statistics = new Map();
  rows.forEach((row) => {
    row.line.split(DATA_ROW_SEPARATOR).forEach((rawValue, index) => {
      const value = rawValue.trim();
      const stat = statistics.get(index) ?? { values: 0, numeric: 0, text: 0, magnitude: 0, unique: new Set() };
      if (value) {
        stat.values += 1;
        stat.unique.add(value);
        const coordinate = normalizeCoordinate(value);
        if (coordinate) {
          stat.numeric += 1;
          stat.magnitude += Math.abs(Number(coordinate));
        } else {
          stat.text += 1;
        }
      }
      statistics.set(index, stat);
    });
  });

  const columns = [...statistics.entries()].map(([index, stat]) => ({
    index,
    numericRatio: stat.values ? stat.numeric / stat.values : 0,
    textRatio: stat.values ? stat.text / stat.values : 0,
    averageMagnitude: stat.numeric ? stat.magnitude / stat.numeric : 0,
    distinct: stat.unique.size
  }));
  const pointCandidate = columns
    .filter((column) => column.textRatio > 0.5)
    .sort((left, right) => (right.distinct + right.textRatio) - (left.distinct + left.textRatio))[0];
  const coordinateCandidates = columns
    .filter((column) => column.numericRatio > 0.7)
    .sort((left, right) => right.averageMagnitude - left.averageMagnitude || left.index - right.index)
    .slice(0, 3)
    .sort((left, right) => left.index - right.index);

  if (!pointCandidate || coordinateCandidates.length !== 3) {
    return null;
  }

  const mapping = {
    point: pointCandidate.index,
    x: coordinateCandidates[0].index,
    y: coordinateCandidates[1].index,
    z: coordinateCandidates[2].index
  };
  return validateMapping(mapping).valid ? mapping : null;
}

export const ENCODINGS = Object.freeze(['auto', 'utf-8', 'windows-1252', 'windows-1251']);

// Cyrillic single-byte text is dominated by bytes 0xC0-0xFF; Western European
// text (German umlauts, ß) is mostly ASCII with a few high bytes.
export function guessLegacyEncoding(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let letters = 0;
  let cyrillicRange = 0;
  for (const byte of view) {
    if ((byte >= 0x41 && byte <= 0x5A) || (byte >= 0x61 && byte <= 0x7A)) {
      letters += 1;
    } else if (byte >= 0xC0) {
      cyrillicRange += 1;
    }
  }
  return cyrillicRange > 0 && cyrillicRange >= letters * 0.5 ? 'windows-1251' : 'windows-1252';
}

export function detectEncoding(bytes) {
  try {
    // stream: true tolerates a multi-byte character cut off at the end of a sample slice.
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
    return 'utf-8';
  } catch {
    return guessLegacyEncoding(bytes);
  }
}

export function decodeIpktBytes(bytes, encoding = 'auto') {
  return decodeIpkt(bytes, encoding).text;
}

export function decodeIpkt(bytes, encoding = 'auto') {
  const label = encoding === 'auto' ? detectEncoding(bytes) : encoding;
  if (!ENCODINGS.includes(label) || label === 'auto') {
    throw new RangeError('Unsupported encoding: ' + encoding);
  }
  const text = new TextDecoder(label, { fatal: label === 'utf-8' }).decode(bytes);
  return { text: text.replace(/^﻿/, ''), encoding: label };
}

export function sanitizeDownloadName(value) {
  const cleaned = String(value ?? 'results.txt')
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')
    .trim()
    .slice(0, 120);
  const fallback = cleaned || 'results.txt';
  return /\.txt$/i.test(fallback) ? fallback : fallback + '.txt';
}

export function isIpktFileName(fileName) {
  return /\.ipkt$/i.test(String(fileName ?? ''));
}

const MAX_SELECTION_PARTS = 1000;

// Parses a 1-based position selection such as "1-20, 25, 30-" against `total` rows.
// Empty input selects everything. Returns { valid, error, positions } where
// positions is a sorted array of unique 1-based positions (or null for "all").
export function parseSelection(spec, total) {
  const text = String(spec ?? '').trim();
  if (!text) {
    return { valid: true, error: null, positions: null };
  }

  const parts = text.replace(/\s*(-|–|—|\.\.)\s*/g, '$1').split(/[,;\s]+/).filter(Boolean);
  if (parts.length > MAX_SELECTION_PARTS) {
    return { valid: false, error: 'Too many entries in the selection.', positions: null };
  }

  const selected = new Set();
  for (const part of parts) {
    const match = /^(\d+)?(?:(-|–|—|\.\.)(\d+)?)?$/.exec(part);
    if (!match || (!match[1] && !match[3]) || (!match[2] && !match[1])) {
      return { valid: false, error: '“' + part + '” is not a valid position or range. Use e.g. 1-20, 25, 30-', positions: null };
    }
    const start = match[1] ? Number(match[1]) : 1;
    const end = match[2] ? (match[3] ? Number(match[3]) : total) : start;
    if (start < 1 || end < 1) {
      return { valid: false, error: 'Positions start at 1.', positions: null };
    }
    if (start > end) {
      return { valid: false, error: 'Range “' + part + '” goes backwards. Write it as ' + end + '-' + start + '.', positions: null };
    }
    for (let position = start; position <= Math.min(end, total); position += 1) {
      selected.add(position);
    }
  }

  return { valid: true, error: null, positions: [...selected].sort((left, right) => left - right) };
}

/* ---------- output options ---------- */

export const SEPARATORS = Object.freeze({ space: ' ', tab: '\t', comma: ',', semicolon: ';' });
export const COLUMN_ORDERS = Object.freeze({ pxyz: ['point', 'x', 'y', 'z'], pyxz: ['point', 'y', 'x', 'z'] });
export const LINE_ENDINGS = Object.freeze({ lf: '\n', crlf: '\r\n' });
export const DEFAULT_OUTPUT = Object.freeze({ separator: 'space', order: 'pxyz', lineEnding: 'lf' });

export function normalizeOutputOptions(options) {
  return {
    separator: Object.hasOwn(SEPARATORS, options?.separator) ? options.separator : DEFAULT_OUTPUT.separator,
    order: Object.hasOwn(COLUMN_ORDERS, options?.order) ? options.order : DEFAULT_OUTPUT.order,
    lineEnding: Object.hasOwn(LINE_ENDINGS, options?.lineEnding) ? options.lineEnding : DEFAULT_OUTPUT.lineEnding
  };
}

// Full file text (with trailing line ending) for the given records and output options.
export function formatOutput(records, options = DEFAULT_OUTPUT) {
  const { separator, order, lineEnding } = normalizeOutputOptions(options);
  const sep = SEPARATORS[separator];
  const eol = LINE_ENDINGS[lineEnding];
  if (records.length === 0) {
    return '';
  }
  const lines = records.map((record) => {
    const fields = COLUMN_ORDERS[order]
      .map((key) => key === 'point'
        // A separator inside a point name would shift columns: replace it.
        ? String(record.point).split(sep).join('_')
        : record[key])
      .filter((value, index, all) => !(index === all.length - 1 && !value));
    return fields.join(sep);
  });
  return lines.join(eol) + eol;
}

/* ---------- data checks ---------- */

// Plausible bounds for common German / European grids (X = easting, Y = northing).
export const COORDINATE_ZONES = Object.freeze({
  off: null,
  gk: { label: 'Gauss–Krüger (DE)', x: [1000000, 5999999.999], y: [5200000, 6200000] },
  utm: { label: 'UTM (E 100k–900k)', x: [100000, 900000], y: [0, 10000000] },
  utmzone: { label: 'UTM with zone prefix (32…/33…)', x: [31000000, 33999999.999], y: [5200000, 6200000] }
});

export function checkRecords(records, { zone = 'off', bounds = null } = {}) {
  const warnings = [];
  const range = zone === 'custom' ? bounds : COORDINATE_ZONES[zone];

  if (range && Array.isArray(range.x) && Array.isArray(range.y)) {
    const inside = (value, [min, max]) => {
      const number = Number(value);
      return (!Number.isFinite(min) || number >= min) && (!Number.isFinite(max) || number <= max);
    };
    for (const record of records) {
      const badX = !inside(record.x, range.x);
      const badY = !inside(record.y, range.y);
      if (badX || badY) {
        warnings.push({
          type: 'range',
          position: record.position,
          point: record.point,
          reason: (badX ? 'X ' + record.x : '') + (badX && badY ? ', ' : '') + (badY ? 'Y ' + record.y : '') + ' outside the expected range'
        });
      }
    }
  }

  const seen = new Map();
  for (const record of records) {
    const list = seen.get(record.point) ?? [];
    list.push(record.position);
    seen.set(record.point, list);
  }
  for (const [point, positions] of seen) {
    if (positions.length > 1) {
      warnings.push({ type: 'duplicate', position: positions[0], point, reason: 'Duplicate point name at #' + positions.join(', #') });
    }
  }

  return warnings.sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
}

/* ---------- ZIP (stored, no compression) for batch downloads ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

export function createZip(entries, date = new Date()) {
  const encoder = new TextEncoder();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034B50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 file names
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    locals.push(new Uint8Array(local.buffer), name, data);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014B50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, dosTime, true);
    central.setUint16(14, dosDate, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    centrals.push(new Uint8Array(central.buffer), name);

    offset += 30 + name.length + data.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054B50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

// Makes file names unique inside a ZIP: a.txt, a (2).txt, …
export function uniqueNames(names) {
  const used = new Map();
  return names.map((name) => {
    const key = name.toLowerCase();
    const count = (used.get(key) ?? 0) + 1;
    used.set(key, count);
    return count === 1 ? name : name.replace(/(\.[^.]*)?$/, ' (' + count + ')$1');
  });
}
