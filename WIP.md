# railroutes — WIP / handoff

_Updated: 2026-12-26_

## Current state
- **2026-12-27 stations join the line beside them (branch `fix/snap-to-line`)**: `snap` only found track points, which can
  be tens of km apart (43 % of Indian stations on a line had none within 1 km). It now splits the segment beside the
  station for one query; the next query takes the split out. India: 47 of 47 stretches within 5 %, worst 3 %.
  Keep `OTHER_TRACK_KM` at 1: 0.5 or less loses a stretch and brings back long detours in China. Its price is that
  stations across a river can look joined (Howrah–BBD Bagh 0.5 km). Open: the lines at Majorda (Goa) are not joined
  in the India pack, so Cansaulim–Thivim is 1,070 km.
- **2026-12-27 all five packs rebuilt (merged in #26)**, nothing released: pass 3 hidden-break repair,
  both gauges of dual-gauge track, and India's untagged track (all 64 tiles). India is within 5 % on 44 of 47 stretches.
  Pass 3 now joins across a short break before joining the two tracks of a line to each other (it had cut the freight
  corridor at Asaoti); the limit of about 200 m keeps facing city termini apart (Liverpool Street–Cannon Street).
  Before submitting the paper, measure its tables again: they describe the 25 December build.
- **2026-12-26 demo redesign (branch `feat/demo-close-a-line`)**: click the route to close a line, before/after examples
  from 0.2.1 in `src/before.json`. When the accuracy fix is released, drop "not on npm yet" from `index.html`.
- **2026-12-26 `gaugeChanges` fixed (merged in #25)**: the map build kept only the
  first gauge of dual-gauge track (`1435;1668`), so Lisbon–Warsaw reported 11 changes. The build now keeps both and the
  library reads them: 1 on the rebuilt Europe pack. railroute-ts 0.2.1 cannot read the new tags, so at release raise the
  packs' `railroute-ts` minimum and put the new network files under a new git tag:
  never move `networks-v1`, which 0.2.1 loads from the CDN.
- **2026-12-26 `railRouteAlternatives` rewritten**: it returned the same route on the other track (three of 1,175 km, 19 s,
  Rotterdam–Genoa). Now it searches again with earlier lines 10 % dearer per pass and keeps routes at least 20 % new
  (1,175/1,197/1,250 km, under 1 s). About 1 % of alternatives still double back where the map lacks a crossover.
- **2026-12-25 accuracy work (merged in #22, nothing released)**: draft paper in
  `docs/paper/draft.md`, measurements in `network/benchmark/`. With 0.2.1 the India pack is within 5 % on only 22 of 47
  trunk stretches (NDLS–ALJN 590 km instead of 131). Three causes: stations tied to one track of a double line (fixed
  in the library: `snap` now returns every track within 1 km, 41/47 with the current pack), hidden breaks inside the
  main component (new pass 3 in `build-network.py`, 43/47), and untagged mainline (`fetch-candidates.py` now uses
  4° tiles and resumes; 44 of 64 India tiles done, all of 82°E and west, where it gives 30/31).
  Next: release railroute-ts and the packs (needs npm
  trusted publishing re-linked). Before submitting the paper: official distances instead of Wikipedia, literature search.
- **2026-10-19 moved to the openfreightroutes org**: repo is now `openfreightroutes/railroutes` (GitHub redirects the
  old URLs). Links, package.json repository/homepage and the network CDN URLs now use openfreightroutes; the old
  `gh/mayurrawte/railroutes@networks-v1` CDN path still serves the published 0.2.1. Demo is at
  https://openfreightroutes.github.io/railroutes/; mayurrawte.is-a.dev/railroutes redirects there (user-site page).
  npm trusted publishing still names `mayurrawte/railroutes` until re-linked to `openfreightroutes/railroutes`
  (workflow publish.yml, environment empty) — publish.yml fails until then. MCP name stays
  `io.github.mayurrawte/railroute`.
- **2026-09-03 SHIPPED (v0.2.1 release)**: railroute-ts 0.2.1 (sameGauge ±5 mm), @railroute-ts/cis 2026.9.0, @railroute-ts/mcp 0.2.0 all on npm; #14 closed. Details:
  `mergeNetworks(networks, {bridgeKm})` in core (tests green) joins packs and bridges border dead-ends.
  `packages/cis` = @railroute-ts/cis (RU tiled ×8 + KZ BY UA MD GE AM AZ UZ KG TJ TM via Overpass
  `area["ISO3166-1"=..]` — region config key `areas`; plain `tiles` still supported). First bbox-based build
  proved Chongqing→Duisburg with 2 gauge changes, but bbox packs drop neighbours' fragments (giant-component
  filter), hence the country-scoped refetch. Demo + MCP get 'cis' and 'eurasia' (merged) networks.
  `examples/multimodal/` (#14): 4 scripts, 3 verified (Shanghai→Rotterdam→Duisburg 19,965 km; Jebel Ali→Mundra→TKD
  2,845 km; Shanghai→LA→Chicago 14,302 km). `build-network.py` gained a CANDIDATES stage (untagged railway=rail
  chains admitted only if they join two mainline components) + `fetch-candidates.py` — for #17; India run pending.
  Overpass main instance is saturated today (504s); kumi/lz4 mirrors help.
- **2026-09-02 #16 stations for NA + China (packs → 2026.9.1, mcp → 0.1.1, UNPUBLISHED)**: NA = 638 Amtrak/VIA
  stations via OSM `network~Amtrak|VIA` (only 26 have ref:amtrak; `ref` is useless there), keyed by name.
  China = 9,326 heavy-rail stations via `name:en`, metro/light-rail filtered in build-stations.py. OSM names are
  transliterations ('Shanghai-Hongqiao', 'Shanghainan'). `fetch-stations.py` = stations-only refetch (nwr + center).
- **2026-09-02 demo region switcher (#15)**: examples/web-demo lazy-loads @railroute-ts/{india,north-america,china}
  (code-split chunks 2–4 MB, Europe stays in the main bundle), coverage outline from network.metadata.bbox,
  per-region presets (India presets use IR codes), ?region= URL state. vite build needs
  NODE_OPTIONS=--max-old-space-size=6144 (four multi-MB JSON modules). Issues #16–#19 filed for the rest.
- **2026-09-02 PUBLISHED**: railroute-ts@0.2.0, @railroute-ts/{europe,india,north-america,china}@2026.9.0,
  @railroute-ts/mcp@0.1.0 — all on npm (granular token w/ 2FA bypass, removed from ~/.npmrc afterwards; Mayur
  to revoke). GitHub release v0.2.0. MCP Registry: server.json description must be ≤ 100 chars.
  Next: trusted-publisher links for all 6 (then publish.yml is tokenless), post docs/launch/2026-09-promotion-kit.md.
- **2026-09-02 — monorepo split (uncommitted while writing)**: npm workspaces at repo root. `railroute-ts` core (0.4 MB compressed,
  corridor sample only) + `packages/{europe,india,north-america,china}` = `@railroute-ts/<region>` (version 2026.9.0,
  exports `<REGION>_NETWORK` [+ `_STATIONS`], `sideEffects:false`, peerDep railroute-ts). Stations NO LONGER self-register:
  `registerStations(EUROPE_STATIONS)`. Demo + MCP migrated. CI/publish/deploy workflows are root-workspace based;
  publish.yml is a 6-way matrix that skips versions already on npm. Publish order: railroute-ts 0.2.0 → 4 packs → mcp.
  **npm org `railroute-ts` must exist first.**
- **2026-09-02 — #12 China DONE (in 0.2.0, unpublished)**: 12 Overpass tiles (western boxes split; mirrors
  overpass.kumi.systems / lz4 as fallback — main instance 504'd on the 30–40N/73–100E box), 298,319 ways →
  12,445 edges / 3.97 MB / 0.83 MB gz → BUNDLED as `networks/china`. Package now 4.2 MB compressed / 25.6 MB
  unpacked (5 networks). Accuracy: Shanghai–Beijing +2 %, Guangzhou–Beijing 0 %, Shenzhen–Wuhan +37 % (OSM tag
  gap on Wuguang HSR?). No China stations. MCP has 'china'. Spec Phases 1–4 done; remaining #13 (tag
  `networks-v1` on the release commit + CDN docs — README recipe already written) and #14 (showcase).
- **2026-09-02 — #11 North America DONE (in 0.2.0, unpublished)**: `network/fetch-narn.py` pages the FRA/BTS
  NARN ArcGIS FeatureServer (NET IN ('M','F'), 95,951 arcs, ~3 min) into the raw-ways shape with FRA node ids
  as junctions; `build-network.py` honours `ferry=yes` way tags. Result 12,943 edges / 4.24 MB / 0.95 MB gz →
  under the 1.5 MB rule so it is BUNDLED as `networks/north-america` (package now 3.4 MB compressed, 21 MB
  unpacked). Accuracy −4…−9 % vs timetable miles (shortest path ignores trackage rights). `NETWORK_URLS`
  exported for jsDelivr loading — **create the git tag `networks-v1` on the release commit** or those URLs 404.
  No NA station codes yet. MCP server: network "north-america". Next: #12 China, #13 tag + CDN docs.
- **2026-09-02 — 0.2.0 ready (uncommitted at time of writing): India network + pipeline v3.**
  `network/fetch-region.py regions/<name>.json` replaces fetch-europe.sh; `build-network.py` gained
  stitching (dead-end node merge ≤50 m across components + ≤2 km dead-end bridging + single-component
  assertion) — OSM mainline is broken into 500+ pieces that touch without sharing nodes; the old
  giant-component filter silently dropped Mumbai, Kerala, Bengaluru and ~2,500 Europe edges.
  Europe grew 38,212 → 40,693 edges (1.46 MB gz, right under the 1.5 MB bundle rule). India: 6,858
  edges / 0.28 MB gz, 8,476 stations with IR codes. Trunk accuracy ±6 % vs IR timetable; SBC–MAS +36 %
  (OSM tag gap). MCP server: network "india" + code search. Issues #9 #10 done. Publish 0.2.0 (not 0.1.1).
- **2026-09-02 growth batch (uncommitted)**: `examples/mcp-server` = `@railroute-ts/mcp` 0.1.0
  (rail_route / rail_route_alternatives / rail_station_search, 8 tests, builds, stdio
  smoke-tested). Publish order: (1) `railroute-ts@0.1.1`, (2) `cd examples/mcp-server && npm install && npm publish --access public`
  under a new `railroute-ts` npm org, (3) `mcp-publisher login github && mcp-publisher publish`
  (server.json present; mcpName io.github.mayurrawte/railroute). No lockfile committed yet — run
  `npm install` once 0.1.1 is on npm. `.github/workflows/publish.yml` added (OIDC, working-directory).
  searoute-ts README now has a "Multimodal" section + MCP cross-link (was NOT there before,
  despite the note below) — commit that repo too. `who-uses` issue template added; README roadmap refreshed.
- **0.1.1 ready to publish (uncommitted/unpublished as of 2026-09-02)**: adds
  `maxSnapDistanceKm` + `SnapFailedError` and `originSnapKm`/`destinationSnapKm`
  on results — previously `[0,0]` (Gulf of Guinea) silently snapped to Tarifa and
  returned a confident 3,700 km route. 43/43 tests. Publish: `npm login && npm publish`
  in `railroute-ts/` (CI publish still blocked on #7).
- **CI was RED on main from 2026-08-21 to 2026-09-02** (every push): the
  Rotterdam→Genoa k=3 wall-clock test took ~12.5s on ubuntu-latest vs a 10s budget
  (passes in ~5s locally, which is why it went unnoticed). Fixed: budget is 30s when
  `process.env.CI` is set. Verify the badge is green after the next push.
- **railroute-ts@0.1.0 on npm** (published 2026-08-29): gauge/electrification/ferry-aware
  routing, stations (UIC codes/names), K-shortest (Yen's), multi-leg, two bundled
  networks (Europe 8.6 MB/1.37 gz + Rhine-Alpine corridor).
- npm downloads: 269 (week of 17 Aug) → 162 (week of 24 Aug). No promotion done yet.
- **Interactive demo live**: https://openfreightroutes.github.io/railroutes/ (examples/web-demo,
  auto-deploys via Pages on push). Station pickers, draggable pins, speed slider,
  coverage + snap-distance guards, alternatives toggle.
- Issues: all feature issues closed. Only **#7 open** (npm publish automation).

## Next steps (in rough order)
0. **Global networks roadmap filed 2026-09-02**: spec at docs/superpowers/specs/2026-09-02-global-networks-design.md,
   issues #9–#14 (pipeline generalisation → India bundled → North America via NARN/CDN → China via CDN → networks-v1 release → multimodal showcase). Start with #9.
1. **#7 — CI publishing**: Mayur links the npm Trusted Publisher for `railroute-ts`
   (npmjs.com → package → Access → Trusted Publisher: GitHub Actions, repo
   `openfreightroutes/railroutes`, workflow `publish.yml`, environment EMPTY), then add
   `.github/workflows/publish.yml` — copy searoute-ts's publish.yml but with
   `working-directory: railroute-ts`. ⚠️ Do NOT set `registry-url` in setup-node
   (its authToken placeholder silently disables OIDC); needs npm ≥ 11.5.1.
2. Distribution: awesome-geospatial / awesome-transit PRs; a "rail leg for
   CountEmissions in 10 lines" post; cross-link from searoute-ts README (DONE 2026-09-02, uncommitted).
3. Feature backlog (create issues as needed): URL-state sharing in the demo,
   world network via loadNetwork CDN, station fallback where OSM lacks uic_ref (PT/SE).

## Traps (read before touching the pipeline)
- Raw data is local-only + gitignored (575 MB `network/europe-tiles/`, `europe-raw.json`).
  Regenerate: `network/fetch-region.py regions/europe.json` (9 Overpass tiles, ~45 min, polite sleeps;
  merges + dedupes by way id) → `build-network.py europe-raw.json OUT europe-ferries.json regions/europe.json`.
  (Legacy files `europe-raw.json` / `rail-ferries.json` on the primary Mac predate the region configs; the
  rebuild from them was verified bit-identical: 38,212 edges / 259,890 km.) See `network/README.md`.
- Ferry stitching happens BEFORE the giant-component filter (Sicily joins via the
  Messina ferry) and must attach to junction/endpoint nodes only — intermediate
  nodes aren't in the edge graph (this bug bit once already).
- Chain contraction splits at gauge/electrified property changes — don't "optimize"
  that away or edge tags become lies.
- Node 18 unsupported (vitest styleText). History was force-pushed once (2026-08-20)
  to purge a 46 MB accidentally-committed tile — don't resurrect old refs.
