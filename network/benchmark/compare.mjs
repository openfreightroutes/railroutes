// node network/benchmark/compare.mjs DIR REGION [PAIRS]
// Random station pairs through three builds of one region: 0 = largest connected piece only,
// 2 = breaks between pieces joined, 3 = hidden breaks repaired too.
// Reads DIR/REGION-{0,2,3}.json (build-network.py with MAX_PASS) and DIR/REGION-stations.json (stations.py).
import { readFileSync } from 'node:fs';
import { railRoute } from '../../railroute-ts/dist/index.js';
const [dir, region, count = '300'] = process.argv.slice(2);
const stations = JSON.parse(readFileSync(`${dir}/${region}-stations.json`));
let seed = 7;
const pick = () => stations[(seed = (seed * 48271) % 2147483647) % stations.length];
const pairs = Array.from({ length: Number(count) }, () => [pick(), pick()]).filter(([a, b]) => a !== b);
const km = {};
for (const pass of [0, 2, 3]) {
  const network = JSON.parse(readFileSync(`${dir}/${region}-${pass}.json`));
  km[pass] = pairs.map(([a, b]) => { try { return railRoute(a.at, b.at, { network, maxSnapDistanceKm: 5 }).properties.length; } catch { return null; } });
  console.log(region, 'pass', pass, `edges ${network.features.length}, track ${network.metadata.km} km, pairs answered ${(km[pass].filter((x) => x !== null).length / pairs.length * 100).toFixed(1)}%`);
}
const cut = pairs.map((p, i) => ({ name: `${p[0].name} -> ${p[1].name}`, before: km[2][i], after: km[3][i] })).filter((r) => r.before > 1 && r.after > 1).map((r) => ({ ...r, cut: (1 - r.after / r.before) * 100 })).sort((a, b) => b.cut - a.cut);
const share = (t) => (cut.filter((r) => r.cut > t).length / cut.length * 100).toFixed(1) + '%';
const mean = cut.reduce((s, r) => s + r.cut, 0) / cut.length;
const margin = 1.96 * Math.sqrt(cut.reduce((s, r) => s + (r.cut - mean) ** 2, 0) / (cut.length - 1) / cut.length);
console.log(region, `hidden-break repair (${cut.length} pairs): shorter by >5% ${share(5)}, >20% ${share(20)}; longer by >1%: ${cut.filter((r) => r.cut < -1).length}; mean cut ${mean.toFixed(2)}% ± ${margin.toFixed(2)}`);
for (const r of cut.slice(0, 3)) console.log('   ', r.name, Math.round(r.before), 'to', Math.round(r.after), 'km');
