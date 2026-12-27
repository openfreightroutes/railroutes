import type { Position, RailNetwork, RailRouteOptions, RailRouteFeature } from './types.js';

export type { RailNetwork, RailNetworkMetadata, RailRouteOptions, RailRouteFeature, Position } from './types.js';

export class SnapFailedError extends Error {
  constructor(
    public readonly endpoint: 'origin' | 'destination',
    public readonly distanceKm: number,
    public readonly maxSnapDistanceKm: number,
  ) {
    super(
      `${endpoint} is ${distanceKm.toFixed(1)} km from the nearest track (limit ${maxSnapDistanceKm} km)`,
    );
    this.name = 'SnapFailedError';
  }
}

export class NoRouteError extends Error {
  constructor(message = 'No rail route found between origin and destination') {
    super(message);
    this.name = 'NoRouteError';
  }
}

function distKm(a: Position, b: Position): number {
  const dx = (b[0] - a[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180) * 111.32;
  const dy = (b[1] - a[1]) * 111.32;
  return Math.hypot(dx, dy);
}

const key = (p: Position) => `${p[0]},${p[1]}`;

interface Edge {
  to: string;
  km: number;
  gauge?: string;
  electrified?: boolean;
  ferry?: boolean;
  highspeed?: boolean;
}

interface Graph {
  adj: Map<string, Edge[]>;
  coord: Map<string, Position>;
  longestKm: number; // of a segment, ferries aside
  splits: Array<() => void>; // take out the points the last route added
}

const graphCache = new WeakMap<RailNetwork, Graph>();

function buildGraph(network: RailNetwork): Graph {
  const cached = graphCache.get(network);
  if (cached) return cached;
  const adj: Graph['adj'] = new Map();
  const coord: Graph['coord'] = new Map();
  let longestKm = 0;
  for (const f of network.features) {
    const props = f.properties ?? {};
    const gauge = typeof props.gauge === 'string' ? props.gauge : undefined;
    const electrified = typeof props.electrified === 'boolean' ? props.electrified : undefined;
    const ferry = props.ferry === true ? true : undefined;
    const highspeed = props.highspeed === true ? true : undefined;
    const c = f.geometry.coordinates;
    for (let i = 0; i < c.length - 1; i++) {
      const a = c[i], b = c[i + 1];
      const ka = key(a), kb = key(b);
      coord.set(ka, a); coord.set(kb, b);
      const km = distKm(a, b);
      if (!ferry && km > longestKm) longestKm = km;
      if (!adj.has(ka)) adj.set(ka, []);
      if (!adj.has(kb)) adj.set(kb, []);
      adj.get(ka)!.push({ to: kb, km, gauge, electrified, ferry, highspeed });
      adj.get(kb)!.push({ to: ka, km, gauge, electrified, ferry, highspeed });
    }
  }
  const g: Graph = { adj, coord, longestKm, splits: [] };
  graphCache.set(network, g);
  return g;
}

const OTHER_TRACK_KM = 1;

function snap(
  g: Graph,
  p: Position,
  endpoint: 'origin' | 'destination',
  maxSnapDistanceKm?: number,
): Map<string, number> {
  let bestKm = Infinity;
  const near: Array<[string, number]> = [];
  for (const [k, c] of g.coord) {
    const d = distKm(c, p);
    if (d < bestKm) bestKm = d;
    if (d <= bestKm + g.longestKm + OTHER_TRACK_KM) near.push([k, d]);
  }
  // Track points can be tens of km apart, so look beside the point on every segment too.
  const beside: Array<{ a: string; b: string; t: number; at: Position; d: number }> = [];
  const cos = Math.cos((p[1] * Math.PI) / 180);
  for (const [a, dA] of near) {
    for (const e of g.adj.get(a)!) {
      if (e.ferry || a > e.to || dA > bestKm + e.km + OTHER_TRACK_KM) continue;
      const [ax, ay] = g.coord.get(a)!, [bx, by] = g.coord.get(e.to)!;
      const dx = (bx - ax) * cos, dy = by - ay;
      const t = ((p[0] - ax) * cos * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy);
      if (!(t > 0 && t < 1)) continue;
      const at: Position = [ax + (bx - ax) * t, ay + (by - ay) * t];
      const d = distKm(at, p);
      if (d < bestKm) bestKm = d;
      beside.push({ a, b: e.to, t, at, d });
    }
  }
  if (maxSnapDistanceKm !== undefined && bestKm > maxSnapDistanceKm) {
    throw new SnapFailedError(endpoint, bestKm, maxSnapDistanceKm);
  }
  // Nearest node first, then every node up to OTHER_TRACK_KM further: the closest track of a
  // double line may only meet the other one at a distant junction. The value is a search cost,
  // twice the extra distance, so starting further along the same line never pays off.
  const limit = Math.min(bestKm + OTHER_TRACK_KM, maxSnapDistanceKm ?? Infinity);
  for (const { a, b, t, at, d } of beside) {
    const mid = key(at);
    if (d > limit || g.coord.has(mid)) continue;
    const fromA = g.adj.get(a)!, fromB = g.adj.get(b)!;
    g.splits.push(() => {
      g.adj.set(a, fromA); g.adj.set(b, fromB);
      g.adj.delete(mid); g.coord.delete(mid);
    });
    g.coord.set(mid, at);
    g.adj.set(mid, fromA.filter((e) => e.to === b).flatMap((e) => [{ ...e, to: a, km: e.km * t }, { ...e, km: e.km * (1 - t) }]));
    g.adj.set(a, fromA.map((e) => (e.to === b ? { ...e, to: mid, km: e.km * t } : e)));
    g.adj.set(b, fromB.map((e) => (e.to === a ? { ...e, to: mid, km: e.km * (1 - t) } : e)));
    near.push([mid, d]);
  }
  return new Map(near.filter(([, d]) => d <= limit).sort((a, b) => a[1] - b[1]).map(([k, d]) => [k, 2 * (d - bestKm)]));
}

function snapEnds(
  g: Graph,
  o: Position,
  d: Position,
  maxSnapDistanceKm?: number,
): [Map<string, number>, Map<string, number>] {
  while (g.splits.length) g.splits.pop()!();
  const from = snap(g, o, 'origin', maxSnapDistanceKm);
  const to = snap(g, d, 'destination', maxSnapDistanceKm);
  // A point both ends can use would answer 0 km, so leave it to the end it suits best.
  for (const [k, cost] of [...from]) {
    const other = to.get(k);
    if (other === undefined) continue;
    if (cost < other) to.delete(k);
    else if (cost > 0) from.delete(k);
  }
  return [from, to];
}

class MinHeap {
  private a: Array<[number, string, string]> = []; // [cost, node, gauge-state]
  get size() { return this.a.length; }
  push(item: [number, string, string]) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, string, string] {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

interface RouteConstraints {
  surcharge?: Map<string, number>; // extra cost per km between two nodes that both have one
  electrifiedOnly?: boolean;
  noFerries?: boolean;
  noHighSpeed?: boolean;
  gaugePenaltyKm?: number;
}

const GAUGE_TIE_KM = 0.1; // stops hops to an equally short track of another gauge alongside

function dijkstra(
  g: Graph,
  from: Map<string, number>,
  to: Map<string, number>,
  c: RouteConstraints = {},
): string[] | null {
  const penalty = c.gaugePenaltyKm ?? 0;
  // state = node, plus the last gauge when there is a penalty
  const sk = (node: string, gauge: string) => (penalty ? `${node} ${gauge}` : node);
  const dist = new Map<string, number>();
  const prev = new Map<string, string>(); // state -> state
  const nodeOf = new Map<string, string>();
  const pq = new MinHeap();
  for (const [node, cost] of from) {
    dist.set(sk(node, ''), cost);
    nodeOf.set(sk(node, ''), node);
    pq.push([cost, node, '']);
  }
  const done = new Set<string>();
  let final: string | null = null, finalKm = Infinity;
  while (pq.size) {
    const [du, u, ug] = pq.pop();
    const us = sk(u, ug);
    if (du >= finalKm) break;
    if (done.has(us)) continue;
    done.add(us);
    const arrival = du + (to.get(u) ?? Infinity);
    if (arrival < finalKm) { final = us; finalKm = arrival; }
    for (const e of g.adj.get(u) ?? []) {
      if (c.electrifiedOnly && e.electrified !== true) continue;
      if (c.noFerries && e.ferry) continue;
      if (c.noHighSpeed && e.highspeed) continue;
      let eg = e.gauge ?? ug; // untagged edges inherit, never break gauge
      let cost = e.km;
      if (c.surcharge) cost += e.km * Math.min(c.surcharge.get(u) ?? 0, c.surcharge.get(e.to) ?? 0);
      if (ug && e.gauge && ug !== e.gauge) {
        const shared = sharedGauges(ug, e.gauge);
        if (shared) eg = shared;
        else cost += penalty || GAUGE_TIE_KM;
      }
      const vs = sk(e.to, eg);
      const nd = du + cost;
      if (nd < (dist.get(vs) ?? Infinity)) {
        dist.set(vs, nd);
        prev.set(vs, us);
        nodeOf.set(vs, e.to);
        pq.push([nd, e.to, eg]);
      }
    }
  }
  if (final === null) return null;
  const path = [nodeOf.get(final)!];
  let cur = final;
  while (prev.has(cur)) {
    cur = prev.get(cur)!;
    path.push(nodeOf.get(cur)!);
  }
  return path.reverse();
}

// ---- stations ----

export interface Station {
  code: string;
  name: string;
  coord: Position;
}

const stationsByCode = new Map<string, Station>();
const stationsByName = new Map<string, Station>();

/** Register stations so railRoute can accept their codes/names as endpoints. */
export function registerStations(stations: Station[]): void {
  for (const s of stations) {
    stationsByCode.set(s.code, s);
    stationsByName.set(s.name.toLowerCase(), s);
  }
}

function stationFor(id: string): Station | undefined {
  return stationsByCode.get(id) ?? stationsByName.get(id.toLowerCase());
}

/** Resolve a station code or (case-insensitive) name to coordinates. */
export function resolveStation(id: string): Position {
  const s = stationFor(id);
  if (!s) throw new Error(`Unknown station: ${id}`);
  return s.coord;
}

// ---- routing API ----

/**
 * Gauges within 5 mm are the same gauge: OSM tags Russian/CIS track as both 1520
 * and 1524, and Cape gauge as 1067/1065; neither is a physical gauge break.
 * Takes single gauges, not the '1435;1668' of dual-gauge track.
 */
export function sameGauge(a: string | undefined, b: string | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const na = Number(a), nb = Number(b);
  return Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) <= 5;
}

/** The gauges of `next` a train on `last` can keep to; dual-gauge track is '1435;1668'. */
function sharedGauges(last: string, next: string): string {
  const running = last.split(';');
  return next.split(';').filter((g) => running.some((r) => sameGauge(r, g))).join(';');
}

function constraintsOf(options: RailRouteOptions): RouteConstraints {
  return {
    electrifiedOnly: options.electrifiedOnly,
    noFerries: options.ferries === false,
    noHighSpeed: options.highSpeed === 'exclude',
    gaugePenaltyKm: options.gaugeChangePenaltyKm,
  };
}

function decorate(
  g: Graph,
  path: string[],
  options: RailRouteOptions,
): RailRouteFeature {
  let km = 0;
  let gaugeChanges = 0;
  let ferryKm = 0;
  let lastGauge: string | undefined;
  for (let i = 0; i < path.length - 1; i++) {
    const tracks = g.adj.get(path[i])!.filter((x) => x.to === path[i + 1]);
    if (tracks.every((t) => t.gauge)) {
      const gauge = tracks.map((t) => t.gauge).join(';');
      const shared = sharedGauges(lastGauge ?? gauge, gauge);
      if (!shared) gaugeChanges++;
      lastGauge = shared || gauge;
    }
    km += tracks[0].km;
    if (tracks[0].ferry) ferryKm += tracks[0].km;
  }
  km += gaugeChanges * (options.gaugeChangePenaltyKm ?? 0);
  const properties: RailRouteFeature['properties'] = { length: km, units: 'kilometers', gaugeChanges };
  if (ferryKm) properties.ferryKm = ferryKm;
  if (options.speedKmh) properties.durationHours = km / options.speedKmh;
  return {
    type: 'Feature',
    properties,
    geometry: { type: 'LineString', coordinates: path.map((k) => g.coord.get(k)!) },
  };
}

export function railRoute(
  origin: Position | string,
  destination: Position | string,
  options: RailRouteOptions,
): RailRouteFeature {
  const originStation = typeof origin === 'string' ? stationFor(origin) : undefined;
  const destinationStation = typeof destination === 'string' ? stationFor(destination) : undefined;
  const o = typeof origin === 'string' ? resolveStation(origin) : origin;
  const d = typeof destination === 'string' ? resolveStation(destination) : destination;
  const g = buildGraph(options.network);
  const path = dijkstra(g, ...snapEnds(g, o, d, options.maxSnapDistanceKm), constraintsOf(options));
  if (!path) throw new NoRouteError();
  const feature = decorate(g, path, options);
  const c = feature.geometry.coordinates;
  feature.properties.originSnapKm = distKm(o, c[0]);
  feature.properties.destinationSnapKm = distKm(d, c[c.length - 1]);
  if (originStation) feature.properties.originStation = originStation.name;
  if (destinationStation) feature.properties.destinationStation = destinationStation.name;
  return feature;
}

/**
 * CDN copies of the network data (this repo at the `networks-v1` tag, via
 * jsDelivr) for browsers/edge runtimes that would rather `loadNetwork(url)` on
 * demand than install a `@railroute-ts/<region>` package.
 */
export const NETWORK_URLS = {
  europe: 'https://cdn.jsdelivr.net/gh/openfreightroutes/railroutes@networks-v1/railroute-ts/src/networks/europe-v0.json',
  india: 'https://cdn.jsdelivr.net/gh/openfreightroutes/railroutes@networks-v1/railroute-ts/src/networks/india-v0.json',
  /** FRA/BTS North American Rail Network main sub-network (US, Canada, Mexico). Public domain. */
  northAmerica: 'https://cdn.jsdelivr.net/gh/openfreightroutes/railroutes@networks-v1/railroute-ts/src/networks/north-america-v0.json',
  china: 'https://cdn.jsdelivr.net/gh/openfreightroutes/railroutes@networks-v1/railroute-ts/src/networks/china-v0.json',
  corridor: 'https://cdn.jsdelivr.net/gh/openfreightroutes/railroutes@networks-v1/railroute-ts/src/networks/corridor-v0.json',
} as const;

export interface MergeNetworksOptions {
  /** Connect a dead end in one network to the nearest node of another network within this many km. Default 2. */
  bridgeKm?: number;
}

/**
 * Combine several networks (e.g. `@railroute-ts/china` + `@railroute-ts/cis` +
 * `@railroute-ts/europe`) into one routable graph. Networks built from the same
 * OSM source share node coordinates at their borders and join automatically;
 * where they do not, dead ends within `bridgeKm` of another network get a short
 * connector edge (`properties.connector: true`). Dead ends inside a single
 * network are never bridged — that is the pipeline's responsibility.
 */
export function mergeNetworks(networks: RailNetwork[], options: MergeNetworksOptions = {}): RailNetwork {
  const bridgeKm = options.bridgeKm ?? 2;
  const key = (c: Position) => `${c[0]},${c[1]}`;
  type Node = { c: Position; deg: number };
  const perNet = networks.map((n) => {
    const nodes = new Map<string, Node>();
    for (const f of n.features) {
      const cs = f.geometry.coordinates;
      for (const c of [cs[0], cs[cs.length - 1]]) {
        const k = key(c);
        const node = nodes.get(k) ?? { c, deg: 0 };
        node.deg++;
        nodes.set(k, node);
      }
    }
    return nodes;
  });
  const connectors: RailNetwork['features'] = [];
  if (networks.length > 1 && bridgeKm > 0) {
    const cell = bridgeKm / 111.32;
    const grids = perNet.map((nodes) => {
      const g = new Map<string, Position[]>();
      for (const { c } of nodes.values()) {
        const gk = `${Math.floor(c[0] / cell)},${Math.floor(c[1] / cell)}`;
        (g.get(gk) ?? g.set(gk, []).get(gk)!).push(c);
      }
      return g;
    });
    const seen = new Set<string>();
    for (let i = 0; i < networks.length; i++) {
      for (const { c, deg } of perNet[i].values()) {
        if (deg !== 1) continue;
        let best: { d: number; c: Position } | null = null;
        for (let j = 0; j < networks.length; j++) {
          if (j === i) continue;
          const gx = Math.floor(c[0] / cell), gy = Math.floor(c[1] / cell);
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            for (const m of grids[j].get(`${gx + dx},${gy + dy}`) ?? []) {
              const d = distKm(c, m);
              if (d <= bridgeKm && (!best || d < best.d)) best = { d, c: m };
            }
          }
        }
        if (!best) continue;
        const id = [key(c), key(best.c)].sort().join('|');
        if (seen.has(id)) continue;
        seen.add(id);
        connectors.push({
          type: 'Feature',
          properties: { km: Math.round(best.d * 1000) / 1000, connector: true },
          geometry: { type: 'LineString', coordinates: [c, best.c] },
        });
      }
    }
  }
  const features = [...networks.flatMap((n) => n.features), ...connectors];
  const metas = networks.map((n) => n.metadata).filter((m): m is NonNullable<typeof m> => !!m);
  const metadata = metas.length
    ? {
        name: metas.map((m) => m.name).join('+'),
        source: [...new Set(metas.map((m) => m.source))].join('+'),
        license: [...new Set(metas.map((m) => m.license))].join('; '),
        builtAt: metas.map((m) => m.builtAt).sort()[metas.length - 1],
        bbox: [
          Math.min(...metas.map((m) => m.bbox[0])), Math.min(...metas.map((m) => m.bbox[1])),
          Math.max(...metas.map((m) => m.bbox[2])), Math.max(...metas.map((m) => m.bbox[3])),
        ] as [number, number, number, number],
        edges: features.length,
        km: Math.round(metas.reduce((a, m) => a + m.km, 0) + connectors.reduce((a, f) => a + (f.properties.km as number), 0)),
      }
    : undefined;
  return { type: 'FeatureCollection', metadata, features };
}

