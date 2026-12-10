export const DEFAULT_LIMITS = Object.freeze({
  maxFileSize: 10 * 1024 * 1024,
  maxTotalFileSize: 50 * 1024 * 1024,
  maxFileCount: 50,
  maxPointCount: 100000,
  maxLineLength: 4096,
  coordinateDecimalPlaces: 2,
  outputIndent: 13,
  outputColumnSpacing: 7
});

const NUMBER_SOURCE = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const POINT_PATTERN = new RegExp(
  '^\\s*(.+?)(?:\\s*;\\s*|\\s+)(' + NUMBER_SOURCE + ')\\s*[;\\s]+(' + NUMBER_SOURCE + ')(?:\\s*[;\\s]+(' + NUMBER_SOURCE + '))?\\s*$'
);
const COMPLETE_NUMBER_PATTERN = new RegExp('^' + NUMBER_SOURCE + '$');
const NUMERIC_LIKE_TOKEN_PATTERN = /^[+-]?[\d.-]+$/;
const FORMULA_PREFIX = /^[\t ]*[=+\-@]/;
const CSV_DELIMITERS = new Set([',', ';', '\t']);

export function parsePoints(text, limits = DEFAULT_LIMITS) {
  if (typeof text !== 'string') {
    throw new TypeError('Point data must be a string.');
  }

  const points = [];
  const issues = [];
  const lines = text.split(/\r\n?|\n/);

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    if (!line.trim()) {
      return;
    }

    if (line.length > limits.maxLineLength) {
      issues.push({ lineNumber, reason: 'Line exceeds the maximum supported length.' });
      return;
    }

    if (hasExtraNumericCoordinateFields(line)) {
      issues.push({ lineNumber, reason: 'Line contains more than three trailing numeric coordinate fields.' });
      return;
    }

    const match = line.match(POINT_PATTERN);
    if (!match) {
      issues.push({ lineNumber, reason: 'Expected NAME X Y [Z] with valid decimal coordinates.' });
      return;
    }

    const name = match[1].trim();
    const x = match[2];
    const y = match[3];
    const z = match[4] ?? '';
    const coordinateValues = z ? [x, y, z] : [x, y];
    const finalNameToken = name.split(/\s+/).at(-1);

    if (!name) {
      issues.push({ lineNumber, reason: 'Point name is empty.' });
      return;
    }

    if (NUMERIC_LIKE_TOKEN_PATTERN.test(finalNameToken) && !COMPLETE_NUMBER_PATTERN.test(finalNameToken)) {
      issues.push({ lineNumber, reason: 'Point name ends with a malformed numeric token.' });
      return;
    }

    if (coordinateValues.some((value) => !Number.isFinite(Number(value)))) {
      issues.push({ lineNumber, reason: 'Coordinate is not a finite number.' });
      return;
    }

    points.push({ name, x, y, z });
  });

  return { points, issues };
}

export function determineGroupName(pointName) {
  const originalName = String(pointName).trim();
  const name = originalName.split(/[;\s]+/, 1)[0];

  if (/^\d{4}$/.test(name)) {
    return name[0] + 'xxx';
  }

  if (/^P\d+$/.test(name)) {
    return 'Pxx';
  }

  const fpMatch = name.match(/^FP\.([A-Z]\d+)\./);
  if (fpMatch) {
    return 'FP.' + fpMatch[1];
  }

  const separatorIndex = originalName.search(/[.-]/);
  return separatorIndex > 0 ? originalName.slice(0, separatorIndex) : originalName;
}

function hasExtraNumericCoordinateFields(line) {
  const fields = line.trim().split(/[;\s]+/).filter(Boolean);
  let numericSuffixLength = 0;

  for (let index = fields.length - 1; index >= 0 && COMPLETE_NUMBER_PATTERN.test(fields[index]); index -= 1) {
    numericSuffixLength += 1;
  }

  // Four-digit numeric point names are an explicitly supported point-name format.
  // Their three numeric coordinates form a four-token numeric suffix by design.
  return numericSuffixLength > 3 && !/^\d+$/.test(fields[0] ?? '');
}

export function groupPoints(points) {
  const groups = new Map();

  points.forEach((point) => {
    const groupName = determineGroupName(point.name);
    const group = groups.get(groupName) ?? [];
    group.push(point);
    groups.set(groupName, group);
  });

  return groups;
}

export function deduplicateAndSort(points) {
  const uniqueByName = new Map();
  points.forEach((point) => {
    if (!uniqueByName.has(point.name)) {
      uniqueByName.set(point.name, point);
    }
  });

  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  return [...uniqueByName.values()].sort((left, right) => collator.compare(left.name, right.name));
}

