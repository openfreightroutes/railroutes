# @railroute-ts/cis

[![npm version](https://img.shields.io/npm/v/@railroute-ts/cis.svg?style=flat)](https://www.npmjs.com/package/@railroute-ts/cis)

Former-USSR mainline rail (Russia, Kazakhstan, Belarus, Ukraine, Caucasus, Central Asia; 1520 mm) from OpenStreetMap — the land bridge between @railroute-ts/china and @railroute-ts/europe. Stations by English name.

```bash
npm install railroute-ts @railroute-ts/cis @railroute-ts/china @railroute-ts/europe
```

## Eurasia land bridge — China → Europe by rail

```ts
import { railRoute, mergeNetworks, registerStations } from 'railroute-ts';
import { CHINA_NETWORK, CHINA_STATIONS } from '@railroute-ts/china';
import { CIS_NETWORK, CIS_STATIONS } from '@railroute-ts/cis';
import { EUROPE_NETWORK, EUROPE_STATIONS } from '@railroute-ts/europe';

const EURASIA = mergeNetworks([CHINA_NETWORK, CIS_NETWORK, EUROPE_NETWORK]);   // once, ~2 s
registerStations([...CHINA_STATIONS, ...CIS_STATIONS, ...EUROPE_STATIONS]);

const r = railRoute('Chongqing', 'Duisburg Hauptbahnhof', { network: EURASIA, gaugeChangePenaltyKm: 300 });
r.properties.length;        // ≈ 11,000 km, including the 600 km penalty
r.properties.gaugeChanges;  // 2 — 1435 → 1520 at Dostyk/Alashankou, 1520 → 1435 at Brest/Małaszewicze
```

The three packages are built from the same OSM data with non-overlapping boxes,
so they share node coordinates at the borders; `mergeNetworks` bridges any
remaining dead ends within 2 km. Trans-Siberian, Trans-Mongolian (via the china
package, which already contains Mongolia), Baikal–Amur and the Central Asian
corridors are included; Sakhalin and Far-East ferries where OSM tags them.

## Accuracy (December 2026 rebuild)

| Pair | railroute-ts | Reference |
|---|---|---|
| Chongqing → Duisburg (with china + europe) | 9,718 km, 2 gauge changes | ~11,000 km as trains run; this is the shortest path |
| Moscow → Almaty | 3,952 km | ~4,000 km |
| Moscow → Baku | 2,365 km | ~2,500 km |
| Moscow → Vladivostok (with china) | 8,100 km | 9,289 km Trans-Siberian — shortest path cuts through Manchuria |
| Moscow → Kyiv | 851 km | ~860 km |
| Aktobe → Kandyagash | 94 km | ~100 km |

Data is a compact edge-level GeoJSON (`CIS_NETWORK.metadata` carries source,
license, build date, bbox, edge count and km). Calendar versions (`2026.9.x`).
Rebuild: `network/fetch-region.py regions/cis.json` in the repo.

**License:** code MIT; data ODbL-1.0 (© OpenStreetMap contributors).
