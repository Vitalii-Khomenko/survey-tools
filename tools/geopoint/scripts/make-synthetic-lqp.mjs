// Writes samples/synthetic.lqp: a total-station quality protocol in the layout of a Leica SmartWorx
// ".lqp" (sections, columns, Windows-1252 text, CRLF), with invented coordinates. Every observation is
// computed from one synthetic station, so the triangulation tab can recover that station exactly.
//   node tools/geopoint/scripts/make-synthetic-lqp.mjs
import { writeFile } from 'node:fs/promises';

const GON = Math.PI / 200;
const station = { id: '001', east: 3500250.0, north: 5500400.0, height: 310.0, instrumentHeight: 1.6 };
const orientation = 37.4521; // gon: Hz reading 0 points to this bearing
const z0 = station.height + station.instrumentHeight;

// [id, east, north, height, reflector height (Ref.H), prism]
const points = [
  ['10/1', 3500281.412, 5500433.904, 309.512, 0.0, 'Round Prism'],
  ['10/12', 3500205.738, 5500462.115, 311.204, 0.0, 'Round Prism'],
  ['11/3', 3500188.054, 5500351.460, 308.877, 0.0, 'Round Prism'],
  ['FP-07', 3500302.645, 5500347.219, 310.418, 1.3, 'Round Prism'],
  ['20-05', 3500262.930, 5500418.371, 309.844, 0.0, 'Mini Prism'],
  ['20-06-01', 3500266.118, 5500421.058, 309.861, 0.0, 'Mini Prism'],
  ['20-06-02', 3500266.120, 5500421.061, 310.204, 0.0, 'Mini Prism'],
  ['21-01A-01', 3500239.477, 5500389.636, 309.902, 0.0, 'Mini Prism'],
  ['KS-01', 3500244.215, 5500405.320, 310.115, 0.0, 'Mini Prism'],
  ['100370055', 3500231.552, 5500396.981, 309.733, 0.0, 'Round Prism'],
  ['0815-2.30.MQ01', 3500271.083, 5500379.244, 309.687, 0.0, 'Round Prism'],
  ['0815-2.30.MQ02', 3500273.415, 5500377.802, 309.690, 0.0, 'Round Prism']
];
const references = ['10/1', '10/12', '11/3', 'FP-07'];
// Design ("Soll") coordinates of the references differ from the measured ones by a few millimetres.
const design = { '10/1': [0.004, -0.003, 0.002], '10/12': [-0.002, 0.005, -0.001], '11/3': [0.003, 0.001, 0.004], 'FP-07': [-0.004, -0.002, 0.003] };

function observe([id, east, north, height, refH]) {
  const dE = east - station.east;
  const dN = north - station.north;
  const horizontal = Math.hypot(dE, dN);
  const bearing = Math.atan2(dE, dN) / GON;
  const hz = (((bearing - orientation) % 400) + 400) % 400;
  const dZ = height + refH - z0;
  const slope = Math.hypot(horizontal, dZ);
  const zenith = 100 - Math.atan2(dZ, horizontal) / GON;
  return { id, hz, v: zenith, dist: slope, refH };
}

const f = (value, digits, width) => value.toFixed(digits).padStart(width);
const date = (minute) => '17.02.2026 08:' + String(minute).padStart(2, '0') + ':00';
const rule = '-'.repeat(80);
const lines = [];
const push = (...rows) => lines.push(...rows);

push('QualityProtocol V4.62 für SmartWorx Viva (synthetic sample, invented coordinates)', 'Musterfirma Vermessung', 'Musterstraße 1', '00000 Musterstadt', rule,
  'Projekt Management                                    Start: ' + date(0), '', 'Projekt-Nr.  : SYNTH01         ', 'Bearbeiter   :                 ',
  'Instr. Typ   : TS16 1"', 'Instr. Nr.   : 000000', '', 'Maßstab ZM   : 1.0000000 ', 'Höhe ü. Meer : 310.000 ', 'Refr.koeffiz.: 0.13', '', '', '='.repeat(80),
  '               Neue Stationierung nach der Methode FS nach Helmert', '                           Anschlusspunkte(Messungen)',
  '       Punkt-Nr.     Hz           V      Distanz  Ref.H at.ppm ge.ppm Add.konst.',
  '      Punkt-Code                                  Exz.Q  Exz.L  Exz.H        FRL',
  '                  Prisma-Typ    ATR      EDM-Typ  EDM-Modus     Datum       Zeit', rule);
