# Hidden breaks: why railway maps built from OpenStreetMap give wrong distances

_Draft, 25 December 2026. Not submitted. Author list, licence check and final numbers are open._

## Summary

OpenStreetMap (OSM) is the only open source of railway track for most of the world, but a map built from it
in the usual way gives wrong route lengths. We built routable railway maps for five regions and looked for the
causes. The known problem is that the network falls into separate pieces. We show two more that remain after the
pieces are joined: breaks inside the connected network, which stay unnoticed because a long way round still
exists, and stations tied to one track of a double line. A simple repair for hidden breaks shortens random
station-to-station routes by 3.9% to 11.4% on average in four OSM regions, and by nothing in North America,
where the source data already has correct connections. On 47 published distances along Indian trunk lines,
all steps together raise the number within 5% from 22 to 43.

## 1. Earlier work

Wandelt, Wang and Sun (2017) extracted a worldwide railway network from OSM. They found that it breaks into a few
large and many small pieces, joined pieces less than 100 m apart, and attached stations to track within 200 m.
They checked travel times for ten city pairs in each of four areas. They did not report a check of distances,
and their joining step only considers pairs of different pieces, so it cannot see a break inside one piece.

## 2. Data

| Region | Source | Pieces found | Track missed if only the largest piece is kept |
|---|---|---|---|
| India | OSM, `usage=main` | 520 | 24.1% |
| China | OSM, `usage=main` | 1,085 | 14.9% |
| Russia, Central Asia, Caucasus (CIS) | OSM, `usage=main` | 506 | 11.4% |
| Europe | OSM, `usage=main` | 677 | 5.6% |
| North America | FRA/BTS NARN | 90 | 0.4% |

"Missed" compares the largest piece with the network after step 1 below. The OSM data was fetched in September 2026.
North America comes from a government data set with its own connections, so it serves as a control.

## 3. Method

1. **Join separate pieces.** Merge a dead end with a node of another piece within 50 m; then link a dead end to
   the main piece across at most 2 km.
2. **Repair hidden breaks.** For each dead end in the main piece, find nearby nodes. If the way round by rail is at
   least 10 times the gap, and at least 5 km, the gap is treated as a break and closed. Beyond 50 m, both ends
   must be dead ends that point at each other within 35 degrees, so that facing city terminals are not joined.
   Track of different gauge is never joined.
3. **Let a station use any of its tracks.** A route may start or end on any track up to 1 km further away than the
   nearest one, if that saves more than twice the extra distance. Without this, a station on a double line can be
   tied to a track that only meets the other one at a distant junction.

Steps 1 and 2 change the map. Step 3 changes how the library starts and ends a journey.

## 4. Results

### 4.1 Hidden breaks

Random pairs of stations near main lines, same pairs before and after. Step 3 is applied on both sides, so the
change comes from step 2 alone.

| Region | Breaks repaired | Pairs with a route | Shorter by >5% | Shorter by >20% | Mean reduction (95% interval) |
|---|---|---|---|---|---|
| CIS | 427 | 339 | 46.3% | 23.3% | 11.4% ± 1.6 |
| Europe | 1,479 | 309 | 45.3% | 12.0% | 8.6% ± 1.4 |
| India | 335 | 807 | 33.2% | 9.2% | 6.1% ± 0.7 |
| China | 496 | 265 | 22.3% | 5.3% | 3.9% ± 0.9 |
| North America | 30 | 479 | 0.0% | 0.0% | 0.0% ± 0.0 |

One route of 2,199, in the CIS, became more than 1% longer. In China only 38% of pairs have a route, because the station list includes
places with no rail link to the main network, such as Taiwan.

Examples, again with step 3 on both sides: Pune to Solapur falls from 910 km to 260 km (published: 263 km), and
Shanghai to Chengdu from 2,151 km to 1,945 km.

### 4.2 Are the repairs real?

We took up to 150 repairs per region and asked whether OSM track of any label links the two ends.

| Region | Checked | Backed by OSM track |
|---|---|---|
| Europe | 130 | 94% |
| India | 150 | 93% |
| CIS | 150 | 93% |
| China | 150 | 93% |
| North America | 30 | 77% |

