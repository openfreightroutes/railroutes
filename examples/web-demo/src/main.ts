import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/newsreader/opsz.css';
import { NoRouteError, railRoute, registerStations, resolveStation, SnapFailedError } from 'railroute-ts';
import type { RailNetwork, RailRouteFeature, Station } from 'railroute-ts';
import { feature } from 'topojson-client';
import landUrl from 'world-atlas/land-50m.json?url';

import BEFORE from './before.json';
import { buildTrack, fixRing, type LngLat, nearestOnLine, positionAt, type Track } from './geo.js';
import { type Preset, REGIONS, type RegionData, type RegionKey } from './regions.js';
import './style.css';

type Side = 'from' | 'to';
type Place = { coord: LngLat; name?: string };
type Example = (typeof BEFORE)[number];

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLORS = { sea: '#0a0c0e', land: '#15191c', coast: '#39424a', rail: '#7f8c95', route: '#ffa229', open: '#dfe5e9' };
const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors';
const CLOSE_KM = 1.5; // every track this close to the click is closed, so both tracks of a double line are
const MAX_SNAP_KM = 100;
const JOURNEY_MS = 12_000;
const JOURNEY_BAR = 84; // px at the foot of the map

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const sidebar = $('#sidebar');
const results = $('#results');
const hint = $('#hint');
const journey = $('#journey');
const play = $<HTMLButtonElement>('#play');
const scrub = $<HTMLInputElement>('#scrub');
const hour = $<HTMLOutputElement>('#hour');
const speed = $<HTMLInputElement>('#speed');
const reopen = $<HTMLButtonElement>('#reopen');
const inputs: Record<Side, HTMLInputElement> = { from: $('#from'), to: $('#to') };

const places: Partial<Record<Side, Place>> = {};
const pins: Partial<Record<Side, maplibregl.Marker>> = {};
let regionKey: RegionKey = 'europe';
let region: RegionData = { network: { type: 'FeatureCollection', features: [] }, stations: [] };
let closed: LngLat[] = [];
let closedMarkers: maplibregl.Marker[] = [];
let network: RailNetwork = region.network; // region.network without the closed lines
let open: RailRouteFeature | undefined; // the route with nothing closed
let example: Example | undefined;
let track: Track | undefined;
let train: maplibregl.Marker;
let share = 0;
let hours = 0;
let playing = !reducedMotion;
let drawFrame = 0;

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
const placeName = (p: Place) => p.name ?? `${p.coord[1].toFixed(2)}, ${p.coord[0].toFixed(2)}`;

let map: maplibregl.Map;
try {
  map = new maplibregl.Map({
    container: 'map',
    style: {
      version: 8,
      projection: { type: 'globe' },
      sources: {
        osm: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 19,
          attribution: OSM,
        },
      },
      layers: [
        { id: 'sea', type: 'background', paint: { 'background-color': COLORS.sea } },
        {
          id: 'osm',
          type: 'raster',
          source: 'osm',
          minzoom: 7,
          paint: {
            'raster-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 8.5, 0.8],
            // Min above max inverts the light street map into a dark one.
            'raster-brightness-min': 0.8,
            'raster-brightness-max': 0,
            'raster-saturation': -1,
          },
        },
      ],
    },
    center: [12, 48],
    zoom: 3.4,
    attributionControl: false,
  });
} catch (err) {
  sidebar.inert = false;
  sidebar.innerHTML = `<h1>The map can't start here.</h1>
    <p>It needs WebGL, which this browser has turned off or doesn't support. Try another browser, or turn on hardware acceleration.</p>`;
  throw err;
}
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');

const source = (id: string) => map.getSource<maplibregl.GeoJSONSource>(id)!;
const line = (coordinates: LngLat[] = []): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } });

