import { mergeNetworks } from 'railroute-ts';
import type { RailNetwork, Station } from 'railroute-ts';
import type { LngLat } from './geo.js';

export type Preset = { label: string; a: LngLat | string; b: LngLat | string };
export type RegionKey = 'europe' | 'india' | 'north-america' | 'china' | 'cis' | 'eurasia';
export type RegionData = { network: RailNetwork; stations: Station[] };

// Each data package is code-split and fetched on demand (0.3–1.5 MB gzipped).
export const REGIONS: Record<RegionKey, { label: string; presets: Preset[]; load: () => Promise<RegionData> }> = {
  europe: {
    label: 'Europe',
    presets: [
      { label: 'Lisbon → Warsaw', a: [-9.14, 38.71], b: [21.0, 52.23] },
      { label: 'Rotterdam → Genoa', a: [4.47, 51.92], b: [8.92, 44.41] },
      { label: 'London → Vienna', a: [-0.12, 51.53], b: [16.37, 48.19] },
      { label: 'Stockholm → Rome', a: [18.06, 59.33], b: [12.5, 41.9] },
      { label: 'Basel → Milan', a: [7.59, 47.55], b: [9.19, 45.49] },
    ],
    load: async () => {
      const m = await import('@railroute-ts/europe');
      return { network: m.EUROPE_NETWORK, stations: m.EUROPE_STATIONS };
    },
  },
  india: {
    label: 'India',
    presets: [
      { label: 'New Delhi → Mumbai CSMT', a: 'NDLS', b: 'CSMT' },
      { label: 'Howrah → Chennai', a: 'HWH', b: 'MAS' },
      { label: 'Delhi → Baramulla', a: 'NDLS', b: 'BRML' },
      { label: 'Ahmedabad → Dibrugarh', a: 'ADI', b: 'DBRG' },
      { label: 'Bengaluru → Kanyakumari', a: 'SBC', b: 'CAPE' },
    ],
    load: async () => {
      const m = await import('@railroute-ts/india');
      return { network: m.INDIA_NETWORK, stations: m.INDIA_STATIONS };
    },
  },
  'north-america': {
    label: 'North America',
    presets: [
      { label: 'Los Angeles → Chicago', a: 'Los Angeles Union Station', b: 'Chicago Union Station' },
      { label: 'New York → Chicago', a: [-74.0, 40.71], b: [-87.63, 41.88] },
      { label: 'Vancouver → Toronto', a: [-123.1, 49.28], b: [-79.38, 43.65] },
      { label: 'Seattle → Los Angeles', a: [-122.33, 47.6], b: [-118.24, 34.05] },
      { label: 'Laredo → Mexico City', a: [-99.5, 27.5], b: [-99.13, 19.43] },
    ],
    load: async () => {
      const m = await import('@railroute-ts/north-america');
      return { network: m.NORTH_AMERICA_NETWORK, stations: m.NORTH_AMERICA_STATIONS };
    },
  },
  cis: {
    label: 'Russia / CIS',
    presets: [
      { label: 'Moscow → Vladivostok', a: [37.66, 55.77], b: [131.88, 43.11] },
      { label: 'Moscow → Almaty', a: [37.66, 55.77], b: [76.94, 43.24] },
      { label: 'St Petersburg → Tashkent', a: [30.36, 59.93], b: [69.28, 41.3] },
    ],
    load: async () => {
      const m = await import('@railroute-ts/cis');
      return { network: m.CIS_NETWORK, stations: m.CIS_STATIONS };
    },
  },
  eurasia: {
    label: 'China to Europe',
    presets: [
      { label: 'Chongqing → Duisburg', a: [106.55, 29.56], b: [6.78, 51.43] },
      { label: 'Beijing → Moscow', a: [116.4, 39.9], b: [37.66, 55.77] },
      { label: 'Xi\'an → Hamburg', a: [108.94, 34.34], b: [10.0, 53.55] },
      { label: 'Almaty → Warsaw', a: [76.94, 43.24], b: [21.0, 52.23] },
    ],
    load: async () => {
      const [cn, cis, eu] = await Promise.all([import('@railroute-ts/china'), import('@railroute-ts/cis'), import('@railroute-ts/europe')]);
      return {
        network: mergeNetworks([cn.CHINA_NETWORK, cis.CIS_NETWORK, eu.EUROPE_NETWORK]),
        stations: [...cn.CHINA_STATIONS, ...cis.CIS_STATIONS, ...eu.EUROPE_STATIONS],
      };
    },
  },
  china: {
    label: 'China',
    presets: [
      { label: 'Shanghai-Hongqiao → Beijing', a: 'Shanghai-Hongqiao', b: 'Beijing' },
      { label: 'Guangzhou → Beijing', a: [113.26, 23.13], b: [116.4, 39.9] },
      { label: 'Chongqing → Alashankou', a: [106.55, 29.56], b: [82.57, 45.17] },
      { label: 'Beijing → Harbin', a: [116.4, 39.9], b: [126.53, 45.8] },
    ],
    load: async () => {
      const m = await import('@railroute-ts/china');
      return { network: m.CHINA_NETWORK, stations: m.CHINA_STATIONS };
    },
  },
};