A repair that is not backed may still be real, because OSM can be broken at the same place. It may also be false.

### 4.3 Published distances, India

47 stretches between consecutive stations on seven trunk lines. Every stretch whose two stations have a position in
our data is included.

| Map | Station uses | Stretches with a route | Within 5% | Median error | Largest error |
|---|---|---|---|---|---|
| Largest piece only | nearest track | 39 | 20 | 4.5% | 350% |
| Step 1 (published map, version 0.2.1) | nearest track | 47 | 22 | 5.7% | 2,780% |
| Steps 1 and 2 | nearest track | 47 | 30 | 0.8% | 541% |
| Steps 1 and 3 | any track | 47 | 41 | 0.8% | 246% |
| Steps 1, 2 and 3 | any track | 47 | 43 | 0.6% | 138% |

On these trunk lines step 3 matters more than step 2: it corrects most stretches by itself, including Bengaluru to
Chennai (491 km to 358 km; published 361 km), which step 2 also corrects by itself. Two stretches need step 2:
Pune to Solapur (+246% without it) and Patna to Kiul (+30%).

The four that still fail: New Delhi to Hazrat Nizamuddin is only 7 km, where 1 km matters; Bhubaneswar to Khurda Road
(19 km) is off by 5.7%; Cuttack to Bhubaneswar (+138%) and Bhusaval to Kalyan (+50%) pass over track with no `usage`
label.

### 4.4 Track without a `usage` label

Some main-line track in OSM carries no `usage` label, so the usual query never fetches it. We fetched all such track
west of 82°E (32 tiles, 4,725 ways) and tested the 31 stretches of 4.3 that lie wholly in that area. The boundary
comes from the tile grid, not from the results. A chain of unlabelled track was added only where it joins two
separate pieces of the main network (970 ways).

| Map, all with steps 1 to 3 | Within 5% | Median error | Largest error |
|---|---|---|---|
| Labelled track only | 29 of 31 | 0.6% | 50% |
| + unlabelled track that closes a gap | 30 of 31 | 0.5% | 9% |
| + all unlabelled track | 30 of 31 | 0.7% | 9% |

The one that still fails is the 7 km stretch. Adding all unlabelled track is no more accurate here and nearly doubles
the number of edges (15,348 against 8,177).

## 5. Limits

- The Indian distances come from route tables in Wikipedia, most of which cite no official document. They must be
  replaced by, or checked against, Indian Railways figures before submission.
- The three rules for step 2 (10 times, 5 km, 35 degrees) were set once and not tuned, and no sensitivity test has
  been done. Bengaluru to Chennai was known to be wrong before the method was written.
- The 1 km allowance in step 3 was chosen after looking at failing Indian stretches, and it is a hard limit: at Mumbai
  CSMT the useful track is 1.03 km further away and is missed on the published map.
- Accuracy against published distances was measured for India only, and unlabelled track only for western and
  southern India, because the public OSM servers were overloaded.
- A shortest route is not always the route a train takes.

## 6. Reproducing

`network/benchmark/`: `stations.py` and `compare.mjs` (4.1), `verify-repairs.py` (4.2), `reference.mjs` with
`india-reference.json` (4.3). Maps for each step come from `network/build-network.py` with `MAX_PASS=0`, `2` or `3`.
The "nearest track" rows use the library before step 3 was added: pass its `index.js` to `reference.mjs`.

## Use of AI

An AI assistant (Claude) wrote the repair, ran the measurements and drafted this text. The author must check the
method, the numbers and the sources before submission.

## References

- S. Wandelt, Z. Wang, X. Sun. Worldwide Railway Skeleton Network: Extraction Methodology and Preliminary Analysis.
  IEEE Transactions on Intelligent Transportation Systems 18(8), 2017. doi:10.1109/TITS.2016.2632998
- OpenStreetMap contributors, ODbL 1.0.
- North American Rail Network, Federal Railroad Administration / Bureau of Transportation Statistics.
