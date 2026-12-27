import { describe, it, expect } from 'vitest';
import { railRoute, railRouteAlternatives } from '../src/index.js';
import type { RailNetwork } from '../src/types.js';
import { TOY_NETWORK } from './fixtures.js';

const DEG = 111.32; // km per degree along the equator
const line = (properties: Record<string, unknown>, ...coordinates: [number, number][]) => ({
  type: 'Feature' as const, properties, geometry: { type: 'LineString' as const, coordinates },
});
const net = (...features: RailNetwork['features']): RailNetwork => ({ type: 'FeatureCollection', features });

describe('stations between two track points', () => {
  it('joins the line beside the station, not at the end of the segment', () => {
    const r = railRoute([0.3, 0.002], [1, 0], { network: TOY_NETWORK });
    expect(r.properties.length).toBeCloseTo(0.7 * DEG, 3);
    expect(r.geometry.coordinates).toEqual([[0.3, 0], [1, 0]]);
    expect(r.properties.originSnapKm).toBeCloseTo(0.002 * DEG, 3);
  });

  it('measures between two stations on the same segment, either way', () => {
    expect(railRoute([0.3, 0], [0.6, 0], { network: TOY_NETWORK }).properties.length).toBeCloseTo(0.3 * DEG, 3);
    expect(railRoute([0.6, 0], [0.3, 0], { network: TOY_NETWORK }).properties.length).toBeCloseTo(0.3 * DEG, 3);
  });

  it('does not run past the station and turn back on a double line (Cuttack-Bhubaneswar)', () => {
    const network = net(
      line({}, [0, 0], [0.5, 0], [1, 0]), // this track has a point by the station
      line({}, [0, 0], [0.4, 0.001], [1, 0]), // the origin stands on this one
    );
    const r = railRoute([0.4, 0.001], [0.5, 0], { network });
    expect(r.properties.length).toBeCloseTo(0.1 * DEG, 0);
  });

  it('keeps two stations close together on the same track of a double line', () => {
    const network = net(line({}, [0, 0], [0.5, 0], [1, 0]), line({}, [0, 0], [0.5, 0.001], [1, 0]));
    const r = railRoute([0.3, 0], [0.308, 0.000616], { network });
    expect(r.properties.length).toBeCloseTo(0.008 * DEG, 1);
  });

  it('measures maxSnapDistanceKm to the line', () => {
    expect(railRoute([0.5, 0.01], [1, 0], { network: TOY_NETWORK, maxSnapDistanceKm: 2 }).properties.length).toBeCloseTo(0.5 * DEG, 3);
  });

  it('keeps gauge, and the kilometres of every track, on a segment it joins halfway', () => {
    const network = net(line({ gauge: '1668' }, [0, 0], [1, 0]), line({ gauge: '1435' }, [0, 0], [1, 0]), line({ gauge: '1435' }, [1, 0], [2, 0]));
    const r = railRoute([0.5, 0], [2, 0], { network });
    expect(r.properties.gaugeChanges).toBe(0);
    expect(r.properties.length).toBeCloseTo(1.5 * DEG, 3);
  });

  it('never boards a train ferry at sea', () => {
    const network = net(line({ ferry: true }, [0, 0], [1, 0]), line({}, [1, 0], [2, 0]));
    expect(railRoute([0.6, 0], [2, 0], { network }).geometry.coordinates[0]).toEqual([1, 0]);
  });

  it('leaves the network as it was for the next route', () => {
    const network = net(line({}, [0, 0], [1, 0], [2, 0]), line({}, [0, 0], [1, 0.5], [2, 0]));
    const before = railRoute([0, 0], [2, 0], { network });
    railRoute([0.4, 0], [1.5, 0], { network });
    railRouteAlternatives([0.4, 0], [1.5, 0], { network, k: 2 });
    expect(() => railRoute([0.4, 9], [1.5, 0], { network, maxSnapDistanceKm: 1 })).toThrow();
    expect(() => railRoute([0.4, 0], [1.5, 9], { network, maxSnapDistanceKm: 1 })).toThrow();
    expect(railRoute([0, 0], [2, 0], { network })).toEqual(before);
  });
});