async function loadRegion(key: RegionKey) {
  sidebar.inert = true;
  hint.hidden = false;
  hint.textContent = `Loading the ${REGIONS[key].label} rail network…`;
  try {
    region = await REGIONS[key].load();
  } catch {
    hint.textContent = `The ${REGIONS[key].label} network didn't load. Check your connection and try again.`;
    sidebar.inert = false;
    return false;
  }
  regionKey = key;
  registerStations(region.stations);
  for (const button of document.querySelectorAll<HTMLButtonElement>('#regions button')) {
    button.setAttribute('aria-pressed', String(button.dataset.region === key));
  }
  source('rail').setData(region.network);
  source('stations').setData({
    type: 'FeatureCollection',
    features: region.stations.map((s, i) => ({
      type: 'Feature',
      properties: { i },
      geometry: { type: 'Point', coordinates: s.coord },
    })),
  });
  $('#presets').replaceChildren(
    ...REGIONS[key].presets.map((p) => {
      const button = document.createElement('button');
      button.className = 'preset-btn';
      button.textContent = p.label;
      button.addEventListener('click', () => start(p));
      return button;
    }),
  );
  sidebar.inert = false;
  return true;
}

function start({ label, a, b }: Preset, ex?: Example) {
  const [from, to] = label.split(' → ');
  setClosed([]);
  setPlace('from', { coord: typeof a === 'string' ? resolveStation(a) : a, name: from });
  setPlace('to', { coord: typeof b === 'string' ? resolveStation(b) : b, name: to });
  example = ex;
  update(true);
}

function setPlace(side: Side, place: Place) {
  example = undefined;
  open = undefined;
  places[side] = place;
  inputs[side].value = placeName(place);
  const el = document.createElement('div');
  el.className = 'pin';
  el.setAttribute('aria-label', `${side === 'from' ? 'From' : 'To'}: ${placeName(place)}`);
  el.textContent = side === 'from' ? 'A' : 'B';
  if (place.name) {
    const name = document.createElement('span');
    name.textContent = place.name;
    el.appendChild(name);
  }
  pins[side]?.remove();
  const pin = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(place.coord).addTo(map);
  pin.on('dragend', () => {
    const { lng, lat } = pin.getLngLat().wrap();
    setPlace(side, { coord: [+lng.toFixed(4), +lat.toFixed(4)] });
    update(false);
  });
  pins[side] = pin;
}

function setClosed(points: LngLat[]) {
  example = undefined;
  closed = points;
  network = {
    ...region.network,
    features: region.network.features.filter((f) => !points.some((p) => nearestOnLine(p, f.geometry.coordinates).km < CLOSE_KM)),
  };
  closedMarkers.forEach((m) => m.remove());
  closedMarkers = points.map((p) => {
    const button = document.createElement('button');
    button.className = 'closed';
    button.textContent = 'Closed ×';
    button.title = 'Reopen this line';
    button.addEventListener('click', () => {
      setClosed(closed.filter((x) => x !== p));
      update(false);
    });
    return new maplibregl.Marker({ element: button }).setLngLat(p).addTo(map);
  });
  reopen.hidden = !points.length;
}

function update(moveCamera: boolean) {
  const { from, to } = places;
  hint.hidden = !!(from && to);
  hint.innerHTML = from ? 'Click again to set <strong>B</strong>' : 'Click the map to set <strong>A</strong>';
  writeUrl();
  if (!from || !to) {
    draw(undefined);
    results.innerHTML = '<p>Pick two stations, or click two places on the map.</p>';
    return;
  }
  try {
    open ??= railRoute(from.coord, to.coord, { maxSnapDistanceKm: MAX_SNAP_KM, network: region.network });
    const route = closed.length ? railRoute(from.coord, to.coord, { maxSnapDistanceKm: MAX_SNAP_KM, network }) : open;
    draw(route);
    showResults(route, open);
  } catch (err) {
    draw(undefined);
    results.innerHTML = '<div class="error-box"></div>';
    results.firstElementChild!.textContent = problem(err as Error);
  }
  if (moveCamera) showRoute();
}