export function formatText(points, limits = DEFAULT_LIMITS) {
  if (points.length === 0) {
    return '';
  }

  const widths = points.reduce(
    (current, point) => ({
      name: Math.max(current.name, point.name.length),
      x: Math.max(current.x, point.x.length),
      y: Math.max(current.y, point.y.length),
      z: Math.max(current.z, point.z.length)
    }),
    { name: 0, x: 0, y: 0, z: 0 }
  );
  const indent = ' '.repeat(limits.outputIndent);
  const spacing = ' '.repeat(limits.outputColumnSpacing);

  return points.map((point) => {
    const requiredColumns = [
      point.name.padStart(widths.name),
      point.x.padStart(widths.x),
      point.y.padStart(widths.y)
    ];
    if (point.z) {
      requiredColumns.push(point.z.padStart(widths.z));
    }
    return indent + requiredColumns.join(spacing);
  }).join('\n');
}

export function escapeCsvValue(value) {
  const rawValue = String(value);
  const spreadsheetSafeValue = FORMULA_PREFIX.test(rawValue) ? "'" + rawValue : rawValue;
  return '"' + spreadsheetSafeValue.replaceAll('"', '""') + '"';
}

export function formatCsv(points, options = {}) {
  const delimiter = options.delimiter ?? ',';
  const includeHeaders = options.includeHeaders ?? true;

  if (!CSV_DELIMITERS.has(delimiter)) {
    throw new Error('Unsupported CSV delimiter.');
  }

  const records = [];
  if (includeHeaders) {
    records.push(['Point Name', 'X Coordinate', 'Y Coordinate', 'Z Coordinate', 'Group']);
  }

  points.forEach((point) => {
    records.push([point.name, point.x, point.y, point.z, determineGroupName(point.name)]);
  });

  return records.map((record) => record.map(escapeCsvValue).join(delimiter)).join('\r\n') + '\r\n';
}

export function calculateCoordinateRanges(points) {
  const ranges = {
    x: { min: Infinity, max: -Infinity, hasValue: false },
    y: { min: Infinity, max: -Infinity, hasValue: false },
    z: { min: Infinity, max: -Infinity, hasValue: false }
  };

  points.forEach((point) => {
    [['x', point.x], ['y', point.y], ['z', point.z]].forEach(([axis, rawValue]) => {
      if (rawValue === '') {
        return;
      }
      const value = Number(rawValue);
      if (Number.isFinite(value)) {
        ranges[axis].min = Math.min(ranges[axis].min, value);
        ranges[axis].max = Math.max(ranges[axis].max, value);
        ranges[axis].hasValue = true;
      }
    });
  });

  return ranges;
}

export function formatRange(range, decimalPlaces = DEFAULT_LIMITS.coordinateDecimalPlaces) {
  return range.hasValue ? range.min.toFixed(decimalPlaces) + ' → ' + range.max.toFixed(decimalPlaces) : '—';
}

export function isTextFileName(fileName) {
  return /\.txt$/i.test(String(fileName));
}

// Some mobile file pickers hand over files without the .txt extension but with a text/plain type.
export function isTextFile(fileName, mimeType = '') {
  return isTextFileName(fileName) || String(mimeType).toLowerCase() === 'text/plain';
}

export function groupKey(fileId, groupName) {
  return fileId + '\u0000' + groupName;
}

// Deduplicates by exact point name (first occurrence wins) and natural-sorts the result.
// Also returns the names that were dropped, so the UI can show them instead of hiding them.
export function collectExport(points) {
  const unique = deduplicateAndSort(points);
  const seen = new Set();
  const duplicateNames = [];
  points.forEach((point) => {
    if (seen.has(point.name)) {
      duplicateNames.push(point.name);
    } else {
      seen.add(point.name);
    }
  });
  return { points: unique, duplicateNames };
}

function cleanFileBase(text, maxLength, fallback) {
  const base = String(text)
    .replace(/[^\w.-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, maxLength);
  return base || fallback;
}

// Safe subset of an input file name, without its extension, for use in download names.
export function sanitizeFileBase(fileName, fallback = 'points') {
  return cleanFileBase(String(fileName).replace(/\.[A-Za-z0-9]{1,8}$/, ''), 60, fallback);
}

// Download name: the typed name if given, else "<input-base>_groups" (or "points-merged_groups").
export function exportFileName(requestedName, sourceNames, extension) {
  const typed = String(requestedName ?? '').trim();
  if (typed) {
    const withoutExtension = typed.replace(/\.(txt|csv)$/i, '');
    return cleanFileBase(withoutExtension, 115, 'points') + '.' + extension;
  }
  const base = sourceNames.length === 1 ? sanitizeFileBase(sourceNames[0]) : 'points-merged';
  return base + '_groups.' + extension;
}

export function formatByteSize(bytes) {
  if (bytes < 1024 * 1024) {
    return Math.ceil(bytes / 1024) + ' KB';
  }
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}
