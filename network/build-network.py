#!/usr/bin/env python3
"""Pipeline v2: raw Overpass ways -> compact edge-level network GeoJSON.

- splits ways at junctions, keeps the giant connected component
- carries gauge / electrified / highspeed onto edges; chain contraction only merges
  edges whose properties match
- stitches train-ferry ways (route=ferry + railway=ferry) into the network
  by connecting their endpoints to the nearest rail node
Usage: build-network.py RAW.json OUT.json [FERRIES.json|-] [regions/NAME.json] [CANDIDATES.json]
The optional region config adds a `metadata` block (source, license, bbox…).
CANDIDATES.json (from fetch-candidates.py: railway=rail ways with no usage/service)
are admitted only where a connected chain of them joins two different mainline
components — i.e. it closes an OSM tagging gap. Everything else in it is ignored.
"""
import heapq, json, math, os, sys, datetime
from collections import Counter, defaultdict
sys.setrecursionlimit(100000)

SRC, OUT = sys.argv[1], sys.argv[2]
FERRIES = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != '-' else None
REGION = json.load(open(sys.argv[4])) if len(sys.argv) > 4 and sys.argv[4] != '-' else None
CANDIDATES = sys.argv[5] if len(sys.argv) > 5 else None
MAX_PASS = int(os.environ.get('MAX_PASS', 3))  # benchmark only: 0 = no stitching, 2 = without pass 3

def dist_km(a, b):
    dx = (b[0]-a[0]) * math.cos(math.radians((a[1]+b[1])/2)) * 111.32
    return math.hypot(dx, (b[1]-a[1]) * 111.32)

def length_km(pts):
    return sum(dist_km(a, b) for a, b in zip(pts, pts[1:]))

