// Writes samples/TRACK_A.ipkt: a synthetic track survey (invented coordinates, Windows line endings).
//
//   101       prism path P, 2 records per MQ, 3 m apart; section 8 never measured (index gap) and a
//             9 m jump after section 12 (coordinate gap: two MQs are reserved)
//   G101      rail path G, 2 records per MQ, with a 14 m bridge bounded by 2.4 m / 2.3 m approaches
//   2505.1    quadro Q, 4 corners per MQ, heights with 5 decimals (prism height correction)
//   101.EX    EX points beside the track, 1 m apart, with an 11 m bridge gap
//   KP77      no numeric index: not renamed, but it repeats the coordinates of 101.3 (duplicate check)
//   BASIS     no numeric index: not renamed
// Run: node tools/ipkt-renamer/scripts/make_sample.mjs
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const E0 = 3500000;
const N0 = 5500000;
const AZIMUTH = (35 * Math.PI) / 180;          // track direction, clockwise from north
const along = [Math.sin(AZIMUTH), Math.cos(AZIMUTH)];
const across = [Math.cos(AZIMUTH), -Math.sin(AZIMUTH)];

// Position on the track: s metres along, o metres to the right.
const at = (s, o = 0) => [E0 + s * along[0] + o * across[0], N0 + s * along[1] + o * across[1]];

let lfnr = 0;
function line(name, [e, n], h) {
  lfnr += 1;
  return ' ' + String(lfnr).padStart(6, '0') + '|  |      |  |      |      |' + name.padStart(20) + '|YXZ|' +
    e.toFixed(5).padStart(14) + '|' + n.toFixed(5).padStart(14) + '|' + h.toFixed(5).padStart(14) +
    '|2026-01-15T09:00:00|      |';
}

export function sampleLines() {
  const lines = [];

  // 101: prism path. Section k (0-based) sits at s = 3k, sections after 12 shifted by 6 m (coordinate gap).
  for (let section = 0; section < 20; section += 1) {
    if (section === 7) continue;                                   // indexes 15 and 16 never measured
    const s = 3 * section + (section > 12 ? 6 : 0);
    lines.push(line('101.' + (2 * section + 1), at(s, -1.5), 100.2 + section * 0.01));
    lines.push(line('101.' + (2 * section + 2), at(s, 1.5), 100.2 + section * 0.01));
  }

  // G101: rail path on the same track, with a bridge between sections 6 and 7.
  const railStations = [];
  let s = 1;
  for (let section = 0; section < 14; section += 1) {
    railStations.push(s);
    s += section === 4 ? 2.4 : section === 5 ? 14 : section === 6 ? 2.3 : 3;
  }
  railStations.forEach((station, section) => {
    lines.push(line('G101.' + (2 * section + 1), at(station, -0.75), 100.05 + section * 0.01));
    lines.push(line('G101.' + (2 * section + 2), at(station, 0.75), 100.05 + section * 0.01));
  });

  // 2505.1: quadro, 4 corners per MQ, 3 m apart.
  for (let section = 0; section < 6; section += 1) {
    const base = 4 * section;
    const station = 2 + 3 * section;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([ds, o], corner) => {
      lines.push(line('2505.1.' + String(base + corner + 1).padStart(2, '0'), at(station + ds, o), 100.63268 + section * 0.001));
    });
  }

  // 101.EX: 10 extra points 2.5 m right of the track, 1 m apart, an 11 m gap after the 6th.
  for (let index = 1; index <= 10; index += 1) {
    const station = 12 + (index - 1) + (index > 6 ? 10 : 0);
    lines.push(line('101.EX.' + String(index).padStart(2, '0'), at(station, 2.5), 100.4));
  }

  lines.push(line('KP77', at(3, -1.5).map((value) => value + 0.03), 100.21));   // repeats 101.3
  lines.push(line('BASIS', at(-20, 10), 99.5));
  return lines;
}

export async function writeSample(directory) {
  lfnr = 0;
  const header = '# @Kommentar=synthetic track sample\r\n#<LfNr>+BC+<-OS->+GC+<GDim>+<GExz>+<---Punktnummer---->\r\n';
  const target = join(directory, 'TRACK_A.ipkt');
  await writeFile(target, header + sampleLines().join('\r\n') + '\r\n', 'latin1');
  return target;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log('Wrote ' + await writeSample(fileURLToPath(new URL('../samples/', import.meta.url))));
}
