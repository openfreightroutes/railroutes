#!/usr/bin/env python3
"""Check a sample of repaired breaks against every railway=rail way in OSM, whatever its label.
A repair counts as real if OSM track links its two ends within 1.6 x the gap + 0.4 km.
Usage: verify-repairs.py REPAIRS.json   (written by build-network.py when REPAIRS_OUT is set)"""
import collections, heapq, json, math, random, sys, time, urllib.parse, urllib.request
MIRRORS = ["https://overpass-api.de/api/interpreter", "https://lz4.overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
SAMPLE, BATCH, NEAR_KM = 150, 20, 0.025

def dist_km(a, b):
    return math.hypot((b[0]-a[0]) * math.cos(math.radians((a[1]+b[1])/2)), b[1]-a[1]) * 111.32

repairs = json.load(open(sys.argv[1]))  # [lon, lat, lon, lat, gap km]
random.seed(1)
sample = repairs if len(repairs) <= SAMPLE else random.sample(repairs, SAMPLE)
ways, checked = {}, []
for i in range(0, len(sample), BATCH):
    batch = sample[i:i+BATCH]
    q = '[out:json][timeout:50];(' + ''.join(
        f'way(around:{int(r[4]*500+300)},{(r[1]+r[3])/2:.5f},{(r[0]+r[2])/2:.5f})["railway"="rail"];' for r in batch) + ');out geom;'
    for attempt in range(4):
        try:
            req = urllib.request.Request(MIRRORS[attempt % 3], data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "railroutes-pipeline"})
            found = json.loads(urllib.request.urlopen(req, timeout=55).read())["elements"]
        except Exception as e:
            print(f"  failed: {e}", flush=True); time.sleep(4); continue
        for w in found: ways[w["id"]] = w
        checked += batch
        break
    time.sleep(1.5)

adj, pos, cells = collections.defaultdict(list), {}, collections.defaultdict(list)
for w in ways.values():
    pts = [(g["lon"], g["lat"]) for g in w["geometry"]]
    for n, p in zip(w["nodes"], pts): pos[n] = p
    for a, b in zip(w["nodes"], w["nodes"][1:]):
        km = dist_km(pos[a], pos[b]); adj[a].append((b, km)); adj[b].append((a, km))
for n, p in pos.items(): cells[round(p[0], 2), round(p[1], 2)].append(n)

unconfirmed = []
for r in checked:
    ends = []
    for p in ((r[0], r[1]), (r[2], r[3])):
        around = [n for dx in (-1, 0, 1) for dy in (-1, 0, 1) for n in cells[round(round(p[0], 2) + dx/100, 2), round(round(p[1], 2) + dy/100, 2)]]
        ends.append({n for n in around if dist_km(p, pos[n]) < NEAR_KM})
    heap, seen, linked = [(0, n) for n in ends[0]], set(), False
    while heap and not linked:
        km, u = heapq.heappop(heap)
        if u in seen: continue
        seen.add(u); linked = u in ends[1]
        for v, w in adj[u]:
            if km + w <= r[4] * 1.6 + 0.4: heapq.heappush(heap, (km + w, v))
    if not linked: unconfirmed.append(r)
print(f"{sys.argv[1]}: {len(repairs)} repairs, {len(checked)} checked, {len(checked) - len(unconfirmed)} backed by OSM track, {len(unconfirmed)} not")
for r in unconfirmed: print("  not backed:", r)
