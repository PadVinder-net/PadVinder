# Transects: Portal Pages and Route Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the portal half of item 4 ("Transects") of "Order of work" in the drain register design, as one pull request: the route editor behind one small interface, the pages `/transects` (list with map), `/transects/{id}` (detail), `/transects/{id}/edit` and `/transects/new` (modes of the same page), the navigation item "Trajecten", the transect additions to the drains page and the import overview, the client hooks, the Dutch texts, a Playwright test that draws and saves a transect, and the glossary and `AGENTS.md`.

**Architecture:** The pages ask the API of plan 4a for everything and keep only view state. The editor has three layers: a pure route state (`route-state.ts`: waypoints and legs; add a point, undo, start over, load a saved line), one module that wraps the routing library (`route-network.ts`, the only file that imports it), and the hook `useRouteEditor` that the page uses. Which drains belong to the transect follows the line in the browser with pure functions (`along-line.ts`, `transect-drains.ts`) that match PostGIS on the shared fixture of 4a; the server checks again on save. `MapView` gains a raw map click, a waypoint layer and a dev-only handle for the end-to-end test.

**Tech Stack:** The existing stack, plus `terra-route` 0.0.19, `terra-draw-route-snap-mode` 0.4.1 (for its exported `Routing`) and its peer `terra-draw` 1.40.0, all exact, in `packages/ui` `dependencies` (the default of the route editor proof's Task 4; Task 3 adapts this when the proof's report chose otherwise). A `Switch` from shadcn/ui (`radix-ui` is already a dependency).

**Spec:** `docs/superpowers/specs/2026-11-30-drain-register-design.md`: "Transects", "The Puttenroute checkbox", "The drains page" (lines, legend, "Niet in een traject"), "Importing drains" (step 3, "ligt niet meer langs traject …"), "The map", "Who may do what", "Tests". Read it and `AGENTS.md` before any task.

**This is plan 4b of two.** Plan 4a, `docs/superpowers/plans/2026-12-01-transects-api.md`, built the server: read its "What later plans use", "Decisions" and "Deviations" first and use its names exactly. **Builds on:** 4a merged, and with it 3a, 3b and the map plan. **The route editor proof** (`docs/superpowers/plans/2026-12-01-route-editor-proof.md`, item 1) decides the editor's library; its report, `docs/superpowers/proofs/2026-12-route-editor-proof.md`, did not exist when this plan was written. Task 3 reads it first. Tasks 1, 2, 4, 5, 6, 7 and 9 do not depend on it: if the report is not on `main` when Task 3 is due, do those first, and do Task 3 and 8 once it is.

**Names used from earlier plans.** Map plan (`@padvinder/ui/map`): `MapView` with `view`, `drains` (`MapDrain`, variants `plain | numbered | along | muted`), `transects` (`MapTransect` with `muted`), `hovered`, `selected`, `onHover`, `onSelect`, `legend` (`MapLegendItem`, symbols `line`, `drain`, `dashedRing`), `instructions`, `ariaLabel`, `ref`; `mapBounds`, `MAP_COLORS`, `MAP_MAX_FIT_ZOOM`, the layer files `features.ts`, `layers.ts`, `map-layers.tsx`, the fixtures `mapFixtureEditorDrains`, `mapFixtureEditorTransects`, the attribute `data-map-state`. From `@padvinder/ui`: `formatLength`, `TextButton`, `FilterBadges`, `MapSplitLayout`, `streetText`, `drainCountText`, `importChangeText`, `apiErrorMessage`, `ConfirmDialog` (with `cancelLabel`), `showToast`. Plan 3b: `useDrainMap`, `refetchDrains`, `useChosenOrganization`, `drainOrganizationsFor`, `OrganizationChooser` (`apps/portal/src/pages/organization-chooser.tsx`), `DrainsPage` (`apps/portal/src/pages/drains-page.tsx`), the portal's map stub `apps/portal/src/testing/map-view-stub.tsx`, `e2e/fixtures/putten-e2e.geojson`. Plan 4a: the contracts and routes in its "What later plans use", `ALONG_TRANSECT_M`, `TRANSECT_COLORS`, `packages/contracts/src/fixtures/along-line-cases.json`.

## What was looked up

Checked on 1 December 2026 with `npm view <pkg> version time --json` (from a scratch directory), the packed tarballs (`npm pack`, outside the repository), `pnpm-workspace.yaml`, and the route editor proof's plan:

