// Writes the synthetic sample files samples/SITE_A.ipkt and samples/SITE_B.ipkt (Windows-1252, CRLF).
// SITE_A: 25 points with X, Y, Z and a duplicate name (P1). SITE_B: 5 points without Z.
// The E2E test uses these files. Run: node tools/ipkt-converter/scripts/make_sample.mjs
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function ipktLine(index, name, x, y, z) {
  return ' ' + String(index).padStart(6, '0') + '|  |      |  |      |      |' + name.padStart(20) +
    '|YXZ|' + x.padStart(14) + '|' + y.padStart(14) + '|' + z.padStart(14) + '|2026-01-15T09:00:00|      |';
}

export async function writeSamples(directory) {
  const header = '# @Kommentar=e2e\r\n#<LfNr>+BC+<-OS->+GC+<GDim>+<GExz>+<---Punktnummer---->\r\n';
  const siteA = Array.from({ length: 25 }, (_, i) =>
    ipktLine(i + 1, i === 24 ? 'P1' : 'P' + (i + 1), String(3500000 + i) + '.12345', String(5500000 + i) + '.54321', '101.00000'));
  const siteB = Array.from({ length: 5 }, (_, i) =>
    ipktLine(i + 1, 'B' + (i + 1), String(500000 + i) + '.10000', String(5400000 + i) + '.20000', ''));
  const a = join(directory, 'SITE_A.ipkt');
  const b = join(directory, 'SITE_B.ipkt');
  await writeFile(a, header + siteA.join('\r\n') + '\r\n', 'latin1');
  await writeFile(b, header + siteB.join('\r\n') + '\r\n', 'latin1');
  return { a, b };
}


if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const directory = fileURLToPath(new URL('../samples/', import.meta.url));
  const { a, b } = await writeSamples(directory);
  console.log('Wrote ' + a + ' and ' + b);
}
