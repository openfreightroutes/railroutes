import { describe, it, expect } from 'vitest';
import { railRoute, NoRouteError } from '../src/index.js';
import type { RailNetwork } from '../src/types.js';

// A(0,0) — B(1,0): electrified, 1435mm
// B(1,0) — C(2,0): NOT electrified, 1435mm
// B(1,0) — D(1,0.9) — C via D: electrified but longer (~2.15 deg vs 1 deg), 1435mm
// C(2,0) — E(3,0): 1668mm (Iberian gauge break at C)
// E(3,0) — F(4,0): ferry edge
const NET: RailNetwork = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { electrified: true, gauge: '1435' }, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0]] } },
    { type: 'Feature', properties: { electrified: false, gauge: '1435' }, geometry: { type: 'LineString', coordinates: [[1, 0], [2, 0]] } },
    { type: 'Feature', properties: { electrified: true, gauge: '1435' }, geometry: { type: 'LineString', coordinates: [[1, 0], [1, 0.9], [2, 0]] } },
    { type: 'Feature', properties: { electrified: true, gauge: '1668' }, geometry: { type: 'LineString', coordinates: [[2, 0], [3, 0]] } },
    { type: 'Feature', properties: { ferry: true, gauge: '1435' }, geometry: { type: 'LineString', coordinates: [[3, 0], [4, 0]] } },
  ],
};

describe('edge properties', () => {
  it('electrifiedOnly avoids non-electrified track even when longer', () => {
    const normal = railRoute([0, 0], [2, 0], { network: NET });
    const electric = railRoute([0, 0], [2, 0], { network: NET, electrifiedOnly: true });
    expect(normal.properties.length).toBeLessThan(230);     // direct via B–C
    expect(electric.properties.length).toBeGreaterThan(300); // detour via D
    expect(electric.geometry.coordinates).toContainEqual([1, 0.9]);
  });

  it('ferries: false excludes ferry edges', () => {
    const withFerry = railRoute([2, 0], [4, 0], { network: NET });
    expect(withFerry.properties.length).toBeGreaterThan(200);
    expect(() => railRoute([2, 0], [4, 0], { network: NET, ferries: false })).toThrow(NoRouteError);
  });

  it('gaugeChangePenaltyKm adds cost at a gauge break', () => {
    const free = railRoute([1, 0], [3, 0], { network: NET });
    const penalized = railRoute([1, 0], [3, 0], { network: NET, gaugeChangePenaltyKm: 500 });
    expect(penalized.properties.length).toBeCloseTo(free.properties.length + 500, 0);
  });

  it('reports gaugeChanges and ferryKm on the result', () => {
    const r = railRoute([1, 0], [4, 0], { network: NET });
    expect(r.properties.gaugeChanges).toBe(2);   // 1435→1668 at C, 1668→1435 at E
    expect(r.properties.ferryKm).toBeGreaterThan(100); // the E–F ferry leg ≈ 111 km
  });
});

// H(0,0) — I(2,0): high-speed line, direct
// H(0,0) — J(1,0.9) — I(2,0): conventional, longer
// I(2,0) — K(3,0): high-speed only
const HSR: RailNetwork = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { highspeed: true }, geometry: { type: 'LineString', coordinates: [[0, 0], [2, 0]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0.9], [2, 0]] } },
    { type: 'Feature', properties: { highspeed: true }, geometry: { type: 'LineString', coordinates: [[2, 0], [3, 0]] } },
  ],
};

describe('highSpeed option', () => {
  it('allows high-speed edges by default', () => {
    const r = railRoute([0, 0], [2, 0], { network: HSR });
    expect(r.properties.length).toBeLessThan(230);
  });

  it("highSpeed: 'exclude' stays on conventional track even when longer", () => {
    const r = railRoute([0, 0], [2, 0], { network: HSR, highSpeed: 'exclude' });
    expect(r.properties.length).toBeGreaterThan(290);
    expect(r.geometry.coordinates).toContainEqual([1, 0.9]);
  });

  it("highSpeed: 'exclude' throws when only high-speed track connects", () => {
    expect(() => railRoute([2, 0], [3, 0], { network: HSR, highSpeed: 'exclude' })).toThrow(NoRouteError);
  });
});