/** Fetch a rail network (GeoJSON FeatureCollection of LineStrings) at runtime. */
export async function loadNetwork(url: string): Promise<RailNetwork> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`loadNetwork: ${url} responded ${res.status} ${res.statusText}`.trim());
  }
  const data = (await res.json()) as RailNetwork;
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    throw new Error('loadNetwork: payload is not a GeoJSON FeatureCollection');
  }
  return data;
}

export interface RailRouteAlternativesOptions extends RailRouteOptions {
  /** Number of routes to return (baseline + up to k-1 alternatives). Default 3. */
  k?: number;
}

const MIN_NEW_SHARE = 0.2;
const SURCHARGE_STEP = 0.1; // added along a line each time a search uses it
const MAX_SEARCHES = 12; // the last one finds ways round up to about twice as long
const CELL_DEG = 0.01; // about 1 km

/**
 * The shortest route, then up to k-1 alternatives sorted by length. Each one runs
 * at least 20 % of its length away from the routes before it; the other track of
 * the same line does not count. Returns fewer when there are no more ways round
 * within about twice the length.
 */
export function railRouteAlternatives(
  origin: Position | string,
  destination: Position | string,
  options: RailRouteAlternativesOptions,
): RailRouteFeature[] {
  const k = options.k ?? 3;
  const base = constraintsOf(options);
  const o = typeof origin === 'string' ? resolveStation(origin) : origin;
  const d = typeof destination === 'string' ? resolveStation(destination) : destination;
  const g = buildGraph(options.network);
  const [from, to] = snapEnds(g, o, d, options.maxSnapDistanceKm);

  const found: RailRouteFeature[] = [];
  const surcharge = new Map<string, number>();
  const taken = new Set<string>(); // nodes beside a route in `found`
  for (let search = 0; search < MAX_SEARCHES; search++) {
    const path = dijkstra(g, from, to, { ...base, surcharge });
    if (!path) throw new NoRouteError();
    let trackKm = 0, newKm = 0;
    const cells = new Set<number>();
    for (let i = 0; i < path.length - 1; i++) {
      const u = path[i], v = path[i + 1];
      const a = g.coord.get(u)!, b = g.coord.get(v)!;
      const km = distKm(a, b);
      trackKm += km;
      if (!taken.has(u) || !taken.has(v)) newKm += km;
      const steps = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / CELL_DEG);
      for (let s = 0; s <= steps; s++) {
        const x = Math.floor((a[0] + ((b[0] - a[0]) * s) / steps) / CELL_DEG);
        const y = Math.floor((a[1] + ((b[1] - a[1]) * s) / steps) / CELL_DEG);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) cells.add((x + dx) * 100_000 + y + dy);
      }
    }
    const isNew = !found.length || newKm > trackKm * MIN_NEW_SHARE;
    if (isNew) found.push(decorate(g, path, options));
    if (found.length >= k) break;
    for (const [node, c] of g.coord) {
      if (!cells.has(Math.floor(c[0] / CELL_DEG) * 100_000 + Math.floor(c[1] / CELL_DEG))) continue;
      surcharge.set(node, (surcharge.get(node) ?? 0) + SURCHARGE_STEP);
      if (isNew) taken.add(node);
    }
  }

  const [best, ...others] = found;
  return [best, ...others.sort((a, b) => a.properties.length - b.properties.length)];
}

/**
 * Multi-leg itinerary: routes through every waypoint in order and returns one
 * continuous Feature with per-leg distances in properties.legs.
 */
export function railRouteMulti(
  points: Array<Position | string>,
  options: RailRouteOptions,
): RailRouteFeature {
  if (points.length < 2) throw new Error('railRouteMulti needs at least two points');
  const legs: number[] = [];
  const coordinates: Position[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const leg = railRoute(points[i], points[i + 1], options);
    legs.push(leg.properties.length);
    total += leg.properties.length;
    const c = leg.geometry.coordinates;
    const last = coordinates[coordinates.length - 1];
    coordinates.push(...(last && key(last) === key(c[0]) ? c.slice(1) : c));
  }
  const properties: RailRouteFeature['properties'] = {
    length: total,
    units: 'kilometers',
    legs,
  };
  if (options.speedKmh) properties.durationHours = total / options.speedKmh;
  return { type: 'Feature', properties, geometry: { type: 'LineString', coordinates } };
}