def rdp(pts, eps):
    if len(pts) < 3: return pts
    def perp(p,a,b):
        if a==b: return math.hypot(p[0]-a[0],p[1]-a[1])
        t=max(0,min(1,((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/((b[0]-a[0])**2+(b[1]-a[1])**2)))
        return math.hypot(p[0]-(a[0]+t*(b[0]-a[0])), p[1]-(a[1]+t*(b[1]-a[1])))
    dmax,idx=0,0
    for i in range(1,len(pts)-1):
        dd=perp(pts[i],pts[0],pts[-1])
        if dd>dmax: dmax,idx=dd,i
    if dmax>eps: return rdp(pts[:idx+1],eps)[:-1]+rdp(pts[idx:],eps)
    return [pts[0],pts[-1]]

def way_props(tags):
    gauge = ';'.join(sorted({g.strip() for g in (tags.get('gauge') or '').split(';') if g.strip()})) or None
    e = tags.get('electrified')
    electrified = None if e is None else (e not in ('no', 'none'))
    highspeed = tags.get('highspeed') == 'yes'
    return gauge, electrified, highspeed

def way_is_ferry(tags):
    # NARN NET='F' arcs arrive pre-stitched with ferry=yes (no separate ferries file)
    return tags.get('ferry') == 'yes' or tags.get('route') == 'ferry'

d = json.load(open(SRC))
ways = [w for w in d['elements'] if w.get('geometry') and w.get('nodes')]

use = defaultdict(int)
for w in ways:
    for n in w['nodes']: use[n] += 1
    use[w['nodes'][0]] += 1; use[w['nodes'][-1]] += 1

# edges: (a, b, coords, gauge, electrified, highspeed[, ferry])
edges = []
for w in ways:
    gauge, elec, hs = way_props(w.get('tags', {}))
    fer = way_is_ferry(w.get('tags', {}))
    seg_n, seg_c = [], []
    for nid, g in zip(w['nodes'], w['geometry']):
        c = [round(g['lon'],4), round(g['lat'],4)]
        seg_n.append(nid); seg_c.append(c)
        if use[nid] > 1 and len(seg_n) > 1:
            edges.append((seg_n[0], seg_n[-1], seg_c, gauge, elec, hs, fer))
            seg_n, seg_c = [nid], [c]
    if len(seg_n) > 1:
        edges.append((seg_n[0], seg_n[-1], seg_c, gauge, elec, hs, fer))

# train ferries: stitch BEFORE the component filter so islands (Sicily,
# Scandinavia-via-ferry) join the main component through the ferry edges.
if FERRIES:
    # only nodes that are edge endpoints (junctions / way ends) exist in the
    # edge graph — stitching to an intermediate node would leave the ferry
    # in its own component.
    all_coord = {}
    for w in ways:
        for nid, g in zip(w['nodes'], w['geometry']):
            if use[nid] > 1:
                all_coord[nid] = [round(g['lon'],4), round(g['lat'],4)]
    items = list(all_coord.items())
    def nearest(p):
        best, bd = None, 1e9
        for nid, c in items:
            dd = dist_km(c, p)
            if dd < bd: bd, best = dd, nid
        return best, bd
    fd = json.load(open(FERRIES))
    fnum = 0
    stitched = 0
    for w in fd.get('elements', []):
        if not w.get('geometry'): continue
        coords = [[round(g['lon'],4), round(g['lat'],4)] for g in w['geometry']]
        ends = []
        ok = True
        for endpoint in (coords[0], coords[-1]):
            nid, dd = nearest(endpoint)
            if dd > 10: ok = False; break
            ends.append((nid, dd, endpoint))
        if not ok: continue
        fa, fb = f"ferry{fnum}a", f"ferry{fnum}b"; fnum += 1
        # connectors rail-node -> berth (plain track), then the ferry edge itself
        for fn, (nid, dd, endpoint) in zip((fa, fb), ends):
            edges.append((nid, fn, [all_coord[nid], endpoint], None, None, False))
        edges.append((fa, fb, coords, None, None, False, True))
        stitched += 1
    print(f"ferries stitched: {stitched}")

# ---- candidate gap-fillers (untagged mainline) ---------------------------------
# A chain of untagged railway=rail ways is admitted only if it touches (shares a
# node id with, or ends within 50 m of) two DIFFERENT mainline components.
if CANDIDATES:
    cd = json.load(open(CANDIDATES))
    cways = [w for w in cd['elements'] if w.get('geometry') and w.get('nodes')]
    # mainline components by node id (pre-stitch; touching pieces get merged later anyway)
    madj = defaultdict(set)
    for a, b, *_ in edges: madj[a].add(b); madj[b].add(a)
    mcomp = {}
    for s0 in madj:
        if s0 in mcomp: continue
        st = [s0]; cid = s0
        while st:
            u = st.pop()
            if u in mcomp: continue
            mcomp[u] = cid; st.extend(madj[u])
    # coordinate index of mainline nodes for the "within 50 m" case
    mcoord = {}
    for a, b, coords, *_ in edges: mcoord[a] = coords[0]; mcoord[b] = coords[-1]
    ccell = 0.05 / 111.32
    mgrid2 = defaultdict(list)
    for n, c in mcoord.items(): mgrid2[(int(c[0] / ccell), int(c[1] / ccell))].append(n)
    def touching_main(nid, c):
        if nid in mcomp: return mcomp[nid]
        gx, gy = int(c[0] / ccell), int(c[1] / ccell)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for m in mgrid2.get((gx + dx, gy + dy), ()):
                    if dist_km(c, mcoord[m]) <= 0.05: return mcomp.get(m)
        return None
    # candidate chains (connected via shared node ids among candidates)
    cadj = defaultdict(set); cnode_coord = {}
    for w in cways:
        ns = w['nodes']
        for a, b in zip(ns, ns[1:]): cadj[a].add(b); cadj[b].add(a)
        for n, g in zip(ns, w['geometry']): cnode_coord[n] = [round(g['lon'], 4), round(g['lat'], 4)]
    cseen = {}; chains = []
    for s0 in cadj:
        if s0 in cseen: continue
        st = [s0]; chain = set()
        while st:
            u = st.pop()
            if u in cseen: continue
            cseen[u] = len(chains); chain.add(u); st.extend(cadj[u])
        chains.append(chain)
    keep_chain = set()
    for i, chain in enumerate(chains):
        touched = set()
        for n in chain:
            t = touching_main(n, cnode_coord[n])
            if t is not None: touched.add(t)
            if len(touched) >= 2: keep_chain.add(i); break
    admitted = [w for w in cways if cseen.get(w['nodes'][0]) in keep_chain]
    print(f"candidates: {len(cways)} untagged ways in {len(chains)} chains; admitted {len(admitted)} ways from {len(keep_chain)} gap-closing chains")
    for w in admitted:
        for n in w['nodes']: use[n] += 1
        use[w['nodes'][0]] += 1; use[w['nodes'][-1]] += 1
    for w in admitted:
        gauge, elec, hs = way_props(w.get('tags', {}))
        seg_n, seg_c = [], []
        for nid, g in zip(w['nodes'], w['geometry']):
            c = [round(g['lon'], 4), round(g['lat'], 4)]
            seg_n.append(nid); seg_c.append(c)
            if use[nid] > 1 and len(seg_n) > 1:
                edges.append((seg_n[0], seg_n[-1], seg_c, gauge, elec, hs, False)); seg_n, seg_c = [nid], [c]
        if len(seg_n) > 1: edges.append((seg_n[0], seg_n[-1], seg_c, gauge, elec, hs, False))

# ---- stitch tagging gaps ------------------------------------------------------
# OSM mainline is frequently broken into pieces that touch (or nearly touch)
# without sharing a node id: a way end 5 m from another way's end, or a short
# untagged segment. Left alone, the giant-component filter silently drops whole
# regions (India: Mumbai, Kerala, Bangalore; 520 components). Two passes:
#   1. merge edge-graph nodes closer than MERGE_KM (same physical point)
#   2. bridge remaining components to the main one with a connector edge when a
#      dead-end node lies within BRIDGE_KM of the main component (a missing link)
MERGE_KM, BRIDGE_KM, MIN_COMP_EDGES = 0.05, 2.0, 5

node_coord = {}
for a, b, coords, *_ in edges:
    node_coord[a] = coords[0]; node_coord[b] = coords[-1]

def rewire(edge, a2, b2):
    """Re-point an edge at new endpoint node ids AND snap its geometry ends to them,
    otherwise the emitted GeoJSON (which is keyed by coordinates downstream) stays split."""
    a, b, coords, *rest = edge
    coords = [node_coord[a2]] + coords[1:-1] + [node_coord[b2]] if len(coords) > 1 else [node_coord[a2], node_coord[b2]]
    return (a2, b2, coords, *rest)

def components(edge_list):
    adj = defaultdict(set)
    for a, b, *_ in edge_list:
        adj[a].add(b); adj[b].add(a)
    seen = set(); comps = []
    for start in adj:
        if start in seen: continue
        comp, stack = set(), [start]
        while stack:
            u = stack.pop()
            if u in seen: continue
            seen.add(u); comp.add(u)
            stack.extend(adj[u] - seen)
        comps.append(comp)
    return comps

# pass 1: coordinate merge — ONLY across different components and only when one
# side is a dead end. Merging every close pair would fuse parallel tracks of a
# double-track line (4–10 m apart) into junctions and defeat chain contraction.
comps = components(edges)
comp_of = {}
for i, c in enumerate(comps):
    for n in c: comp_of[n] = i
cparent = list(range(len(comps)))
def cfind(x):
    while cparent[x] != x:
        cparent[x] = cparent[cparent[x]]; x = cparent[x]
    return x
deg = defaultdict(int)
for a, b, *_ in edges:
    deg[a] += 1; deg[b] += 1
cell = MERGE_KM / 111.32
grid = defaultdict(list)
for n, c in node_coord.items():
    grid[(int(c[0] / cell), int(c[1] / cell))].append(n)
parent = {n: n for n in node_coord}
def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
merged_nodes = 0
for (gx, gy), ns in grid.items() if MAX_PASS else ():
    for n in ns:
        if deg[n] != 1: continue
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for m in grid.get((gx + dx, gy + dy), ()):
                    if m == n or cfind(comp_of[n]) == cfind(comp_of[m]): continue
                    if dist_km(node_coord[n], node_coord[m]) <= MERGE_KM:
                        parent[find(n)] = find(m)
                        cparent[cfind(comp_of[n])] = cfind(comp_of[m])
                        merged_nodes += 1
edges = [rewire(e, find(e[0]), find(e[1])) for e in edges if find(e[0]) != find(e[1])]
print(f"stitch pass 1: merged {merged_nodes} touching dead-ends across {len(comps)} components")

# pass 2: bridge components to the main one
bridged = 0
while True:
    comps = components(edges)
    comps.sort(key=len, reverse=True)
    main = comps[0]
    deg = defaultdict(int)
    for a, b, *_ in edges:
        deg[a] += 1; deg[b] += 1
    bcell = BRIDGE_KM / 111.32
    mgrid = defaultdict(list)
    for n in main:
        c = node_coord[n]; mgrid[(int(c[0] / bcell), int(c[1] / bcell))].append(n)
    new_edges, remap = [], {}
    for comp in comps[1:] if MAX_PASS else ():
        if len(comp) < MIN_COMP_EDGES: continue
        best = (BRIDGE_KM, None, None)
        for n in comp:
            if deg[n] != 1: continue
            c = node_coord[n]; gx, gy = int(c[0] / bcell), int(c[1] / bcell)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for m in mgrid.get((gx + dx, gy + dy), ()):
                        dd = dist_km(c, node_coord[m])
                        if dd < best[0]: best = (dd, n, m)
        if best[1] is not None:
            dd, n, m = best
            if dd <= MERGE_KM:
                remap[n] = m            # (near-)coincident: fuse the nodes, a 0 km edge would be dropped at emit
            else:
                new_edges.append((n, m, [node_coord[n], node_coord[m]], None, None, False))
    if not new_edges and not remap: break
    if remap:
        edges = [rewire(e, remap.get(e[0], e[0]), remap.get(e[1], e[1])) for e in edges
                 if remap.get(e[0], e[0]) != remap.get(e[1], e[1])]
    edges.extend(new_edges); bridged += len(new_edges) + len(remap)
print(f"stitch pass 2: bridged {bridged} components (gap ≤ {BRIDGE_KM} km); "
      f"{len(comps)} components remain, main has {len(main)} nodes")
kept = [e for e in edges if e[0] in main]

# pass 3: repair breaks INSIDE the main component. Passes 1-2 only see a break when it
# splits the network in two; if any detour still links both sides (Pune-Solapur: 910 km
# around a 263 km line) it stays hidden. Join a dead end to a nearby node when the
# way round by rail is far longer than the gap. Across more than MERGE_KM both ends must
# be dead ends that point at each other, or facing city termini would be joined.
# Where both tracks stop, the facing end wins if under SHORT_BREAK_KM farther than the other track.
MIN_DETOUR_KM, DETOUR_FACTOR, MAX_ANGLE, SHORT_BREAK_KM = 5.0, 10, 35, 0.2
adj = defaultdict(list); gauges = defaultdict(set); heading = {}
for a, b, coords, gauge, *_ in kept:
    km = length_km(coords)
    adj[a].append((b, km)); adj[b].append((a, km))
    if gauge: gauges[a].update(gauge.split(';')); gauges[b].update(gauge.split(';'))
    for n, back in ((a, coords), (b, coords[::-1])):
        if deg[n] != 1: continue
        end = back[0]
        p = next((c for c in back if dist_km(c, end) >= 0.1), back[-1])
        heading[n] = math.atan2(end[1]-p[1], (end[0]-p[0]) * math.cos(math.radians(end[1])))
def off_course(n, m):
    a, b = node_coord[n], node_coord[m]
    t = math.atan2(b[1]-a[1], (b[0]-a[0]) * math.cos(math.radians(a[1]))) - heading[n]
    return abs(math.degrees(math.atan2(math.sin(t), math.cos(t))))
rgrid = defaultdict(list)
for n in adj:
    c = node_coord[n]; rgrid[(int(c[0] / bcell), int(c[1] / bcell))].append(n)
done = {}
for n in heading if MAX_PASS >= 3 else ():
    c = node_coord[n]; gx, gy = int(c[0] / bcell), int(c[1] / bcell); near = []
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for m in rgrid.get((gx + dx, gy + dy), ()):
                gap = dist_km(c, node_coord[m])
                if m == n or gap > BRIDGE_KM or (gauges[n] and gauges[m] and not gauges[n] & gauges[m]): continue
                beside = m in heading and math.cos(heading[n] - heading[m]) > 0
                if gap <= MERGE_KM or (m in heading and off_course(n, m) <= MAX_ANGLE and off_course(m, n) <= MAX_ANGLE): near.append((gap, beside, m))
    if not near: continue
    limit = max(MIN_DETOUR_KM, DETOUR_FACTOR * max(near)[0])
    reach, heap = {}, [(0, 0, n)]; tick = 0
    while heap:
        km, _, u = heapq.heappop(heap)
        if u in reach: continue
        reach[u] = km
        for v, w in adj[u]:
            if v not in reach and km + w <= limit: tick += 1; heapq.heappush(heap, (km + w, tick, v))
    for gap, _, m in sorted(near, key=lambda x: x[0] + SHORT_BREAK_KM * x[1]):
        if reach.get(m, limit) >= max(MIN_DETOUR_KM, DETOUR_FACTOR * gap):
            if (m, n) not in done: done[n, m] = gap
            break
for (n, m), gap in done.items():
    if gap > MERGE_KM: kept.append((n, m, [node_coord[n], node_coord[m]], None, None, False))
    else: parent[find(n)] = find(m)
kept = [rewire(e, find(e[0]), find(e[1])) for e in kept if find(e[0]) != find(e[1])]
if os.environ.get('REPAIRS_OUT'):
    json.dump([[*node_coord[n], *node_coord[m], round(gap, 4)] for (n, m), gap in done.items()], open(os.environ['REPAIRS_OUT'], 'w'))
print(f"stitch pass 3: repaired {len(done)} breaks inside the main network")

# contract degree-2 chains, but only across edges with IDENTICAL properties
deg = defaultdict(int)
for a, b, *_ in kept:
    deg[a] += 1; deg[b] += 1
by_node = defaultdict(list)
for i, (a, b, *_r) in enumerate(kept):
    by_node[a].append(i); by_node[b].append(i)
used = [False] * len(kept)
contracted = []
anchors = [n for n in deg if deg[n] != 2]
for start in anchors:
    for ei in by_node[start]:
        if used[ei]: continue
        a, b, coords, gauge, elec, hs = kept[ei][:6]
        if len(kept[ei]) > 6 and kept[ei][6]: continue
        used[ei] = True
        cur = b if a == start else a
        chain = coords if a == start else coords[::-1]
        while deg[cur] == 2:
            nxt = [j for j in by_node[cur] if not used[j]]
            if not nxt: break
            j = nxt[0]
            na, nb, nc, ng, ne, nh = kept[j][:6]
            if len(kept[j]) > 6 and kept[j][6]: break
            if (ng, ne, nh) != (gauge, elec, hs): break  # property change: keep edges separate
            used[j] = True
            seg = nc if na == cur else nc[::-1]
            chain = chain + seg[1:]
            cur = nb if na == cur else na
        contracted.append((start, cur, chain, gauge, elec, hs))
for i, e in enumerate(kept):
    if not used[i]:
        contracted.append(e)
kept = contracted

# under 200 m of a gauge that goes no further, between ends that share another, is a tagging slip (Irun-Hendaye)
MAX_SLIP_KM = 0.2
tracks = defaultdict(Counter)
for a, b, coords, gauge, *_ in kept:
    for g in gauge.split(';') if gauge else (): tracks[a][g] += 1; tracks[b][g] += 1
slips = 0
for i, (a, b, coords, gauge, *rest) in enumerate(kept):
    if not gauge or length_km(coords) > MAX_SLIP_KM: continue
    own = gauge.split(';')
    if any(tracks[n][g] > 1 for n in (a, b) for g in own): continue
    if (tracks[a].keys() & tracks[b].keys()) - set(own): kept[i] = (a, b, coords, None, *rest); slips += 1
print(f"gauge left out on {slips} mistagged pieces under {MAX_SLIP_KM} km")

feats = []
def emit(coords, gauge, elec, hs, ferry=False):
    simp = rdp(coords, 0.001)
    km = length_km(simp)
    if km == 0: return
    props = {"km": round(km, 3)}
    if gauge: props["gauge"] = gauge
    if elec is not None: props["electrified"] = elec
    if hs: props["highspeed"] = True
    if ferry: props["ferry"] = True
    feats.append({"type":"Feature","properties":props,
                  "geometry":{"type":"LineString","coordinates":simp}})

for e in kept:
    a, b, coords, gauge, elec, hs = e[:6]
    ferry = len(e) > 6 and e[6]
    emit(coords, gauge, elec, hs, ferry=ferry)

# sanity: the emitted network must be a single connected component
oadj = defaultdict(set)
for f in feats:
    c = f["geometry"]["coordinates"]; a, b = tuple(c[0]), tuple(c[-1]); oadj[a].add(b); oadj[b].add(a)
oseen, ocomps = set(), 0
for s0 in oadj:
    if s0 in oseen: continue
    ocomps += 1; st = [s0]
    while st:
        u = st.pop()
        if u in oseen: continue
        oseen.add(u); st.extend(oadj[u] - oseen)
if ocomps != 1:
    sys.exit(f"ERROR: output has {ocomps} connected components (expected 1) — check stitching")

fc = {"type":"FeatureCollection","features":feats}
if REGION:
    lats = [c[1] for f in feats for c in f["geometry"]["coordinates"]]
    lons = [c[0] for f in feats for c in f["geometry"]["coordinates"]]
    fc["metadata"] = {
        "name": REGION["name"], "source": REGION["source"], "license": REGION["license"],
        "builtAt": datetime.date.today().isoformat(),
        "bbox": [round(min(lons),2), round(min(lats),2), round(max(lons),2), round(max(lats),2)],
        "edges": len(feats), "km": round(sum(f["properties"]["km"] for f in feats)),
    }
out = json.dumps(fc, separators=(',',':'))
open(OUT,'w').write(out)
tagged = sum(1 for f in feats if 'gauge' in f['properties'])
hsr = sum(1 for f in feats if 'highspeed' in f['properties'])
print(f"edges: {len(feats):,} ({tagged:,} with gauge, {hsr:,} highspeed); size: {len(out)/1e6:.2f} MB")
