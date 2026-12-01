# Route editor proof

The result of `docs/superpowers/plans/2026-12-01-route-editor-proof.md`, item 1 of "Order of work" in `docs/superpowers/specs/2026-11-30-drain-register-design.md`. Made on 1 December 2026.

## Decision

The transect editor uses **our own click handling on the `Routing` class that `terra-draw-route-snap-mode` exports, with `terra-route` as its route finder**. It does not use Terra Draw's drawing: no `TerraDraw`, no `TerraDrawRouteSnapMode`, no adapter. This is case A of Task 3 in `docs/superpowers/plans/2026-12-01-transects-pages.md`.

| What                           | Value                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `terra-draw-route-snap-mode`   | 0.4.1, for `Routing` only                                                                                                               |
| `terra-route`                  | 0.0.19                                                                                                                                  |
| `terra-draw`                   | 1.40.0, only as the snap mode's peer                                                                                                    |
| `new Routing(...)`             | `{ network, useCache: true, routeFinder }`, with the adapter under "For the builder"                                                    |
| Distance function              | `createCheapRuler(<latitude of the network>)`                                                                                           |
| Densify spacing                | 10 m, before the graph is built                                                                                                         |
| `snapMeters`                   | 15 pixels turned into meters at the current zoom, and never under 10 m (the spacing)                                                    |
| `maxPoints`, `pointerDistance` | Not used: they are options of the mode. Our editor has no limit on points and never finishes by a click                                 |
| `keyEvents`                    | Not used. Escape and Enter do nothing                                                                                                   |
| `straightLineFallback`         | Not used. A click beyond `snapMeters` from every network coordinate stays where it was clicked; a leg without a route is a straight leg |

Why: the snap mode itself fails six of the eleven checks through its public API. It has no undo (`draw.undo()` answers false with both `undoRedo` levels set), cannot continue a saved line (after `addFeatures` the next click starts a second line), and a click near the last point finishes the line whatever `keyEvents` says. Its straight legs also do not do what the design asks: a click 197 m from every street still routed to the nearest network coordinate, and a click on an unconnected path was ignored. Our own state on the same `Routing` passes all eleven, in about 60 lines, with only exported and documented members. `route_snapper` (Task 5) was **not tried**: the first fallback passed everything, `route_snapper` has had no release in two years, and building its graph needs a Rust tool chain or an external web page.

## Results

Every check was clicked by `scripts/check-editor.ts` with the real mouse in Chromium, on the dense S network (snap mode with `maxPoints: 1000`, `straightLineFallback: { canSnapBackToNetwork: true }`, `keyEvents: null`, the default `pointerDistance` of 40). The full notes are in `results/checks.json` on the spike branch.

| Check                 | Snap mode | Own editor on `Routing` | Note                                                                                                                                                                                        |
| --------------------- | --------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `routes-along-street` | pass      | pass                    | 559.4 m, equal to our own Dijkstra; every coordinate on the network                                                                                                                         |
| `straight-leg`        | fail      | pass                    | Mode: routed 141 coordinates to a street 196.8 m from the click. Own: one straight segment to the click, then back on the network                                                           |
| `disconnected-leg`    | fail      | pass                    | Mode: the click did nothing. Own: a straight leg                                                                                                                                            |
| `first-click-far`     | fail      | pass                    | Mode: the first point landed 196.8 m from the click. Own: where it was clicked                                                                                                              |
| `mid-segment-click`   | pass      | pass                    | Plain network: the mode lands 24.4 m away; own keeps the click, off the network. Dense: both land on the click                                                                              |
| `keys-and-near-click` | fail      | pass                    | Mode, default keys: Escape deletes the line, Enter finishes it. With `keyEvents: null` both do nothing, but a click 8 px from the last point still finishes the line. Own: nothing is lost  |
| `there-and-back`      | pass      | pass                    | To the dead end and back, still drawing                                                                                                                                                     |
| `strict-mode`         | pass      | pass                    | No console error; one set of Terra Draw layers                                                                                                                                              |
| `undo`                | fail      | pass                    | Mode: `canUndo()` false, nothing removed                                                                                                                                                    |
| `restart`             | pass      | pass                    | Mode: `draw.clear()`                                                                                                                                                                        |
| `edit`                | fail      | pass                    | Mode: the saved line shows, but no waypoints come back and the next click starts a second line. Own: `fromWaypoints` gives the saved line exactly, extends it and undoes past a saved point |
| `route_snapper`       |           |                         | Not tried (see "Decision")                                                                                                                                                                  |

## Sizes

Both editors use the same `Routing`, so there is one table. Times in milliseconds, with `createCheapRuler`; 200 routes between random network coordinates, cache off. "4×" is Chromium's CPU throttling.

