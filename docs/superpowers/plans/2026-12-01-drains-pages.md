# Drains: Portal Pages and Download Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the portal half of item 3 ("Drains") of "Order of work" in the drain register design, as one pull request: the drains page (`/drains` and `/drains/{id}`, table and map with hover both ways, server-side search, filter and paging, the organization chooser), the four import steps (`/drains/import` and `/drains/imports/{id}`), "Download putten" (route and button), the navigation item, the client hooks, the Dutch error texts, and a Playwright test through all four steps.

**Architecture:** The pages ask the API (plan 3a) for everything and keep only view state: the organization, search and filter live in the address (`?organization=`, `?search=`, `?filter=`), hover and selection in the page. Lists page with TanStack's infinite queries on the API's `nextCursor`; the map gets every matching point from the map endpoint. The table and the map share one `hovered` target; a click on either navigates to `/drains/{id}`, the same page with the drain selected and a popup. The import overview page polls its import while it is `preparing` and shows step 2, 3 or the result by status. The CSV is built on the server from the drain rows and fetched by a mutation, so a missing passkey confirmation opens the usual modal and resends.

**Tech Stack:** The existing stack. The map is `MapView` from `@padvinder/ui/map` (the map plan). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-30-drain-register-design.md`: "Importing drains" (steps 1 to 4, the mails' links), "The drains page", "The map", "Who may do what", "API", "Tests". Read it and `AGENTS.md` before any task.

**This is plan 3b of two.** Plan 3a, `docs/superpowers/plans/2026-12-01-drains-import.md`, built the server: read its "What later plans use", its "Decisions" and its "Deviations" first, and use its names exactly. **Builds on:** 3a merged, and the map plan (`docs/superpowers/plans/2026-12-01-map.md`) merged. Read the map plan's "What later plans use" and "Deviations".

**Names used from the map plan** (`@padvinder/ui/map`): `MapView` with `view` (`MapInitialView`), `drains` (`MapDrain[]`), `importChanges` (`MapImportChange[]`), `hovered`, `selected` (`MapTarget | null`), `onHover`, `onSelect`, `legend` (`MapLegendItem[]`), `ariaLabel`, `children`, `ref` (`MapRef`); `mapBounds`, `MAP_MAX_FIT_ZOOM`; the attribute `data-map-state`. From `@padvinder/ui`: `formatLength`. `MapDrain` here is always `variant: "plain"` with `color` (the transect colour, null in this plan) and `farFromStreet`.

**Left to the transects plan:** the badge "Niet in een traject", transect lines and their legend items on the drains map, the names in the "Trajecten" column and the CSV, the warning "ligt niet meer langs traject …" in the overview's "Verandering". The components below take these as data already (`Drain.transects`, `DrainMapPoint.transectColor`, `DrainImportRow` fields), so that plan adds data and one badge, not new components.

## Global Constraints

- `AGENTS.md` applies in full: Dutch copy with "je", sentence case, glossary terms exactly (put, putnummer, import, ver van een straat, coördinatenstelsel), English URL paths, `pnpm check` before every commit, `pnpm api:generate` after a route change, every new or changed story with its reference image from `pnpm screenshots:update` (Docker only), committed.
- The portal decides nothing itself: buttons show by `me`, the API answers 403 or 404, and a page that may not be seen renders the not-found page.
- Portal component tests run in jsdom, where MapLibre cannot render: they mock `@padvinder/ui/map` with a stub `MapView` (`apps/portal/src/testing/map-view-stub.tsx`) that renders one button per drain or import change (`aria-label` `Put {id}` / `Wijziging {id}`), calls `onHover` on pointer enter and leave and `onSelect` on click, and writes `hovered` and `selected` into `data-hovered` and `data-selected` as `{kind}:{id}` (with `data-testid="map-view-stub"`); it also stubs `DrainPopup` as a `div` with the drain's number, and passes the other exports through.
- Map stories with real tiles are the map plan's; stories here that hold a map set `visualViewport` and use the fixture (inside `MAP_FIXTURE_BOUNDS`), and wait for `data-map-state` like every map story.
- Pages are responsive: from 1024 px wide the table is on the left and the map on the right; narrower, the map comes first (`MapSplitLayout`).
- No export or download holds a name of a person. The CSV holds drains only.
- The repository is public: fixtures are made up; the end-to-end file's drains lie in the seeded street cells of 3a (Houten), so the worker never calls Overpass (CI sets `OVERPASS_ENDPOINTS: none`).
- Commit after every task with a message in English, ending with the co-author line your session's instructions give. Do not push after every commit.

Dutch texts (exact; numbers in braces, "1 put" and "{n} putten" by count):

| Where                               | Text                                                                                                                                                                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Navigation                          | `Putten`                                                                                                                                                                                                                                                                 |
| Drains page title, subtitle         | `Putten`; `{n} putten`                                                                                                                                                                                                                                                   |
| Drains page buttons (admins)        | `Download putten`, `Importeer putten`                                                                                                                                                                                                                                    |
| Search field label and placeholder  | `Zoek op putnummer of straat`                                                                                                                                                                                                                                            |
| Filter badges                       | `Alles`, `Ver van een straat`                                                                                                                                                                                                                                            |
| Table headers                       | `Putnummer`, `Straat`, `Trajecten`; an empty street `–`; no transects `geen`                                                                                                                                                                                             |
| Street with a number                | `{straat}, bij {nummer}`                                                                                                                                                                                                                                                 |
| More rows                           | `Toon meer putten`                                                                                                                                                                                                                                                       |
| No drains / none found              | `Nog geen putten.` (admins add `Importeer putten uit het bestand van de gemeente.`); `Geen putten gevonden.`                                                                                                                                                             |
| Drain not found                     | `Deze put bestaat niet.` with the link `Terug naar de putten`                                                                                                                                                                                                            |
| Popup                               | the number (bold), the street, `Type: {type}`, `Trajecten: {namen}` or `Trajecten: geen`                                                                                                                                                                                 |
| Organization chooser label          | `Organisatie`                                                                                                                                                                                                                                                            |
| Map labels                          | `Kaart van de putten`, `Kaart van de import`                                                                                                                                                                                                                             |
| Drains legend                       | `niet in een traject`, `ver van een straat`                                                                                                                                                                                                                              |
| Import legend                       | `nieuw`, `gewijzigd`, `ongewijzigd`, `oude plek`, `niet meer in het bestand`                                                                                                                                                                                             |
| Import title                        | `Putten importeren`                                                                                                                                                                                                                                                      |
| Step 1 fields                       | `Bestand` (drop zone: `Sleep het bestand hierheen of kies een bestand`), `Coördinatenstelsel`, `Organisatie`; button `Volgende`                                                                                                                                          |
| Step 1 file summary                 | `{bestand} · {n} putten gevonden`                                                                                                                                                                                                                                        |
| Coordinate systems                  | `RD New (EPSG:28992)`, `WGS84 (EPSG:4326)`, `ETRS89 (EPSG:4258)`; from the file: `{naam} uit het bestand`; choice placeholder `Kies het coördinatenstelsel`                                                                                                              |
| No coordinate system                | `Kies het coördinatenstelsel van het bestand.`                                                                                                                                                                                                                           |
| Refused file                        | `Dit bestand is niet geïmporteerd. Pas het aan en probeer het opnieuw.`, then one line per issue; at 200 issues also `Dit zijn de eerste 200 fouten.`                                                                                                                    |
| Issue lines                         | `Rij {n}: geen putnummer (id).`, `Rij {n}: dit putnummer staat er al eerder in.`, `Rij {n}: geen punt.`, `Rij {n}: ligt niet in Nederland. Klopt het coördinatenstelsel?`                                                                                                |
| File-level issues                   | `Dit is geen GeoJSON-bestand met punten.`, `Dit bestand bevat geen putten.`, `Dit coördinatenstelsel kennen we niet. Gebruik RD New, WGS84 of ETRS89.`, `Het bestand noemt een ander coördinatenstelsel dan je koos.`, `Dit bestand is groter dan 10 MB.`                |
| Step 2 subtitle                     | `{bestand} · {n} putten`                                                                                                                                                                                                                                                 |
| Step 2 steps                        | `Bestand gelezen`, `Straten en paden in de buurt ophalen`, `Overzicht maken`                                                                                                                                                                                             |
| Step 2 text                         | `Dit duurt meestal minder dan een minuut. Je krijgt een mail als het klaar is, dus je kunt deze pagina sluiten.`                                                                                                                                                         |
| Step 2 failed                       | `Het ophalen van de straten is niet gelukt.`; buttons `Probeer opnieuw`, `Annuleer import`                                                                                                                                                                               |
| Step 3 subtitle                     | `{bestand} · {n} putten · controleer wat er verandert`                                                                                                                                                                                                                   |
| Step 3 badges                       | `Alles ({n})`, `{n} nieuw`, `{n} gewijzigd`, `{n} ongewijzigd`, `{n} niet meer in het bestand, blijven staan`, `{n} ver van een straat`                                                                                                                                  |
| Step 3 headers                      | `Putnummer`, `Straat`, `Verandering`                                                                                                                                                                                                                                     |
| Changes                             | `Nieuw`, `Nieuw · ver van een straat`, `Type gewijzigd van {oud} naar {nieuw}` (an empty type is `geen`), `{afstand} verplaatst`, `Ongewijzigd`, `Niet meer in het bestand · blijft staan`; parts joined with `·`                                                        |
| Step 3 buttons                      | `Annuleer import`, `Importeer`                                                                                                                                                                                                                                           |
| Step 4 dialog                       | title `Putten importeren?`; text the confirm sentence, then ` Dit kun je niet ongedaan maken.`; buttons `Terug`, `Importeer`                                                                                                                                             |
| Confirm sentence                    | `Er komen {n} nieuwe putten bij en {m} putten veranderen.` (`Er komt 1 nieuwe put bij`, `1 put verandert`); only new: `Er komen {n} nieuwe putten bij.`; only changed: `Er veranderen {m} putten.` / `Er verandert 1 put.`; neither: `Er verandert niets aan de putten.` |
| Outdated                            | `Er is intussen een andere import doorgevoerd. Het overzicht wordt opnieuw gemaakt.`                                                                                                                                                                                     |
| Applied                             | `De putten zijn geïmporteerd.` with the link `Bekijk de putten`                                                                                                                                                                                                          |
| Discarded (toast and page)          | `De import is geannuleerd.`; page link `Importeer putten`                                                                                                                                                                                                                |
| Expired                             | `Dit overzicht is verlopen. Importeer het bestand opnieuw.` with the link `Importeer putten`                                                                                                                                                                             |
| API error texts (`apiErrorMessage`) | `import_outdated` the outdated text; `import_not_ready` `Het overzicht is nog niet klaar.`; `import_closed` `Deze import is al afgerond.`; `invalid_drain_file` the refused-file text; `coordinate_system_required` the no-coordinate-system text                        |

## Review Focus

1. **The CSV opened in Dutch Excel.** A type or street that starts with `=`, `+`, `-` or `@`, one with a `;`, a quote or a line break, and decimals. A person expects one row per drain, every value in its own column, numbers with a decimal comma, and no formula run. Pinned in Task 1 (`drainsCsv`).
2. **A shared link to a drain** (`/drains/{id}`) opened by someone whose `?organization=` is another organization, or by someone who may not see it, or after the drain's organization changed in the chooser. A person expects the page of the drain's own organization with the drain selected, or `Deze put bestaat niet.` with a way back, never an empty map. Pinned in Task 4.
3. **The import page reopened later:** from the mail after someone else applied it, after it expired, while it is still preparing, or after a failed fetch. A person expects the current state (step 2, step 3, `De putten zijn geïmporteerd.`, the expiry text), never a stale step 3 with a working "Importeer". Pinned in Task 6.
4. **"Importeer" meets a conflict or an expired confirmation:** 409 `import_outdated` while the dialog is open, or a passkey confirmation older than 10 minutes. A person expects the outdated text and the waiting step, or the passkey modal and then the import applied once, never twice and never a silent failure. Pinned in Task 6.
5. **A second file chosen after the first** (with and then without a `crs`), or a file the browser cannot read as JSON. A person expects the summary and the coordinate system field to follow the new file, and "Volgende" to still upload so the server's issues show. Pinned in Task 5.

---

### Task 1: The download route

**Files:**

- Create: `apps/api/src/drains-csv.ts`
- Modify: `packages/db/src/drains.ts` (`listDrainsForDownload`), `apps/api/src/routes/drains.ts`, `packages/api-client/openapi.json` and `src/generated/**`
- Test: `apps/api/src/drains-csv.test.ts`, `apps/api/src/routes/drains.test.ts`

**Interfaces:**

- `listDrainsForDownload(db, organizationId): Promise<DrainDownloadRow[]>` with `DrainDownloadRow = { municipalId; type: string | null; street: string | null; houseNumber: string | null; longitude: number; latitude: number; originalX: number; originalY: number; originalSrid: number; transectNames: string[] }` (`transectNames` always `[]` until the transects plan), in natural order.
- `drainsCsv(rows: readonly DrainDownloadRow[]): string`: UTF-8 with a byte order mark, `;` between fields, CRLF after every line. Header `Putnummer;Type;Straat;Huisnummer;Lengtegraad;Breedtegraad;Originele X;Originele Y;Origineel stelsel;Trajecten`. Numbers with a decimal comma: longitude and latitude with 7 decimals, originals as stored (`String(value).replace(".", ",")`). `Origineel stelsel` is `EPSG:{srid}`. `Trajecten` the names joined with `, `. A text field that starts with `=`, `+`, `-`, `@`, a tab or a CR gets a leading `'`; a field holding `;`, `"`, CR or LF is quoted with `"` doubled. Empty values are empty.
- `GET /organizations/:organizationId/drains/download` (`downloadDrains`): `authorize(actor, { action: "drain.download", target })`, 404 for an unknown organization, then `reply.type("text/csv; charset=utf-8")`, `Content-Disposition: attachment; filename="putten-{slug}-{YYYY-MM-DD}.csv"` (slug: the organization's name lowercased, accents folded, anything but `a-z0-9` collapsed to `-`; the date in Europe/Amsterdam), `Cache-Control: no-store`, and the CSV as the body. The 200 response has no schema (a CSV is not JSON); its `description` says so; errors with `errorResponses(401, 403, 404)`.

- [ ] **Step 1: Write the failing tests.**

```ts
// drains-csv.test.ts
const row = { municipalId: "VBS-001", type: "kolk rond", street: "Esdoornlaan", houseNumber: "14", longitude: 5.1741234, latitude: 52.0320001,
  originalX: 136912.34, originalY: 453711.08, originalSrid: 28992, transectNames: [] };
test("the header and one row, for Dutch Excel", () => {
  expect(drainsCsv([row])).toBe("﻿Putnummer;Type;Straat;Huisnummer;Lengtegraad;Breedtegraad;Originele X;Originele Y;Origineel stelsel;Trajecten\r\n"
    + "VBS-001;kolk rond;Esdoornlaan;14;5,1741234;52,0320001;136912,34;453711,08;EPSG:28992;\r\n");
});
test("a value that starts like a formula is never one", () => {
  expect(drainsCsv([{ ...row, type: "=HYPERLINK(1)" }])).toContain(";'=HYPERLINK(1);");
});
test("a value with a separator, a quote or a line break is quoted", ...);   // 'a;b "c"' -> "a;b ""c"""
test("empty values stay empty", ...);
// routes/drains.test.ts (add)
const downloaders: ExpectedStatuses = { platformAdmin: 200, platformAdminUnconfirmed: "passkey_required", organizationAdmin: 200,
  organizationAdminUnconfirmed: "passkey_required", coordinator: 403, volunteer: 403, volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 };
test("who downloads the drains", ...);
test("the download holds the organization's drains and no name or address of a person", async () => {
  // the cast's drains; the body contains their numbers, none of the other organization's, and none of the cast's
  // names ("Cast ...") or addresses ("@"); content-type text/csv; filename starts with "putten-cast-organisatie-"
});
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/drains-csv.test.ts apps/api/src/routes/drains.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** then `pnpm api:generate`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Download an organization's drains as CSV"`

---

### Task 2: The client hooks

**Files:**

- Create: `packages/api-client/src/drains.ts`, `packages/api-client/src/drain-imports.ts`
- Modify: `packages/api-client/src/index.ts`, `packages/api-client/src/access-live-updates.ts`, `packages/api-client/src/error-messages.ts` (`apiErrorIssues` keeps `code`)
- Test: `packages/api-client/src/drains.test.ts`, `packages/api-client/src/drain-imports.test.ts`, `packages/api-client/src/access-live-updates.test.ts`

**Interfaces:**

- `drains.ts`:
  - `useDrains(organizationId: string, filters: { search?: string; filter: DrainListFilter })`: the `useAuditLog` pattern on `listDrainsInfiniteOptions`: returns `{ drains, matchingCount, organizationCount, hasMore, loadMore, loadingMore, loadMoreFailed, isPending, error, refetch }` (`matchingCount` and `organizationCount` from the first page).
  - `useDrainMap(organizationId, filters)` on `listDrainMapPointsOptions` (`placeholderData: keepPreviousData`, so the map keeps its points while a new filter loads).
  - `useDrain(drainId: string | undefined)` on `getDrainOptions`, disabled without an ID, not retried on 404.
  - `useDownloadDrains()`: a mutation `(organizationId) => Promise<void>` that `fetch`es `/api/organizations/{id}/drains/download` with credentials, throws the parsed JSON error body on a non-2xx (so `apiErrorCode` and the passkey confirmation work as for generated calls), and saves the blob under the `Content-Disposition` file name through a temporary object URL and `<a download>`.
  - `refetchDrains(queryClient, organizationId?: string)`: refetches the drain list, map and single-drain queries (of that organization when given), skipping queries that `waitsForPasskey`.
- `drain-imports.ts`:
  - `useUploadDrainImport()`: a mutation `({ organizationId, file, srid }: { organizationId: string; file: File; srid?: DrainSrid }) => Promise<DrainImport>` that posts `FormData` (`srid` first, then `file`) with `fetch` and credentials, parses the 201 body with `drainImportSchema`, and throws the parsed error body otherwise. Not the generated `createDrainImport` (it cannot send the file).
  - `useDrainImport(drainImportId)` on `getDrainImportOptions`, `refetchInterval: (query) => query.state.data?.status === "preparing" ? 2000 : false`, not retried on 404.
  - `useDrainImportRows(drainImportId, filter, { enabled })` (infinite, the same shape as `useDrains`), `useDrainImportMap(drainImportId, filter, { enabled })`.
  - `useRetryDrainImport()`, `useDiscardDrainImport({ onDiscarded })`, `useApplyDrainImport({ onApplied })`: mutations on the generated calls; each `onSuccess` sets the returned import into the `getDrainImport` cache; apply's also calls `refetchDrains(queryClient, organizationId)`. Callbacks are hook options, never `mutate` callbacks (a passkey resend does not run those).
- `useAccessLiveUpdates`: `"drains-changed": (event) => void refetchDrains(queryClient, event.organizationId)`; `onOpen` also refetches the drains.
- `apiErrorIssues(error)` returns `{ path: string; message: string; code?: string }[]`.

- [ ] **Step 1: Write the failing tests** (with the helpers of `@padvinder/api-client/testing`, a fake server answering by URL):

```ts
test("useDrains pages with the cursor and keeps the counts of the first page", ...);
test("a changed search starts at the first page", ...);
test("useUploadDrainImport sends srid before the file and returns the import", ...);   // inspect the FormData the fake fetch got
test("a refused upload throws the error body with its issues and codes", ...);           // apiErrorIssues(error)[0].code === "missing_id"
test("useDrainImport polls while preparing and stops when ready", ...);                  // fake timers: two fetches 2 s apart, none after ready
test("applying puts the applied import in the cache and refetches the drains", ...);
test("a drains-changed event refetches that organization's drains only", ...);
test("useDownloadDrains throws the error body of a 403 passkey_required", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/api-client`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the client hooks for drains and drain imports"`

---

### Task 3: Shared pieces in packages/ui: texts, badges, layout, table, popup

**Files:**

- Create: `packages/ui/src/lib/drains.ts`, `packages/ui/src/components/drains/filter-badges.tsx`, `map-split-layout.tsx`, `drain-table.tsx`, `drain-popup.tsx` (map entry only), each with `.stories.tsx`; `packages/ui/src/components/drains/fixtures.ts`
- Modify: `packages/ui/src/index.ts`, `packages/ui/src/map.ts` (`DrainPopup`), `packages/ui/src/components/confirm-dialog.tsx` (`cancelLabel?: string`, default the current label), `packages/ui/src/lib/messages.ts` (the API error texts of the table, `drainFileIssueMessage`)
- Test: `packages/ui/src/lib/drains.test.ts`, `packages/ui/src/components/drains/drain-table.test.tsx`, `filter-badges.test.tsx`, `packages/ui/src/lib/messages.test.ts`

**Interfaces:**

- `lib/drains.ts`: `streetText(street: string | null, houseNumber: string | null): string` (`Esdoornlaan, bij 14`, `Esdoornlaan`, `–`); `drainCountText(n: number): string` (`1 put`, `{n} putten`); `transectsText(names: readonly string[]): string` (`geen`, or joined with `, `); `importChangeText(row: DrainImportRow): string` (the "Changes" row of the table above; a move shows `formatLength(Math.max(1, Math.round(movedM)))`); `importConfirmText(counts: { new: number; changed: number }): string` (the "Confirm sentence" row); `sridLabel(srid: DrainSrid): string` (`RD New (EPSG:28992)` and so on).
- `messages.ts`: `drainFileIssueMessage(issue: { path: string; code?: string }): string`: for a path `features.{i}.…` the row lines with `Rij {i + 1}`, else the file-level lines; an unknown code gives `Rij {n}: deze rij klopt niet.` or `Dit bestand klopt niet.`. The five API error texts go into `apiErrorMessages`.
- `FilterBadges<T extends string>({ items, value, onChange, label })`: `items: { value: T; label: string }[]`; a `role="radiogroup"` with `aria-label={label}` of pill buttons (`role="radio"`, `aria-checked`); items with a count are written by the caller into `label`.
- `MapSplitLayout({ table, map })`: `lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]`, the map `lg:sticky lg:top-4 lg:h-[calc(100dvh-8rem)]` on the right; below `lg` the map first, `h-[50dvh]`, then the table.
- `DrainTable({ drains, hoveredId, selectedId, onHover, onSelect })` with `drains: { id; municipalId; street; houseNumber; transectNames: string[] }[]`: the shared `Table`, headers `Putnummer`, `Straat`, `Trajecten`; each row a link-like button row (`aria-selected` for the selected one, `data-hovered="true"` and an accent background for the hovered one, the accent for the selected one too), `onMouseEnter` → `onHover(id)`, `onMouseLeave` → `onHover(null)`, click and Enter → `onSelect(id)`.
- `DrainPopup({ drain, onClose })` in the map entry: `react-map-gl/maplibre` `Popup` at the drain's location (`closeButton`, `closeOnClick={false}`, `anchor="bottom"`, offset 12), content: the number bold, `streetText`, `Type: {type}` when there is one, `Trajecten: …`.
- `fixtures.ts`: made-up drains for stories, with positions from the map plan's `mapFixtureDrains` (the same IDs), and made-up import rows of every change kind.

- [ ] **Step 1: Write the failing tests.**

```ts
test.each([["Esdoornlaan", "14", "Esdoornlaan, bij 14"], ["Esdoornlaan", null, "Esdoornlaan"], [null, "14", "–"], [null, null, "–"]])(
  "streetText(%j, %j) is %j", ...);
test.each([
  [{ change: "new", farFromStreet: false }, "Nieuw"], [{ change: "new", farFromStreet: true }, "Nieuw · ver van een straat"],
  [{ change: "changed", typeChanged: true, typeFrom: "kolk 300x500", typeTo: "kolk rond", movedM: null }, "Type gewijzigd van kolk 300x500 naar kolk rond"],
  [{ change: "changed", typeChanged: false, movedM: 4.2 }, "4 m verplaatst"],
  [{ change: "changed", typeChanged: true, typeFrom: null, typeTo: "kolk rond", movedM: 0.6 }, "Type gewijzigd van geen naar kolk rond · 1 m verplaatst"],
  [{ change: "unchanged" }, "Ongewijzigd"], [{ change: "missing" }, "Niet meer in het bestand · blijft staan"],
])("importChangeText %j", ...);
test.each([[{ new: 18, changed: 3 }, "Er komen 18 nieuwe putten bij en 3 putten veranderen."], [{ new: 1, changed: 1 }, "Er komt 1 nieuwe put bij en 1 put verandert."],
  [{ new: 2, changed: 0 }, "Er komen 2 nieuwe putten bij."], [{ new: 0, changed: 1 }, "Er verandert 1 put."], [{ new: 0, changed: 0 }, "Er verandert niets aan de putten."]])(
  "importConfirmText %j", ...);
test("drainFileIssueMessage numbers rows from 1", () =>
  expect(drainFileIssueMessage({ path: "features.12.properties.id", code: "missing_id" })).toBe("Rij 13: geen putnummer (id)."));
test("the table reports hover and selection, and marks the selected row", ...);   // userEvent.hover/unhover/click
test("the badges are one radio group and report the chosen value", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/ui`. Expected: FAIL.
- [ ] **Step 3: Implement.** Stories: `FilterBadges` / `Drains`; `DrainTable` / `List`, `HoveredAndSelected` (`visualViewport` 1024×768); `MapSplitLayout` / `Wide` (1280×800) and `Narrow` (phone viewport), with a plain box as map; `DrainPopup` / `OnTheMap` (a `MapView` over the fixture with one drain selected and its popup); `ConfirmDialog` / `WithCancelLabel`.
- [ ] **Step 4: Run.** `pnpm screenshots:update`, look at every new image, `pnpm test:visual:docker`, `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** with the images. `git commit -m "Add the drain table, filter badges, split layout and drain popup"`

---

### Task 4: The drains page and the navigation item

**Files:**

- Create: `apps/portal/src/pages/drains-page.tsx`, `apps/portal/src/pages/organization-chooser.tsx`, `apps/portal/src/testing/map-view-stub.tsx`
- Modify: `apps/portal/src/router.tsx`, `apps/portal/src/layout/navigation.ts`
- Test: `apps/portal/src/pages/drains-page.test.tsx`, `apps/portal/src/pages/organization-chooser.test.tsx`, `apps/portal/src/layout/navigation.test.ts`

**Interfaces:**

- `navigationFor`: `{ label: "Putten", to: "/drains" }` right after Aanmeldingen, for `managesSomething(me)`.
- Routes: `drains` and `drains/:drainId` render `<RequireManagesSomething><DrainsPage /></RequireManagesSomething>`.
- `drainOrganizationsFor(me: MeResponse, all: readonly { id: string; name: string }[] | undefined): { id: string; name: string }[]` in `organization-chooser.tsx`: a platform admin gets `all` (from `useOrganizations()`); anyone else the union of `me.organizationAdminOf` and the organizations of their coordinator memberships; unique by ID, sorted by name with `localeCompare(…, "nl")`. `OrganizationChooser({ organizations, value, onChange })`: a `Select` labelled `Organisatie`, rendered only for more than one organization. `useChosenOrganization(organizations)`: reads `?organization=`, falls back to the first organization when it is absent or not in the list (replacing the address), and `choose(id)` sets it (dropping `search`, `filter` and a selected drain).
- `DrainsPage`:
  - Organization: on `/drains/{id}`, the drain's own `organizationId` once `useDrain` has it (the address's `organization` is replaced when it differs); otherwise `useChosenOrganization`.
  - Header: title `Putten`, subtitle `drainCountText(organizationCount)`; for `me.user.isPlatformAdmin || administersOrganization(me, organizationId)` the buttons `Download putten` (`useDownloadDrains`, a toast with `apiErrorMessage` on failure) and `Importeer putten` (a link to `/drains/import?organization={id}`).
  - Above the table: the search field (debounced 300 ms into `?search=`) and `FilterBadges` with `all` and `farFromStreet` (into `?filter=`, absent for `all`).
  - `MapSplitLayout` with `DrainTable` (rows from `useDrains`, `Toon meer putten` when `hasMore`) and `MapView` (`ariaLabel="Kaart van de putten"`, `drains` from `useDrainMap` as `{ id, position, variant: "plain", color: transectColor, farFromStreet }`, the legend `niet in een traject` and `ver van een straat`, `hovered`, `selected`). The map mounts when the first map answer is there, `key`ed by the organization, with `view` the `mapBounds` of the points (`padding: 48`) or the Netherlands (`[3.2, 50.7, 7.3, 53.6]`) without any. When the selected drain changes, `ref.current.easeTo({ center, zoom: Math.max(zoom, 17) })`.
  - Hover: one state `hovered: MapTarget | null`; the table's `onHover(id)` sets `{ kind: "drain", id }` and the map's `onHover` sets it too; the table gets `hoveredId` from it.
  - Selecting (a row or the map's `onSelect` with `kind: "drain"`): `navigate("/drains/{id}" + current search)`. With a drain selected, `DrainPopup` is a child of `MapView`; closing it navigates back to `/drains` with the same search.
  - `/drains/{id}` that answers 404: `Deze put bestaat niet.` with the link `Terug naar de putten`, the rest of the page as for `/drains`.
  - Empty and no-match texts of the table above; a failed first load uses the existing `LoadError`.

- [ ] **Step 1: Write the failing tests** (mock `@padvinder/ui/map` with the stub; the fake API of the existing page tests):

```tsx
test("a coordinator sees the drains without the admin buttons", ...);
test("an admin sees Download putten and Importeer putten, linking with the organization", ...);
test("hovering a row accents the drain on the map, and hovering the drain accents the row", async () => {
  await user.hover(screen.getByRole("row", { name: /VBS-001/ }));
  expect(screen.getByTestId("map-view-stub")).toHaveAttribute("data-hovered", "drain:d1");
  await user.unhover(screen.getByRole("row", { name: /VBS-001/ }));
  await user.hover(screen.getByRole("button", { name: "Put d2" }));
  expect(screen.getByRole("row", { name: /VBS-002/ })).toHaveAttribute("data-hovered", "true");
});
test("clicking a drain on the map opens /drains/{id} with the same search, and Back returns to the list", ...);
test("search and filter go into the address and to the server", ...);   // the fake API saw search=Esdoorn&filter=farFromStreet
test("a link to a drain of another organization switches to that organization", ...);
test("a drain that does not exist says so, with a way back", ...);
test("Toon meer putten loads the next page", ...);
// organization-chooser.test.tsx
test("a coordinator of two organizations chooses; a coordinator of one sees no chooser", ...);
test("an organization in the address that is not in the list falls back to the first", ...);
// navigation.test.ts (add)
test("Putten comes after Aanmeldingen for everyone who manages something", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/portal`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Then by hand: `pnpm dev` (with `MAP_STYLE=fixture` in `.env.local` if you are offline), log in as `beheerder@example.test`, open `/drains`: the seed's 24 drains on the map over Houten, one with an orange ring, hover and click work. Expected: PASS and that. Stop `pnpm dev`.
- [ ] **Step 5: Commit.** `git commit -m "Add the drains page with table, map and organization chooser"`

---

### Task 5: Import components in packages/ui

**Files:**

- Create: `packages/ui/src/components/drains/drain-import-upload-form.tsx`, `drain-import-progress.tsx`, `drain-import-change-table.tsx`, `drain-file-issues.tsx`, each with `.stories.tsx`
- Modify: `packages/ui/src/index.ts`
- Test: `drain-import-upload-form.test.tsx`, `drain-import-progress.test.tsx`, `drain-import-change-table.test.tsx`

**Interfaces:**

- `DrainImportUploadForm({ organizations, organizationId, onOrganizationChange, pending, error, issues, onSubmit })`: `organizations` shown as the `Organisatie` select when more than one (the page passes them for platform admins and admins of several organizations); a drop zone (a `label` around a hidden `<input type="file" accept=".geojson,.json,application/geo+json,application/json">`, drag-over highlight, drop takes the first file); on a chosen file it reads `await file.text()` and `parseDrainFile`: with `ok`, the summary `{drainFileName(name)} · {n} putten gevonden` and, when `srid` is set, the read-only `{sridLabel} uit het bestand`, else the required `Select` `Kies het coördinatenstelsel` with the three systems; without `ok`, the summary is the file name only and the select shows (the server's issues follow on submit). A new file resets the choice. `Volgende`: no file does nothing but focus the drop zone; a file without a known or chosen system shows `Kies het coördinatenstelsel van het bestand.`; otherwise `onSubmit({ file, srid })` (`srid` only when chosen). `issues` render through `DrainFileIssues`; `error` (a Dutch text) above the button.
- `DrainFileIssues({ issues })`: the refused-file sentence, a list of `drainFileIssueMessage` per issue, and `Dit zijn de eerste 200 fouten.` when `issues.length === MAX_DRAIN_FILE_ISSUES`.
- `DrainImportProgress({ stage, failed })`: an ordered list of the three steps, each with its state (`done`, `active`, `waiting`, `failed`) as an icon and `aria-label` (`klaar`, `bezig`, `wacht`, `mislukt`): `Bestand gelezen` is always done; with `failed` the second step failed; `fetching_streets` makes the second active; `building_overview` the second done and the third active.
- `DrainImportChangeTable({ rows, hoveredId, onHover })`: headers `Putnummer`, `Straat`, `Verandering` (`streetText`, `importChangeText`); hover as in `DrainTable`, no selection.

- [ ] **Step 1: Write the failing tests.**

```tsx
test("a file with a crs shows its summary and its coordinate system, read only", async () => {
  await user.upload(screen.getByLabelText("Bestand"), new File([rdFile(24)], "putten-voorbeeldstad.geojson"));
  expect(await screen.findByText("putten-voorbeeldstad.geojson · 24 putten gevonden")).toBeVisible();
  expect(screen.getByText("RD New (EPSG:28992) uit het bestand")).toBeVisible();
});
test("without a crs, Volgende asks for the coordinate system, then submits the choice", ...);
test("a second file without a crs resets the system to a choice", ...);
test("a file that is not JSON still submits, so the server can say why", ...);
test("issues show one line per row, and the note at 200", ...);
test("the progress marks each step", ...);   // stage building_overview: [klaar, klaar, bezig]; failed: [klaar, mislukt, wacht]
test("the change table writes each change in words", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/ui/src/components/drains`. Expected: FAIL.
- [ ] **Step 3: Implement.** Stories: `DrainImportUploadForm` / `Empty`, `FromFile` (with `crs`), `ChooseSystem`, `Refused` (three issues); `DrainImportProgress` / `FetchingStreets`, `BuildingOverview`, `Failed`; `DrainImportChangeTable` / `EveryChange` (`visualViewport` 1024×768). Stories that need a chosen file render the form with a `defaultFile` prop for stories only (`defaultFile?: File`, read on mount).
- [ ] **Step 4: Run.** `pnpm screenshots:update`, look at the images, `pnpm test:visual:docker`, `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** with the images. `git commit -m "Add the drain import form, progress and change table"`

---

### Task 6: The import pages

**Files:**

- Create: `apps/portal/src/pages/drain-import-page.tsx`, `apps/portal/src/pages/drain-import-overview-page.tsx`
- Modify: `apps/portal/src/router.tsx`
- Test: `apps/portal/src/pages/drain-import-page.test.tsx`, `apps/portal/src/pages/drain-import-overview-page.test.tsx`

**Interfaces:**

- Routes: `drains/import` and `drains/imports/:drainImportId`, both inside `RequireAdminRole`.
- `DrainImportPage` (step 1): title `Putten importeren`, no subtitle. Organizations: all (`useOrganizations()`) for a platform admin, else `me.organizationAdminOf`; the chosen one from `?organization=` as in `useChosenOrganization`. `useUploadDrainImport`: on success `navigate("/drains/imports/{id}")`; `invalid_drain_file` passes `apiErrorIssues(error)` to the form; `coordinate_system_required` the form's no-system text; anything else `apiErrorMessage`.
- `DrainImportOverviewPage`, by `useDrainImport(id).data.status` (404 or 403: the not-found page):
  - `preparing` or `failed` (step 2): title `Putten importeren`, subtitle `{fileName} · {drainCountText(rowCount)}`, `DrainImportProgress`, the waiting text; when `failed`, `Het ophalen van de straten is niet gelukt.` with `Probeer opnieuw` (`useRetryDrainImport`) and `Annuleer import`.
  - `ready` (step 3): subtitle `{fileName} · {drainCountText(rowCount)} · controleer wat er verandert`; `FilterBadges` with `Alles ({all})` and each other count above 0, its value in `?filter=`; `MapSplitLayout` with `DrainImportChangeTable` (`useDrainImportRows`, `Toon meer putten`) and `MapView` (`ariaLabel="Kaart van de import"`, `importChanges` from `useDrainImportMap` as `{ id, position, change, previousPosition }`, the import legend, shared hover with `kind: "importChange"`, mounted once with the bounds of the first answer); buttons `Annuleer import` and `Importeer`. `Importeer` opens `ConfirmDialog` (title `Putten importeren?`, text `importConfirmText(counts) + " Dit kun je niet ongedaan maken."`, `confirmLabel="Importeer"`, `cancelLabel="Terug"`, `pending` while applying). `useApplyDrainImport({ onApplied })` closes the dialog through the import's new status (`use-on-success.ts` pattern); 409 `import_outdated` closes it, shows the outdated text above the progress, and refetches the import (now `preparing`, so the page shows step 2 and polls); any other error shows `apiErrorMessage` inside the dialog. `Annuleer import` discards at once (`useDiscardDrainImport({ onDiscarded })`), toasts `De import is geannuleerd.` and goes to `/drains?organization={organizationId}`.
  - `applied`: `De putten zijn geïmporteerd.` and the link `Bekijk de putten` to `/drains?organization={organizationId}`.
  - `discarded`: `De import is geannuleerd.`; `expired`: the expiry text; both with the link `Importeer putten` to `/drains/import?organization={organizationId}`.

- [ ] **Step 1: Write the failing tests** (map stub; fake API):

```tsx
test("step 1 uploads and opens the overview page", ...);
test("a refused file lists its rows and stays on step 1", ...);
test("while preparing, the page polls and shows the overview when it is ready", ...);   // fake API: preparing, preparing, ready
test("a failed fetch offers Probeer opnieuw, which goes back to waiting", ...);
test("the badges filter the table and the map together, through the server", ...);
test("Importeer asks first, with the counts and Terug, then shows the result", async () => {
  await user.click(screen.getByRole("button", { name: "Importeer" }));
  const dialog = screen.getByRole("alertdialog", { name: "Putten importeren?" });
  expect(dialog).toHaveTextContent("Er komen 18 nieuwe putten bij en 3 putten veranderen. Dit kun je niet ongedaan maken.");
  await user.click(within(dialog).getByRole("button", { name: "Importeer" }));
  expect(await screen.findByText("De putten zijn geïmporteerd.")).toBeVisible();
  expect(screen.getByRole("link", { name: "Bekijk de putten" })).toHaveAttribute("href", `/drains?organization=${org}`);
});
test("an outdated import closes the dialog, says so and waits for the new overview", ...);
test("a passkey confirmation applies once after the modal", ...);   // first apply 403 passkey_required, the test confirms through the host's stub; one more POST, not two
test("an applied, discarded or expired import opened from the mail shows its state, not step 3", ...);
test("Annuleer import discards and returns to the drains with a toast", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/portal/src/pages/drain-import`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the drain import pages, from the file to the result"`

---

### Task 7: The end-to-end test

**Files:**

- Create: `e2e/portal-drains.spec.ts`, `e2e/fixtures/putten-e2e.geojson`
- Test: `e2e/portal-drains.spec.ts`

**Interfaces:**

- `e2e/fixtures/putten-e2e.geojson`: five made-up drains `E2E-1` to `E2E-5`, WGS84 without a `crs` member, each within 10 m of a named way of 3a's recorded fixture and inside its `STREET_FIXTURE_BOUNDS` shrunk by 50 m, so their cells are among those the seed loads (check once that `cellsAround` of these five, 500 m, is a subset of the seed's cells). Make it once from the seed's positions (shifted 20 m along the street) and commit it.

- [ ] **Step 1: Write the test.**

```ts
test("an admin imports drains through the four steps and finds them on the drains page", async ({ page, context }) => {
  const group = createWorkingGroup();
  await createSession(context, group.adminAddress);
  await confirmSession(context);
  await page.goto(`/drains/import?organization=${group.organizationId}`);
  await page.getByLabel("Bestand").setInputFiles("e2e/fixtures/putten-e2e.geojson");
  await expect(page.getByText("putten-e2e.geojson · 5 putten gevonden")).toBeVisible();
  await page.getByRole("button", { name: "Volgende" }).click();
  await expect(page.getByText("Kies het coördinatenstelsel van het bestand.")).toBeVisible();
  // choose WGS84 (EPSG:4326), Volgende
  await expect(page).toHaveURL(/\/drains\/imports\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("radio", { name: "5 nieuw" })).toBeVisible({ timeout: 60_000 });
  const mail = await readMail(group.adminAddress, "Het overzicht van je import staat klaar");
  expect(mail.text).toContain(new URL(page.url()).pathname);
  await page.getByRole("button", { name: "Importeer" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Er komen 5 nieuwe putten bij. Dit kun je niet ongedaan maken.");
  await page.getByRole("alertdialog").getByRole("button", { name: "Importeer" }).click();
  await expect(page.getByText("De putten zijn geïmporteerd.")).toBeVisible();
  await page.getByRole("link", { name: "Bekijk de putten" }).click();
  await expect(page.getByText("5 putten")).toBeVisible();
  await page.getByRole("row", { name: /E2E-1/ }).click();
  await expect(page).toHaveURL(/\/drains\/[0-9a-f-]{36}\?organization=/);
  await expect(page.locator(".maplibregl-popup")).toContainText("E2E-1");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download putten" }).click();
  expect((await download).suggestedFilename()).toMatch(/^putten-organisatie-[a-z]+-\d{4}-\d{2}-\d{2}\.csv$/);
});
test("a coordinator sees the drains but cannot import", ...);   // makeCoordinator; Putten in the navigation; no "Importeer putten"; /drains/import is the not-found page
```

- [ ] **Step 2: Run.** `pnpm dev` (the worker must run; `MAP_STYLE=fixture` and `OVERPASS_ENDPOINTS=none` in `.env.local` to match CI), then `pnpm test:e2e e2e/portal-drains.spec.ts`. Expected: PASS. If the overview never comes, the worker log says why: a missing cell means the file's drains are outside the seeded cells.
- [ ] **Step 3: Run** the whole suite once: `pnpm test:e2e`. Expected: PASS. Remove the two `.env.local` lines.
- [ ] **Step 4: Commit.** `git commit -m "Test importing drains end to end"`

---

### Task 8: AGENTS.md and the pull request

**Files:**

- Modify: `AGENTS.md`

- [ ] **Step 1: Update `AGENTS.md`:**
  - "Current state": one sentence with the date and this plan's path: the portal has Putten (`/drains`, `/drains/{id}`), the import pages (`/drains/import`, `/drains/imports/{id}`) and "Download putten"; transects follow in item 4.
  - "The portal" (Frontend): Putten after Aanmeldingen for everyone who manages something; the import pages for admins (`RequireAdminRole`); the organization chooser (`?organization=`, `drainOrganizationsFor`) for anyone with more than one organization; the shared layout `MapSplitLayout` for every page with a table and a map; hover both ways through one `hovered` target owned by the page; `/drains/{id}` is the same page with the drain selected.
  - The "Drains" section (from 3a): the CSV (`drainsCsv`: `;`, decimal comma, BOM, formula guard, no names), the upload through `useUploadDrainImport` (not the generated call), the overview page polling while preparing, and the portal's component tests mocking `@padvinder/ui/map` with `apps/portal/src/testing/map-view-stub.tsx`.
  - Tests: `e2e/portal-drains.spec.ts` needs the seeded street cells (CI seeds) and the worker; its file lies in them.
- [ ] **Step 2: Run** `pnpm format && pnpm check && pnpm test:visual:docker`. Expected: PASS.
- [ ] **Step 3: Commit, push, open the pull request.** `git commit -m "Document the drain pages"`; push and open "Drains in the portal: drains page, import and download", whose body names what the transects plan adds (the badge, the lines, the transect names) and ends with the line your session's instructions give.

## Decisions made while planning

Author's calls, in the spirit of the design:

1. **"Annuleer import" discards without a question:** nothing was imported, and the file can be uploaded again; the result says so in a toast.
2. **Search, filter and organization live in the address,** so a shared link and the back button keep them; hover and selection-by-hover stay in the page.
3. **The map is mounted once per organization** with the bounds of its first answer; filtering keeps the view, so a person does not lose their place; selecting a drain eases to it.
4. **The CSV is made for Dutch Excel:** `;`, decimal comma, a byte order mark, a guard against formulas; the file name `putten-{organisatie}-{datum}.csv`.
5. **The download is a mutation over `fetch`,** not a plain link, so a missing confirmation opens the passkey modal and resends instead of showing JSON.
6. **The browser reads the file only for its summary** (`parseDrainFile`, shared with the server); the server's answer is the one that counts, so a file the browser cannot read still uploads and shows the server's issues.
7. **Badges hide a count of 0,** except `Alles`.
8. **Component tests mock the map** with a stub that exposes hover and selection; the map plan's browser tests cover the real map.

## Deviations

Recorded while building. One line each: what, and why.

1 December 2026, from Tasks 1 to 8:

- Task 1: the download route's 200 response is typed `z.string()` with a CSV description, because a response without a schema does not fit `errorResponses`; the OpenAPI description therefore says `application/json`, which is harmless because `useDownloadDrains` uses `fetch`. Also added `getOrganizationName` in `packages/db/src/drains.ts` for the file name, in place of `organizationExists` in that route.
- Task 2: the hook tests are `.tsx`, not `.ts`; `requestApi` and `throwApiError` live in an internal `raw-request.ts`, not exported; retry, discard and apply take the `drainImportId` string as the mutation variable; the infinite queries need `path` in `initialPageParam`; `apiErrorIssues` now also returns the optional `code`.
- Task 3: `invalid_id` has its Dutch text, `Rij {n}: dit putnummer is te lang of bevat een teken dat niet mag.` (plan 3a's report asked for one); `DrainPopup`'s `drain` is `{ municipalId, street, houseNumber, type, transectNames, position }`; `DrainTable` rows are plain table rows with `tabIndex` 0 and `aria-selected`, not buttons, to keep the row semantics.
- Task 4: `@padvinder/ui` now exports `Input`, `Label` and `Select*`, and `@padvinder/ui/map` the type `MapRef`, because the portal could not import them otherwise; the stub also exports `mapModuleWithStub`, `MapViewStub`, `DrainPopupStub` and `stubEaseTo`. The by-hand check with `pnpm dev` was replaced by the end-to-end test of Task 7. A review round kept the search field, the filters and the map mounted while a new search loads.
- Task 5: one drain reads "1 put gevonden" (`drainCountText`); `DrainFileIssues` is its own exported component with a story and a test; a file whose coordinate system is known submits without `srid`.
- Task 6: the waiting text ("Dit duurt meestal … mail") shows only while `preparing`, not for `failed`, because no mail comes then; a zero-count badge shows when it is the active filter; the outdated notice is page state and is lost on a reload.
- Task 7: the coordinator test asserts the not-found heading "Deze pagina bestaat niet"; the first test also waits for the map on `/drains` to be idle; the fixture's bounds are given in degrees.
- Task 8: the push and the pull request were done by the controller, not by the implementer.
- Known and left for later: on a shared link whose organization differs from the chosen one, the first list request goes to the wrong organization before the page switches; `useDrain` shows nothing for a 403 or 500; the search field is not synced from the address on Back and Forward.
- Names the transects plans build on: none changed. `DrainTable`'s `transectNames`, `DrainPopup`'s `drain` shape (with `transectNames`), `drainsCsv`'s `transectNames` (column Trajecten), `MapSplitLayout`, `FilterBadges`, `drainOrganizationsFor` and `useChosenOrganization` are as the plan's interfaces give them.
- New exports others may use: `useDrains`, `useDrainMap`, `useDrain`, `useDownloadDrains`, `refetchDrains`, `useUploadDrainImport`, `useDrainImport`, `useDrainImportRows`, `useDrainImportMap`, `useRetryDrainImport`, `useDiscardDrainImport`, `useApplyDrainImport` (`@padvinder/api-client`); `DrainImportUploadForm`, `DrainFileIssues`, `DrainImportProgress`, `DrainImportChangeTable`, `streetText`, `drainCountText`, `transectsText`, `importChangeText`, `importConfirmText`, `sridLabel`, `drainFileIssueMessage` (`@padvinder/ui`); `OrganizationChooser` and `MapViewStub` stay in the portal.
- Final review: `useUploadDrainImport({ onUploaded })` and `useDownloadDrains({ onError })` take hook-level options, because a passkey confirmation resends the mutation without running `mutate` callbacks; `DrainImportUploadForm` has the optional prop `onFileChange`, which the page uses to reset the upload when another file is chosen. The file input is emptied after each pick, and the download's object URL is revoked after 10 seconds.
- CI, release build: `scripts/build-release.sh` now drops the `sourceMappingURL` line from MapLibre's worker (`maplibre-gl-worker-*.mjs`), which Vite copies as published. This is the first production build that serves a map, and the script's check refuses a served file that references a map.

1 December 2026, after the rebase on `main` (pull request 63 was merged as a squash and had changed after this branch was built on it: the queue helpers moved to `@padvinder/queues`, the API's instance is `startJobQueue`, three columns of `drain_import_rows` are generated, `drain_imports.error_log_gzip`, and the Overpass client's `fetchBox(bounds, logger)`):

- None of these touched this plan's code: the pages, hooks and the download route use only the API contract and `packages/db/src/drains.ts`, whose names did not change. Only this branch's own commits were rebased onto `main`; `pnpm api:generate` and `pnpm db:generate` gave no difference. No name the transects plans build on changed.
