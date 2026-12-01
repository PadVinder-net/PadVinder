# Route Editor Proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find out, on a real street network, whether the transect editor can be built on Terra Draw with `terra-draw-route-snap-mode`, and if not, on what. The result is a short written report that names the library, its versions and its options, for the builder of the transects pull request and for the maintainer.

**Architecture:** A throwaway spike on the branch `spike/route-editor`, never merged. It is a tiny Vite + React page in `spikes/route-editor/` with its own `package.json`, installed with `pnpm install --ignore-workspace`, so the workspace, its lockfile and `pnpm check` stay untouched. A Node script fetches the streets and paths of one test area from the public Overpass API once. It cuts them into LineStrings that share identical coordinates at crossings and writes four network sizes as GeoJSON. The page shows them on OpenFreeMap with MapLibre, through `react-map-gl/maplibre`. It draws routes with the snap mode, and with the variants in Tasks 4 and 5 when the mode fails. A Playwright script clicks through every check and records the results and timings. Only the report reaches `main`, in its own small pull request.

**Tech Stack:** Vite 8.3.8, React 19.3.1, `react-map-gl` 8.1.3, `maplibre-gl` 6.20.0, `terra-draw` 1.40.0, `terra-draw-maplibre-gl-adapter` 1.5.0, `terra-draw-route-snap-mode` 0.4.1, `terra-route` 0.0.19; fallback `route-snapper` 0.4.9. Playwright 1.65.1 (the repository's pin, so its cached Chromium is reused). Node 24 runs the `.ts` scripts directly; their tests use `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-30-drain-register-design.md`, item 1 of "Order of work". Read it, in particular "Approaches" ("The route editor") and "Transects" ("Changing a transect"), and `AGENTS.md`, before starting.

**Where the report goes, and why:** `docs/superpowers/proofs/2026-12-route-editor-proof.md`, committed to `main` in its own small pull request (Task 6). The builder of the transects pull request works from the checkout: the spec, the plans and this report sit together under `docs/superpowers/`. A pull request description is not in the checkout and is easy to miss. The pull request is also how the report reaches the maintainer before step 4 of "Order of work", as the spec asks.

## What was looked up

Checked on 1 December 2026 with `npm view <pkg> version time --json`, the READMEs (`npm view <pkg> readme`), and the type declarations and built source of the packed tarballs (`npm pack`, in a scratch directory outside the repository):

- **Versions and release dates.** `terra-draw` 1.40.0 (15 November 2026, MIT). `terra-draw-maplibre-gl-adapter` 1.5.0 (6 October 2026; peers `terra-draw ^1.0.0`, `maplibre-gl >=4`). `terra-draw-route-snap-mode` 0.4.1 (22 February 2026, MIT; peer `terra-draw ^1.22.0`, no runtime dependencies; `terra-route` is installed beside it). `terra-route` 0.0.19 (29 November 2026, MIT). `maplibre-gl` 6.20.0 (27 November 2026, BSD-3-Clause; 6.0.0 dates from 22 July 2026). `react-map-gl` 8.1.3 (2 September 2026; peer `maplibre-gl >=1.13.0`, entry `react-map-gl/maplibre`). `route-snapper` 0.4.9 (25 November 2024, Apache-2.0; no release in two years). The repository already pins `vite` 8.3.8, `react` 19.3.1, `@vitejs/plugin-react` 6.3.0 and `typescript` 7.0.2. All these versions are older than pnpm 12's default minimum release age of one day, so the spike needs no exclusion.
- **Snap mode options** (`TerraDrawRouteSnapModeOptions`): `routing` (required), `pointerDistance` (pixels), `keyEvents` (`{ cancel, finish }`, default Escape and Enter; `null` turns both off), `maxPoints` (**default 2**: without a higher value a line ends at its second point), `cursors`, `straightLineFallback` (`boolean | { canSnapBackToNetwork?: boolean }`) and `styles`.
- **Snap mode behavior, read from its source.** The first click always snaps to the nearest network coordinate, at any distance. Later clicks route from the last point to the nearest network coordinate. With `straightLineFallback`, a click beyond `pointerDistance` from the network, or one without a route, gives a straight leg to the click. While drawing, every mouse move computes a route for the preview, cached per pair of points. A click within `pointerDistance` of the last point finishes the line, and so do Enter and `maxPoints`. Escape deletes the whole line in progress. At finish the waypoints (Point features with `mode: "routesnap"`, `isDrawnRoute`, `routeId`) are deleted from the store; only the LineString stays. **The mode has no undo:** its source has no `undoMode`. Terra Draw 1.40's mode-level undo (`undoRedo.modeLevel`) exists only for modes that register it, such as its own linestring and polygon modes. **There is no public way to continue an existing line.** The state of the line in progress is private.
- **Snapping goes to network coordinates, not to points on a segment.** `Routing` indexes every coordinate of the network with kdbush, and `getClosestNetworkCoordinate` returns the nearest one. A click halfway along a straight street drawn with two coordinates lands on one of its ends. Densifying the network fixes that at the cost of more nodes (Task 1 makes dense variants, Task 2 measures them).
- **`Routing` and `TerraRoute` do not fit by type.** `Routing` (exported by the snap mode) expects a `RouteFinder` with `getRoute(Feature<Point>, Feature<Point>)`, `setNetwork` and `expandNetwork`. `TerraRoute` 0.0.19 has `buildRouteGraph`, `expandRouteGraph` and `getRoute`. The README passes a `TerraRoute` directly, which fails the type check. An adapter object is needed (Task 2). `new Routing({ network, useCache, routeFinder })` deep-clones the network with `JSON.parse(JSON.stringify(...))` and indexes every coordinate, so both steps count in the build time. `terra-route` offers `createCheapRuler(lat)` as a faster distance function for city-sized networks, and its default is haversine in kilometers.
- **`route-snapper` 0.4.9** is WebAssembly: `await init()`, then `new RouteSnapper(map, graphBytes, controlDiv)` from `route-snapper/lib.js`. Its own control has an undo button, `editExisting(feature)` (from `feature.properties.waypoints`), freehand points for straight legs (`toggleSnapMode`), and `setRouteConfig({ extend_route: true })` to keep clicking. The graph is a binary file built from GeoJSON with the Rust tool `geojson-to-route-snapper` in its repository, or in the browser on <https://dabreegster.github.io/route_snapper/import.html>. The npm package itself cannot build a graph. Edges need `forward_cost` and `backward_cost` properties; it does not use the distance as a default cost. LineStrings connect only where they share points to 7 decimals.
- **Overpass and OpenFreeMap.** Overpass at `https://overpass-api.de/api/interpreter` (POST, `data=<query>`), with `[out:json]` and `out body; >; out skel qt;`, gives ways with node IDs and the nodes' coordinates, which is what cutting at shared nodes needs. Base map style: `https://tiles.openfreemap.org/styles/liberty` (the spec).

## Global Constraints

- The spike lives only on the branch `spike/route-editor`, made from `main`, in `spikes/route-editor/`. It is pushed so the report can link to it, and it gets no pull request. It never changes a file outside `spikes/route-editor/`. The root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` and every workspace package stay as they are. Install with `pnpm install --ignore-workspace` inside `spikes/route-editor/`, with exact pins.
- No drains anywhere in the spike, real or made up: only streets and paths, which are public OpenStreetMap data. The fetched network files stay out of git (`spikes/route-editor/public/data/` is ignored).
- Overpass is asked once, for one bounding box. The request carries `User-Agent: PadVinder route editor proof (https://github.com/PadVinder-net/PadVinder)` and nothing about a person. On 429 or 504 wait 30 seconds and retry, at most 5 attempts (the spec's numbers).
- Walkable ways, exactly as in the spec ("Fetching streets and paths"). Keep `highway` in `footway`, `path`, `pedestrian`, `living_street`, `residential`, `service`, `unclassified`, `tertiary`, `secondary`, `primary`, `cycleway`, `steps`, `track`. Drop `motorroad=yes`, `foot=no`, and `access=no` or `access=private` unless `foot=yes`.
- Coordinates are `[longitude, latitude]` (GeoJSON). Distances are in meters.
- The page's Dutch copy is the spec's, exactly. The box says "Klik op de kaart om punten te zetten. De lijn volgt straten en paden. Waar geen weg is, trekt hij een rechte lijn.", and the buttons are "Ongedaan maken" and "Opnieuw". Spike-only controls (size picker, timings) may be English.
- **What counts as passing.** A requirement passes when it works through the libraries' exported, documented API (constructor options, public methods, events, exported classes) plus our own code around it. Calling a member marked `@internal`, reading a private field, or patching the package counts as failing that requirement, because these are 0.x libraries and such code breaks on a patch release.
- **"Smooth" means:** building the graph and the index takes under 1000 ms, and a route between two points has a 95th percentile under 16 ms (one frame, because the mode routes on every mouse move). Measure in Chromium on the machine the spike runs on, once as is and once with CPU throttling 4× (CDP `Emulation.setCPUThrottlingRate`) for a weaker laptop.
- Commit after every task on the spike branch, with English messages that end with the co-author line your session's instructions give.

## Review Focus

1. **The first click far from any street.** The mode snaps the first point to the nearest network coordinate at any distance, so a stray first click can start the line hundreds of meters away. A person expects the line to start where they clicked, or at the nearest street close by. Pinned by check `first-click-far` (Task 2).
2. **A click halfway along a long straight street.** The point lands on the nearest network coordinate, which can be a crossing 100 m away. Drains in the middle of such a street then fall off the end of the line. Pinned by check `mid-segment-click`, on the plain and the dense network (Task 2).
3. **A path that is not connected** (a footpath with a gap, a way cut off at the edge of the box). `getRoute` returns null, and a person expects a straight leg, never a click that does nothing. Pinned by check `disconnected-leg` (Task 2).
4. **Escape, Enter or a click near the last point.** By default these cancel the whole line or finish it, while the person only wanted to go on or to undo one point. Expected: nothing is lost without "Opnieuw". Pinned by check `keys-and-near-click` (Task 2; `keyEvents: null` is the option to try).
5. **A route that comes back along the same street, or a loop back to the start.** A person walking a dead-end street and back, or a round, expects the line to follow it. It must not finish early or drop the return leg. Pinned by check `there-and-back` (Task 2).

---

### Task 1: The spike and the street network

**Files (branch `spike/route-editor`):**

- Create: `spikes/route-editor/package.json`, `.gitignore`, `tsconfig.json`, `vite.config.ts`, `index.html`
- Create: `spikes/route-editor/scripts/network.ts`, `scripts/network.test.ts`, `scripts/fetch-network.ts`

**Interfaces:**

- Produces (`scripts/network.ts`):
  - `type SegmentProperties = { wayId: number; highway: string; name: string | null }`
  - `isWalkable(tags: Record<string, string>): boolean`: the filter of the Global Constraints.
  - `cutWaysAtSharedNodes(elements: OverpassElement[]): FeatureCollection<LineString, SegmentProperties>`: every walkable way is split at each node that another walkable way also uses, and at its own repeated nodes. Coordinates come from the node, so the coordinates at a crossing are identical in both segments.
  - `densify(network, maxSpacingMeters: number): FeatureCollection<LineString, SegmentProperties>`: adds coordinates so that no two neighbors are more than `maxSpacingMeters` apart. It keeps every existing coordinate unchanged.
  - `waysWithin(elements, bbox): OverpassElement[]`: the ways with at least one node in the box, with their nodes. Ways are kept whole, not clipped.
  - `bboxAround([longitude, latitude], halfSizeMeters): [west, south, east, north]`.
- Produces (files, ignored by git): `public/data/network-{S,M,L,XL}.geojson` and `network-{S,M,L,XL}-dense.geojson` (dense: 10 m spacing). `public/data/sizes.json` holds, per file, the feature count, the unique coordinate count and the size in bytes.

- [ ] **Step 1: Create the spike.** Make the branch `spike/route-editor` from `main`. In `spikes/route-editor/package.json`: `private`, `"type": "module"`, the same `devEngines` as the root (Node 24, `onFail: download`). Exact dependencies: `react` and `react-dom` 19.3.1, `react-map-gl` 8.1.3, `maplibre-gl` 6.20.0, `terra-draw` 1.40.0, `terra-draw-maplibre-gl-adapter` 1.5.0, `terra-draw-route-snap-mode` 0.4.1, `terra-route` 0.0.19. Exact dev dependencies: `vite` 8.3.8, `@vitejs/plugin-react` 6.3.0, `typescript` 7.0.2, `@types/react` and `@types/react-dom` (the root's versions), `@types/geojson` 7946.0.16, `playwright` 1.65.1. Scripts: `dev` (vite), `fetch-network` (`node scripts/fetch-network.ts`), `test` (`node --test "scripts/*.test.ts" "src/*.test.ts"`), `editor-checks` (`node scripts/check-editor.ts`, Task 2). Not `fetch` or `check`: `pnpm fetch` is a pnpm command, and `pnpm check` is the repository's. Scripts and tests import types with `import type`, because Node only strips types. Add `.gitignore` with `node_modules` and `public/data/`. Run `pnpm install --ignore-workspace`. Expected: a `pnpm-lock.yaml` inside `spikes/route-editor/`, and no change to the root lockfile.
- [ ] **Step 2: Write the failing tests** in `scripts/network.test.ts` (`node:test`, hand-made Overpass elements):

```ts
test("two ways crossing at a shared node become four segments that share that coordinate exactly");
test("a way that ends on another way's middle node splits the other way there");
test("a way that loops back to its own node is split there");
test(
  "isWalkable: residential yes; motorway, trunk_link no; motorroad=yes no; foot=no no; access=private no; access=private with foot=yes yes",
);
test("densify keeps every original coordinate and leaves no gap above 10 m");
test("waysWithin keeps a way with one node inside the box whole");
```

- [ ] **Step 3: Run them.** `pnpm test` in `spikes/route-editor/`. Expected: FAIL (functions missing).
- [ ] **Step 4: Implement `scripts/network.ts`,** then `scripts/fetch-network.ts`. The fetch script fetches the XL box once (Overpass QL: `way["highway"](bbox)` with the `highway` values above, `out body; >; out skel qt;`, `[timeout:180]`) and saves the raw answer to `public/data/overpass-xl.json`. If that file exists, the script reuses it and does not fetch again. It then cuts the four sizes from it with `waysWithin` and writes the files and `sizes.json`. Test area: residential streets of Zutphen, centered at `[6.2180, 52.1445]`. Look at it on <https://www.openstreetmap.org> first. If the S box is mostly rail, water or fields, move the center by a few hundred meters, and write the final center in the report. Half-sizes: S 350 m, M 1000 m (one 0.01° cell of the design plus its 500 m margin), L 2500 m, XL 5000 m.
- [ ] **Step 5: Run the tests and the fetch.** `pnpm test` gives PASS. `pnpm fetch-network` gives the eight files and `sizes.json`. A second run makes no request.
- [ ] **Step 6: Commit.**

### Task 2: The snap mode: routing, straight legs, sizes

**Files:**

- Create: `spikes/route-editor/src/main.tsx`, `src/app.tsx`, `src/routing.ts`, `src/snap-mode-editor.tsx`, `src/timing.ts`, `src/probes.ts`, `scripts/check-editor.ts`
- Results (committed on the spike branch): `spikes/route-editor/results/checks.json`, `results/timings.json`, `results/*.png`

**Interfaces:**

- Consumes: the network files of Task 1.
- Produces:
  - `buildRouting(network, distance: "haversine" | "cheapRuler"): { routing: Routing; graphMs: number; indexMs: number }` (`src/routing.ts`). It builds the `TerraRoute` graph (`graphMs`), then `new Routing({ network, useCache: true, routeFinder })` (`indexMs`). `routeFinder` is the adapter `{ getRoute: (a, b) => terraRoute.getRoute(a, b), setNetwork: (n) => terraRoute.buildRouteGraph(n), expandNetwork: (n) => terraRoute.expandRouteGraph(n) }`.
  - `timeRoutes(routing, pairs: [Position, Position][]): { medianMs: number; p95Ms: number; maxMs: number; nullRoutes: number }` (`src/timing.ts`): 200 pairs of random network coordinates with a fixed seed, with the cache off for the timing.
  - `pickProbes(network): { street: Position; streetFar: Position; midSegment: Position; offNetwork: Position; disconnected: Position; deadEnd: Position }` (`src/probes.ts`). These are the click targets of the checks, found from the data: `midSegment` is the middle of the longest residential segment with only two coordinates; `offNetwork` lies at least 80 m from every network coordinate inside the S box; `disconnected` is a coordinate of the smallest connected part of the network.
  - `window.spike`, for the check script: `{ map, network, clickAt(position), pressButton(name: "Ongedaan maken" | "Opnieuw"), pressKey(key), current(): { line: Position[]; waypoints: Position[] }, saved(): { line: Position[]; waypoints: Position[] } | null, setSize(size, dense: boolean): Promise<Timings> }`, where `Timings` is `{ uniqueCoordinates, graphMs, indexMs }` plus the result of `timeRoutes`.
- Page: the S network by default. A spike-only size picker (S, M, L, XL; plain or dense) shows `graphMs`, `indexMs` and the route timings. The network is drawn thin and grey, so wrong snapping is visible. The editor box with the spec's copy sits top left, and the OpenFreeMap attribution is on. `src/main.tsx` renders in `React.StrictMode`.
- Snap mode options: `maxPoints: 1000`, `straightLineFallback: { canSnapBackToNetwork: true }`, and `pointerDistance` and `keyEvents` as the checks find best (record the defaults, and try `keyEvents: null`). `TerraDraw` and its `TerraDrawMapLibreGLAdapter` are made in `react-map-gl`'s `onLoad`, and stopped in the effect's cleanup.
- Waypoints are captured through public events only. Read the mode's Point features on `draw.on("change")` and keep them in order. On `draw.on("finish")`, store `{ line, waypoints }` in `localStorage` (`route-editor-proof:saved`).

- [ ] **Step 1: Write `scripts/check-editor.ts`** with these checks, each recorded as `{ id, result: "pass" | "fail", note }` in `results/checks.json`, with a screenshot `results/<id>.png`. The script starts Vite itself, uses Playwright's Chromium and clicks through `window.spike.clickAt`.

| id                    | What it does                                                                            | Passes when                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `routes-along-street` | click `street`, then `streetFar` (at least 300 m apart along the network)               | every coordinate of the line is a network coordinate, and its length is within 5 % of the network route between the two points  |
| `straight-leg`        | click `street`, `offNetwork`, then `street` again                                       | the leg to `offNetwork` is one straight segment ending at the click; the leg back snaps to the network again                    |
| `disconnected-leg`    | click `street`, then `disconnected`                                                     | a straight leg appears; the click is not ignored                                                                                |
| `first-click-far`     | first click at `offNetwork`                                                             | record where the first point lands, and its distance to the click in meters                                                     |
| `mid-segment-click`   | click `midSegment`, on the plain and on the dense network                               | record the distance between the click and the point it snapped to, for both                                                     |
| `keys-and-near-click` | draw 3 points, then press Escape, then Enter, then click within 10 px of the last point | record what each one does; pass when nothing is lost without "Opnieuw" under the chosen options                                 |
| `there-and-back`      | click `street`, `deadEnd`, `street`                                                     | the line goes to the dead end and back, and the drawing has not finished                                                        |
| `strict-mode`         | load the page, draw two points                                                          | no console error and exactly one set of Terra Draw layers on the map                                                            |
| `sizes`               | `setSize` for each size, plain and dense, as is and with CPU throttling 4×              | record `graphMs`, `indexMs`, the route times and the unique coordinate count in `results/timings.json`; smooth as defined above |

- [ ] **Step 2: Run it against the empty page.** `pnpm editor-checks`. Expected: every check fails (no `window.spike`).
- [ ] **Step 3: Implement the page,** `buildRouting`, `timeRoutes` and `pickProbes`. Compare `distance: "cheapRuler"` (`createCheapRuler(52.14)`, in meters) with haversine in `sizes`, and keep the faster one if both give the same routes.
- [ ] **Step 4: Run the checks.** `pnpm editor-checks`. Then open the page by hand (`pnpm dev`) and draw a route around a few blocks, to see that the preview while moving the mouse feels right. Write what you saw in `results/notes.md` in three to five lines.
- [ ] **Step 5: Commit** the code and `results/`.

### Task 3: The snap mode: undo, start over, edit a saved line

**Files:** Modify `spikes/route-editor/src/snap-mode-editor.tsx`, `scripts/check-editor.ts`.

**Interfaces:** Consumes `window.spike` and the saved `{ line, waypoints }` of Task 2.

- [ ] **Step 1: Add the checks** to `scripts/check-editor.ts`:

| id        | What it does                                                                        | Passes when                                                                                                                             |
| --------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `undo`    | draw 4 points, press "Ongedaan maken" twice, click a new point                      | the line is the route through points 1, 2 and the new point; drawing continued without starting a new line                              |
| `restart` | draw 3 points, press "Opnieuw", draw 2 points                                       | one line, through the 2 new points only                                                                                                 |
| `edit`    | draw and finish 3 points, reload the page, load the saved line, add a point, undo 2 | the line is restored from the stored waypoints alone (equal to the saved line), extends to the new point, and undoes past a saved point |

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Try to make them pass within the passing rule.** "Opnieuw" can use `draw.clear()`. For "Ongedaan maken" and editing, try Terra Draw's `undoRedo` options (`modeLevel`, `sessionLevel`), and loading a saved line with `draw.addFeatures`. The source suggests neither lets drawing continue, because the mode keeps the line in progress private. Stop at the first approach that needs an `@internal` member, a private field or a patch: write it down, and mark the check failed. Do not build around it.
- [ ] **Step 4: Run the checks** and commit. When `undo`, `restart` and `edit` all pass, together with the Task 2 checks (`routes-along-street`, `straight-leg`, `disconnected-leg`, and smooth at size M), skip Tasks 4 and 5 and go to Task 6. Otherwise do Tasks 4 and 5.

### Task 4 (only when the mode failed): the routing without the mode

The same libraries without Terra Draw's drawing: our own click handling on the snap mode's exported `Routing` and `terra-route`, rendered as MapLibre layers. It runs before the instructed fallback because it reuses everything of Task 2. The real editor would also own the waypoints, which "Bewaar" stores anyway.

**Files:** Create `spikes/route-editor/src/route-editor-state.ts`, `src/route-editor-state.test.ts`, `src/own-editor.tsx`; modify `src/app.tsx` (an editor switch), `scripts/check-editor.ts` (option `--editor own`).

**Interfaces:**

- `type Leg = { coordinates: Position[]; straight: boolean }`; `type RouteState = { waypoints: Position[]; legs: Leg[] }` (`legs.length === max(0, waypoints.length - 1)`).
- `addPoint(state, click: Position, routing: RoutingInterface, snapMeters: number): RouteState`. Snap the click to the nearest network coordinate within `snapMeters` (`getClosestNetworkCoordinates(click, 1, snapMeters)`); none gives the click itself and a straight leg. The leg from the last waypoint is `routing.getRoute`, or straight when that is null. This holds for the first point too, which answers Review Focus 1.
- `undo(state): RouteState`, `restart(): RouteState`, `fromWaypoints(waypoints, routing, snapMeters): RouteState`, `lineOf(state): Position[]` (legs joined without repeating the shared coordinate).
- The preview leg on mouse move uses the same functions with the routing cache on.

- [ ] **Step 1: Write the failing tests** (`node:test`, a hand-made network of five segments behind a stub `RoutingInterface`, so the tests do not load Terra Draw in Node):

```ts
test("a second point on the network routes along it");
test("a point beyond snapMeters is kept as clicked and joined with a straight leg");
test("a point in an unconnected part gets a straight leg");
test("undo removes the last point and its leg; undo on one point gives the empty state");
test("fromWaypoints(lineOf's waypoints) gives the same line as drawing them one by one");
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the state and `src/own-editor.tsx`, and expose the same `window.spike` for it.
- [ ] **Step 4: Run** the unit tests and `pnpm editor-checks --editor own` (every check of Tasks 2 and 3). Commit.

### Task 5 (only when the mode failed): the same proof with `route_snapper`

**Files:** Create `spikes/route-editor/scripts/route-snapper-input.ts` (+ test), `src/route-snapper-editor.tsx`; modify `src/app.tsx`, `scripts/check-editor.ts` (option `--editor route-snapper`), `package.json` (exact `route-snapper` 0.4.9).

**Interfaces:**

- `toRouteSnapperInput(network): FeatureCollection<LineString, SegmentProperties & { forward_cost: number; backward_cost: number }>`: both costs are the segment's length in meters, and coordinates are rounded to 7 decimals (the tool's precision; check that crossings still share coordinates after rounding).
- Graph files `public/data/graph-{size}.bin` (ignored by git), built with `geojson-to-route-snapper` from a clone of <https://github.com/dabreegster/route_snapper> outside the repository (`cargo run --release -- --input <file>`). Without `cargo`, use the browser import page, and record which way was used.

- [ ] **Step 1: Write the failing test** of `toRouteSnapperInput`: costs equal the length within 1 %; two segments that share a coordinate still share it after rounding. Run it: FAIL. Implement it: PASS.
- [ ] **Step 2: Build the graphs** for S, M, L and XL. Record the build time and the file sizes.
- [ ] **Step 3: Implement the page** with `RouteSnapper` and `setRouteConfig({ extend_route: true })`. Map the spec's two buttons to its `undo` and `stop` or `clearState`, and editing to `editExisting(feature)` with the stored waypoints. Expose `window.spike` for it. Its own control panel may stay; record what it shows that the spec does not want.
- [ ] **Step 4: Run** `pnpm editor-checks --editor route-snapper`, with `sizes` timing the graph load (`new RouteSnapper`) and `calculateRoute(waypoints)` for the 200 pairs. Commit.

### Task 6: The report and its pull request

**Files (a new branch `route-editor-proof` from `main`, not from the spike):**

- Create: `docs/superpowers/proofs/2026-12-route-editor-proof.md`
- Modify: `AGENTS.md`. In the frontend tech stack, the row "Drawing lines on the map": the chosen library with its exact versions, and status `Decided`, or `To try in slice 3` with a note when no option passed.

- [ ] **Step 1: Push the spike branch** `spike/route-editor` (no pull request) and note its last commit.
- [ ] **Step 2: Write the report,** at most about two pages, in English, with these sections:
  - **Decision:** the library or libraries the editor uses, exact versions, and every option with its value (`maxPoints`, `straightLineFallback`, `pointerDistance` or `snapMeters`, `keyEvents`, the distance function, densify spacing or none). Then one paragraph on why, against the passing rule. If nothing passed, say so and what the maintainer must decide.
  - **Results:** one table with every check id from Tasks 2 to 5, a column per tried editor, pass or fail and a short note.
  - **Sizes:** one table per tried editor with S, M, L, XL (plain and dense): unique coordinates, `graphMs`, `indexMs`, route median and p95, as is and throttled. Then the largest size that is smooth, set against the editor's real load (the organization's drains plus 500 m, a town of the size of L).
  - **For the builder:** what the transects pull request must do because of these findings. For example: the `RouteFinder` adapter; `maxPoints`; densifying in the street network endpoint or the browser; who owns the waypoints; what "Bewaar" sends; how the browser's "within 15 m" can use the same line coordinates. Also each Review Focus item and the behavior chosen for it.
  - **How it was made:** the test area's center and boxes, the date of the Overpass fetch, that no drain was used and no network data was committed, the spike branch and commit, and the machine the timings came from.
- [ ] **Step 3: Format and check.** `pnpm exec oxfmt docs/superpowers/proofs/2026-12-route-editor-proof.md AGENTS.md`, then `pnpm check`. Expected: PASS.
- [ ] **Step 4: Commit, push and open the pull request** ("Route editor proof: the editor uses …"). Its description has the decision in three lines and links to the report and the spike branch. Report the link and the decision back to whoever runs this plan, for the maintainer.