| Network  | Unique coordinates | Graph | Index | Route median | Route p95 | Graph + index, 4× | Route p95, 4× |
| -------- | ------------------ | ----- | ----- | ------------ | --------- | ----------------- | ------------- |
| S        | 1,007              | 0.1   | 0.7   | 0.0          | 0.1       | 2.7               | 0.6           |
| S dense  | 2,046              | 0.2   | 0.8   | 0.0          | 0.1       | 3.9               | 0.7           |
| M        | 8,161              | 1.2   | 4.9   | 0.1          | 0.3       | 24.2              | 1.2           |
| M dense  | 18,004             | 4.2   | 7.3   | 0.2          | 0.5       | 40.4              | 2.3           |
| L        | 34,752             | 7.2   | 19.3  | 0.4          | 1.2       | 104.0             | 5.4           |
| L dense  | 75,682             | 12.3  | 30.1  | 0.7          | 2.7       | 173.5             | 11.1          |
| XL       | 51,944             | 7.5   | 27.4  | 0.4          | 2.0       | 146.5             | 8.6           |
| XL dense | 131,194            | 20.0  | 48.6  | 0.7          | 4.7       | 291.7             | 18.0          |

Smooth (under 1000 ms to build, route p95 under 16 ms) holds for every size as measured, and for everything but XL dense under 4× throttling. The editor's real load, a town of the size of L with 10 m spacing, builds in 42 ms and routes in 2.7 ms at p95 (174 ms and 11.1 ms throttled). Haversine is slower (L dense: p95 4.4 ms, and 17.4 ms throttled) and gives the same routes for this purpose: 2 of 200 pairs differed on M, M dense and L, and the four on M and L differed by less than 0.2 m in length. XL has few more streets than L, because its box is mostly countryside.

## For the builder

- **Case A of Task 3 of the transects pages plan, nearly as written.** Its `route-state.ts` functions match the spike's `src/route-editor-state.ts`; `createCheapRuler` and `densifySpacingM: 10` stay.
- **Change `snapMeters: 25` into a distance on the screen:** 15 pixels at the map's zoom, never under the densify spacing. A fixed 25 m is 34 pixels at zoom 16, so a click meant for the grass beside a path snaps to it. The floor matters when zoomed in: under it, a click on a street between two dense coordinates would miss the network.
- **Densifying is required, not optional.** Without it a click in the middle of a long straight street is more than `snapMeters` from every coordinate and becomes an off-network point with straight legs. Densify in the browser or in the street network endpoint; the cost is in the table.
- **The adapter.** `Routing` does not take a `TerraRoute` as the README shows. Use `{ getRoute: (a, b) => terraRoute.getRoute(a, b), setNetwork: (n) => terraRoute.buildRouteGraph(n), expandNetwork: (n) => terraRoute.expandRouteGraph(n) }`, and call `terraRoute.buildRouteGraph(network)` yourself first: the `Routing` constructor does not call `setNetwork`.
- **`getClosestNetworkCoordinates(position, 1, maxDistance)` takes kilometers,** so pass `snapMeters / 1000`.
- **We own the waypoints.** "Bewaar" sends them with the line; a waypoint is either a network coordinate or the clicked position. Loading by `fromWaypoints` gave the saved line exactly on the same network; the plan's `fromSaved` (split the stored line) is still the better first choice, because the network may have changed.
- **"Within 15 m"** can use the line's coordinates as they are: on-network legs have a coordinate at least every 10 m, straight legs only their two ends, so measure to segments, not to coordinates.
- **MapLibre 6 under Vite's dev server** did not find its worker until the spike called `setWorkerUrl` with `maplibre-gl/dist/maplibre-gl-worker.mjs?url`. Check this in the map plan's setup.
- **Review Focus.** (1) A first click far from a street stays where it was clicked. (2) A click halfway along a street lands within 5 m of it on the dense network. (3) A click on an unconnected path gives a straight leg. (4) Escape, Enter and a click near the last point lose nothing; a near click can snap to a neighboring path and add a detour, which "Ongedaan maken" removes. (5) A dead end and back, and a return to the start, are followed, and the line never finishes by itself.

## How it was made

- Test area: Zutphen, center `[6.2180, 52.1445]` (not moved), boxes with half-sizes 350 m (S), 1000 m (M), 2500 m (L) and 5000 m (XL). The S box holds a cemetery with footpaths, a main road and part of a neighborhood.
- Streets and paths were fetched from Overpass once, on 1 December 2026, with the design's road types. No drain was used, real or made up, and no network data was committed.
- Spike: branch [`spike/route-editor`](https://github.com/PadVinder-net/PadVinder/tree/spike/route-editor), commit `bb303f4`, in `spikes/route-editor/`. Never merged.
- Versions: `maplibre-gl` 6.20.0, `react-map-gl` 8.1.3, `terra-draw-maplibre-gl-adapter` 1.5.0 (snap mode only), Vite 8.3.8, React 19.3.1 in `StrictMode`, base map OpenFreeMap "liberty".
- Timings: headless Chromium of Playwright 1.65.1 on an Apple M2 Pro (macOS, arm64). No person drew by hand; how the preview feels while moving the mouse was not judged.