function problem(err: Error): string {
  if (err instanceof SnapFailedError) {
    return `Pin ${err.endpoint === 'origin' ? 'A' : 'B'} is ${fmt(err.distanceKm)} km from the nearest track in this network. Move it, or choose another region.`;
  }
  if (err instanceof NoRouteError) {
    return open ? 'No way round is left. Reopen a line to let the train through.' : 'No track joins these two places in this network.';
  }
  return err.message;
}

function draw(route?: RailRouteFeature) {
  track = route && buildTrack(route.geometry.coordinates as LngLat[]);
  hours = (route?.properties.length ?? 0) / Number(speed.value);
  source('route').setData(line(track?.points));
  source('glow').setData(line(track?.points));
  source('compare').setData(line((example?.line ?? (closed.length ? open?.geometry.coordinates : undefined)) as LngLat[] | undefined));
  journey.hidden = !track;
  train.getElement().hidden = !track;
  moveTrain();
}

function bar(label: string, km: number, longest: number, cls = '') {
  return `<div class="bar-row"><span>${label}</span><b>${fmt(km)} km</b></div>
    <div class="bar ${cls}" style="width:${(100 * km) / longest}%"></div>`;
}

function showResults(route: RailRouteFeature, open: RailRouteFeature) {
  const p = route.properties;
  const extra = Math.round(p.length) - Math.round(open.properties.length);
  const longest = Math.max(p.length, open.properties.length, example?.km ?? 0);
  let headline = `${fmt(p.length)} km`;
  let note = 'Click the orange line to close it there.';
  let bars = '';
  if (closed.length) {
    headline = extra >= 1 ? `+${fmt(extra)} km` : 'No longer';
    note = extra >= 1 ? `further with ${closed.length > 1 ? 'those lines' : 'that line'} closed. Click the new route to close it too.` : 'The train finds a way of the same length.';
    bars = bar('This route', p.length, longest) + bar('With nothing closed', open.properties.length, longest, 'bar-open');
  } else if (example) {
    note = `The published distance is ${fmt(example.published)} km.`;
    bars = bar('Now', p.length, longest) + bar('Version 0.2.1, dashed on the map', example.km, longest, 'bar-old');
  }
  const facts = [`${hours < 10 ? hours.toFixed(1) : fmt(hours)} hours at ${speed.value} km/h without stops`];
  if (p.ferryKm) facts.push(`${fmt(p.ferryKm)} km by train ferry`);
  results.innerHTML = `<div class="headline">${headline}</div><p class="note">${note}</p>${bars}<p class="detail">${facts.join(', ')}.</p>`;
}

function showRoute() {
  const points = [...(track?.points ?? []), ...((example?.line ?? []) as LngLat[]), ...Object.values(places).map((p) => p.coord)];
  const bounds = points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(points[0], points[0]));
  const side = Math.min(90, map.getContainer().clientWidth / 8);
  map.fitBounds(bounds, { padding: { top: 60, left: side, right: side, bottom: JOURNEY_BAR + 30 }, duration: 1400, maxZoom: 9 });
  share = 0;
  moveTrain();
  if (reducedMotion) return;
  cancelAnimationFrame(drawFrame);
  const started = performance.now();
  const step = (now: number) => {
    const done = Math.min(1, (now - started) / 1400);
    map.setPaintProperty('route-line', 'line-gradient', ['step', ['line-progress'], COLORS.route, Math.max(done, 0.001), done < 1 ? 'rgba(0,0,0,0)' : COLORS.route]);
    if (done < 1) drawFrame = requestAnimationFrame(step);
  };
  drawFrame = requestAnimationFrame(step);
}

