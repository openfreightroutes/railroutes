import { describe, it, expect } from 'vitest';
import { railRoute, railRouteAlternatives, railRouteMulti, NoRouteError } from '../src/index.js';
import { TOY_NETWORK } from './fixtures.js';
import type { RailNetwork } from '../src/types.js';

// Diamond network: two distinct paths A->C, unequal lengths.
//   A(0,0) — B(1,0) — C(2,0)        (2 deg via bottom)
//   A(0,0) — D(0.8,0.6) — C(2,0)    (~2.34 deg via top)
const DIAMOND: RailNetwork = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[1, 0], [2, 0]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [0.8, 0.6]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0.8, 0.6], [2, 0]] } },
  ],
};

// The same two ways round, but the short one is a double line with crossovers at A, B and C.
const DOUBLE_TRACK: RailNetwork = {
  type: 'FeatureCollection',
  features: [
    ...DIAMOND.features,
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [0.01, 0.0005], [0.99, 0.0005], [1, 0]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[1, 0], [1.01, 0.0005], [1.99, 0.0005], [2, 0]] } },
  ],
};

describe('railRouteAlternatives', () => {
  it('returns the shortest route first, then distinct alternatives, sorted by length', () => {
    const routes = railRouteAlternatives([0, 0], [2, 0], { network: DIAMOND, k: 2 });
    expect(routes.length).toBe(2);
    expect(routes[0].properties.length).toBeLessThan(routes[1].properties.length);
    // best path goes via B, alternative via D
    expect(routes[0].geometry.coordinates).toContainEqual([1, 0]);
    expect(routes[1].geometry.coordinates).toContainEqual([0.8, 0.6]);
  });

  it('does not count the other track of the same line as an alternative', () => {
    const routes = railRouteAlternatives([0, 0], [2, 0], { network: DOUBLE_TRACK, k: 3 });
    expect(routes.length).toBe(2);
    expect(routes[1].geometry.coordinates).toContainEqual([0.8, 0.6]);
  });

  it('reports the real length when it shares a line with an earlier route', () => {
    const approach: RailNetwork['features'][number] = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-0.5, 0], [0, 0]] } };
    const network: RailNetwork = { ...DOUBLE_TRACK, features: [...DOUBLE_TRACK.features, approach] };
    const [, other] = railRouteAlternatives([-0.5, 0], [2, 0], { network, k: 2 });
    expect(other.properties.length).toBeCloseTo(railRouteMulti([[-0.5, 0], [0.8, 0.6], [2, 0]], { network }).properties.length, 6);
  });

  it('starts with the same route as railRoute', () => {
    const [best] = railRouteAlternatives([0, 0], [2, 0], { network: DOUBLE_TRACK, k: 3 });
    expect(best.geometry).toEqual(railRoute([0, 0], [2, 0], { network: DOUBLE_TRACK }).geometry);
  });

  it('returns one route when both ends are the same place', () => {
    expect(railRouteAlternatives([0, 0], [0, 0], { network: DIAMOND, k: 3 })).toHaveLength(1);
  });

  it('returns only the baseline when no alternative exists', () => {
    const routes = railRouteAlternatives([0, 0], [2, 0], { network: TOY_NETWORK, k: 3 });
    expect(routes.length).toBe(1); // linear network: one path only
  });

  it('throws NoRouteError when even the baseline is unreachable', () => {
    expect(() => railRouteAlternatives([0, 0], [5, 5], { network: TOY_NETWORK, k: 2 }))
      .toThrow(NoRouteError);
  });
});

describe('railRouteMulti', () => {
  it('routes through waypoints in order and sums the leg lengths', () => {
    // A -> C -> D on the toy network: A->C = 2 deg, C->D = back to B then up = 2 deg
    const r = railRouteMulti([[0, 0], [2, 0], [1, 1]], { network: TOY_NETWORK });
    expect(r.properties.length).toBeGreaterThan(440); // ~4 deg ≈ 445 km
    expect(r.properties.legs).toHaveLength(2);
    expect(r.properties.legs![0] + r.properties.legs![1]).toBeCloseTo(r.properties.length, 6);
    // continuous geometry passing through the C waypoint
    expect(r.geometry.coordinates).toContainEqual([2, 0]);
  });

  it('requires at least two points', () => {
    expect(() => railRouteMulti([[0, 0]], { network: TOY_NETWORK })).toThrow(/at least two/i);
  });
});

// Guards against algorithmic blow-ups, not slow hardware: Rotterdam->Genoa takes well under 1 s on a laptop.
const PERF_BUDGET_MS = 5_000;

describe('railRouteAlternatives on the real corridor', () => {
  it('finds 2 distinct Basel->Milano routes', async () => {
    const { CORRIDOR_NETWORK } = await import('../src/networks/corridor.js');
    const routes = railRouteAlternatives([7.59, 47.55], [9.19, 45.49], { network: CORRIDOR_NETWORK, k: 2 });
    expect(routes.length).toBe(2);
    expect(routes[1].properties.length).toBeGreaterThan(routes[0].properties.length);
    // a genuine alternative, not a near-duplicate detour
    expect(routes[1].properties.length).toBeLessThan(routes[0].properties.length * 2);
  }, 60_000);

  it('Rotterdam->Genoa k=3 finds two ways round within the perf budget', async () => {
    const { CORRIDOR_NETWORK } = await import('../src/networks/corridor.js');
    const t0 = performance.now();
    const routes = railRouteAlternatives([4.47, 51.92], [8.92, 44.41], { network: CORRIDOR_NETWORK, k: 3 });
    expect(performance.now() - t0).toBeLessThan(PERF_BUDGET_MS);
    const [best, second, third] = routes.map((r) => r.properties.length);
    expect(second).toBeGreaterThan(best + 5);
    expect(third).toBeGreaterThan(second + 5);
  }, 60_000);
});
