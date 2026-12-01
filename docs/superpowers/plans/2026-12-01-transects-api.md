# Transects: Tables, Permissions and API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the server half of item 4 ("Transects") of "Order of work" in the drain register design, as one pull request: the tables `transects` and `transect_drains`, the three transect permissions, making and changing a transect (the route checked and ordered by PostGIS, its length and street runs computed on save), the audit actions and the live event, the read routes, the street network route for the editor, and every piece the drains plans left for transects (`Drain.transects`, `DrainMapPoint.transectColor`, the `notInTransect` filter, the import warning `noLongerAlong`, the CSV column "Trajecten"), plus seeded made-up drain routes.

**Architecture:** Everything that touches the database lives in `packages/db`: the schema (with a GeoJSON MultiPoint column beside 3a's `geoJsonLineString`), the route rules (`transect-route.ts`: drains of the organization within 15 m, walking order by `ST_LineLocatePoint`, length on `geography`, street runs by matching each edge of the line to `street_segments`), and the transect functions (`transects.ts`: create, update with the `updatedAt` check, reads, colour from a fixed palette, audit entry and `transects-changed` in the same transaction). The API routes decide with `authorize` and serialize; the portal pages are plan 4b.

**Tech Stack:** The existing stack. No new dependency. PostGIS 3.6 (`ST_DumpSegments`, `ST_LineLocatePoint`, `ST_DWithin` on `geography`).

**Spec:** `docs/superpowers/specs/2026-11-30-drain-register-design.md`: "Who may do what", "Data model" (`transects`, `transect_drains`), "Transects", "API", "Audit log", "Seed", "Tests". Read it and `AGENTS.md` in full before any task.

**This is plan 4a of two.** Item 4 is too large for one reviewable pull request, so it is split like item 3. This plan (4a) is the server. Plan 4b, `docs/superpowers/plans/2026-12-01-transects-pages.md`, is the portal: the client hooks, the route editor, the pages `/transects`, `/transects/{id}`, `/transects/{id}/edit`, `/transects/new`, the navigation item, the additions to the drains page and the import overview, the Dutch error texts, the Playwright test, and the glossary. 4a works on its own: every endpoint is tested, the drains page of 3b already shows `Drain.transects` names and `transectColor` as data, and nobody can make a transect without the portal pages, except through the seed.

**Builds on:** plans 3a (`docs/superpowers/plans/2026-12-01-drains-import.md`) and 3b (`docs/superpowers/plans/2026-12-01-drains-pages.md`) merged. Read their "What later plans use", "Decisions" and "Deviations" first and use their names exactly: the tables `drains`, `drainImportRows`, `streetSegments`; `geoJsonLineString` (`packages/db/src/schema/geometry.ts`); `lockOrganizationDrains`; `organizationExists`; `encodeOrderCursor`, `decodeOrderCursor`, `InvalidCursorError` (`packages/db/src/order-cursor.ts`); `listDrains`, `listDrainMapPoints`, `getDrain`, `listDrainsForDownload`, `buildDrainImportOverview`, `listDrainImportRows`; `storeStreetNetwork`, `cellsAround`, `STREET_MARGIN_M`; `importTestDrains` (`@padvinder/db/testing`); `createCastDrains`, `readyImport` (`apps/api/src/testing/drains.ts`); `memberRelationTo` and `streetNetwork.view` (`apps/api/src/permissions/rules.ts`); `NETHERLANDS_BOUNDS` (`packages/contracts/src/drain-file.ts`); `drainSchema`, `drainMapPointSchema`, `drainListFilterSchema`, `drainImportRowSchema` (`packages/contracts`); the seed's `seedDrains` and `packages/db/src/seed-data/drains-voorbeeldstad.geojson`; the recorded `packages/db/src/street-network/fixtures/overpass-houten.json` with `STREET_FIXTURE_BOUNDS`. Where a name there differs from what 3a or 3b actually built (their "Deviations"), use the built name.

## What was looked up

Checked on 1 December 2026 in the repository and in the plans named above:

- **The repository.** `requiredConfirmation` and `decideByRoles` in `apps/api/src/permissions/rules.ts` are exhaustive switches; `relationTo(actor, { workingGroupId, organizationId })` gives the relation to one working group; `decide` decides again without the admin roles when a confirmation is missing, so a coordinator who is also an unconfirmed admin keeps what the coordinator may do, with no passkey. `THING_NAME_AUDIT_KEYS` and `AuditSubject` are in `packages/db/src/audit-log.ts`; `auditActions`, `auditActionGroups`, `auditActionPrefixes` and `auditLogEntrySchema` in `packages/contracts/src/audit-log.ts`; the sentences and group labels are exhaustive records in `packages/ui/src/lib/audit-log.ts`; `listAuditLogEntries` (`packages/db/src/audit-log-entries.ts`) loads the current names of what an entry is about by subject type and by `details.workingGroupId`; the portal's organization admins get every action group but `species` (`apps/portal/src/pages/audit-log-page.tsx`), so a new group reaches them by itself. `updateWorkingGroup` in `packages/db/src/admin.ts` is the model for an update with its audit entries (one `*.updated` for changed fields, one `*.activated` or `*.deactivated`) and for `name_taken` on a unique index (`isUniqueViolation`). `normalizeName` is exported from `@padvinder/db`. `workingGroupNameSchema` (`packages/contracts/src/managed-working-groups.ts`) is the shape of a name: trimmed, 1 to 100 characters, no `@`. `liveEventAudiences` has `organization`. `apiErrorMessages` in `packages/ui/src/lib/messages.ts` is a `Record<string, string>`, so new error codes compile without a text; plan 4b adds the texts. `createCast` and `expectStatuses` are in `apps/api/src/testing/cast.ts`.
- **PostGIS 3.6** (the local image and Alwaysdata): `ST_DumpSegments(geometry)` (since 3.2) gives each two-point segment of a line with its `path`; `ST_LineLocatePoint(line, point)` works on the planar geometry (degrees here) and returns a fraction from 0 to 1; `ST_DWithin` and `ST_Length` on `geography` use the spheroid; `ST_GeomFromGeoJSON` reads a MultiPoint.
- **No new packages,** so no versions and no `minimumReleaseAgeExclude` entries.

## Global Constraints

- `AGENTS.md` applies in full: English code, glossary terms (`transect`/traject, puttenroute = kind `drain`, `regular` for every other transect), naming per location, `pnpm check` before every commit, `pnpm db:generate` after a schema change and `pnpm api:generate` after a route or contract change, both committed.
- **Geometry** in EPSG:4326, GeoJSON positions `[longitude, latitude]`, never a bare pair outside GeoJSON; distances and lengths in meters on `geography`.
- **Numbers from the spec:** a drain is along a transect within 15 m of its line, on `geography` (`ALONG_TRANSECT_M`); the street network for the editor is the organization's drains plus 500 m (`STREET_MARGIN_M` from 3a).
- **Scoped by organization:** every transect query names the organization; a drain on a transect is always of the transect's organization; the street network route returns only segments within the envelope of that organization's drains plus 500 m, never a box the client chooses.
- **IDs are made by the server:** making a transect is administration, not a write from the field.
- **The kind is fixed:** in v1 the API makes only kind `drain`; `kind` never changes after creation.
- **A save that changes nothing** answers 200, writes no audit entry and sends no event, whatever its `updatedAt`.
- **The audit log** holds the names of transects (`THING_NAME_AUDIT_KEYS`), working group IDs, and `routeChanged`; never a coordinate, a line or a drain number.
- **Lists are paged by a cursor on their sort key** (AGENTS.md): transects by name (`COLLATE "nl-NL-x-icu"`), then `id`.
- **The repository is public:** seed and test lines and drains are made up; seed lines are built on the recorded OpenStreetMap fixture of 3a.
- Commit after every task with a message in English, ending with the co-author line your session's instructions give. Do not push after every commit.

Dutch texts (4a):

| Where                         | Text                                                                                                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audit group                   | `Trajecten`                                                                                                                                                           |
| Audit sentence, created       | `Traject toegevoegd: {traject} bij {werkgroep}`                                                                                                                       |
| Audit sentence, updated       | `Traject gewijzigd: ` then the parts that apply, joined with `, `: `{oud} wordt {nieuw}` (else `{traject}`), `naar werkgroep {werkgroep}`, `lijn of putten gewijzigd` |
| Audit sentence, (de)activated | `Traject uitgezet: {traject}`, `Traject aangezet: {traject}`                                                                                                          |
| Fallbacks                     | `een traject` for a transect whose name is unknown; the existing `een werkgroep`                                                                                      |
| Seed transect names           | `Rondje Noord` (working group Noord), `Stationsroute` (working group Zuid)                                                                                            |

## Review Focus

1. **Two people edit the same transect.** The second "Bewaar" must not silently overwrite the first. Expected: 409 `transect_changed`, nothing changed. And the same body sent twice by one person (a double click, a resend after a passkey confirmation) must not give 409 the second time. Pinned in Task 5 (`a stale updatedAt is transect_changed`, `the same body twice is 200 both times`).
2. **A drain moved by an import after the transect was saved,** then a save that only renames the transect. A person expects the rename to go through: the route did not change, so its drains are not checked again. A save that sends the route keeps the 15 m rule and is refused with `drain_not_along_line`. Pinned in Task 5 (`a rename leaves a drain that is no longer along the line alone`).
3. **A line that comes back along the same street** (a dead end walked there and back, or a round back to the start). `ST_LineLocatePoint` gives a drain on the doubled street one fraction; the walking order must still be a total, stable order (fraction, then ID), the same in the browser (plan 4b). Pinned in Task 4 (`a drain on a street walked twice gets one position, stable`) and the shared fixture `along-line-cases.json`.
4. **A drain ID of another organization, or one that does not exist, in the route.** A person expects a refusal that says nothing about the other organization: 400 `invalid_request` at that drain, the same for both. Pinned in Task 4 and Task 7.
5. **A transect moved to another working group by a coordinator** who coordinates only the old one, or only the new one. Expected: 403 both ways; the transect stays where it was. Pinned in Task 2 and Task 7.

## What later plans use

- **Tables** (`packages/db/src/schema/transects.ts`): `transects`, `transectDrains`; the column type `geoJsonMultiPoint` (`packages/db/src/schema/geometry.ts`); the column `drain_import_rows.no_longer_along`.
- **`packages/db`:** `createTransect`, `updateTransect`, `getTransect`, `listTransects`, `listTransectMap`, `TransectError`, `TransectErrorCode`, `TransectRecord`, `TransectDrainRecord`; `checkRouteDrains`, `orderDrainsAlongLine`, `drainsAlongLine`, `computeStreetRuns`, `StreetRun`; `notifyTransectsChanged`; `listStreetSegmentsNear`; testing: `buildTestLine` (`@padvinder/db/testing`).
- **Permissions:** `transect.view`, `transect.create`, `transect.update` (with `moveTo`).
- **Contracts** (`packages/contracts/src/transects.ts`): `TRANSECT_COLORS`, `ALONG_TRANSECT_M`, `MAX_TRANSECT_LENGTH_M`, `MAX_TRANSECT_WAYPOINTS`, `MAX_TRANSECT_LINE_COORDINATES`, `MAX_TRANSECT_DRAINS`, `TRANSECTS_PAGE_SIZE`, `transectKindSchema`, `transectNameSchema`, `positionSchema`, `lineStringSchema`, `multiPointSchema`, `transectRouteSchema`, `transectSummarySchema`, `transectListQuerySchema`, `transectListResponseSchema`, `transectMapQuerySchema`, `transectMapItemSchema`, `transectMapResponseSchema`, `transectDrainSchema`, `transectSchema`, `createTransectRequestSchema`, `updateTransectRequestSchema`, `streetNetworkQuerySchema`, `streetNetworkResponseSchema`, and their types (`Transect`, `TransectSummary`, `TransectMapItem`, `TransectDrain`, `TransectRoute`, `CreateTransectRequest`, `UpdateTransectRequest`, `StreetNetwork`, `TransectKind`); the fixture `packages/contracts/src/fixtures/along-line-cases.json`. In `drains.ts`: the filter value `notInTransect`, `DrainMapPoint.street` and `.houseNumber`. In `drain-imports.ts`: `DrainImportRow.noLongerAlong`. Error codes `transect_changed`, `drain_not_along_line`; event `transects-changed`; audit actions `transect.*`, group `transect`, and `AuditLogEntry.transect`.
- **API routes** (under `/api`): `GET /organizations/{organizationId}/transects`, `GET /organizations/{organizationId}/transects/map`, `POST /organizations/{organizationId}/transects`, `GET /transects/{transectId}`, `PATCH /transects/{transectId}`, `GET /street-network?organizationId=`. Generated operation IDs: `listTransects`, `listTransectMap`, `createTransect`, `getTransect`, `updateTransect`, `getStreetNetwork`.
- **Testing:** `createCastTransects` (`apps/api/src/testing/transects.ts`); seed: `seedTransects`, `packages/db/src/seed-data/transects-voorbeeldstad.geojson`.

---

### Task 1: Contracts: transects, the drains pieces, errors, event, audit

**Files:**

- Create: `packages/contracts/src/transects.ts`, `packages/contracts/src/fixtures/along-line-cases.json`
- Modify: `packages/contracts/src/drains.ts`, `packages/contracts/src/drain-imports.ts`, `packages/contracts/src/errors.ts`, `packages/contracts/src/events.ts`, `packages/contracts/src/audit-log.ts`, `packages/contracts/src/index.ts`, `packages/ui/src/lib/audit-log.ts`, `packages/ui/src/lib/audit-log.test.ts` (the `entry` fixture gains `transect: null`), every other test fixture of `AuditLogEntry` that `pnpm check` names
- Test: `packages/contracts/src/transects.test.ts`, `packages/ui/src/lib/audit-log.test.ts`

**Interfaces:**

- Produces in `transects.ts`:
  - `TRANSECT_COLORS = ["#1e88e5", "#8e24aa", "#00897b", "#d81b60", "#3949ab", "#6d4c41", "#43a047", "#00acc1"] as const` (no orange, grey or red: those mean "ver van een straat", muted and the brand). `ALONG_TRANSECT_M = 15`, `MAX_TRANSECT_LENGTH_M = 50_000`, `MAX_TRANSECT_WAYPOINTS = 500`, `MAX_TRANSECT_LINE_COORDINATES = 10_000`, `MAX_TRANSECT_DRAINS = 2_000`, `TRANSECTS_PAGE_SIZE = 50`.
  - `transectKindSchema = z.enum(["drain", "regular"])` (meta id `TransectKind`).
  - `transectNameSchema`: the shape of `workingGroupNameSchema` (trimmed, 1 to 100, no `@`).
  - `positionSchema = z.tuple([z.number().finite(), z.number().finite()])` (meta id `Position`; `[longitude, latitude]`). `lineStringSchema = z.object({ type: z.literal("LineString"), coordinates: z.array(positionSchema) })`, `multiPointSchema = z.object({ type: z.literal("MultiPoint"), coordinates: z.array(positionSchema) })`.
  - `transectRouteSchema = z.strictObject({ waypoints: multiPointSchema, line: lineStringSchema, drainIds: z.array(z.uuid()).max(MAX_TRANSECT_DRAINS) })` (meta id `TransectRoute`) with refines, each with its issue path: `waypoints.coordinates` 2 to `MAX_TRANSECT_WAYPOINTS`; `line.coordinates` 2 to `MAX_TRANSECT_LINE_COORDINATES`; every position of both inside `NETHERLANDS_BOUNDS`; `drainIds` without doubles.
  - `transectSummarySchema` (meta id `TransectSummary`): `{ id, name, kind, color, active, workingGroup: { id, name }, drainCount: int, lengthM: number }`. `transectListQuerySchema = z.strictObject({ search: z.string().trim().max(100).optional(), workingGroupId: z.uuid().optional(), cursor: z.string().max(400).optional() })`; `transectListResponseSchema = { transects: TransectSummary[], nextCursor: string | null, matchingCount: int }`.
  - `transectMapQuerySchema = z.strictObject({ search, workingGroupId (as above), status: z.enum(["all", "active"]).default("all") })`; `transectMapItemSchema` (meta id `TransectMapItem`): `TransectSummary` plus `line: LineString`; `transectMapResponseSchema = { transects: TransectMapItem[] }`.
  - `transectDrainSchema` (meta id `TransectDrain`): `{ id, municipalId, street: string | null, houseNumber: string | null, longitude, latitude, position: int | null, alongLine: boolean }` (`position` 1-based on the transect, null for a drain along it but not on it).
  - `transectSchema` (meta id `Transect`): `{ id, organizationId, workingGroup: { id, name }, kind, name, color, active, lengthM, line: LineString, waypoints: MultiPoint, drains: TransectDrain[], alongDrains: TransectDrain[], updatedAt: z.iso.datetime({ offset: true }), mayEdit: boolean }`. `updatedAt` has six decimals (made by PostgreSQL); clients send it back unchanged.
  - `createTransectRequestSchema = z.strictObject({ workingGroupId: z.uuid(), name: transectNameSchema, kind: z.literal("drain"), active: z.boolean().default(true), route: transectRouteSchema })` (meta id `CreateTransectRequest`).
  - `updateTransectRequestSchema = z.strictObject({ updatedAt: z.iso.datetime({ offset: true }), name: transectNameSchema.optional(), workingGroupId: z.uuid().optional(), active: z.boolean().optional(), route: transectRouteSchema.optional() })` with a refine that one of the four optional fields is present (meta id `UpdateTransectRequest`).
  - `streetNetworkQuerySchema = z.strictObject({ organizationId: z.uuid() })`; `streetNetworkResponseSchema` (meta id `StreetNetwork`): `{ type: "FeatureCollection", features: { type: "Feature", geometry: LineString, properties: { highway: string, name: string | null } }[] }`.
- `drains.ts`: `drainListFilterSchema = z.enum(["all", "notInTransect", "farFromStreet"])`; `drainMapPointSchema` gains `street: string | null` and `houseNumber: string | null` (the editor's lists show them; fields added, backward compatible).
- `drain-imports.ts`: `drainImportRowSchema` gains `noLongerAlong: z.array(z.object({ transectId: z.string(), name: z.string() }))`.
- `errors.ts`: `transectChanged: "transect_changed"` ("The transect changed since it was opened (`updatedAt`); nothing was saved."), `drainNotAlongLine: "drain_not_along_line"` ("A drain of the route is more than 15 m from its line; `issues` name each one.").
- `events.ts`: `transectsChangedEventSchema = { type: "transects-changed", organizationId: z.uuid() }` in the union; audience `organization`.
- `audit-log.ts`: actions `transect.created`, `transect.updated`, `transect.deactivated`, `transect.activated`; group `transect` with prefixes `["transect."]`; `auditLogEntrySchema` gains `transect: z.object({ id: z.string(), name: z.string() }).nullable()`.
- `packages/ui/src/lib/audit-log.ts`: label `transect: "Trajecten"`; the four sentences of "Global Constraints", with `transect(entry) = entry.transect?.name ?? "een traject"`, `change(entry, "transectName")`, `naar werkgroep {workingGroup(entry)}` when `details.workingGroupFrom` is present, `lijn of putten gewijzigd` when `details.routeChanged === true`.
- `along-line-cases.json` (shared by Task 4's PostGIS test and plan 4b's browser test; made up, inside `STREET_FIXTURE_BOUNDS`): `{ "line": [[lon, lat], …], "drains": [{ "id": "a", "longitude": …, "latitude": … }, …] }` with one line of about 8 coordinates that walks a street, turns, and comes back along the first street for 60 m, and 12 drains: 3 clearly along (2 to 8 m), 2 just inside (14.5 to 14.9 m), 2 just outside (15.1 to 15.5 m), 2 far (over 40 m), 1 on the doubled street, 1 beside a corner, 1 exactly on a vertex. Task 4 fills in the expected values (`expected: { along: string[], order: string[], distancesM: Record<string, number> }`) from PostGIS once and commits them.

- [ ] **Step 1: Write the failing tests.**

```ts
// transects.test.ts
const line = { type: "LineString", coordinates: [[5.172, 52.032], [5.176, 52.032]] };
const waypoints = { type: "MultiPoint", coordinates: [[5.172, 52.032], [5.176, 52.032]] };
test("a route needs two waypoints and two line coordinates inside the Netherlands", () => {
  expect(transectRouteSchema.safeParse({ waypoints, line, drainIds: [] }).success).toBe(true);
  const result = transectRouteSchema.safeParse({ waypoints, line: { ...line, coordinates: [[5.172, 52.032]] }, drainIds: [] });
  expect(result.error?.issues[0]?.path).toEqual(["line", "coordinates"]);
  expect(transectRouteSchema.safeParse({ waypoints, line: { ...line, coordinates: [[0, 0], [1, 1]] }, drainIds: [] }).success).toBe(false);
});
test("a drain ID twice is refused", ...);
test("an update needs a field besides updatedAt, and refuses an unknown one", ...);
test("a create makes kind drain only, and is active unless it says otherwise", () => {
  expect(createTransectRequestSchema.parse({ workingGroupId, name: " Rondje  Noord ", kind: "drain", route }).active).toBe(true);
  expect(createTransectRequestSchema.safeParse({ workingGroupId, name: "x", kind: "regular", route }).success).toBe(false);
});
test("a name with @ is refused", ...);
test("the palette has eight distinct colours and none of the map's orange or grey", ...);   // compare with "#f97316", "#9ca3af"
// audit-log.test.ts (add)
test.each([
  [{ action: "transect.created", transect: { id: "t", name: "Rondje Noord" }, workingGroup: { id: "g", name: "Noord" } }, "Traject toegevoegd: Rondje Noord bij Noord"],
  [{ action: "transect.updated", details: { transectNameFrom: "A", transectNameTo: "B", workingGroupFrom: "g1", workingGroupTo: "g2", routeChanged: true }, workingGroup: { id: "g2", name: "Zuid" } },
    "Traject gewijzigd: A wordt B, naar werkgroep Zuid, lijn of putten gewijzigd"],
  [{ action: "transect.updated", details: { routeChanged: true }, transect: { id: "t", name: "Rondje Noord" } }, "Traject gewijzigd: Rondje Noord, lijn of putten gewijzigd"],
  [{ action: "transect.deactivated", transect: null }, "Traject uitgezet: een traject"],
])("the sentence of %j", (fields, sentence) => expect(auditLogSentence({ ...entry, ...fields })).toBe(sentence));
```

- [ ] **Step 2: Run.** `pnpm test packages/contracts packages/ui/src/lib/audit-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above and export them from `packages/contracts/src/index.ts`. Write `along-line-cases.json` with the inputs only (`expected` comes in Task 4).
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS once every `AuditLogEntry` fixture has `transect`. `pnpm api:generate` is not needed yet (no route uses the new schemas); `check:generated` stays clean because the 3a routes' schemas changed only by added fields: if it reports a change in `openapi.json`, run `pnpm api:generate` and commit it with this task.
- [ ] **Step 5: Commit.** `git commit -m "Add the contracts of transects and the transect pieces of drains"`

---

### Task 2: The permissions

**Files:**

- Modify: `apps/api/src/permissions/rules.ts`
- Test: `apps/api/src/permissions/rules.test.ts`

**Interfaces:**

- `Permission` gains `{ action: "transect.view"; target: OrganizationTarget }`, `{ action: "transect.create"; target: WorkingGroupTarget }` and `{ action: "transect.update"; target: WorkingGroupTarget; moveTo?: WorkingGroupTarget }` (`target` is the transect's working group, `moveTo` the group it moves to; both in the same organization).
- `decideByRoles`:
  - `transect.view`: `memberRelationTo(actor, target)` other than `outsider` is `allowed`, outsider `hidden` (as `drain.view`).
  - `transect.create` and `transect.update`: `memberRelationTo(actor, { organizationId })` `outsider` is `hidden`; `platformAdmin` and `organizationAdmin` are `allowed`; otherwise `allowed` only when `relationTo(actor, target)` is `coordinator` and, with `moveTo`, `relationTo(actor, moveTo)` is `coordinator` too; else `forbidden`.
- `requiredConfirmation`: all three `confirmed`. (A coordinator who is also an unconfirmed admin keeps the coordinator's rights through `decide`'s second pass; a coordinator without an admin role never meets a passkey.)

- [ ] **Step 1: Write the failing tests** (the file's existing actor builders):

```ts
test("every member of the organization sees its transects; an outsider gets hidden", ...);   // as drain.view
test("admins make a transect for any group; a coordinator for their own; a volunteer is forbidden", () => {
  expect(decide(orgAdmin, { action: "transect.create", target: otherGroupOfOrg })).toBe("allowed");
  expect(decide(coordinatorInOrg, { action: "transect.create", target: hisGroup })).toBe("allowed");
  expect(decide(coordinatorInOrg, { action: "transect.create", target: otherGroupOfOrg })).toBe("forbidden");
  expect(decide(volunteerInOrg, { action: "transect.create", target: hisGroup })).toBe("forbidden");
  expect(decide(coordinatorInOtherOrg, { action: "transect.create", target: hisGroup })).toBe("hidden");
});
test("a coordinator moves a transect only between their own groups", () => {
  expect(decide(coordinatorOfBoth, { action: "transect.update", target: groupA, moveTo: groupB })).toBe("allowed");
  expect(decide(coordinatorOfA, { action: "transect.update", target: groupA, moveTo: groupB })).toBe("forbidden");
  expect(decide(coordinatorOfB, { action: "transect.update", target: groupA, moveTo: groupB })).toBe("forbidden");
});
test("an unconfirmed admin who coordinates the group needs no passkey; one who does not must confirm", ...);
test("a coordinator never needs a passkey for a transect", ...);   // passkeyVerifiedAt null: "allowed"
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/permissions`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the transect permissions"`

---

### Task 3: Tables, the MultiPoint column type, and the migration

**Files:**

- Create: `packages/db/src/schema/transects.ts`, the generated migration `transects` (by `pnpm db:generate --name=transects`)
- Modify: `packages/db/src/schema/geometry.ts`, `packages/db/src/schema/drains.ts` (`drainImportRows.noLongerAlong`), `packages/db/src/schema/index.ts`, `packages/db/src/audit-log.ts` (`AuditSubject["type"]` gains `"transect"`; `THING_NAME_AUDIT_KEYS` gains `"transectName"`, `"transectNameFrom"`, `"transectNameTo"`, with the comment naming `transect.created` and `transect.updated`)
- Test: `packages/db/src/schema/geometry.test.ts`, `packages/db/src/migrate.test.ts`, `packages/db/src/audit-log.test.ts`

**Interfaces:**

- `geoJsonMultiPoint(name: string)` in `geometry.ts`: as `geoJsonLineString`, with `dataType() => "geometry(MultiPoint, 4326)"` and `fromDriver` through `parseEwkbMultiPoint(hex): MultiPoint` (type 4: a count, then that many Point records, each with its own byte order and type header; refuses anything else naming the type number). Share the EWKB reader with `parseEwkbLineString`.
- `transects` (`transects`): `id` uuid default `uuidv7()`; `organization_id` (fk `organizations`, not null); `working_group_id` (fk `working_groups`, not null); `kind text not null` (check `transects_kind_check` `in ('drain','regular')`); `name text not null`; `line geoJsonLineString not null`; `waypoints geoJsonMultiPoint not null`; `length_m double precision not null`; `street_runs jsonb not null default '[]'`; `color text not null`; `active boolean not null default true`; `created_at`, `updated_at` (`timestamptz not null default now()`). Indexes: unique `transects_name_key` on `(working_group_id, lower(name))`; `transects_organization_name_idx` on `(organization_id, name collate "nl-NL-x-icu", id)`; GiST `transects_line_idx`.
- `transect_drains` (`transectDrains`): `transect_id` (fk `transects`, `on delete cascade`), `drain_id` (fk `drains`), `position integer not null`; primary key `(transect_id, drain_id)`; unique `transect_drains_position_key` on `(transect_id, position)`; index on `drain_id`.
- `drain_import_rows.no_longer_along jsonb not null default '[]'` (`[{ transectId, name }]`).
- Comments in the schema file: a transect belongs to one organization and one working group; its drains are stored, never computed when shown, and written only when it is saved; `kind` is fixed after creation; nothing is deleted (switched off with `active`).

- [ ] **Step 1: Write the failing tests.**

```ts
// geometry.test.ts (add)
test("waypoints go in as a GeoJSON MultiPoint and come back the same", ...);   // through a transects row
test("parseEwkbMultiPoint refuses a LineString", ...);
// audit-log.test.ts (add)
test("transect names are allowed in the audit details; a person's name still is not", () => {
  // recordAudit with details { transectNameFrom: "A", transectNameTo: "B" } succeeds; { fullName: "x" } throws
});
// migrate.test.ts (add)
test("the transects migration applies to a database that holds drains and an applied import", async () => {
  const { old, cleanUp } = await migratedBefore("_transects");
  // insert an organization, a user, a working group, a drain import with a row, and a drain (SQL, as the 3a test did)
  await runMigrations(old.url);
  // the drain and the import row are still there; the row's no_longer_along is []; the two tables exist;
  // a second transect with the same name in another case in the same group violates transects_name_key
});
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/schema packages/db/src/migrate.test.ts packages/db/src/audit-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** then `pnpm db:generate --name=transects`. Read the SQL: it must create `geometry(LineString, 4326)`, `geometry(MultiPoint, 4326)`, the check, the expression index on `lower(name)`, the collated order index and the column with its default; fix the schema, never the SQL.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the transect tables"`

---

### Task 4: The route rules: drains along the line, walking order, length, street runs

**Files:**

- Create: `packages/db/src/transect-route.ts`, `packages/db/src/transects-testing.ts` (exported through `@padvinder/db/testing`)
- Modify: `packages/db/src/index.ts`, `packages/db/src/testing.ts`, `packages/contracts/src/fixtures/along-line-cases.json` (the `expected` values)
- Test: `packages/db/src/transect-route.test.ts`

**Interfaces:**

- `type StreetRun = { name: string | null; highway: string | null; fromM: number; toM: number }` (`highway` null for a straight leg; meters along the line, on `geography`).
- `checkRouteDrains(tx: DbTransaction, input: { organizationId: string; line: LineString; drainIds: readonly string[] }): Promise<{ unknown: number[]; notAlong: number[] }>`: the indexes into `drainIds` of IDs that are no drain of the organization (`unknown`, the same for another organization's and a missing one), and of the organization's drains not within `ALONG_TRANSECT_M` of the line on `geography` (`notAlong`). One query over `unnest($ids) with ordinality`.
- `orderDrainsAlongLine(tx, input: { line: LineString; drainIds: readonly string[] }): Promise<string[]>`: the IDs ordered by `ST_LineLocatePoint(line, location)`, then `id`.
- `drainsAlongLine(db: Db | DbTransaction, input: { organizationId: string; line: LineString; exceptIds: readonly string[] }): Promise<string[]>`: the organization's drains within `ALONG_TRANSECT_M` of the line, minus `exceptIds`, in walking order (prefilter `location && ST_Expand(line, 0.0003)`, then `ST_DWithin` on `geography`).
- `lineCheck(tx, line): Promise<{ lengthM: number } | { problem: "empty" | "too_long" }>`: `ST_Length(line::geography)`; 0 is `empty`, above `MAX_TRANSECT_LENGTH_M` is `too_long`.
- `computeStreetRuns(tx, line): Promise<StreetRun[]>`. One query: `ST_DumpSegments(line)` gives each edge with its `path`; per edge its length on `geography`, the running sum before it, and the nearest `street_segments` row (`order by geom <-> ST_LineInterpolatePoint(edge, 0.5) limit 1`, in a lateral join) when that row lies within 1 m of the edge's midpoint on `geography` (else no match: a straight leg, or a part of the line no stored street covers). In TypeScript, merge consecutive edges with the same `name` and `highway` into one run from the first edge's start to the last edge's end; a line of N edges gives at most N runs and its runs cover 0 to its length without gaps.
- Testing helper `buildTestLine(positions: readonly { longitude: number; latitude: number }[], options?: { padM?: number }): LineString`: a line through the positions in the given order, extended by `padM` (default 20) meters at both ends along its first and last direction; made-up lines for tests that need no street network.

- [ ] **Step 1: Write the failing tests** (test database; streets stored with `storeStreetNetwork` and hand-made ways as in 3a's overview test: `Esdoornlaan` along latitude 52.0320 from 5.1720 to 5.1760, a nameless footway north of it joining at 5.1740, and `Lindelaan` going south from 5.1760; drains made with `importTestDrains`):

```ts
test("a drain 8 m from the line is along it; one 20 m away is not; one of another organization is unknown", async () => {
  expect(await checkRouteDrains(tx, { organizationId, line, drainIds: [near, far, foreign, randomUUID()] }))
    .toEqual({ unknown: [2, 3], notAlong: [1] });
});
test("the walking order follows the line, whichever order the IDs come in", ...);
test("a drain on a street walked twice gets one position, stable", ...);   // there and back: same order on every call; tie broken by id
test("drainsAlongLine finds the drains along the line that are not on it yet, in walking order", ...);
test("the length is meters on the spheroid", ...);   // 4 m east-west at 52° ≈ ST_Length; within 0.01 m of the value cheap formulas give
test("an empty line and one of 60 km are refused", ...);
test("street runs follow the streets and name a straight leg null", async () => {
  // a line along Esdoornlaan from 5.1720 to 5.1760 (its own coordinates), then Lindelaan south, then a straight leg to a point off the network
  expect(await computeStreetRuns(tx, line)).toEqual([
    { name: "Esdoornlaan", highway: "residential", fromM: 0, toM: expect.closeTo(273.9, 0) },
    { name: "Lindelaan", highway: "residential", fromM: expect.closeTo(273.9, 0), toM: expect.any(Number) },
    { name: null, highway: null, fromM: expect.any(Number), toM: expect.any(Number) },
  ]);
});
test("a line densified between street coordinates still matches its street", ...);   // extra coordinates every 10 m on the same street: one run
test("the shared cases: PostGIS gives the expected along set, order and distances", async () => {
  const cases = readCases();   // packages/contracts/src/fixtures/along-line-cases.json
  // insert the cases' drains with importTestDrains (IDs mapped by municipalId), then:
  // drainsAlongLine order equals cases.expected.order filtered to along; distances within 0.005 m of expected.distancesM
});
```

- [ ] **Step 2: Fill in the shared cases.** Compute, once, with PostGIS (`ST_Distance(geography)`, `ST_DWithin(…, 15)`, `ST_LineLocatePoint` then id) the expected values for `along-line-cases.json` with a throwaway query in your scratch directory, round distances to 0.001 m, check that the "just inside" and "just outside" drains landed on the intended sides (move them if not), and commit the `expected` member. Plan 4b's browser test reads the same file.
- [ ] **Step 3: Run.** `pnpm test packages/db/src/transect-route.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "Check, order and measure a transect's route, and match it to the streets"`

---

### Task 5: Making and changing a transect, and reading them

**Files:**

- Create: `packages/db/src/transects.ts`
- Modify: `packages/db/src/notifications.ts` (`notifyTransectsChanged`), `packages/db/src/index.ts`
- Test: `packages/db/src/transects.test.ts`

**Interfaces:**

- `TRANSECTS_LOCK_NAMESPACE = 7_301_300`; `lockOrganizationTransects(tx, organizationId)`: `pg_advisory_xact_lock(7301300, hashtext(organizationId))`.
- `type TransectErrorCode = "transect_not_found" | "working_group_not_found" | "name_taken" | "transect_changed" | "unknown_drains" | "drain_not_along_line" | "invalid_line"`; `class TransectError extends Error { code; indexes?: number[]; line?: "empty" | "too_long" }` (`indexes` into `route.drainIds` for the two drain codes).
- `type TransectInput = { name: string; workingGroupId: string; active: boolean; route: TransectRoute }` (contract types for the route).
- `createTransect(db: Db, input: TransectInput & { organizationId: string; kind: TransectKind }, actor: AuditActor): Promise<{ transectId: string }>`. One transaction: the working group must be of the organization (`working_group_not_found` otherwise, also for an unknown ID); `lockOrganizationTransects`; `lockOrganizationDrains` (3a), so an import cannot move a drain between the check and the commit; `normalizeName`; `lineCheck` (`invalid_line`); `checkRouteDrains` (`unknown_drains`, then `drain_not_along_line`, with their indexes); colour: the first of `TRANSECT_COLORS` that no transect of the organization uses, else the one used least, earliest in the palette first; insert with `length_m`, `computeStreetRuns`; insert `transect_drains` with `position` 1..n from `orderDrainsAlongLine`; `recordAudit` `transect.created` (subject `{ type: "transect", id }`, the organization, details `{ transectName, workingGroupId, kind, drainCount }`); `notifyTransectsChanged`. A unique violation of `transects_name_key` is `name_taken`.
- `updateTransect(db, input: { transectId: string; updatedAt: string; patch: Partial<TransectInput> }, actor): Promise<{ changed: boolean }>`. One transaction: lock the row (`for update`; `transect_not_found`); compute the new state of each present field (name normalized; group of the same organization, else `working_group_not_found`; for a route: `lineCheck`, `lockOrganizationDrains`, `checkRouteDrains`, the new order); compare with the stored state (name, group, active, and for a route the line's and waypoints' coordinates and the ordered drain IDs). **No difference: return `{ changed: false }` before looking at `updatedAt`** (the same body twice is not a conflict). Otherwise `updated_at = $updatedAt::timestamptz` must hold, else `transect_changed`. Then write the changed columns, `updated_at = now()`, and for a changed route `length_m`, `street_runs` and the `transect_drains` rows (delete, insert); audit: one `transect.updated` when the name, the group or the route changed (details only what changed: `transectNameFrom`/`To`, `workingGroupFrom`/`To` as IDs, `routeChanged: true`; plus `workingGroupId`, the group after the change, so the log shows its name), and `transect.activated` or `transect.deactivated` (details `{ workingGroupId }`) when `active` changed; `notifyTransectsChanged`. A route that is not sent is not checked again, so a rename works while a drain lies off the line after an import.
- `type TransectDrainRecord` (the fields of `TransectDrain`) and `type TransectRecord` (the fields of `Transect` except `mayEdit`, plus `organizationId`, `workingGroupId`), with `updatedAt` as text with six decimals in UTC (`to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`), never through a JavaScript `Date`.
- `getTransect(db, transectId): Promise<TransectRecord | null>`: the transect, its working group's name, its drains in `position` order with `alongLine` (`ST_DWithin` on `geography`), and `alongDrains` from `drainsAlongLine` (except its own drains).
- `listTransects(db, { organizationId, search?, workingGroupId?, cursor?, pageSize }): Promise<{ transects: TransectSummary[]; nextCursor: string | null; matchingCount: number }>`: sorted by `name collate "nl-NL-x-icu"`, then `id`; the cursor through `encodeOrderCursor(name, id)` and a row comparison with the same collation; search `name ilike` with `%`, `_` and `\` escaped; `drainCount` from `transect_drains`. Inactive transects are listed.
- `listTransectMap(db, { organizationId, search?, workingGroupId?, status })`: the same filter, every match, with `line`; `status: "active"` keeps only active ones.
- `notifyTransectsChanged(tx, organizationId)` sends `{ type: "transects-changed", organizationId }`.

- [ ] **Step 1: Write the failing tests** (test database: an organization with groups `Noord` and `Zuid`, drains through `importTestDrains`, lines through `buildTestLine`; notifications captured as in 3a's apply test):

```ts
test("a new transect gets its drains in walking order, its length, a colour, one audit entry and one event", async () => {
  const { transectId } = await createTransect(t.db, { organizationId, workingGroupId: noord, kind: "drain", name: " Rondje  Noord ", active: true,
    route: { waypoints, line, drainIds: [d3, d1, d2] } }, user);
  const transect = await getTransect(t.db, transectId);
  expect(transect).toMatchObject({ name: "Rondje Noord", color: "#1e88e5", kind: "drain", active: true,
    drains: [{ id: d1, position: 1, alongLine: true }, { id: d2, position: 2 }, { id: d3, position: 3 }] });
  expect(transect!.updatedAt).toMatch(/\.\d{6}Z$/);
  expect(await auditEntries()).toEqual([expect.objectContaining({ action: "transect.created", subjectType: "transect",
    details: { transectName: "Rondje Noord", workingGroupId: noord, kind: "drain", drainCount: 3 } })]);
  expect(events).toEqual([{ type: "transects-changed", organizationId }]);
});
test("names are unique per working group regardless of capitals; the same name in another group is fine", ...);   // "rondje noord" in Noord: name_taken; in Zuid: ok
test("the second transect takes the next colour; after eight the least used", ...);
test("a drain not along the line is refused with its index, and nothing is written", ...);   // drain_not_along_line, indexes [1]
test("a drain of another organization is unknown, with its index", ...);
test("a working group of another organization is refused", ...);   // working_group_not_found
test("an update writes only what changed, with its audit details", ...);   // rename: transectNameFrom/To + workingGroupId only
test("moving to another group and switching off write updated and deactivated", ...);
test("a stale updatedAt is transect_changed and changes nothing", ...);
test("the same body twice is 200 both times", async () => {
  // update with { name: "B" } and the current updatedAt: changed true; the same input again (now stale): changed false, no error, no second entry
});
test("a save that changes nothing writes no audit entry and sends no event", ...);
test("a rename leaves a drain that is no longer along the line alone", async () => {
  // move a transect drain 30 m in SQL (as an import would); update { name } passes; update { route } with that drain is drain_not_along_line
});
test("a new route replaces the drains and recomputes the order and the street runs", ...);
test("the detail lists the drains along the line that are not on it", ...);
test("the list pages by name in Dutch order, filters by search and group, and keeps inactive transects", ...);
test("the map lists every match with its line; status active leaves out the switched-off ones", ...);
test("never lists a transect of another organization", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/transects.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Make, change and read transects"`

---

### Task 6: The drains pieces and the street network read

**Files:**

- Create: `packages/db/src/street-network/near.ts`
- Modify: `packages/db/src/drains.ts` (`listDrains`, `getDrain`, `listDrainMapPoints`, `listDrainsForDownload`), `packages/db/src/drain-import-overview.ts`, `packages/db/src/drain-imports.ts` (`listDrainImportRows`), `packages/db/src/index.ts`
- Test: `packages/db/src/drains.test.ts`, `packages/db/src/drain-import-overview.test.ts`, `packages/db/src/street-network/near.test.ts`

**Interfaces:**

- `DrainRecord` gains `transects: { id: string; name: string; color: string }[]`: the **active** transects the drain is on, by name (`COLLATE "nl-NL-x-icu"`), then id. `listDrains` and `getDrain` fill it.
- `listDrains` and `listDrainMapPoints` accept `filter: "notInTransect"`: drains on no active transect (`not exists` over `transect_drains` joined with active `transects`).
- `listDrainMapPoints` returns `transectColor` (the colour of the first of those transects, null for none), `street` and `houseNumber`.
- `listDrainsForDownload` fills `transectNames` with the same names.
- `buildDrainImportOverview`: for each moved row (`change = 'changed'` with `moved_m` set), `no_longer_along` = the transects (active or not) the drain is on whose line is more than `ALONG_TRANSECT_M` from the row's new location on `geography`, as `[{ transectId, name }]` by name; every other row `[]`. `listDrainImportRows` returns it as `noLongerAlong`.
- `listStreetSegmentsNear(db: Db, organizationId: string): Promise<StreetNetwork>` in `near.ts`: no drains, an empty collection; otherwise the box is the envelope of the organization's drains expanded by `STREET_MARGIN_M` (in degrees: `500 / 111_320` in latitude, and in longitude the same divided by the cosine of the box's northern latitude, so the margin is never short), and the answer every `street_segments` row whose `geom && box` (the GiST index), as features `{ type: "Feature", geometry: geom, properties: { highway, name } }`, ordered by `osm_way_id`, `segment_index`.

- [ ] **Step 1: Write the failing tests.**

```ts
// drains.test.ts (add)
test("a drain lists its active transects by name; a switched-off transect does not count", ...);
test("not in a transect keeps the drains on no active transect, also on the map", ...);
test("a map point has the colour of its first transect, and its street", ...);
test("the download names the active transects of each drain", ...);
// drain-import-overview.test.ts (add)
test("a moved drain that leaves a transect's line says which transect", async () => {
  // a transect "Esdoornlaan" with drain VBS-1; an import moving VBS-1 25 m away: noLongerAlong [{ transectId, name: "Esdoornlaan" }]
  // a move of 4 m along the line: noLongerAlong []
});
// near.test.ts
test("returns the segments around the organization's drains plus 500 m, and none further away", ...);
// store two ways: one 300 m from a drain, one 2 km away; only the first comes back
test("an organization without drains gets an empty network, even where cells are loaded", ...);
test("never returns segments near another organization's drains only", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/drains.test.ts packages/db/src/drain-import-overview.test.ts packages/db/src/street-network`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Show transects on drains and in the import, and read the street network near an organization"`

---

### Task 7: The audit log shows transects

**Files:**

- Modify: `packages/db/src/audit-log-entries.ts`
- Test: `packages/db/src/audit-log-entries.test.ts`, `apps/api/src/routes/audit-log.test.ts`

**Interfaces:**

- `listAuditLogEntries` loads the current name of every transect that is an entry's subject (`subjectType === "transect"`) and fills `transect: { id, name }` when the transect's organization is the entry's organization (for a platform admin always), else `null`; every other entry gets `transect: null`. `actionGroup: "transect"` filters on the prefix `transect.` as the other groups do.

- [ ] **Step 1: Write the failing tests.**

```ts
test("a transect entry carries the transect's current name and its working group", ...);   // rename after the entry: the new name
test("the Trajecten group filters the transect entries", ...);
// routes/audit-log.test.ts (add)
test("an organization admin reads the transect entries of their organization, not another's", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/audit-log-entries.test.ts apps/api/src/routes/audit-log.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Name transects in the audit log"`

---

### Task 8: The transect routes and the street network route

**Files:**

- Create: `apps/api/src/routes/transects.ts`, `apps/api/src/routes/street-network.ts`, `apps/api/src/serializers/transects.ts`, `apps/api/src/testing/transects.ts`
- Modify: `apps/api/src/app.ts`, `apps/api/src/serializers/drains.ts` (`transects` and `transectColor` from the records; `street`, `houseNumber` on map points; `noLongerAlong` on import rows), `packages/api-client/openapi.json` and `src/generated/**` (by `pnpm api:generate`)
- Test: `apps/api/src/routes/transects.test.ts`, `apps/api/src/routes/street-network.test.ts`, `apps/api/src/routes/drains.test.ts`, `apps/api/src/routes/drain-imports.test.ts`

**Interfaces:**

- `transectRoutes: FastifyPluginAsyncZod<{ db: Db }>`; every route has `preHandler: app.requireActor` and `errorResponses(400, 401, 403, 404, 409)` as they apply.
  - `GET /organizations/:organizationId/transects` (`listTransects`, query `transectListQuerySchema`, page size `TRANSECTS_PAGE_SIZE`) and `GET /organizations/:organizationId/transects/map` (`listTransectMap`): `authorize` `transect.view`, then 404 for an unknown organization (`organizationExists`), then read. A bad cursor is 400 `invalid_request` at `cursor`.
  - `POST /organizations/:organizationId/transects` (`createTransect`, body `createTransectRequestSchema`, 201 `Transect`): `authorize` `transect.view` (so an outsider gets 404 whatever the body says), 404 for an unknown organization, then load the body's working group: not of this organization (or unknown) is 400 `invalid_request` at `workingGroupId`; then `authorize` `transect.create` with that group; then `createTransect`.
  - `GET /transects/:transectId` (`getTransect`): load (404), `authorize` `transect.view` on its organization, answer with `mayEdit` = `decide(actor, { action: "transect.update", target })` is `allowed` or `confirm`.
  - `PATCH /transects/:transectId` (`updateTransect`, body `updateTransectRequestSchema`, 200 `Transect`): load (404), `authorize` `transect.view`; a `workingGroupId` that differs from the transect's: load it, not of the organization is 400 at `workingGroupId`; `authorize` `transect.update` with `target` the transect's group and `moveTo` the new one when it differs; then `updateTransect` and answer `getTransect`.
  - `TransectError` to the answer (`transectErrorToApiError` in `serializers/transects.ts`): `transect_not_found` 404; `working_group_not_found` 400 `invalid_request` at `workingGroupId`; `name_taken` 409 with `issues` at `name`; `transect_changed` 409; `unknown_drains` 400 `invalid_request` with one issue per index at `route.drainIds.{i}`; `drain_not_along_line` 400 with one issue per index at `route.drainIds.{i}` and `code: "drain_not_along_line"`; `invalid_line` 400 `invalid_request` at `route.line`.
- `streetNetworkRoutes: FastifyPluginAsyncZod<{ db: Db }>`: `GET /street-network` (`getStreetNetwork`, query `streetNetworkQuerySchema`, 200 `StreetNetwork`): `authorize` `streetNetwork.view` with the organization, 404 for an unknown one, then `listStreetSegmentsNear`. `Cache-Control: private, max-age=300`.
- `createCastTransects(ctx: TestApp, cast: Cast): Promise<{ transectId: string; otherGroupTransectId: string; foreignTransectId: string }>`: calls `createCastDrains` when the cast's organizations have no drains yet, then makes one transect in `cast.workingGroup` through the drains of `cast.organization` (sorted by longitude, `buildTestLine`), one in `cast.otherGroup` (a line 100 m north, without drains) and one in `cast.foreignGroup` through the foreign drain, all with `createTransect` and the system as actor.

- [ ] **Step 1: Write the failing tests.**

```ts
const viewers: ExpectedStatuses = { platformAdmin: 200, platformAdminUnconfirmed: "passkey_required", organizationAdmin: 200,
  organizationAdminUnconfirmed: 200, coordinator: 200, volunteer: 200, volunteerOtherGroup: 200,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 };
test("who lists an organization's transects", ...);           // /api/organizations/{id}/transects
test("who reads the transect lines", ...);                     // /transects/map
test("who reads one transect", ...);                           // /api/transects/{transectId}
const makers: ExpectedStatuses = { platformAdmin: 201, platformAdminUnconfirmed: "passkey_required", organizationAdmin: 201,
  organizationAdminUnconfirmed: "passkey_required", coordinator: 201, volunteer: 403, volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 };
test("who makes a transect for the coordinator's group", () =>
  expectStatuses(cast, makers, (headers) => ctx.app.inject({ method: "POST", url: `/api/organizations/${cast.organization.id}/transects`,
    headers, payload: { workingGroupId: cast.workingGroup.workingGroupId, name: `Traject ${randomUUID()}`, kind: "drain", route } })));
test("who changes it", ...);   // 200 table like makers; each send reads the current updatedAt from the database first and sends a new name
test("a coordinator of another group of the organization gets 403 for a transect of that group", ...);
test("a coordinator cannot move a transect to a group they do not coordinate", ...);   // 403; the transect keeps its group
test("a coordinator never meets a passkey for transects", ...);   // the cast's coordinator session has no passkey_verified_at
test("a working group of another organization in the body is 400 at workingGroupId", ...);
test("a drain of another organization in the route is 400 at its index", ...);
test("a drain too far from the line is 400 drain_not_along_line at its index", ...);
test("a taken name is 409 name_taken at name", ...);
test("a stale updatedAt is 409 transect_changed", ...);
test("the detail says mayEdit for its coordinator and not for the other group's volunteer", ...);
test("the raw JSON of a transect holds no person's name or address", ...);   // no "@", no "Cast "
const networkReaders: ExpectedStatuses = { platformAdmin: 200, platformAdminUnconfirmed: "passkey_required", organizationAdmin: 200,
  organizationAdminUnconfirmed: "passkey_required", coordinator: 200, volunteer: 403, volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 };
test("who reads the street network", ...);
test("the street network without organizationId is 400", ...);
// drains.test.ts (add)
test("a drain lists its transects, and the map point its colour and street", ...);   // raw JSON; createCastTransects
test("the download lists the transect names and still no person's name", ...);
// drain-imports.test.ts (add)
test("an import row says which transect a moved drain left", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/routes/transects.test.ts apps/api/src/routes/street-network.test.ts apps/api/src/routes/drains.test.ts apps/api/src/routes/drain-imports.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** register both plugins in `app.ts`, run `pnpm api:generate`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the transect routes and the street network route"`

---

### Task 9: Seed, AGENTS.md, and the pull request

**Files:**

- Create: `packages/db/src/seed-data/transects-voorbeeldstad.geojson`, `packages/db/src/seed-transects.ts`
- Modify: `packages/db/src/seed.ts`, `packages/db/src/seed.test.ts`, `AGENTS.md`
- Test: `packages/db/src/seed.test.ts`, `packages/db/src/seed-transects.test.ts`

**Interfaces:**

- The seed file: a FeatureCollection of two LineStrings with properties `{ name, workingGroup, waypoints }` (`waypoints` a list of positions): `Rondje Noord` for working group Noord and `Stationsroute` for Zuid, each along named ways of 3a's recorded fixture (`overpass-houten.json`), built only from the coordinates of the cut segments (`cutWays(parseOverpassResponse(fixture).ways, new Set())`), so the street runs match; each passes at least four of the seed drains `VBS-*` within 15 m; `VBS-024` (far from a street) and at least three others are on neither. Make it once with a throwaway script in your scratch directory that walks connected segments and checks those counts; commit only the file. Waypoints are the line's first and last coordinate and the crossings where it turns.
- `seedTransects(db: Db, input: { organizationId: string }): Promise<void>`: nothing when the organization has any transect; otherwise, per feature, the working group by name in the organization, the drain IDs from `drainsAlongLine`, and `createTransect` with the system as actor. `seed()` calls it after `seedDrains`.
- AGENTS.md:
  - "Current state": one sentence with the date and this plan's path: transects exist on the server (tables, permissions, routes, the street network route, audit, `transects-changed`, seeded drain routes); the portal pages follow in plan 4b.
  - A new section "### Transects" after the drains section of 3a: the two kinds (`drain` is a puttenroute; v1 makes only `drain`; the kind never changes); what is stored (line and waypoints as GeoJSON columns, `length_m` on `geography`, `street_runs` as `[{ name, highway, fromM, toM }]` matched on save to `street_segments` within 1 m of each edge's midpoint, `color` from `TRANSECT_COLORS`, the drains in `transect_drains` with their walking order, written only on save); the save rules (every drain of the organization and within 15 m on `geography`, order by `ST_LineLocatePoint` then ID, a route not sent is not checked, `updatedAt` with six decimals and 409 `transect_changed` only when something would change, 400 `drain_not_along_line` with issues per drain, `name_taken` per working group ignoring capitals); the permissions (`transect.view` for every member, `transect.create` and `transect.update` with `moveTo` for admins and the group's coordinators, the 24-hour rule for admins only); the audit actions with their details; `transects-changed`; the drains pieces (`Drain.transects` and the filter "not in a transect" count active transects only; `noLongerAlong` on an import row); `GET /api/street-network?organizationId=` and why it never takes a box; the shared fixture `along-line-cases.json` that pins the browser to PostGIS.
  - The street network section (3a): the route that serves it.
  - "Seed data": Voorbeeldstad's two drain routes, `Rondje Noord` (Noord) and `Stationsroute` (Zuid).
  - "Reading the audit log": the group Trajecten and `AuditLogEntry.transect`.
  - "Multi-tenancy": the street network route returns only segments around the organization's own drains.

- [ ] **Step 1: Write the failing tests.**

```ts
// seed-transects.test.ts
test("each seed line is built on the fixture's coordinates and passes at least four seed drains", ...);
// seed.test.ts (add)
test("the seed gives Voorbeeldstad two drain routes with their drains, and a second run changes nothing", async () => {
  await seed(t.db); await seed(t.db);
  const { transects } = await listTransects(t.db, { organizationId: voorbeeldstad, pageSize: 50 });
  expect(transects.map((x) => [x.name, x.workingGroup.name])).toEqual([["Rondje Noord", "Noord"], ["Stationsroute", "Zuid"]]);
  expect(transects.every((x) => x.drainCount >= 4)).toBe(true);
  expect((await listDrains(t.db, { organizationId: voorbeeldstad, filter: "notInTransect", pageSize: 50 })).matchingCount).toBeGreaterThanOrEqual(4);
});
test("seed street runs name streets", ...);   // most of each line's length lies in runs with a name
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/seed`. Expected: FAIL.
- [ ] **Step 3: Implement,** then `pnpm db:seed` on the dev database and check with `curl` on `/api/organizations/{id}/transects` as `beheerder@example.test` (a session from the login flow, confirmed with `stampSession`-like SQL, or simply as `coordinator@example.test`, who needs no confirmation) that both routes are there.
- [ ] **Step 4: Run.** `pnpm format && pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit, push, open the pull request.** `git commit -m "Seed two drain routes, and document transects"`; push the branch and open a pull request "Transects on the server: tables, permissions, API, street network" whose body lists "What later plans use", says that no user can make a transect before plan 4b (only the seed does), and ends with the line your session's instructions give.

## Decisions made while planning

Author's calls, in the spirit of the design:

1. **Two pull requests** (4a server, 4b portal), as item 3 was split; 4a changes nothing a user can do.
2. **A list page and a map list** (`/transects` and `/transects/map`), like the drains endpoints of 3a: the table pages by 50, the map gets every line in one answer. The map list also feeds the drains page's lines and legend (`status=active`).
3. **`updatedAt` is compared only when something would change,** so a resent "Bewaar" (a double click, a passkey confirmation) is not a conflict, as the PATCH rule asks; `updatedAt` travels as text with six decimals, never through a JavaScript `Date`.
4. **A route that is not sent is not checked again:** a rename never fails because an import moved a drain; a save of the route keeps the 15 m rule.
5. **A drain ID that is not the organization's is answered like a missing one** (400 at its index), never as 404 or 403, so nothing leaks about another organization; a working group in the body is treated the same way.
6. **Walking order ties break on the drain's ID,** so a street walked twice gives a stable order on the server and in the browser.
7. **Street runs match each edge's midpoint within 1 m of a stored segment,** so lines whose coordinates were densified along a street (plan 4b's editor) still match; an unmatched edge is a straight leg (`highway` null); runs merge on name and road type.
8. **Colours:** eight from `TRANSECT_COLORS`, the first unused in the organization, else the least used; chosen under an advisory lock per organization so two new transects at once do not take the same one; never changed after creation.
9. **`Drain.transects`, `transectColor`, "Niet in een traject" and the CSV count active transects only;** the import's `noLongerAlong` names every transect the drain is on, active or not, because a transect switched on again would refuse a save.
10. **`DrainMapPoint` gains `street` and `houseNumber`,** because the editor's two lists of plan 4b are built in the browser from the organization's map points (fields added, backward compatible).
11. **The create request accepts only kind `drain`** in v1; widening it to `regular` later is backward compatible.
12. **Saving a route takes the organization's drain lock** of 3a, so an import cannot move a drain between the 15 m check and the commit.
13. **The shared fixture `along-line-cases.json`** pins the browser's "within 15 m" and walking order to PostGIS's answers, including drains a few centimeters on either side of 15 m.

## Deviations

Recorded while building. One line each: what, and why.

### 1 December 2026, while building

- Task 1 ran `pnpm api:generate` (fields added to existing schemas). `transectNameSchema` trims but does not collapse inner spaces (the shape of `workingGroupNameSchema`); `normalizeName` in `createTransect` and `updateTransect` collapses them.
- Task 4: the test's Esdoornlaan length is 274.5 m, not 273.9 m (PostGIS on the spheroid; the plan's number was a sphere estimate). `computeStreetRuns` skips zero-length edges, takes 4 nearest candidates, keeps those within 1 m on `geography` and prefers the segment along the whole edge (review hardening; an editor that joins legs doubles coordinates at waypoints).
- Task 5: `listTransects`'s `pageSize` is optional (default `TRANSECTS_PAGE_SIZE`), like `listDrains`; `isUniqueViolation` is exported from `packages/db/src/admin.ts`; the lock order is the transect row, `lockOrganizationTransects`, `lockOrganizationDrains`.
- Task 6: the import row reads are in `packages/db/src/drain-import-rows.ts` (3a's deviation), so `noLongerAlong` is read there.
- Task 8: the taken-name test sends the other group's name in capitals to that same group, because `transects_name_key` is unique per working group, not per organization. The raw-JSON test checks each cast person's name and "@" instead of "Cast ", because a transect's JSON holds its working group's name ("Cast Werkgroep"); the drain CSV test still checks "Cast ". `createCastTransects` finds the cast drains by municipal ID (T-1, T-2, T-10, F-1) and makes them when missing, because other tests apply other drains to `cast.organization` first; the foreign transect is "Dorpsroute". `mayEdit` is also true for an unconfirmed admin (`confirm`).
- The Review Focus says "Task 7" for the route tests; they are in Task 8.
- Task 9: the push and the pull request are the controller's. The seed-transects test makes its own organization and runs `seedDrains`, so it checks the file against PostGIS's `drainsAlongLine`, not a JavaScript distance; `seed-transects.ts` exports `readSeedTransectFile` for that test. The seeded routes have six drains (Rondje Noord) and four (Stationsroute). "### Transects" in AGENTS.md sits after "### Drains in the portal", not directly after 3a's "### Drains", so the two drain sections stay together.
- Names the transects pages plan builds on: none changed. `seedTransects` lives in `packages/db/src/seed-transects.ts` and, like `seedDrains`, is not exported from `@padvinder/db`.

### 1 December 2026, final review

- `drainsStamp` now also covers the organization's transects (the count of their `transect_drains` rows and their newest `updated_at`), because a transect saved between the overview and the apply would otherwise let an import apply with stale `noLongerAlong` warnings; such an import is now `import_outdated` and queued again. The overview reads the stamp before its comparison. A stamp stored before this change never matches, so such a `ready` import is made again once.
- `computeStreetRuns` takes the 8 nearest candidate segments, not 4, so at a junction of five or more segments the segment along the edge stays a candidate.
- Exported beyond "What later plans use": `TransectInput` and `lockOrganizationTransects` (`packages/db/src/transects.ts`), `lineCheck` (`packages/db/src/transect-route.ts`), the testing helpers `routeThrough` and `northOf` (`apps/api/src/testing/transects.ts`), the types `Position`, `LineString` and `MultiPoint` (`packages/contracts/src/transects.ts`), and the optional issue `code` on `drain_not_along_line`.
- 1 December 2026, review by the maintainer: the four limits are a tenth of the plan's: `MAX_TRANSECT_LENGTH_M` 5 000 (5 km), `MAX_TRANSECT_WAYPOINTS` 50, `MAX_TRANSECT_LINE_COORDINATES` 1 000, `MAX_TRANSECT_DRAINS` 200. Plan 4b's editor must stay under them (a densified line of 5 km at one coordinate per 10 m is about 500 coordinates plus the streets' own).
- Known and left for later: a straight leg whose midpoint is within 1 m of a crossing street takes that street's name; `GET /api/street-network` has no cap on its answer (measure with a real drain set); a stale save with a route that is now invalid answers 400 before 409; `transects_line_idx` is not used by a query yet; no client handler for `transects-changed` yet (plan 4b); the import stamp reads `max(updated_at)`, which is the start of a transaction, so two transect saves at the same moment around an overview can leave the stamp unmoved (the drains half had the same gap).
- `e2e/portal-audit-log-and-accounts.spec.ts` expects "Trajecten" in an organization admin's Actie filter, and the two audit log table screenshots were remade: the audit log fixture gained the four transect entries.

### 1 December 2026, rebased on `main` after #62, #63 and #64 were merged

- The branch's own commits were rebased onto `main` (#64 is 495f22c). The migration `transects` was made again with `pnpm db:generate`, so it comes after #63's `drains_and_street_network` (`20261201202418_transects`); its SQL is the same.
- #63 made `drain_import_rows.type_changed`, `moved_m` and `far_from_street` generated columns. `resetRows` in `packages/db/src/drain-import-overview.ts` therefore clears only `no_longer_along` besides #63's own columns; `findTransectsLeft` still reads `moved_m`, now the generated one.
- The transect part of `drainsStamp` sits on #63's final `packages/db/src/drains-lock.ts`, unchanged.
- Nothing of this plan used the queue helpers that moved to `@padvinder/queues`, `startJobQueue`, `error_log_gzip` or the Overpass client's `fetchBox`, so nothing else changed. In `apps/api/src/routes/drain-imports.test.ts` #63's error log test and this plan's `noLongerAlong` test stand side by side.
- Names the transects pages plan builds on: none changed by the rebase.
