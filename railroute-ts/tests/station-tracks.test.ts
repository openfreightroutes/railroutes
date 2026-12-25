import { describe, it, expect } from 'vitest';
import { railRoute, railRouteAlternatives, railRouteMulti } from '../src/index.js';
import type { RailNetwork } from '../src/types.js';

const line = (...coordinates: [number, number][]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates },
});

// A double line running east. The second track (0.003° ≈ 330 m north) ends at the
// station and only meets the first one at a junction 1° ≈ 111 km to the west.
const DOUBLE_LINE: RailNetwork = {
  type: 'FeatureCollection',
  features: [
    line([-1, 0], [0, 0], [1, 0]),
    line([-1, 0], [-0.9, 0.003], [0, 0.003]),
  ],
};
const STATION: [number, number] = [0, 0.0028]; // closest to the second track

describe('stations with more than one track', () => {
  it('leaves by the track that leads to the destination, not only the closest one', () => {
    const r = railRoute(STATION, [1, 0], { network: DOUBLE_LINE });
    expect(r.properties.length).toBeCloseTo(111.32, 0);
    expect(r.geometry.coordinates[0]).toEqual([0, 0]);
  });

  it('arrives on any track too', () => {
    expect(railRoute([1, 0], STATION, { network: DOUBLE_LINE }).properties.length).toBeCloseTo(111.32, 0);
  });

  it('reports the distance to the track it used', () => {
    const r = railRoute(STATION, [1, 0], { network: DOUBLE_LINE });
    expect(r.properties.originSnapKm).toBeCloseTo(0.0028 * 111.32, 3);
  });

  it('never uses a track beyond maxSnapDistanceKm', () => {
    const r = railRoute(STATION, [1, 0], { network: DOUBLE_LINE, maxSnapDistanceKm: 0.1 });
    expect(r.properties.length).toBeGreaterThan(300);
  });

  it('does not shorten a route by starting further along the same line', () => {
    const network: RailNetwork = { type: 'FeatureCollection', features: [line([0, 0], [0.004, 0.001], [0.008, 0], [1, 0])] };
    const r = railRoute([0, 0], [1, 0], { network });
    expect(r.geometry.coordinates[0]).toEqual([0, 0]);
  });

  it('keeps two nearby points apart instead of answering 0 km', () => {
    const r = railRoute(STATION, [0, 0], { network: DOUBLE_LINE });
    expect(r.properties.length).toBeGreaterThan(200);
  });

  it('applies to alternatives', () => {
    const [best] = railRouteAlternatives(STATION, [1, 0], { network: DOUBLE_LINE, k: 2 });
    expect(best.properties.length).toBeCloseTo(111.32, 0);
  });

  it('keeps every point of the line when a stop is entered and left on different tracks', () => {
    const network: RailNetwork = { type: 'FeatureCollection', features: [line([-1, 0.003], [0, 0.003]), line([0, 0], [1, 0])] };
    const r = railRouteMulti([[-1, 0.003], STATION, [1, 0]], { network });
    expect(r.geometry.coordinates).toEqual([[-1, 0.003], [0, 0.003], [0, 0], [1, 0]]);
  });
});