describe('gauge equivalence', () => {
  // OSM Russia mixes gauge=1520 and gauge=1524 for the same track; that is not a gauge break.
  const MIXED: RailNetwork = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { gauge: '1520' }, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0]] } },
      { type: 'Feature', properties: { gauge: '1524' }, geometry: { type: 'LineString', coordinates: [[1, 0], [2, 0]] } },
      { type: 'Feature', properties: { gauge: '1520' }, geometry: { type: 'LineString', coordinates: [[2, 0], [3, 0]] } },
      { type: 'Feature', properties: { gauge: '1435' }, geometry: { type: 'LineString', coordinates: [[3, 0], [4, 0]] } },
    ],
  };
  it('does not count 1520 <-> 1524 as a gauge change, but does count 1520 -> 1435', () => {
    const r = railRoute([0, 0], [4, 0], { network: MIXED });
    expect(r.properties.gaugeChanges).toBe(1);
  });
  it('applies the same equivalence to the gauge-change penalty', () => {
    const noPenalty = railRoute([0, 0], [3, 0], { network: MIXED });
    const penalised = railRoute([0, 0], [3, 0], { network: MIXED, gaugeChangePenaltyKm: 500 });
    expect(penalised.properties.length).toBeCloseTo(noPenalty.properties.length, 3);
  });
});

describe('dual-gauge track', () => {
  const along = (...gauges: string[]): RailNetwork => ({
    type: 'FeatureCollection',
    features: gauges.map((gauge, i) => ({
      type: 'Feature', properties: { gauge }, geometry: { type: 'LineString', coordinates: [[i, 0], [i + 1, 0]] },
    })),
  });
  const cases: Array<[string[], number]> = [
    [['1668', '1435;1668', '1668'], 0],
    [['1668', '1435;1668', '1668', '1668;1435', '1435'], 1], // San Sebastián–Hendaye
    [['1435;1668', '1435', '1435;1668', '1668'], 1], // still a 1435 train on the second dual stretch
    [['1520', '1435;1524', '1520'], 0],
    [['1520', '1435;1668', '1435'], 1],
  ];
  it.each(cases)('%j needs %i change(s), counted and penalised alike', (gauges, changes) => {
    const network = along(...gauges);
    const free = railRoute([0, 0], [gauges.length, 0], { network });
    const penalised = railRoute([0, 0], [gauges.length, 0], { network, gaugeChangePenaltyKm: 500 });
    expect(free.properties.gaugeChanges).toBe(changes);
    expect(penalised.properties.gaugeChanges).toBe(changes);
    expect(penalised.properties.length).toBeCloseTo(free.properties.length + 500 * changes, 3);
  });

  it('stays on its own gauge when a track of another gauge alongside is just as short', () => {
    const network = along('1520', '1520', '1520');
    network.features[1].geometry.coordinates = [[1, 0], [1.5, 0.1], [2, 0]];
    network.features.unshift({
      type: 'Feature', properties: { gauge: '1435' }, geometry: { type: 'LineString', coordinates: [[1, 0], [1.5, -0.1], [2, 0]] },
    });
    const r = railRoute([0, 0], [3, 0], { network });
    expect(r.properties.gaugeChanges).toBe(0);
    expect(r.geometry.coordinates).toContainEqual([1.5, 0.1]);
  });

  it('counts two tracks drawn on the same points as one that takes either gauge', () => {
    const network = along('1668', '1435', '1668');
    network.features.push({ ...network.features[1], properties: { gauge: '1668' } });
    expect(railRoute([0, 0], [3, 0], { network }).properties.gaugeChanges).toBe(0);
  });
});