function moveTrain() {
  if (!track) return;
  const { at, heading } = positionAt(track, share);
  train.setLngLat(at).setRotation(heading);
  scrub.value = String(Math.round(share * 1000));
  const digits = hours < 10 ? 1 : 0;
  hour.textContent = `Hour ${(Math.min(share, 1) * hours).toFixed(digits)} of ${hours.toFixed(digits)}`;
  scrub.setAttribute('aria-valuetext', hour.textContent);
}

function setPlaying(on: boolean) {
  playing = on;
  play.setAttribute('aria-label', on ? 'Pause the train' : 'Run the train');
  play.dataset.state = on ? 'playing' : 'paused';
}

function writeUrl() {
  const q = new URLSearchParams({ region: regionKey });
  if (places.from) q.set('from', places.from.coord.join());
  if (places.to) q.set('to', places.to.coord.join());
  if (closed.length) q.set('closed', closed.map((c) => c.join()).join(';'));
  if (example) q.set('before', `${example.a}-${example.b}`);
  history.replaceState(null, '', `?${q}`.replace(/%2C/g, ',').replace(/%3B/g, ';'));
}

function readPoint(text: string | null): LngLat | undefined {
  if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(text ?? '')) return undefined;
  const [lon, lat] = text!.split(',').map(Number);
  return Math.abs(lon) <= 180 && Math.abs(lat) <= 90 ? [lon, lat] : undefined;
}

for (const side of ['from', 'to'] as const) {
  const input = inputs[side];
  const list = $<HTMLUListElement>(`#${side}-options`);
  let found: Station[] = [];
  let active = 0;
  const close = () => {
    list.hidden = true;
    found = [];
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const choose = (s: Station) => {
    close();
    setPlace(side, { coord: s.coord, name: s.name });
    update(true);
  };
  const highlight = () => {
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    input.setAttribute('aria-activedescendant', `${side}-option-${active}`);
    list.children[active].scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    if (!q) return close();
    const starts = region.stations.filter((s) => s.code.toLowerCase() === q || s.name.toLowerCase().startsWith(q));
    const contains = region.stations.filter((s) => s.name.toLowerCase().includes(q) && !starts.includes(s));
    starts.sort((a, b) => Number(b.code.toLowerCase() === q) - Number(a.code.toLowerCase() === q) || a.name.length - b.name.length);
    found = [...starts, ...contains].slice(0, 8);
    if (!found.length) return close();
    list.replaceChildren(
      ...found.map((s, i) => {
        const li = document.createElement('li');
        li.id = `${side}-option-${i}`;
        li.setAttribute('role', 'option');
        li.textContent = s.name;
        li.addEventListener('mousedown', (e) => {
          e.preventDefault(); // keep focus so the input's blur doesn't race the click
          choose(s);
        });
        return li;
      }),
    );
    active = 0;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return close();
    if (!found.length || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Enter') return choose(found[active]);
    active = (active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
    highlight();
  });
  input.addEventListener('blur', () => {
    close();
    const p = places[side];
    input.value = p ? placeName(p) : '';
  });
}

const near = (p: maplibregl.Point, px: number): [maplibregl.PointLike, maplibregl.PointLike] => [[p.x - px, p.y - px], [p.x + px, p.y + px]];

map.on('click', (e) => {
  // Pins and buttons sit on top of the map and handle their own clicks.
  if (sidebar.inert || e.originalEvent.target !== map.getCanvas()) return;
  const { lng, lat } = e.lngLat.wrap();
  const clicked: LngLat = [+lng.toFixed(4), +lat.toFixed(4)];
  if (track && map.queryRenderedFeatures(near(e.point, 8), { layers: ['route-line'] }).length) {
    const [lon, lat] = nearestOnLine(clicked, track.points).at;
    tip.remove();
    setClosed([...closed, [+lon.toFixed(4), +lat.toFixed(4)]]);
    return update(false);
  }
  const dot = map.queryRenderedFeatures(near(e.point, 5), { layers: ['stations'] })[0];
  const station = dot && region.stations[dot.properties.i];
  const place: Place = station ? { coord: station.coord, name: station.name } : { coord: clicked };
  if (!places.from || !places.to) {
    setPlace(places.from ? 'to' : 'from', place);
    return update(true);
  }
  const menu = document.createElement('div');
  menu.className = 'place-menu';
  const title = document.createElement('b');
  title.textContent = placeName(place);
  menu.appendChild(title);
  const popup = new maplibregl.Popup({ closeButton: false }).setLngLat(place.coord).setDOMContent(menu);
  const actions: [string, () => void][] = [
    ['Start here', () => setPlace('from', place)],
    ['Go here', () => setPlace('to', place)],
  ];
  if (map.queryRenderedFeatures(near(e.point, 5), { layers: ['rail'] }).length) actions.push(['Close this line', () => setClosed([...closed, clicked])]);
  for (const [label, act] of actions) {
    const button = document.createElement('button');
    button.textContent = label;
    button.addEventListener('click', () => {
      popup.remove();
      act();
      update(label !== 'Close this line');
    });
    menu.appendChild(button);
  }
  popup.addTo(map);
});

// MapLibre ends a marker drag on touchend only, so an interrupted touch would never finish.
map.on('touchcancel', () => map.fire('touchend'));

const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'station-tip' });
map.on('mousemove', (e) => {
  if (sidebar.inert) return;
  const onRoute = map.queryRenderedFeatures(near(e.point, 8), { layers: ['route-line'] }).length;
  const dot = !onRoute && map.queryRenderedFeatures(near(e.point, 4), { layers: ['stations'] })[0];
  map.getCanvas().style.cursor = onRoute || dot ? 'pointer' : '';
  const station = dot && region.stations[dot.properties.i];
  if (onRoute) tip.setLngLat(e.lngLat).setText('Close the line here').addTo(map);
  else if (station) tip.setLngLat(station.coord).setText(station.name).addTo(map);
  else tip.remove();
});