- **`terra-route` 0.0.19** (29 November 2026, MIT, no dependencies). `new TerraRoute({ distanceMeasurement?, heap? })`, `buildRouteGraph(network)`, `expandRouteGraph(network)`, `getRoute(start: Feature<Point>, end: Feature<Point>): Feature<LineString> | null`. A start or end that is not a network coordinate is added as an isolated node, so `getRoute` answers null for it (a straight leg in our editor). It exports `createCheapRuler(lat)` (distance in kilometers) and `haversineDistance` (kilometers).
- **`terra-draw-route-snap-mode` 0.4.1** (22 February 2026, MIT; peer `terra-draw ^1.22.0`, no dependencies; kdbush is bundled in). It exports `Routing`, `RouteFinder` and `RoutingInterface`. `new Routing({ network, useCache, routeFinder })` deep-clones the network and indexes every coordinate; `getClosestNetworkCoordinates(coordinate, maxResults, maxDistance)` takes **`maxDistance` in kilometers** (its `around` divides by an earth radius of 6371); `getRoute(startCoord, endCoord)` takes positions. `RouteFinder` is `{ getRoute(Feature<Point>, Feature<Point>), setNetwork(network), expandNetwork(network) }`, so `TerraRoute` needs a small adapter (the proof's Task 2). **The package's entry imports `terra-draw` at load** (`import { TerraDrawExtend } from "terra-draw"`), so importing only `Routing` still needs `terra-draw` installed and puts it in the bundle of the map entry.
- **`terra-draw` 1.40.0** (15 November 2026, MIT). Only installed as the snap mode's peer in the default; no drawing mode is used.
- **`terra-draw-maplibre-gl-adapter` 1.5.0** (6 October 2026; peers `terra-draw ^1.0.0`, `maplibre-gl >=4`): needed only if the report chose the snap mode itself (Task 3, case B).
- **Release age.** pnpm 12's default minimum release age is one day and `pnpm-workspace.yaml` sets no other; `minimumReleaseAgeExclude` lists only Drizzle, TanStack Query and Sentry versions. Every version above is older than a day on 1 December 2026, so **no exclusion is needed**. If `pnpm install` refuses one when this plan runs, add the exact version there and say so in "Deviations".
- **The repository.** Portal pages are flat files in `apps/portal/src/pages/` with `RequireManagesSomething` around them; `useOnSuccess` (`apps/portal/src/pages/use-on-success.ts`) closes dialogs on a mutation's state, because a resend after a passkey confirmation runs no `mutate` callback; `useManagedWorkingGroups` lists every group of the organizations someone administers (inactive ones too) and the active groups they coordinate; `MeResponse.memberships[].workingGroup.organization.id` and `organizationAdminOf` say where someone coordinates or administers; `navigationFor` is the one place for navigation items; `packages/ui/src/components/ui/` has `checkbox`, `select`, `input`, `label`, but no `switch`.

## Global Constraints

- `AGENTS.md` applies in full: Dutch copy with "je", sentence case, glossary terms exactly (traject, puttenroute, put, werkgroep), English URL paths, `pnpm check` before every commit, no API or schema change in this plan (if one turns out to be needed, add it with its tests and `pnpm api:generate`, and record it in "Deviations"), every new or changed story with its reference image from `pnpm screenshots:update` (Docker only), committed.
- The portal decides nothing itself: buttons show by `me` and by the API's `mayEdit`; the API answers 403 or 404; a page that may not be seen renders the not-found page.
- **The browser's "along" matches the server:** `ALONG_TRANSECT_M` (15 m) minus `ALONG_BROWSER_MARGIN_M` (0.05 m) on a WGS84 local projection, walking order as `ST_LineLocatePoint` (planar, in degrees), ties by ID; pinned by `along-line-cases.json`.
- **A drain is added automatically only when the line comes near it,** and taken off automatically only when the line leaves it; a drain taken off with ✕ stays off until someone adds it or the line comes near it again; a drain on the transect that is not along the line (moved by an import) stays, marked, and "Bewaar" refuses until it is taken off or the line passes it again.
- **One module imports the routing library** (`packages/ui/src/components/route-editor/route-network.ts`); the editor's page and components use `useRouteEditor` only.
- **The route editor lives in the map entry** (`@padvinder/ui/map`), never the root entry, so neither MapLibre nor the routing library lands in a bundle without a map.
- Portal component tests run in jsdom with the map stub of 3b, extended here (Task 2).
- Pages are responsive through `MapSplitLayout`; the editor's form is left, the map right, the map first on a narrow screen.
- The repository is public: fixtures are made up; the end-to-end drains are 3b's `putten-e2e.geojson`, inside the seeded street cells, so the worker never calls Overpass.
- Commit after every task with a message in English, ending with the co-author line your session's instructions give. Do not push after every commit.

Dutch texts (exact; "1 put" and "{n} putten" through `drainCountText`; lengths through `formatLength`):

| Where                               | Text                                                                                                                                                                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigation                          | `Trajecten`                                                                                                                                                                                                                                                                                 |
| List title, button                  | `Trajecten`; `Nieuw traject`                                                                                                                                                                                                                                                                |
| List search, group filter           | `Zoek op naam`; `Werkgroep` with the option `Alle werkgroepen`                                                                                                                                                                                                                              |
| List headers                        | `Naam`, `Puttenroute`, `Werkgroep`, `Putten`, `Lengte`, `Actief`; `✓` (screen readers: `ja`), `✗` (`nee`); the Puttenroute cell is empty for a regular transect                                                                                                                             |
| List more, empty                    | `Toon meer trajecten`; `Nog geen trajecten.`; `Geen trajecten gevonden.`                                                                                                                                                                                                                    |
| Map labels                          | `Kaart van de trajecten`, `Kaart van het traject`                                                                                                                                                                                                                                           |
| Detail subtitle                     | `Puttenroute · {werkgroep} · {n putten} · {lengte} · Actief ✓` (or `✗`); a regular transect leaves out `Puttenroute · `                                                                                                                                                                     |
| Detail button                       | `Wijzig`                                                                                                                                                                                                                                                                                    |
| Lists                               | `Putten op dit traject ({n}), in loopvolgorde`; `Langs dit traject, niet erop ({n})`; an item: the number (bold) and `streetText`; the mark `ligt niet meer langs het traject`                                                                                                              |
| List buttons                        | `✕` (`aria-label` `Haal {nummer} van het traject`); `Voeg toe` (`aria-label` `Voeg {nummer} toe`)                                                                                                                                                                                           |
| Detail legend                       | `{naam} · {lengte}`; `langs het traject, niet erop`                                                                                                                                                                                                                                         |
| Editor title (new), buttons         | `Nieuw traject`; `Annuleer`, `Bewaar`                                                                                                                                                                                                                                                       |
| Editor fields                       | `Naam`, `Werkgroep`, `Puttenroute`, the switch `Actief`; the ⓘ button `Wat is een puttenroute?`                                                                                                                                                                                             |
| ⓘ text (the spec's, verbatim)       | `Een puttenroute is een traject om putten te controleren. Wie hem loopt, moet eerst de veiligheidstoets doen. Op een ander traject kunnen ook putten liggen, maar controleren is daar optioneel.`                                                                                           |
| Editor footer                       | `{n putten} · {lengte}`                                                                                                                                                                                                                                                                     |
| Map box (the spec's, verbatim)      | `Klik op de kaart om punten te zetten. De lijn volgt straten en paden. Waar geen weg is, trekt hij een rechte lijn.`; text buttons `Ongedaan maken`, `Opnieuw`                                                                                                                              |
| Map box while loading, failed       | `Straten en paden laden…`; `De straten en paden konden niet laden.` with the text button `Probeer opnieuw`                                                                                                                                                                                  |
| Save checks                         | `Geef het traject een naam.`; `Zet minstens twee punten op de kaart.`; `Haal de putten die niet meer langs het traject liggen eraf, of trek de lijn erlangs.`                                                                                                                               |
| Name taken                          | `Er is al een traject met deze naam in deze werkgroep.`                                                                                                                                                                                                                                     |
| Saved (toast)                       | `Traject {naam} is bewaard.`                                                                                                                                                                                                                                                                |
| Leave unsaved                       | title `Je wijzigingen weggooien?`; text `Wat je hebt getekend en gewijzigd, wordt niet bewaard.`; buttons `Terug`, `Gooi weg`                                                                                                                                                               |
| API error texts (`apiErrorMessage`) | `transect_changed` `Iemand anders heeft dit traject intussen gewijzigd. Laad het opnieuw en maak je wijziging nog een keer.` (with the button `Laad opnieuw`); `drain_not_along_line` `Er staat een put op het traject die niet langs de lijn ligt. Haal hem eraf of trek de lijn erlangs.` |
| Drains page                         | the badge `Niet in een traject`; legend items `{naam} · {lengte}` before `niet in een traject` and `ver van een straat`                                                                                                                                                                     |
| Import change, appended             | `ligt niet meer langs traject {naam}`, one part per transect, joined with `·`                                                                                                                                                                                                               |

## Review Focus

1. **"Ongedaan maken" after the line passed drains.** A person expects the drains that leg added to leave the transect again, and drains they took off with ✕ earlier not to come back by themselves; "Opnieuw" empties the line and the automatic drains, but keeps a drain marked "ligt niet meer langs het traject". Pinned in Task 4 (`followLine`) and Task 8 (the page test).
2. **Opening a saved transect for editing after the street network changed** (new cells loaded by a later import). A person expects the saved line exactly as it was, and undo to remove its last point, never a line routed again differently. Pinned in Task 3 (`fromSaved` gives the saved line back without routing).
3. **A click far from any street, the first one included,** or one in a part of the network that connects to nothing. A person expects a straight leg to where they clicked, never a jump to a street hundreds of meters away and never a click that does nothing. Pinned in Task 3.
4. **Two tabs, or two people:** "Bewaar" after someone else saved. A person expects the conflict text with "Laad opnieuw", their drawing still on screen until they choose, and never a silent overwrite. A double click on "Bewaar", or a resend after the passkey modal, saves once and shows one toast. Pinned in Task 8.
5. **A drain exactly near 15 m,** or on a street the line walks twice. A person expects the browser to put it in the same list the server will accept, and in the same order the detail page shows after saving. Pinned in Task 4 (the shared cases of 4a).

---

### Task 1: The client hooks

**Files:**

- Create: `packages/api-client/src/transects.ts`
- Modify: `packages/api-client/src/index.ts`, `packages/api-client/src/access-live-updates.ts`, `packages/api-client/src/membership.ts` (`mayCreateTransect`)
- Test: `packages/api-client/src/transects.test.ts`, `packages/api-client/src/access-live-updates.test.ts`, `packages/api-client/src/membership.test.ts`

**Interfaces:**

- `useTransects(organizationId: string, filters: { search?: string; workingGroupId?: string })`: the `useDrains` pattern of 3b on `listTransectsInfiniteOptions`: `{ transects, matchingCount, hasMore, loadMore, loadingMore, loadMoreFailed, isPending, error, refetch }`.
- `useTransectMap(organizationId: string | undefined, filters: { search?: string; workingGroupId?: string; status?: "all" | "active" })` on `listTransectMapOptions` (`placeholderData: keepPreviousData`, disabled without an organization).
- `useTransect(transectId: string | undefined)` on `getTransectOptions`, disabled without an ID, not retried on 404.
- `useStreetNetwork(organizationId: string | undefined)` on `getStreetNetworkOptions`, `staleTime: 5 * 60_000`, not retried on 403 or 404.
- `useCreateTransect({ onCreated }: { onCreated?: (transect: Transect) => void })` and `useUpdateTransect({ onSaved }: { onSaved?: (transect: Transect) => void })`: mutations on the generated calls; `onSuccess` puts the answer into the `getTransect` cache, calls the option, and refetches the transect lists and the drains of the organization (`refetchTransects`, `refetchDrains`). Callbacks are hook options, never `mutate` callbacks.
- `refetchTransects(queryClient, organizationId?: string)`: refetches the list, map and single-transect queries (of that organization when given), skipping queries that `waitsForPasskey`.
- `useAccessLiveUpdates`: `"transects-changed"` refetches that organization's transects and drains; `"drains-changed"` (3b) also refetches its transects and street network; `onOpen` refetches the transects too.
- `mayCreateTransect(me: MeResponse, organizationId: string): boolean`: a platform admin, an admin of the organization, or a coordinator of a working group in it. For showing buttons only.

- [ ] **Step 1: Write the failing tests** (helpers of `@padvinder/api-client/testing`, a fake server by URL):

```ts
test("useTransects pages with the cursor and sends search and group", ...);
test("useTransectMap asks for active ones only when told", ...);   // the fake API saw status=active
test("saving puts the answer in the cache and refetches the lists and the drains", ...);
test("a transects-changed event refetches that organization's transects and drains only", ...);
test("a drains-changed event refetches the transects and the street network of that organization", ...);
test("an update that fails with passkey_required is sent again after the confirmation, once", ...);
test("mayCreateTransect: platform admin, admin of it, coordinator in it yes; volunteer and coordinator elsewhere no", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/api-client`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the client hooks for transects and the street network"`

---

### Task 2: The map: a raw click, waypoints, and a handle for end-to-end tests

**Files:**

- Modify: `packages/ui/src/components/map/map-view.tsx`, `features.ts`, `layers.ts`, `map-layers.tsx`, `map-colors.ts`, `map-view.stories.tsx`, `map-view.browser.test.tsx`, `packages/ui/src/map.ts`, `apps/portal/src/testing/map-view-stub.tsx`
- Test: `packages/ui/src/components/map/features.test.ts`, `layers.test.ts`, `map-view.browser.test.tsx`

**Interfaces:**

- `MapViewProps` gains:
  - `onMapClick?: (position: MapPosition) => void`: every click on the map, with its longitude and latitude, whether or not it hit a feature; while set, the cursor is `crosshair`, except over a target when `onSelect` is set too.
  - `waypoints?: readonly MapPosition[]`: small markers (radius 4, fill `MAP_COLORS.waypointFill` `#ffffff`, stroke `MAP_COLORS.accent` 2 px), drawn above the transect lines and below the drains; no hit layer.
- `waypointFeatures(waypoints): FeatureCollection<Point, { id: string }>` (ids `w0`, `w1`, …) in `features.ts`; `MAP_SOURCE_IDS.waypoints = "padvinder-waypoints"`, `MAP_LAYER_IDS.waypoints` between `transectsLine` and `importMovesConnector` in `layers.ts`; `waypointLayers()`; `mapBounds` also spans `waypoints`.
- **Dev-only handle:** under the Vite dev server only (`import.meta.env.DEV`), `MapView` sets `window.padvinderMaps[ariaLabel] = map` on load and deletes it on unmount (`padvinderMaps` is created when missing). The property is declared in `map-view.tsx` with `declare global` inside an `if (import.meta.env.DEV)`-guarded helper `registerDevMap(label, map)`; a production build drops it. It exists for the Playwright test of Task 10, as the map plan's dev page did.
- The portal's map stub: also renders one button per transect (`aria-label` `Traject {id}`, calling `onSelect` with `kind: "transect"`), a button `Klik op de kaart` that calls `onMapClick` with the position set by its exported `setNextMapClick(position: MapPosition)`, and writes `waypoints.length` into `data-waypoints` and the number of drains per variant into `data-drains-{variant}`.

- [ ] **Step 1: Write the failing tests.**

```ts
// features.test.ts (add)
test("waypoints are points in order, and mapBounds spans them", ...);
// layers.test.ts: the existing "validates against the style spec" and "documented order" tests now include waypointLayers()
```

```tsx
// map-view.browser.test.tsx (add)
test("a click on empty map reports its position; a click on a drain too", async () => {
  // render with onMapClick; click the pixel of map.project([5.175, 52.0322]): called once with a position within 1e-5 of it
});
test("the dev handle names the map by its label", ...);   // window.padvinderMaps["Kaart van het traject"] is the MapLibre map; gone after unmount
```

- [ ] **Step 2: Run.** `pnpm test packages/ui/src/components/map`. Expected: FAIL.
- [ ] **Step 3: Implement.** Story `MapView` / `TransectEditor` gains `waypoints` (three made-up positions on its line) and an `onMapClick` that logs.
- [ ] **Step 4: Run.** `pnpm screenshots:update`, look at the changed image, `pnpm test:visual:docker`, `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** with the image. `git commit -m "Let the map report clicks and show waypoints"`

---

### Task 3: The route editor

**Files:**

- Create: `packages/ui/src/components/route-editor/route-state.ts`, `route-network.ts`, `use-route-editor.ts`
- Modify: `packages/ui/package.json` (dependencies), `pnpm-lock.yaml`, `packages/ui/src/map.ts`
- Test: `packages/ui/src/components/route-editor/route-state.test.ts`, `route-network.test.ts`, `use-route-editor.test.tsx`

**Interfaces** (the default: our own small controller on the snap mode's exported `Routing` and `terra-route`, without Terra Draw's drawing, as the proof's Task 4):

- `route-state.ts` (pure; no library import; positions are GeoJSON `Position`s):
  - `type RouteFinder = { snap(click: Position, maxMeters: number): Position | null; route(from: Position, to: Position): Position[] | null }`.
  - `type RouteState = { waypoints: Position[]; legs: Position[][] }` with `legs.length === max(0, waypoints.length - 1)`; `EMPTY_ROUTE`.
  - `addPoint(state, click, finder, snapMeters): RouteState`: the target is `finder.snap(click, snapMeters) ?? click` (also for the first point, so a first click far from every street stays where it was clicked); a target equal to the last waypoint changes nothing; the new leg is `finder.route(last, target) ?? [last, target]`, with its first and last coordinate set exactly to `last` and `target`.
  - `undo(state)`: drops the last waypoint and its leg; on one waypoint gives `EMPTY_ROUTE`.
  - `lineOf(state): Position[]`: the legs joined without repeating the shared coordinate; `[]` below two waypoints.
  - `fromSaved(waypoints, line): RouteState | null`: splits the saved line at its waypoints, in order (the first waypoint must be the line's first coordinate, each next one found further along, the last one its last coordinate), so `lineOf(fromSaved(w, l))` equals `l` exactly; null when that fails.
  - `fromWaypoints(waypoints, finder, snapMeters)`: `addPoint` for each, the fallback when `fromSaved` is null.
- `route-network.ts` (the only file that imports `terra-route` and `terra-draw-route-snap-mode`):
  - `ROUTE_EDITOR_SETTINGS = { snapMeters: 25, densifySpacingM: 10 as number | null }` (defaults until the report says otherwise).
  - `densifyNetwork(network: StreetNetwork, spacingM: number): StreetNetwork`: adds evenly spaced coordinates (linear in longitude and latitude) between neighbours more than `spacingM` apart (measured with `terra-route`'s `createCheapRuler`, which answers kilometers), keeping every original coordinate unchanged, so crossings still share coordinates and the server still matches each edge to its street.
  - `createRouteFinder(network: StreetNetwork): RouteFinder`: an empty network gives a finder whose `snap` and `route` answer null. Otherwise densify, `new TerraRoute({ distanceMeasurement: createCheapRuler(<the network's middle latitude>) })`, the adapter `{ getRoute: (a, b) => terraRoute.getRoute(a, b), setNetwork: (n) => terraRoute.buildRouteGraph(n), expandNetwork: (n) => terraRoute.expandRouteGraph(n) }`, `new Routing({ network, useCache: true, routeFinder })`; `snap(click, maxMeters)` is `routing.getClosestNetworkCoordinates(click, 1, maxMeters / 1000)[0] ?? null` (kilometers); `route(a, b)` is `routing.getRoute(a, b)?.geometry.coordinates ?? null`.
- `use-route-editor.ts`:
  - `type RouteEditor = { status: "loading" | "ready"; waypoints: Position[]; line: Position[]; canUndo: boolean; addPoint(click: MapPosition): void; undo(): void; startOver(): void }`.
  - `useRouteEditor(input: { network: StreetNetwork | undefined; saved?: { waypoints: Position[]; line: Position[] } }): RouteEditor`. The finder is built once per network (`useMemo`); `status` is `ready` once it exists. With `saved`, the state starts as `fromSaved(saved)` at once (no routing needed); only when that is null does it wait for the finder and use `fromWaypoints`. `addPoint` before `ready` does nothing. `startOver` gives `EMPTY_ROUTE`. `canUndo` when there is a waypoint.
- `packages/ui/src/map.ts` exports `useRouteEditor`, `RouteEditor`, and for tests `createRouteFinder`, `densifyNetwork`, the state functions.

- [ ] **Step 1: Read the proof's report** (`docs/superpowers/proofs/2026-12-route-editor-proof.md`), its "Decision" and "For the builder". Then, exactly one of:
  - **A. The report chose our own controller on `Routing` and `terra-route` (its Task 4).** This task as written. Set `ROUTE_EDITOR_SETTINGS` to the report's values (`snapMeters`; `densifySpacingM`, or `null` for no densifying; the distance function: `createCheapRuler` or `haversineDistance`, both in kilometers) and adapt the adapter in `route-network.ts` if the report's adapter differs. Nothing outside `route-network.ts` changes.
  - **B. The report chose `terra-draw-route-snap-mode` as is** (undo, start over and editing passed through its public API). Add `terra-draw-maplibre-gl-adapter@1.5.0` (exact). `use-route-editor.ts` then drives a `TerraDraw` with `TerraDrawRouteSnapMode` (the report's options) on the map: `useRouteEditor` takes `map: maplibregl.Map | null` as well; `addPoint` is removed from `RouteEditor` (the mode takes the clicks, so the page passes no `onMapClick`); `undo`, `startOver` and loading a saved line call what the report names; `waypoints` and `line` come from the mode's `change` and `finish` events as the report describes. `route-network.ts` keeps `createRouteFinder` as the mode's `routing`. `route-state.ts` keeps only what the report's edit path needs. The hook's tests become browser tests (`use-route-editor.browser.test.tsx`, run by `pnpm test:visual`), because Terra Draw needs a map. Task 8 wires the map instead of `onMapClick`; nothing else in Tasks 4 to 10 changes.
  - **C. The report chose `route_snapper`.** Its graph is a binary file that the npm package cannot build. If the report names a way to build it in the browser or in our Node API without a Rust toolchain on the server, wrap `RouteSnapper` in `use-route-editor.ts` per the report (its `undo`, `clearState`, `editExisting` with the stored waypoints), with `route-network.ts` building the graph, and record it in "Deviations". Otherwise stop the editor tasks (3 and 8) and report to the maintainer: the design's lazily fetched network does not fit, and that choice is theirs.
  - **D. No option passed, or the report is not on `main`.** Stop Tasks 3 and 8 and report to whoever runs this plan; do the other tasks.
  - In every case: if the report says the organization's network (the L size or larger) is not smooth, record it in "Deviations" and tell the maintainer; do not invent tiling.
- [ ] **Step 2: Install.** `pnpm --filter @padvinder/ui add --save-exact terra-route@0.0.19 terra-draw-route-snap-mode@0.4.1 terra-draw@1.40.0` (case A; case B adds the adapter).
- [ ] **Step 3: Write the failing tests.**

```ts
// route-state.test.ts (a stub finder over a hand-made graph: A–B–C along a street, D unconnected, snap within the given meters)
test("a second point on the network routes along it", () => {
  const state = addPoint(addPoint(EMPTY_ROUTE, nearA, finder, 25), nearC, finder, 25);
  expect(lineOf(state)).toEqual([A, B, C]);
  expect(state.waypoints).toEqual([A, C]);
});
test("a click beyond snapMeters stays where it was clicked, with a straight leg", ...);
test("a first click far from every street stays where it was clicked", ...);
test("a point in an unconnected part gets a straight leg", ...);   // to D: [C, D]
test("clicking the last point again changes nothing", ...);
test("undo removes the last point and its leg; undo on one point gives the empty state", ...);
test("fromSaved gives the saved line back exactly, without routing, and undo works on it", ...);   // a finder that throws when called
test("fromSaved is null when a waypoint is not on the line", ...);
// route-network.test.ts (the real libraries, Vitest in Node)
test("routes along a hand-made network of five segments and snaps within the meters given", ...);
test("densifying keeps every original coordinate and leaves no gap above the spacing", ...);
test("an empty network snaps and routes nothing", ...);
```

```tsx
// use-route-editor.test.tsx (renderHook; the network from route-network.test's hand-made one)
test("is loading without a network, ready with one, and ignores clicks before", ...);
test("starts from the saved line at once, before the network has loaded", ...);
test("startOver empties the line", ...);
```

- [ ] **Step 4: Run.** `pnpm test packages/ui/src/components/route-editor`. Expected: FAIL.
- [ ] **Step 5: Implement.**
- [ ] **Step 6: Run.** `pnpm check`. Then `pnpm --filter @padvinder/portal build` and check that `terra-route` is only in the chunk that holds the map (`grep -l "buildRouteGraph" apps/portal/dist/assets/*.js` names the chunk that also holds `maplibre`). Remove the build output. Expected: PASS and that.
- [ ] **Step 7: Commit.** `git commit -m "Add the route editor behind useRouteEditor"`

---

### Task 4: Drains along the line, in the browser

**Files:**

- Create: `packages/ui/src/lib/along-line.ts`, `packages/ui/src/lib/transect-drains.ts`
- Modify: `packages/ui/src/index.ts`
- Test: `packages/ui/src/lib/along-line.test.ts`, `packages/ui/src/lib/transect-drains.test.ts`

**Interfaces:**

- `along-line.ts` (positions are GeoJSON `Position`s; points `MapPosition`):
  - `ALONG_BROWSER_MARGIN_M = 0.05`.
  - `distanceM(a: Position, b: Position): number` and `distanceToLineM(point: MapPosition, line: readonly Position[]): number`: meters in a local projection with WGS84 factors at the point's latitude (the formula below); the shortest distance to any edge of the line.
  - `lineLengthM(line): number` (shown while editing; the saved length is the server's).
  - `locateOnLine(point: MapPosition, line: readonly Position[]): number`: as `ST_LineLocatePoint` on geometry: in plain longitude–latitude degrees, the edge closest to the point (the first one on a tie), the projection onto it clamped to the edge, and the fraction of the line's planar length up to that projection (0 for a line of zero length).
  - `isAlongLine(point, line): boolean`: `line.length >= 2 && distanceToLineM(point, line) <= ALONG_TRANSECT_M - ALONG_BROWSER_MARGIN_M`.

```ts
// The local projection (cheap-ruler's WGS84 factors): meters per degree at latitude `lat`.
const RE = 6378.137,
  FE = 1 / 298.257223563,
  E2 = FE * (2 - FE),
  RAD = Math.PI / 180;
function metersPerDegree(lat: number): { kx: number; ky: number } {
  const m = RAD * RE * 1000;
  const cos = Math.cos(lat * RAD);
  const w2 = 1 / (1 - E2 * (1 - cos * cos));
  const w = Math.sqrt(w2);
  return { kx: m * w * cos, ky: m * w * w2 * (1 - E2) };
}
```

- `transect-drains.ts`:
  - `type LineDrain = { id: string; municipalId: string; street: string | null; houseNumber: string | null; position: MapPosition }`.
  - `followLine(onTransect: readonly string[], drains: readonly LineDrain[], previousLine: readonly Position[], nextLine: readonly Position[]): string[]`: adds the drains along `nextLine` that were not along `previousLine`; removes those along `previousLine` that are not along `nextLine`; keeps every other ID as it is (a drain taken off stays off; a drain that was not along before stays on, marked).
  - `transectDrainLists(onTransect, drains, line): { onTransect: (LineDrain & { alongLine: boolean })[]; alongNotOn: LineDrain[] }`: both in walking order (`locateOnLine`, then ID); IDs that are no drain of the list are left out.

- [ ] **Step 1: Write the failing tests.**

```ts
// along-line.test.ts
test("the shared cases of the server: the same along set, order and distances", () => {
  const cases = JSON.parse(readFileSync(new URL("../../../contracts/src/fixtures/along-line-cases.json", import.meta.url), "utf8"));
  for (const drain of cases.drains)
    expect(Math.abs(distanceToLineM(drain, cases.line) - cases.expected.distancesM[drain.id])).toBeLessThan(0.02);
  expect(cases.drains.filter((d) => isAlongLine(d, cases.line)).map((d) => d.id).sort()).toEqual([...cases.expected.along].sort());
  expect(orderOf(cases)).toEqual(cases.expected.order);   // sort the along ones by locateOnLine, then id
});
test("a line of one coordinate has nothing along it", ...);
// transect-drains.test.ts
test("a drain is added when the line comes near it, and removed when the line leaves it", ...);
test("a drain taken off stays off while the line stays near it", ...);
test("a drain moved away by an import stays on the transect, marked, until it is taken off", ...);
test("starting over removes the drains the line had added, not the marked one", ...);
test("both lists come in walking order", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/ui/src/lib/along-line.test.ts packages/ui/src/lib/transect-drains.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Follow the line with the drains along it, as the server does"`

---

### Task 5: Components and texts in packages/ui

**Files:**

- Create: `packages/ui/src/components/ui/switch.tsx` (by `pnpm dlx shadcn add switch` in `packages/ui`, then the AGENTS.md rewrite of `cn`), `packages/ui/src/lib/transects.ts`, `packages/ui/src/components/transects/transect-table.tsx`, `transect-drain-list.tsx`, `transect-fields.tsx`, `route-editor-box.tsx`, `fixtures.ts`, each component with `.stories.tsx`
- Modify: `packages/ui/src/index.ts`, `packages/ui/src/lib/drains.ts` (`importChangeText`), `packages/ui/src/lib/messages.ts`
- Test: `packages/ui/src/lib/transects.test.ts`, `packages/ui/src/lib/drains.test.ts`, `packages/ui/src/lib/messages.test.ts`, `transect-table.test.tsx`, `transect-drain-list.test.tsx`, `transect-fields.test.tsx`, `route-editor-box.test.tsx`

**Interfaces:**

- `lib/transects.ts`: `transectSubtitle({ kind, workingGroupName, drainCount, lengthM, active }): string` (the "Detail subtitle" row); `transectSubtitleParts({ kind, workingGroupName, drainCount, lengthM }): string` (the same without ` · Actief …`, for the editor, which puts the switch after it); `transectLegendLabel(name, lengthM): string` (`Rondje Noord · 1,1 km`); `transectCountsText(drainCount, lengthM): string` (`8 putten · 1,1 km`).
- `importChangeText(row)` appends one part `ligt niet meer langs traject {naam}` per `row.noLongerAlong` item.
- `messages.ts`: the two API error texts; `transectNameTakenMessage`; the three save-check texts as exported constants (`transectNameMissingMessage`, `transectTooFewPointsMessage`, `transectDrainsNotAlongMessage`).
- `TransectTable({ transects, hoveredId, onHover, onOpen })` with `TransectSummary` rows: headers of the table above, the name with a 12 px dot in its colour, `formatLength(lengthM)`, an inactive row in muted text; a row is a button row (`onOpen(id)` on click and Enter), hover as `DrainTable` of 3b.
- `TransectDrainList({ heading, drains, mode, onRemove, onAdd })`: `drains: (LineDrain & { alongLine?: boolean })[]`; `mode` `view` (an ordered list, numbers from 1), `onTransect` (ordered, with ✕), `along` (unordered, with `Voeg toe`); a drain with `alongLine === false` shows the mark; an empty list shows nothing under its heading. The list is labelled by its heading (`aria-labelledby`), so tests find it as `getByRole("list", { name })`. Headings are passed in (`Putten op dit traject ({n}), in loopvolgorde` and `Langs dit traject, niet erop ({n})`).
- `TransectFields({ name, onNameChange, nameError, workingGroups, workingGroupId, onWorkingGroupChange })`: `Naam` (`Input`), `Werkgroep` (`Select`; with one choice still shown, disabled), the checkbox `Puttenroute` (checked and disabled in v1) with the ⓘ button (`aria-expanded`) that shows the spec's text below it.
- `RouteEditorBox({ status, canUndo, onUndo, onStartOver, onRetry })` with `status: "loading" | "ready" | "failed"`: the instruction text and the two `TextButton`s (`Ongedaan maken` disabled without `canUndo`, both disabled unless `ready`); `loading` adds `Straten en paden laden…`, `failed` the failure text with `Probeer opnieuw`. It sets `data-route-editor={status}` on its root (the end-to-end test waits for `ready`).
- `fixtures.ts`: made-up transects and drains for the stories, from the map plan's `mapFixtureEditorDrains` and `mapFixtureEditorTransects`.

- [ ] **Step 1: Write the failing tests.**

```ts
test.each([
  [{ kind: "drain", workingGroupName: "Noord", drainCount: 8, lengthM: 1100, active: true }, "Puttenroute · Noord · 8 putten · 1,1 km · Actief ✓"],
  [{ kind: "drain", workingGroupName: "Noord", drainCount: 1, lengthM: 650, active: false }, "Puttenroute · Noord · 1 put · 650 m · Actief ✗"],
  [{ kind: "regular", workingGroupName: "Zuid", drainCount: 0, lengthM: 2000, active: true }, "Zuid · 0 putten · 2,0 km · Actief ✓"],
])("transectSubtitle %j", ...);
test("a moved drain names each transect it left", () =>
  expect(importChangeText({ ...movedRow, movedM: 4.2, noLongerAlong: [{ transectId: "t", name: "Esdoornlaan" }] }))
    .toBe("4 m verplaatst · ligt niet meer langs traject Esdoornlaan"));
test("the list marks a drain that is no longer along the line, and ✕ takes it off", ...);
test("Voeg toe reports the drain", ...);
test("the Puttenroute checkbox is checked and cannot be changed; ⓘ shows the text", async () => {
  expect(screen.getByRole("checkbox", { name: "Puttenroute" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Puttenroute" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Wat is een puttenroute?" }));
  expect(screen.getByText(/^Een puttenroute is een traject om putten te controleren\./)).toBeVisible();
});
test("the editor box disables its buttons until the network is ready", ...);
test("the table opens a transect on click and greys an inactive one", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/ui`. Expected: FAIL.
- [ ] **Step 3: Implement.** Stories: `TransectTable` / `List` (one inactive; `visualViewport` 1024×768); `TransectDrainList` / `View`, `OnTransectWithMark`, `Along`; `TransectFields` / `New`, `InfoOpen`; `RouteEditorBox` / `Loading`, `Ready`, `Failed`; `Switch` / `OnAndOff`.
- [ ] **Step 4: Run.** `pnpm screenshots:update`, look at every new image, `pnpm test:visual:docker`, `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** with the images. `git commit -m "Add the transect table, drain lists, fields and editor box"`

---

### Task 6: The list page and the navigation item

**Files:**

- Create: `apps/portal/src/pages/transects-page.tsx`
- Modify: `apps/portal/src/router.tsx`, `apps/portal/src/layout/navigation.ts`
- Test: `apps/portal/src/pages/transects-page.test.tsx`, `apps/portal/src/layout/navigation.test.ts`

**Interfaces:**

- `navigationFor`: `{ label: "Trajecten", to: "/transects" }` right after `Putten`, for `managesSomething(me)`.
- Routes, each inside `RequireManagesSomething`: `transects` (`TransectsPage`), `transects/new`, `transects/:transectId`, `transects/:transectId/edit` (the last three `TransectPage` with `mode` `new`, `view`, `edit`; Tasks 7 and 8).
- `TransectsPage`: the organization from `useChosenOrganization(drainOrganizationsFor(me, all))` with `OrganizationChooser` (3b); title `Trajecten`; `Nieuw traject` (a link to `/transects/new?organization={id}`) when `mayCreateTransect`; the search field (debounced 300 ms into `?search=`) and the `Werkgroep` select (`?workingGroup=`; the options are the distinct working groups of the organization's transects from `useTransectMap(org, {})`, by name); `MapSplitLayout` with `TransectTable` (`useTransects`, `Toon meer trajecten`, the empty texts) and `MapView` (`ariaLabel="Kaart van de trajecten"`, every drain `muted` from `useDrainMap(org, { filter: "all" })`, the transects of `useTransectMap(org, filters)` in their colours and the inactive ones `muted`, mounted once per organization with the bounds of the first answers, the Netherlands without any). Hover both ways on `kind: "transect"`; a click on a row or a line opens `/transects/{id}`.

- [ ] **Step 1: Write the failing tests** (map stub; the fake API of the page tests):

```tsx
test("a coordinator sees the list with Nieuw traject; an inactive transect is grey", ...);
test("search and working group go into the address and to the server", ...);
test("a click on a row or on a line opens the transect", ...);
test("hovering a row accents its line", ...);   // data-hovered "transect:t1"
// navigation.test.ts (add)
test("Trajecten comes after Putten for everyone who manages something", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/portal`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the transects list with its map, and the navigation item"`

---

### Task 7: The transect page

**Files:**

- Create: `apps/portal/src/pages/transect-page.tsx`
- Test: `apps/portal/src/pages/transect-page.test.tsx`

**Interfaces:**

- `TransectPage({ mode }: { mode: "view" | "edit" | "new" })`; this task builds `view` and the shared header; `edit` and `new` render `TransectEditor` (Task 8).
- `view`: `useTransect(transectId)`; 404 or 403: `NotFoundPage`; keyed by the transect ID. The header copies the working group page's: `h1` the name, the subtitle `transectSubtitle(...)`, and `Wijzig` (a link to `/transects/{id}/edit`) when `transect.mayEdit`. `MapSplitLayout`: left the heading `Putten op dit traject ({n}), in loopvolgorde` with `TransectDrainList` `view` (marks from `alongLine`); right `MapView` (`ariaLabel="Kaart van het traject"`): the transect's line in its colour, the other transects of `useTransectMap(org, {})` `muted`, its drains `numbered` (colour, `number` = position), `alongDrains` `along`, every other drain of `useDrainMap(org, { filter: "all" })` `muted`; legend `transectLegendLabel` (line) and `langs het traject, niet erop` (`dashedRing`, `MAP_COLORS.noTransectRing`); the view the bounds of the line and its drains.

- [ ] **Step 1: Write the failing tests.**

```tsx
test("shows the name, the subtitle and the drains in walking order", async () => {
  expect(await screen.findByRole("heading", { level: 1, name: "Rondje Noord" })).toBeVisible();
  expect(screen.getByText("Puttenroute · Noord · 3 putten · 1,1 km · Actief ✓")).toBeVisible();
  expect(within(screen.getByRole("list", { name: /Putten op dit traject \(3\)/ })).getAllByRole("listitem").map((i) => i.textContent))
    .toEqual([expect.stringMatching(/^VBS-003/), expect.stringMatching(/^VBS-001/), expect.stringMatching(/^VBS-007/)]);
});
test("Wijzig shows only with mayEdit", ...);
test("a drain no longer along the line is marked", ...);
test("the map numbers the drains on it, dashes those along it and greys the rest", ...);   // stub data-drains-numbered 3, data-drains-along 1
test("a transect that does not exist, or of another organization, is the not-found page", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/portal/src/pages/transect-page.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the transect page"`

---

### Task 8: Editing and making a transect

**Files:**

- Create: `apps/portal/src/pages/transect-editor.tsx`, `apps/portal/src/pages/use-transect-draft.ts`
- Modify: `apps/portal/src/pages/transect-page.tsx`
- Test: `apps/portal/src/pages/transect-editor.test.tsx`, `apps/portal/src/pages/use-transect-draft.test.ts`

**Interfaces:**

- `transectGroupChoices(me: MeResponse, managed: readonly ManagedWorkingGroup[], organizationId: string, currentId?: string): { id: string; name: string }[]` (in `use-transect-draft.ts`): for a platform admin or an admin of the organization, its active groups from `managed`; for anyone else, the active groups of the organization they coordinate; plus the current group when it is not among them; by name (`localeCompare(…, "nl")`).
- `useTransectDraft(input: { transect?: Transect; organizationId: string; drains: readonly LineDrain[]; network: StreetNetwork | undefined; defaultWorkingGroupId?: string })`: holds `name`, `workingGroupId`, `active`, the `useRouteEditor` (with `saved` from the transect), and `onTransect` (the transect's drain IDs at first; `followLine` on every change of the editor's line, comparing with the previous line in a ref; `remove(id)`, `add(id)`). It returns those, `lists` (`transectDrainLists`), `lengthM` (`lineLengthM`), `dirty` (anything differs from the start), and `check(): string | null` (the first failing save check, in the order name, points, not along). It is initialized once per page (keyed by transect ID, or `new`); later refetches of the transect do not reset it.
- `TransectEditor({ mode, transect?, organizationId })`, rendered by `TransectPage` for `edit` (only when `transect.mayEdit`, else `NotFoundPage`) and `new` (only when `mayCreateTransect(me, organizationId)`, the organization from `?organization=` through `useChosenOrganization`):
  - Header: `h1` the transect's name (`Nieuw traject` for a new one); the subtitle `transectSubtitleParts` with the chosen group's name, the draft's drain count and length, then `·` and a `Switch` labelled `Actief`; in place of `Wijzig` the buttons `Annuleer` and `Bewaar`.
  - Left: `TransectFields`, `TransectDrainList` `onTransect` (✕ is `remove`), `TransectDrainList` `along` (`Voeg toe` is `add`), and the footer `transectCountsText`.
  - Right: `MapView` (`ariaLabel="Kaart van het traject"`, `onMapClick` is `editor.addPoint`, `waypoints`, the draft's line in the transect's colour (a new one: `MAP_COLORS.accent`), the other transects `muted`, the draft's drains `numbered`, `alongNotOn` `along`, the rest `muted`, `instructions` is `RouteEditorBox` with the network's status (`useStreetNetwork`: `loading`, `failed` with `refetch`, else the editor's `status`)), mounted once with the bounds of the transect, or of the organization's drains for a new one.
  - `Bewaar`: `check()` shows its text above the buttons and sends nothing. Otherwise `new` sends `useCreateTransect` with `{ workingGroupId, name, kind: "drain", active, route }`, `edit` sends `useUpdateTransect` with `updatedAt` from the loaded transect and every field, `route` only when the line, the waypoints or the drains changed; `route` is `{ waypoints: { type: "MultiPoint", coordinates }, line: { type: "LineString", coordinates }, drainIds }`. The button is disabled while saving. `onCreated` / `onSaved`: the toast `Traject {naam} is bewaard.` and `navigate("/transects/{id}")`. Errors: `name_taken` under `Naam`; `transect_changed` its text with `Laad opnieuw` (refetches the transect and remounts the draft, dropping the drawing); everything else `apiErrorMessage` above the buttons. The drawing stays on screen after any error.
  - `Annuleer`: without changes it goes back (`/transects/{id}`, or `/transects?organization={id}` for a new one); with changes it asks first (`ConfirmDialog`, `cancelLabel="Terug"`, `confirmLabel="Gooi weg"`).

- [ ] **Step 1: Write the failing tests** (map stub with `setNextMapClick`; `useRouteEditor` mocked in the page test by a fake editor whose `addPoint` appends to a line the test controls; the real hook is Task 3's):

```ts
// use-transect-draft.test.ts
test("the line passing a drain adds it; undo takes it off again", ...);
test("a drain taken off with ✕ moves to the along list and stays off", ...);
test("check refuses an empty name, fewer than two points, and a marked drain, in that order", ...);
test("transectGroupChoices: an admin gets every active group of the organization, a coordinator only theirs plus the current one", ...);
```

```tsx
// transect-editor.test.tsx
test("a new transect: the title, the checked and disabled Puttenroute, the switch on, and two clicks make a line with its drains", ...);
test("Bewaar sends the route once and opens the saved transect with a toast", ...);
test("a double click on Bewaar sends one request", ...);
test("editing sends updatedAt and leaves out an unchanged route", ...);
test("a name taken in the group shows under Naam", ...);
test("someone else's save shows the conflict with Laad opnieuw, and keeps the drawing until then", ...);
test("Bewaar refuses while a drain is no longer along the line, until it is taken off", ...);
test("Annuleer leaves at once without changes, and asks with changes", ...);
test("a passkey confirmation sends the save again once, and toasts once", ...);
test("a volunteer's or another group's coordinator's edit address is the not-found page", ...);   // mayEdit false
```

- [ ] **Step 2: Run.** `pnpm test apps/portal/src/pages/transect-editor.test.tsx apps/portal/src/pages/use-transect-draft.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Then by hand: `pnpm dev`, log in as `coordinator@example.test`, open `Rondje Noord` from the seed, `Wijzig`, undo two points, click along another street, see drains join and leave the lists, `Bewaar`. Expected: PASS and that. Stop `pnpm dev`.
- [ ] **Step 5: Commit.** `git commit -m "Edit and make transects in the portal"`

---

### Task 9: Transects on the drains page and in the import overview

**Files:**

- Modify: `apps/portal/src/pages/drains-page.tsx`, `apps/portal/src/pages/drain-import-overview-page.tsx` (only if `importChangeText` is not already used for every row)
- Test: `apps/portal/src/pages/drains-page.test.tsx`, `apps/portal/src/pages/drain-import-overview-page.test.tsx`

**Interfaces:**

- `DrainsPage`: the badges `Alles`, `Niet in een traject` (`notInTransect`), `Ver van een straat`; `MapView` gets `transects` from `useTransectMap(org, { status: "active" })` in their colours, and the legend `transectLegendLabel` per transect (by name) before `niet in een traject` and `ver van een straat`; a click on a line opens `/transects/{id}`. The table's "Trajecten" column and the popup already show `Drain.transects` (3b), now filled by 4a.
- The import overview shows `noLongerAlong` through `importChangeText` (Task 5).

- [ ] **Step 1: Write the failing tests.**

```tsx
test("Niet in een traject filters through the server", ...);   // the fake API saw filter=notInTransect
test("the map shows the active transects, and the legend names each with its length", ...);
test("a click on a transect line opens it", ...);
test("a moved drain that left a transect says so in the import overview", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/portal/src/pages/drains-page.test.tsx apps/portal/src/pages/drain-import-overview-page.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Show transects on the drains page and in the import overview"`

---

### Task 10: The end-to-end test

**Files:**

- Create: `e2e/portal-transects.spec.ts`, `e2e/helpers/drains.ts`, `e2e/helpers/map.ts`
- Test: `e2e/portal-transects.spec.ts`

**Interfaces:**

- `importDrains(context: BrowserContext, organizationId: string, file: string): Promise<void>` (`e2e/helpers/drains.ts`): through `context.request` with `Origin` set to the portal's origin, as an admin whose session is confirmed: `POST /api/organizations/{id}/drain-imports` (multipart: `srid` `4326`, then the file), poll `GET /api/drain-imports/{id}` every second until `ready` (60 s), `POST /api/drain-imports/{id}/apply`.
- `clickMapAt(page: Page, label: string, position: { longitude: number; latitude: number }): Promise<void>` (`e2e/helpers/map.ts`): waits for `data-map-state="idle"` in the region named `label`, reads the pixel with `window.padvinderMaps[label].project([longitude, latitude])` (Task 2's dev handle), adds the canvas's bounding box, and clicks there.

- [ ] **Step 1: Write the test.**

```ts
test("an admin draws a drain route along two drains and saves it", async ({ page, context }) => {
  const group = createWorkingGroup();
  await createSession(context, group.adminAddress);
  await confirmSession(context);
  await importDrains(context, group.organizationId, "e2e/fixtures/putten-e2e.geojson");
  const [first, second] = drainsOf("e2e/fixtures/putten-e2e.geojson");   // E2E-1 and E2E-2 positions, read from the file
  await page.goto(`/transects/new?organization=${group.organizationId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Nieuw traject" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Puttenroute" })).toBeDisabled();
  await expect(page.locator('[data-route-editor="ready"]')).toBeVisible({ timeout: 30_000 });
  await clickMapAt(page, "Kaart van het traject", first);
  await clickMapAt(page, "Kaart van het traject", second);
  const onTransect = page.getByRole("list", { name: /Putten op dit traject/ });
  await expect(onTransect).toContainText("E2E-1");
  await expect(onTransect).toContainText("E2E-2");
  const name = `e2e-traject ${randomWord()}`;
  await page.getByLabel("Naam").fill(name);
  await page.getByRole("button", { name: "Bewaar" }).click();
  await expect(page).toHaveURL(/\/transects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText(new RegExp(`^Puttenroute · ${group.name} · \\d+ putten · .+ · Actief ✓$`))).toBeVisible();
  await page.getByRole("link", { name: "Wijzig" }).click();
  await page.getByRole("button", { name: "Ongedaan maken" }).click();
  await expect(onTransect).not.toContainText("E2E-2");
  await page.getByRole("button", { name: "Annuleer" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Gooi weg" }).click();
  await expect(page.getByRole("list", { name: /Putten op dit traject/ })).toContainText("E2E-2");
});
test("the coordinator of another group sees the transect without Wijzig", ...);   // addWorkingGroup; that coordinator opens /transects, the row, no "Wijzig"
```

- [ ] **Step 2: Run.** `pnpm dev` (the worker must run; `MAP_STYLE=fixture` and `OVERPASS_ENDPOINTS=none` in `.env.local` to match CI), then `pnpm test:e2e e2e/portal-transects.spec.ts`. Expected: PASS. If the network stays empty, the fresh organization's drains lie outside the seeded cells (3b's file must lie inside them).
- [ ] **Step 3: Run** the whole suite once: `pnpm test:e2e`. Expected: PASS. Remove the two `.env.local` lines.
- [ ] **Step 4: Commit.** `git commit -m "Test drawing and saving a transect end to end"`

---

### Task 11: The glossary, AGENTS.md, and the pull request

**Files:**

- Modify: `AGENTS.md`

- [ ] **Step 1: Update `AGENTS.md`:**
  - "Current state": one sentence with the date and this plan's path: the portal has Trajecten (`/transects`, `/transects/{id}`, `/transects/{id}/edit`, `/transects/new`) with the route editor, and the drains page shows transects; with it the drain register design (slice 3a) is done; what volunteers see is slice 3b.
  - Glossary: the row `traject` / `transect` says "A fixed line that volunteers walk, with its working group, its drains in walking order, and one of two kinds: a puttenroute (`drain`) or a regular transect (`regular`)"; the row `puttenroute` says "A transect of kind `drain`: for checking drains; walking it needs the safety test"; a new row `traject` (regular) / `transect` of kind `regular`: "Every other transect, such as one for the toad migration; drains along it may be offered, checking them is optional. Not made in v1"; a new row `langs een traject` / `alongLine`: "Within 15 m of its line, on `geography`".
  - Tech stack, "Drawing lines on the map": the library and versions the editor uses (as Task 3 ended), status Decided, and a pointer to the proof's report; if the proof pull request already changed the row, check it matches.
  - "The portal" (Frontend): Trajecten after Putten; the transect page's three modes; who sees `Nieuw traject` (`mayCreateTransect`) and `Wijzig` (`mayEdit` from the API).
  - A new subsection "### The route editor" under Frontend: `useRouteEditor` is the one interface; `route-network.ts` is the one module that imports the routing library (and what its settings mean); `fromSaved` keeps a saved line exactly; the drains follow the line through `followLine` and `transectDrainLists`, with `isAlongLine` 5 cm stricter than the server and `locateOnLine` as `ST_LineLocatePoint`, both pinned to PostGIS by `along-line-cases.json` (change both sides together); the editor lives in `@padvinder/ui/map`.
  - "The map" (map plan's section): `onMapClick`, `waypoints`, and the dev-only `window.padvinderMaps` for end-to-end tests (`e2e/helpers/map.ts`).
  - Tests: `e2e/portal-transects.spec.ts` imports drains through the API (`e2e/helpers/drains.ts`) into the seeded cells and clicks the map through `clickMapAt`.
- [ ] **Step 2: Run** `pnpm format && pnpm check && pnpm test:visual:docker`. Expected: PASS.
- [ ] **Step 3: Commit, push, open the pull request.** `git commit -m "Document transects in the portal and the route editor"`; push and open "Transects in the portal: list, page and route editor", whose body says which route editor case of Task 3 applied and ends with the line your session's instructions give.

## Decisions made while planning

Author's calls, in the spirit of the design:

1. **The route editor sits behind one hook, `useRouteEditor`,** with one module importing the library, so the proof's outcome changes one or two files; the default is the proof's Task 4 (our own controller on `Routing` and `terra-route`), because the planner of the proof found no undo and no public way to continue a line in the snap mode.
2. **A saved line is loaded by splitting it at its waypoints, not routed again,** so a later street fetch never changes a saved transect when it is opened; routing again is only the fallback for a line whose waypoints do not lie on it.
3. **A first click far from every street stays where it was clicked** (`snapMeters`, 25 m by default), and so does any click beyond it: the design's straight leg "where there is no way", and Review Focus 1 of the proof.
4. **The network is densified in the browser** (10 m by default), so a click halfway along a long straight street lands near the click, not at a crossing; the added coordinates lie on the street, and the server's street runs still match them (4a's decision 7).
5. **Drains follow the line both ways:** the line coming near adds a drain, the line leaving it takes it off again (so "Ongedaan maken" and "Opnieuw" undo what they caused); a drain taken off with ✕ stays off; a drain not along the line before the edit stays on, marked.
6. **The browser counts "along" 5 cm stricter than the server,** so a drain the browser puts on a transect is never refused on save; the shared cases keep the two in step.
7. **No preview leg while the pointer moves:** the line grows on click; it keeps the editor simple and cheap on a weak laptop. A follow-up if people ask.
8. **"Annuleer" asks only when something changed,** because a drawn route is work to lose.
9. **The waypoints are drawn on the map,** so a person sees what "Ongedaan maken" will remove.
10. **The working group filter of the list takes its options from the organization's transects,** because a coordinator's list of managed groups holds only their own groups, while they see every transect of the organization.
11. **The map gets a dev-only handle,** `window.padvinderMaps`, so the end-to-end test can click a longitude and latitude; it is absent from production builds, like the dev-only routes.
12. **Lines on the drains page open their transect,** as drains open themselves there.

## Deviations

Recorded while building. One line each: what, and why.

- 1 December 2026, Task 3: the snap distance is on the screen, not a fixed 25 m (ruling R2): `ROUTE_EDITOR_SETTINGS = { snapPixels: 15, densifySpacingM: 10 }`, `snapMetersAt(metersPerPixel) = max(15 × metersPerPixel, 10)`, and `RouteEditor.addPoint(click, metersPerPixel)`; the proof report found 25 m too far when zoomed in and the floor needed against the densified coordinates.
- 1 December 2026, Task 3: route-state's `addPoint` returns `{ state, refused }` and refuses a click (state unchanged) that would make more than `MAX_TRANSECT_WAYPOINTS` waypoints, more than `MAX_TRANSECT_LINE_COORDINATES` line coordinates or a line longer than `MAX_TRANSECT_LENGTH_M` by `lineLengthM`; `RouteEditor.limit` names the last refused click (ruling R3), so the editor never draws what the API refuses.
- 1 December 2026, Task 3: the finder's `route` answers null unless both ends are coordinates of the densified network, because terra-route adds a node for every unknown position and then searches the whole network for it; an off-network point gets a straight leg, as before.
- 1 December 2026, Task 3: the `fromWaypoints` fallback snaps with `snapMetersAt(0)` (the 10 m floor), since loading has no zoom; `saved` is read once, when the hook mounts (remount with a `key` to load another version).
- 1 December 2026, Task 3: importing `Routing` from `terra-draw-route-snap-mode` (it has no subpath export) also bundles Terra Draw's base classes, about 23 kB (7 kB gzipped), because the snap mode destructures them at module level; while no page uses `useRouteEditor`, terra-route itself is tree-shaken, so Step 6's `buildRouteGraph` chunk check is repeated in Task 8.
- 1 December 2026, Task 2: `MapView` gained `onMapClick(position, metersPerPixel)`, `waypoints` and a dev-only `window.padvinderMaps`, all additive and behind props, so the pages of slice 3b that build on `MapView` are unchanged.
- 1 December 2026, Task 3: the finder routes from the network coordinate within 5 cm of each end, not only from an exact coordinate, because densified coordinates depend on the network's middle latitude and lengths, so a saved waypoint on one can move a few millimeters when a later import widens the network; route-state keeps the leg's ends at the exact waypoints.
- 1 December 2026: `Switch` (`packages/ui/src/components/ui/switch.tsx`) is written by hand in shadcn style (radix-ui, `cn` from `../../lib/utils`); `shadcn add switch` was not run.
- 1 December 2026: `TransectFields` has an extra optional prop `initialInfoOpen`, so the `InfoOpen` story can show the open ⓘ text (the visual tests run no play functions).
- 1 December 2026: the Puttenroute cell of `TransectTable` shows ✓ (screen readers: ja) for a drain route and stays empty for a regular transect.
- 1 December 2026, Task 7: `retryTransectQuery` (first made as `notFoundIsFinal`) in `packages/api-client/src/transects.ts` also stops retrying on a 403 (`not_allowed`) and on `passkey_required`, so the transect page shows the not-found page at once for a transect the actor may not see, as for a 404.
- 1 December 2026, Task 8: the editor observes `useManagedWorkingGroups` only for a platform admin or an admin of the organization (a coordinator's groups come from `me`), so an unconfirmed admin who coordinates a group of another organization never meets the passkey modal on this page; when the transect's group is in neither list, the editor adds it from the transect.
- 1 December 2026, Task 8: while the route editor is `loading` (no street network yet, or it failed) the draft treats the saved waypoints and line as the route, so a slow or failed network never counts as a changed route (R12); a saved line that `fromSaved` cannot split is routed again when the network arrives, and that does count as a change.
- 1 December 2026, Task 8: after the first press of `Bewaar` the save check's text follows the draft (it goes away once the cause is fixed); the drains sent are the drains on the transect as the list shows them, compared as a set with the saved ones for "route changed".
- 1 December 2026, Task 8: the portal's map stub renders `instructions`, so the editor's tests reach `RouteEditorBox`; the tests' fake `useRouteEditor` (`apps/portal/src/testing/fake-route-editor.ts`, straight lines through the clicks, `refuseNextClick`) and made-up drains and line (`transect-fixtures.ts`) are new test files.
- 2 December 2026, item 1: the leave question ("Je wijzigingen weggooien?") also guards in-app navigation (`useBlocker`) and a reload or closed tab (`beforeunload`), not only Annuleer.
- 2 December 2026, the maintainer's review: the editor previews the next leg while the pointer moves (decision 7 said no preview), drawn at half opacity in the line's color, because the routing could surprise a person only after the click. `previewLeg` in `route-state.ts` is `addPoint` without keeping it (none before the first point, on the last point, or past a limit); `useRouteEditor` gains `preview` and `previewAt`; `MapView` gains the optional `onMapPointerMove` (once a frame, null on leaving) and `previewLine` (layer `padvinder-preview-line` between the transect lines and the waypoints, kept while null), additive and behind props.
