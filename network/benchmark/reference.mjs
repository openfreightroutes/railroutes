// node network/benchmark/reference.mjs DIR [LIBRARY]
// Every stretch in india-reference.json through DIR/india-{0,2,3}.json. LIBRARY is the index.js of another
// railroute-ts build, to compare versions; 0.2.1 and older use only the track closest to a station.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const [dir, library] = process.argv.slice(2);
const { railRoute, registerStations, resolveStation } = await import(library ? resolve(library) : '../../railroute-ts/dist/index.js');
const { lines } = JSON.parse(readFileSync(new URL('./india-reference.json', import.meta.url)));
registerStations(JSON.parse(readFileSync(new URL('../../packages/india/data/stations.json', import.meta.url))));
const at = {}, missing = new Set();
for (const [code] of Object.values(lines).flat()) try { at[code] = resolveStation(code); } catch { missing.add(code); }
console.log('no position for:', [...missing].join(' ') || 'none');
const rows = [];
for (const stops of Object.values(lines)) for (let i = 1; i < stops.length; i++) {
  const [[a, from], [b, to]] = [stops[i - 1], stops[i]];
  if (at[a] && at[b] && !rows.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a))) rows.push({ a, b, km: to - from, err: {} });
}
for (const pass of [0, 2, 3]) {
  const network = JSON.parse(readFileSync(`${dir}/india-${pass}.json`));
  for (const r of rows) try { r.err[pass] = (railRoute(at[r.a], at[r.b], { network, maxSnapDistanceKm: 5 }).properties.length / r.km - 1) * 100; } catch { r.err[pass] = null; }
  const abs = rows.filter((r) => r.err[pass] !== null).map((r) => Math.abs(r.err[pass])).sort((x, y) => x - y);
  console.log('pass', pass, `answered ${abs.length}/${rows.length}, median error ${abs[abs.length >> 1].toFixed(1)}%, within 5%: ${abs.filter((x) => x <= 5).length}, worst ${abs.at(-1).toFixed(0)}%`);
}
console.log('stretches more than 5% off in any build, passes 0 / 2 / 3:');
for (const r of rows.filter((r) => Object.values(r.err).some((e) => e === null || Math.abs(e) > 5))) console.log(`  ${r.a}-${r.b} (${r.km} km):`, Object.values(r.err).map((e) => (e === null ? 'no route' : `${e.toFixed(1)}%`)).join(' / '));