references.forEach((id, index) => {
  const o = observe(points.find((point) => point[0] === id));
  push(id.padStart(16) + f(o.hz, 4, 12) + f(o.v, 4, 12) + f(o.dist, 3, 9) + f(o.refH, 3, 7) + '     8      0     0.0175',
    ' '.repeat(79) + '0', '                 Round Prism      On Infrared Dist  Standard  ' + date(index + 1), '');
});
push('                 Anschlusspunkte(Restklaffen/Soll-Koordinaten)', '       Punkt-Nr.    dHz               dHorDist     dOst       dNord        dHöhe',
  '                                        Status      Ost        Nord         Höhe', rule);
for (const id of references) {
  const [, east, north, height] = points.find((point) => point[0] === id);
  const [dE, dN, dH] = design[id];
  push(id.padStart(16) + '     -0.0012             0.003      ' + f(-dE, 3, 6) + '      ' + f(-dN, 3, 6) + '    ' + f(-dH, 3, 6),
    '                                           3D  ' + f(east + dE, 3, 11) + ' ' + f(north + dN, 3, 11) + '   ' + f(height + dH, 3, 7), '');
}
push('                             Standpunkt(Koordinaten)', '    Standpkt-Nr.            Ost              Nord          Höhe       Instr.Höhe', rule,
  station.id.padStart(16) + f(station.east, 3, 17) + f(station.north, 3, 17) + f(station.height, 3, 14) + f(station.instrumentHeight, 3, 17), '',
  'Berechnungsergebnis', '-------------------', 'm.F. Ost         : 0.002      ', 'm.F. Nord        : 0.002      ', 'm.F. Höhe        : 0.003   ',
  'Orient.unbekannte: ' + orientation.toFixed(4), '='.repeat(80), '', '                               alle TS-Messungen', '',
  '       Punkt-Nr.     Hz           V      Distanz  Ref.H at.ppm ge.ppm Add.konst.',
  '      Punkt-Code    Ost        Nord         Höhe  Exz.Q  Exz.L  Exz.H        FRL',
  '                  Prisma-Typ    ATR      EDM-Typ  EDM-Modus     Datum       Zeit', rule);
points.forEach((point, index) => {
  const o = observe(point);
  push(point[0].padStart(16) + f(o.hz, 4, 12) + f(o.v, 4, 12) + f(o.dist, 3, 9) + f(o.refH, 3, 7) + '     8      0     0.0175',
    '                 ' + point[1].toFixed(3) + ' ' + point[2].toFixed(3) + '  ' + f(point[3], 3, 7) + '                              0',
    '                 ' + point[5].padEnd(17) + 'On Infrared Dist  Standard  ' + date(10 + index), rule);
});
// A repeated measurement of KS-01 (same coordinates: kept once) and a gross outlier far from the site.
const again = observe(points.find((point) => point[0] === 'KS-01'));
push('KS-01'.padStart(16) + f(again.hz, 4, 12) + f(again.v, 4, 12) + f(again.dist, 3, 9) + f(0, 3, 7) + '     8      0     0.0175',
  '                 3500244.215 5500405.320   310.115                              0', '                   Mini Prism      On Infrared Dist  Standard  ' + date(40), rule);
push('ERR-99'.padStart(16) + '    123.4567     99.8765   41.234  0.000     8      0     0.0175',
  '                 3507244.215 5506405.320   310.115                              0', '                   Mini Prism      On Infrared Dist  Standard  ' + date(41), rule);
push('', '                               alle Applikationen', '', 'Programm Absteckung V8.30                             Start: ' + date(50), '',
  'Standpkt-Nr.: 001             ', '', '       Punkt-Nr. H.Offset Soll-Koordinaten    Ist-Koordinaten   Koordinatendiff.', rule,
  '           KS-01           Ost 3500244.215    Ost 3500244.217    Ost       0.002', '                          Nord 5500405.320   Nord 5500405.318   Nord      -0.002',
  '                          Höhe     310.115   Höhe     310.116   Höhe       0.001', '', rule);

const text = lines.join('\r\n') + '\r\n';
await writeFile(new URL('../samples/synthetic.lqp', import.meta.url), Buffer.from(text, 'latin1'));
console.log('wrote tools/geopoint/samples/synthetic.lqp (' + lines.length + ' lines)');
