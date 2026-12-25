#!/usr/bin/env python3
"""Pack stations within about 1 km of raw mainline track, so every build is tested on the same fair list.
Usage: stations.py RAW.json packages/NAME/data/stations.json OUT.json"""
import json, sys
cells = set()
for w in json.load(open(sys.argv[1]))['elements']:
    for g in w.get('geometry') or []: cells.add((round(g['lon'], 2), round(g['lat'], 2)))
out = [{'name': s['name'], 'at': s['coord']} for s in json.load(open(sys.argv[2])) if (round(s['coord'][0], 2), round(s['coord'][1], 2)) in cells]
json.dump(out, open(sys.argv[3], 'w'), ensure_ascii=False)
print(sys.argv[3], len(out), 'stations')