$('#regions').append(
  ...Object.entries(REGIONS).map(([key, { label }]) => {
    const button = document.createElement('button');
    button.className = 'preset-btn';
    button.dataset.region = key;
    button.textContent = label;
    button.addEventListener('click', async () => {
      if (button.ariaPressed === 'true' || (await loadRegion(key as RegionKey))) start(REGIONS[key as RegionKey].presets[0]);
    });
    return button;
  }),
);
$('#examples').append(
  ...BEFORE.map((ex) => {
    const button = document.createElement('button');
    button.className = 'example';
    button.innerHTML = `<span>${ex.label}</span><span><s>${ex.km}</s> <b>${ex.published} km</b></span>`;
    button.addEventListener('click', async () => {
      if (regionKey === 'india' || (await loadRegion('india'))) start(ex, ex);
    });
    return button;
  }),
);
$('#swap').addEventListener('click', () => {
  const { from, to } = places;
  if (!from || !to) return;
  setPlace('from', to);
  setPlace('to', from);
  update(true);
});
reopen.addEventListener('click', () => {
  setClosed([]);
  update(false);
});
speed.addEventListener('change', () => {
  speed.value = String(Math.min(350, Math.max(10, Number(speed.value) || 80)));
  update(false);
});
play.addEventListener('click', () => {
  if (share >= 1) share = 0;
  setPlaying(!playing);
});
scrub.addEventListener('input', () => {
  setPlaying(false);
  share = Number(scrub.value) / 1000;
  moveTrain();
});
$('#share').addEventListener('click', async () => {
  const button = $('#share');
  try {
    await navigator.clipboard.writeText(location.href);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy it from the address bar';
  }
  setTimeout(() => (button.textContent = 'Copy link'), 1800);
});

