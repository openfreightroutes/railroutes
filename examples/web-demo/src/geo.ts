export type LngLat = [number, number];

const RAD = Math.PI / 180;

export function distKm(a: LngLat, b: LngLat): number {
  return Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD), b[1] - a[1]) * 111.32;
}

/** `along` is the share of the journey (0 to 1) covered at each point. */
export type Track = { points: LngLat[]; along: number[] };

export function buildTrack(points: LngLat[]): Track {
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + distKm(points[i - 1], points[i]));
  const total = along[along.length - 1] || 1;
  return { points, along: along.map((d) => d / total) };
}

export function positionAt({ points, along }: Track, share: number): { at: LngLat; heading: number } {
  if (points.length < 2) return { at: points[0], heading: 0 };
  const i = Math.max(1, along.findIndex((d) => d >= Math.min(share, 1)));
  const [a, b] = [points[i - 1], points[i]];
  const t = (Math.min(share, 1) - along[i - 1]) / (along[i] - along[i - 1] || 1);
  const heading = Math.atan2((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD), b[1] - a[1]) / RAD;
  return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading };
}

export function nearestOnLine(p: LngLat, line: LngLat[]): { km: number; at: LngLat } {
  const k = Math.cos(p[1] * RAD);
  let best = { km: Infinity, at: line[0] };
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [dx, dy] = [(b[0] - a[0]) * k, b[1] - a[1]];
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * k * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const at: LngLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const km = distKm(p, at);
    if (km < best.km) best = { km, at };
  }
  return best;
}

/**
 * Make a land outline safe to draw: rings that cross the antimeridian become
 * continuous, and Antarctica, which circles the pole, is closed along it.
 */
export function fixRing(ring: LngLat[]): LngLat[] {
  const out: LngLat[] = [ring[0]];
  let offset = 0;
  for (let i = 1; i < ring.length; i++) {
    const step = ring[i][0] + offset - out[i - 1][0];
    if (step > 180) offset -= 360;
    else if (step <= -180) offset += 360;
    out.push([ring[i][0] + offset, ring[i][1]]);
  }
  const [first, last] = [out[0], out[out.length - 1]];
  if (Math.abs(last[0] - first[0]) > 180) out.push([last[0], -90], [first[0], -90], first);
  return Math.min(...out.map((p) => p[0])) < -180 ? out.map(([lon, lat]) => [lon + 360, lat]) : out;
}
