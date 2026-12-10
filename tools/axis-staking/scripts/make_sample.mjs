// Generates samples/input.txt: road at azimuth 35°, 50 m long, edges ±4 m, 2 mm noise. Synthetic data only.
// Run: node tools/axis-staking/scripts/make_sample.mjs
import { writeFileSync } from 'node:fs';

const az = 35 * Math.PI / 180, r = { x: Math.sin(az), y: Math.cos(az) }, q = { x: -r.y, y: r.x };
const E0 = 500000, N0 = 5400000;
const h = (e, n) => 100 + 0.01 * (e - E0) - 0.025 * (n - N0);
const P = (t, s, noise = 0) => { const e = E0 + t * r.x + s * q.x, n = N0 + t * r.y + s * q.y; return [e, n, h(e, n) + noise]; };
const L = [];
const fmt = (name, p) => `${name} ${p[0].toFixed(3)} ${p[1].toFixed(3)} ${p[2].toFixed(3)}`;
L.push(fmt('A', P(0, -12)), fmt('B', P(0, 12)));
let k = 1;
for (let t = -25; t <= 25.001; t += 4.5) for (const s of [-4, 4]) L.push(fmt(k++, P(t, s, ((k * 7) % 5 - 2) * 0.001)));
writeFileSync(new URL('../samples/input.txt', import.meta.url), L.join('\n') + '\n');
console.log('Wrote samples/input.txt (' + L.length + ' lines)');