map.on('load', async () => {
  const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  for (const id of ['land', 'stations', 'compare']) map.addSource(id, { type: 'geojson', data: empty });
  map.addSource('rail', {
    type: 'geojson',
    data: empty,
    attribution: `${OSM}, FRA/BTS`,
  });
  // A wide blurred line spikes at every small bend, so the glow follows a smoother copy.
  map.addSource('glow', { type: 'geojson', data: empty, tolerance: 6 });
  map.addSource('route', { type: 'geojson', data: empty, lineMetrics: true });
  map.addLayer({ id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': COLORS.land, 'fill-outline-color': COLORS.coast } }, 'osm');
  map.addLayer({
    id: 'rail',
    type: 'line',
    source: 'rail',
    layout: round,
    paint: {
      'line-color': ['case', ['==', ['get', 'highspeed'], true], '#c9d6de', COLORS.rail],
      'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.5, 5, 1, 9, 2],
      'line-opacity': 0.75,
    },
  });
  map.addLayer({
    id: 'stations',
    type: 'circle',
    source: 'stations',
    minzoom: 6,
    paint: {
      'circle-color': COLORS.open,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 1.5, 10, 5],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.3, 8, 0.9],
    },
  });
  map.addLayer({ id: 'compare', type: 'line', source: 'compare', paint: { 'line-color': COLORS.open, 'line-width': 3, 'line-dasharray': [2, 1.6] } });
  map.addLayer({ id: 'route-glow', type: 'line', source: 'glow', layout: round, paint: { 'line-color': COLORS.route, 'line-width': 20, 'line-blur': 17, 'line-opacity': 0.5 } });
  map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: round, paint: { 'line-color': COLORS.route, 'line-width': 5 } });

  const el = document.createElement('div');
  el.className = 'train';
  el.hidden = true;
  el.innerHTML = '<svg viewBox="0 0 16 44" aria-hidden="true"><path d="M8 1C12 3 14 8 14 13V40Q14 43 11 43H5Q2 43 2 40V13C2 8 4 3 8 1Z"/><path class="cab" d="M5 11Q8 7 11 11V15H5Z"/></svg>';
  train = new maplibregl.Marker({ element: el, rotationAlignment: 'map' }).setLngLat([0, 0]).addTo(map);
  setPlaying(playing);

  fetch(landUrl)
    .then((r) => r.json())
    .then((topology) => {
      const land = feature(topology, topology.objects.land) as unknown as { features: { geometry: { coordinates: LngLat[][][] } }[] };
      source('land').setData({
        type: 'Feature',
        properties: {},
        geometry: { type: 'MultiPolygon', coordinates: land.features.flatMap((f) => f.geometry.coordinates.map((rings) => rings.map(fixRing))) },
      });
    })
    .catch(() => undefined); // the track alone still shows where everything is

  const q = new URLSearchParams(location.search);
  const asked = q.get('region') as RegionKey;
  const key = Object.hasOwn(REGIONS, asked) ? asked : 'europe';
  if (await loadRegion(key)) {
    const ex = key === 'india' ? BEFORE.find((x) => `${x.a}-${x.b}` === q.get('before')) : undefined;
    const ends = [readPoint(q.get('from')), readPoint(q.get('to'))];
    if (ends[0] && ends[1] && !ex) {
      for (const [i, side] of (['from', 'to'] as const).entries()) {
        const [lon, lat] = ends[i]!;
        setPlace(side, { coord: [lon, lat], name: region.stations.find((x) => x.coord[0] === lon && x.coord[1] === lat)?.name });
      }
      setClosed((q.get('closed') ?? '').split(';').map(readPoint).filter((p) => !!p).slice(0, 20));
      update(true);
    } else start(ex ?? REGIONS[key].presets[0], ex);
  }

  let last = performance.now();
  const run = (now: number) => {
    if (playing && track) {
      share += (now - last) / JOURNEY_MS;
      if (share > 1.08) share = 0; // a short stop before setting off again
      moveTrain();
    }
    last = now;
    requestAnimationFrame(run);
  };
  requestAnimationFrame(run);
});
