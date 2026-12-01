# Drains: Tables, Importer, Street Network and API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the server half of item 3 ("Drains") of "Order of work" in the drain register design, as one pull request: the drain tables and the platform-wide street network tables, the importer (upload, checks, conversion by PostGIS), the worker job that fetches streets and paths from Overpass and builds the overview, the two mails, applying an import with its audit entry and live event, the daily expiry, the read endpoints for drains, and made-up seed data with a recorded street network, so that nothing calls Overpass locally or in CI.

**Architecture:** Everything that touches the database lives in `packages/db`: the schema, a GeoJSON column type for lines, the street network (cells, parsing Overpass responses, cutting ways, storing), the import functions and the drain reads. The file parser is a pure function in `packages/contracts`, so the portal (plan 3b) can show the file's summary before the upload with the same code. The API parses and checks an upload at once and stores it with its rows; a pg-boss job `drain-import`, queued in the same transaction, makes the worker fetch the missing street cells from Overpass (one request at a time, with retries and a second instance), enrich the rows with street and house number, compare them with the stored drains and mark the import `ready` or `failed`, queuing a mail either way. Applying is one transaction under an advisory lock per organization; a stamp of the organization's drains, taken when the overview was made, detects another import applied in between (409 `import_outdated`).

**Tech Stack:** The existing stack, plus `@fastify/multipart` `^10.1.9` in `apps/api` `dependencies`. Node's `zlib` (gzip), `fetch` (Overpass), `FormData` and `Response` (multipart bodies in tests) need nothing new. PostGIS does every coordinate conversion (`ST_Transform`) and every distance (`geography`).

**Spec:** `docs/superpowers/specs/2026-11-30-drain-register-design.md`. Read it and `AGENTS.md` in full before any task, in particular "Who may do what", "Data model", "Importing drains", "Fetching streets and paths", "Street names", "API", "Audit log", "Seed" and "Tests".

**This is plan 3a of two.** Item 3 is too large for one reviewable pull request, so it is split. This plan (3a) is the server: tables, importer, worker job, mails, API, seed. Plan 3b, `docs/superpowers/plans/2026-12-01-drains-pages.md`, is the portal: the client hooks, the pages `/drains`, `/drains/{id}`, `/drains/import`, `/drains/imports/{id}`, "Download putten" (route and button), the navigation item, the Dutch error texts and the Playwright test. 3a works on its own: every endpoint is tested, and nobody can start an import without the portal page, so deploying 3a changes nothing a user sees. The mails link to `/drains/imports/{id}`, which 3b adds; no mail is sent before 3b, because no import is made before 3b.

**Builds on:** the map plan (`docs/superpowers/plans/2026-12-01-map.md`, item 2) only for its tile fixture area: the seed's drains lie inside `MAP_FIXTURE_BOUNDS` (Houten). 3a imports nothing from `@padvinder/ui/map`, so it can be built before the map is merged; branch from `main`, or from the map branch if that is not merged.

**Left to the transects plan (item 4):** everything about transects. That plan fills these names, which 3a creates empty or leaves out on purpose:

- `Drain.transects` (always `[]` in 3a) and `DrainMapPoint.transectColor` (always `null` in 3a) in `packages/contracts/src/drains.ts`.
- The filter value `notInTransect` in `drainListFilterSchema` (3a has `all` and `farFromStreet`; adding an enum value to a query is backward compatible).
- The warning "ligt niet meer langs traject …": a field `noLongerAlong: { transectId, name }[]` on `DrainImportRow`, a column on `drain_import_rows`, and its computation in `buildDrainImportOverview`.
- The route `GET /api/street-network?organizationId=` with its function `listStreetSegmentsNear(db, organizationId)`, because its response size and shape depend on the route editor proof's report. 3a adds the permission `streetNetwork.view` with its rule and tests, and the tables and the GiST index it reads.
- The CSV column "Trajecten" (plan 3b writes it empty).

## What was looked up

Checked on 1 December 2026 with `npm view <pkg> version time --json` (from a scratch directory), the packed tarball of `@fastify/multipart`, the installed `node_modules` of the repository, and the OpenStreetMap wiki:

- **`@fastify/multipart` 10.1.9** (16 November 2026; 10.1.3 to 10.1.8 in October and November). Its plugin checks `fastify: '5.x'` (the repository has Fastify 5.12.8); dependencies `@fastify/busboy ^3`, `@fastify/deepmerge ^3`, `@fastify/error ^4`, `fastify-plugin ^6` (6.0.1 is already in the lockfile), `secure-json-parse ^4`. Options used: `limits.fileSize` (defaults to the Fastify `bodyLimit`), `limits.files`, `limits.fields`, `limits.parts`; `throwFileSizeLimit` (default true). Request API: `request.parts()` (an async iterator of file and field parts; a file part's `toBuffer()` must be read before the next part) and the error class `RequestFileTooLargeError` (413), exported by the plugin as `fastify.multipartErrors`. Older than pnpm 12's default minimum release age of one day, so **no `minimumReleaseAgeExclude` entry**.
- **pg-boss 12.38.2** (installed): `QueueOptions` `expireInSeconds` (default 900), `retryLimit` (default 2), `retryDelay`, `deleteAfterSeconds`, `policy` (`standard` default); `boss.schedule(name, cron, data, { tz })` as the heartbeat uses it; `boss.work(name, { batchSize, localConcurrency, includeMetadata }, handler)` as the mail job uses it.
- **Drizzle 1.0.0-rc.6** (installed): `geometry(name, { type: "point", mode: "xy", srid: 4326 })` in `drizzle-orm/pg-core` reads a point as `{ x, y }`; `bytea` exists; `customType`'s `toDriver` may return `SQL`, so a GeoJSON column can write through `ST_GeomFromGeoJSON`. There is no built-in LineString type: the custom type below parses the hex EWKB that `pg` returns.
- **Overpass public instances** (OpenStreetMap wiki, "Overpass API", read 1 December 2026): `https://overpass-api.de/api/interpreter` (the main instance) and `https://overpass.private.coffee/api/interpreter` ("previously known as overpass.kumi.systems … no rate limit in place", in Austria, so in the EU). The VK instance (Russia) and the Swiss instance are not used. Overpass answers a query that runs out of time or memory with HTTP 200 and a `remark` such as `runtime error: Query timed out`, with partial or no elements: known behavior, not tried while planning; the client treats it as a failure (Review Focus 1).
- **Node 24** has `zlib.gzipSync`/`gunzipSync`, global `fetch` with `AbortSignal.timeout`, and global `FormData`, `Blob` and `Response`: `Buffer.from(await new Response(formData).arrayBuffer())` with `new Response(formData).headers.get("content-type")` gives a multipart body and its boundary for `app.inject`.
- **The repository.** `requiredConfirmation` and `decideByRoles` in `apps/api/src/permissions/rules.ts` are exhaustive switches; `Actor.memberships` carry `organizationId` and only count active groups; `liveEventAudiences` has `organization`; `THING_NAME_AUDIT_KEYS` and `AuditSubject` are in `packages/db/src/audit-log.ts`; `mailJobSchema`, `MailJobData` and `loadMailJobData` in `packages/db/src/mail-jobs.ts`; `buildMailForJob` in `packages/mail/src/job-mail.ts`; the API's pg-boss instance is `startMailQueue` in `apps/api/src/mail/mail-queue.ts` (only sends, starts on first use); the worker registers jobs in `apps/worker/src/start-worker.ts`; `createTestApp` passes `createMemoryMailQueue()`; `migratedBefore` in `packages/db/src/migrate.test.ts` gives a database migrated up to a named migration; the CI e2e job migrates but does not seed; `lockPlatformAdmins` uses `pg_advisory_xact_lock(7_301_100_001)`. The repository's public address is `https://github.com/PadVinder-net/PadVinder`.

## Global Constraints

- `AGENTS.md` applies in full: English code, Dutch user copy with "je", glossary terms (`drain`/put, `drainImport`/import), naming per location, generated files never edited by hand, `pnpm check` before every commit, `pnpm api:generate` after a route or contract change, `pnpm db:generate` after a schema change, both committed.
- **Geometry** is stored in EPSG:4326, longitude before latitude, as GeoJSON positions or `{ longitude, latitude }` objects, never a bare pair outside GeoJSON. Distances are meters on `geography`. Conversion is only ever `ST_Transform` in PostGIS.
- **The coordinate system is never guessed:** it comes from the file's `crs` member or from the form; without either the answer is 400 `coordinate_system_required`. Supported: EPSG:28992, EPSG:4326, EPSG:4258 (`SUPPORTED_DRAIN_SRIDS`).
- **Plausibility box** of a converted point: longitude 3.2 to 7.3, latitude 50.7 to 53.6 (`NETHERLANDS_BOUNDS`).
- **Numbers from the spec:** a drain is far from a street above 15 m (`FAR_FROM_STREET_M`); a move counts from 0.5 m (`MOVE_THRESHOLD_M`); the nearest named segment within 50 m names a drain on a nameless path; the house number comes from the nearest address on that street within 100 m; cells of 0.01° (`STREET_CELL_SIZE_DEGREES`); a margin of 500 m around every drain (`STREET_MARGIN_M`); Overpass: one request at a time, on 429 or 504 wait 30 s, at most 5 attempts per instance, then the second instance, then `failed`; a file of at most 10 MB before compression (`MAX_DRAIN_FILE_BYTES`); an overview expires after 7 days (`DRAIN_IMPORT_EXPIRY_DAYS`).
- **Walkable ways** (the spec, exactly): `highway` in `footway`, `path`, `pedestrian`, `living_street`, `residential`, `service`, `unclassified`, `tertiary`, `secondary`, `primary`, `cycleway`, `steps`, `track`; left out: `motorroad=yes`, `foot=no`, and `access=no` or `access=private` unless `foot=yes`. (`motorway`, `trunk` and their links are not in the list, so they are out.)
- **Only bounding boxes leave our server.** Overpass requests carry `User-Agent: PadVinder (https://github.com/PadVinder-net/PadVinder)` and nothing about a person. Never log a coordinate or a box: log the import ID, cell counts, the instance's host, the attempt number and the HTTP status.
- **Organizations are separated:** every drain and import query is scoped by organization. The three street network tables are the second platform-wide exception after `species`; they hold OpenStreetMap data only, never a drain.
- **Nothing changes before "Importeer":** upload and overview write only `drain_imports` and `drain_import_rows` (and the shared street network). Applying is one transaction.
- **IDs are made by the server** (`uuidv7()` defaults): this is administration, not a write from the field.
- **Lists are paged by a cursor on their sort key, never by an offset** (AGENTS.md). Drains and import rows sort by `municipal_id` in natural order (`collate natural_order`), then `id`.
- The audit log, the job queues and the logs never hold a name of a person, an email address, a phone number, a file name or a coordinate.
- **Vitest never calls Overpass;** the worker's tests use a fake `fetch`. The CI e2e job sets `OVERPASS_ENDPOINTS: none`.
- **The repository is public:** seed and test drains are made up; the recorded Overpass response is OpenStreetMap data (public), with its attribution in a README next to it.
- Dutch copy in this plan is exact. Commit after every task with a message in English, ending with the co-author line your session's instructions give. Do not push after every commit.

Dutch texts (3a):

| Where                                | Text                                                                                                                                                                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ready mail, subject                  | `Het overzicht van je import staat klaar`                                                                                                                                                                                          |
| Ready mail, body after the greeting  | `Het overzicht van je import van {bestand} staat klaar. Bekijk wat er verandert en bevestig de import:` then the link on the next line; a new paragraph `Er is nog niets geïmporteerd. Dat gebeurt pas als je op Importeer drukt.` |
| Failed mail, subject                 | `Je import van putten is niet gelukt`                                                                                                                                                                                              |
| Failed mail, body after the greeting | `Het ophalen van de straten bij je import van {bestand} is niet gelukt. Probeer het later opnieuw:` then the link on the next line                                                                                                 |
| Audit sentence                       | `Putten geïmporteerd: {n} nieuw, {m} gewijzigd`                                                                                                                                                                                    |
| Audit filter group                   | `Putten`                                                                                                                                                                                                                           |

## Review Focus

1. **Overpass answers 200 with a timeout remark** (`"remark": "runtime error: Query timed out in \"query\" …"`) and few or no elements. A person expects "the streets could not be fetched", never cells marked loaded and empty forever, so every drain becomes "ver van een straat". Pinned in Task 9 (`overpass client treats a runtime-error remark as a failed attempt`).
2. **The same drains again, converted by a different PROJ pipeline** (the server's PostGIS gained the RDNAPTRANS grid, or Alwaysdata's PROJ differs from the local image): every location shifts by a few decimeters, and some by more than 0.5 m. A person re-importing the municipality's unchanged file expects "ongewijzigd". Rule: identical original coordinates in the identical coordinate system are unchanged without measuring. Pinned in Task 7 (`identical original coordinates are unchanged even when the stored location differs`).
3. **The municipality's ID as a number in one file and as text in the next** (`"id": 123` then `"id": "123"`), or with spaces around it. A person expects the same drain, not a new one plus a missing one. Pinned in Task 1 (`parseDrainFile` normalizes) and Task 7 (`an ID given as a number matches the stored text ID`).
4. **A file saved by QGIS on Windows:** UTF-8 with a byte order mark, CRLF line ends, a `crs` of `urn:ogc:def:crs:OGC:1.3:CRS84`, coordinates with a third value (height). A person expects it to read like any other file. Pinned in Task 1.
5. **A browser path or a very long name as the file name** (`C:\fakepath\putten.geojson`, 300 characters, a name with a newline). A person expects the plain name in the mail and the page. Pinned in Task 5 (`the file name is the base name, on one line, at most 200 characters`).

## What later plans use

- **Tables** (`packages/db/src/schema/drains.ts`, `street-network.ts`): `drains`, `drainImports`, `drainImportRows`, `drainRevisions`, `streetSegments`, `streetAddresses`, `streetNetworkCells`; the column type `geoJsonLineString` (`packages/db/src/schema/geometry.ts`) for `transects.line`; the collation `natural_order`.
- **`packages/db`:** `createDrainImport`, `transformToWgs84`, `buildDrainImportOverview`, `markDrainImportStreetsReady`, `failDrainImport`, `applyDrainImport`, `discardDrainImport`, `retryDrainImport`, `expireDrainImports`, `getDrainImport`, `listDrainImportRows`, `listDrainImportMap`, `listDrains`, `listDrainMapPoints`, `getDrain`, `listDrainsForDownload` (3b), `lockOrganizationDrains`, `drainsStamp`, `organizationExists`; street network: `cellOf`, `cellsAround`, `cellBounds`, `requestBoxes`, `missingStreetCells`, `parseOverpassResponse`, `isWalkable`, `overpassQuery`, `cutWays`, `reassembleWays`, `storeStreetNetwork`; jobs: `drainImportJobSchema`, `DrainImportJob`, `QueueDrainImport`; testing: `importTestDrains` from `@padvinder/db/testing`.
- **`packages/mail`:** `DRAIN_IMPORT_QUEUE`, `DRAIN_IMPORT_QUEUE_OPTIONS`, `ensureDrainImportQueue`, `createQueueDrainImport`, `createMemoryDrainImportQueue`, `buildDrainImportReadyMail`, `buildDrainImportFailedMail`; mail kinds `drain-import-ready`, `drain-import-failed`.
- **Permissions:** `drain.view`, `drain.import` (with `apply`), `drain.download`, `streetNetwork.view`; helper `memberRelationTo`.
- **Contracts:** `drainSchema`/`Drain`, `drainListFilterSchema`, `drainListQuerySchema`, `drainListResponseSchema`, `drainMapPointSchema`, `drainMapQuerySchema`, `drainMapResponseSchema`, `DRAINS_PAGE_SIZE`, `FAR_FROM_STREET_M`; `drainImportSchema`/`DrainImport`, `drainImportStatusSchema`, `drainImportStageSchema`, `drainImportCountsSchema`, `drainImportChangeSchema`, `drainImportRowFilterSchema`, `drainImportRowSchema`, `drainImportRowsQuerySchema`, `drainImportRowsResponseSchema`, `drainImportMapChangeSchema`, `drainImportMapResponseSchema`, `DRAIN_IMPORT_ROWS_PAGE_SIZE`, `DRAIN_IMPORT_EXPIRY_DAYS`, `MOVE_THRESHOLD_M`; `parseDrainFile`, `sridFromCrsName`, `drainFileName`, `SUPPORTED_DRAIN_SRIDS`, `DrainSrid`, `NETHERLANDS_BOUNDS`, `MAX_DRAIN_FILE_BYTES`, `MAX_DRAIN_FILE_ISSUES`, `drainFileIssueCodes`; error codes `invalid_drain_file`, `coordinate_system_required`, `import_outdated`, `import_not_ready`, `import_closed`; the optional `code` on error issues; event `drains-changed`; audit action `drain_import.applied` and group `drains`.
- **API routes** (all under `/api`): `GET /organizations/{organizationId}/drains`, `GET /organizations/{organizationId}/drains/map`, `GET /drains/{drainId}`, `POST /organizations/{organizationId}/drain-imports`, `GET /drain-imports/{drainImportId}`, `GET /drain-imports/{drainImportId}/rows`, `GET /drain-imports/{drainImportId}/map`, `POST /drain-imports/{drainImportId}/retry`, `/discard`, `/apply`. Generated operation IDs: `listDrains`, `listDrainMapPoints`, `getDrain`, `createDrainImport`, `getDrainImport`, `listDrainImportRows`, `listDrainImportMap`, `retryDrainImport`, `discardDrainImport`, `applyDrainImport`.
- **Worker:** queues `drain-import` and `drain-import-expiry`; `createOverpassClient`, `OVERPASS_USER_AGENT`, `DEFAULT_OVERPASS_ENDPOINTS`, `runDrainImport`, `registerDrainImportJobs`; env `OVERPASS_ENDPOINTS`.
- **Fixtures:** `packages/db/src/street-network/fixtures/overpass-houten.json` (+ `README.md`), `STREET_FIXTURE_BOUNDS`; `packages/db/src/seed-data/drains-voorbeeldstad.geojson`; testing helpers `apps/api/src/testing/drains.ts` (`createCastDrains`, `multipartBody`, `readyImport`).

---

### Task 1: Contracts: the file parser, the drain and import schemas, errors, event, audit action

**Files:**

- Create: `packages/contracts/src/drain-file.ts`, `packages/contracts/src/drains.ts`, `packages/contracts/src/drain-imports.ts`
- Modify: `packages/contracts/src/errors.ts`, `packages/contracts/src/events.ts`, `packages/contracts/src/audit-log.ts`, `packages/contracts/src/index.ts`, `packages/ui/src/lib/audit-log.ts` (sentence and label: both are exhaustive records), `packages/ui/src/lib/audit-log.test.ts`, `apps/api/src/errors.ts` (`ApiErrorIssue` gains `code?: string`)
- Test: `packages/contracts/src/drain-file.test.ts`, `packages/contracts/src/drain-imports.test.ts`

**Interfaces:**

- Produces in `drain-file.ts` (pure, no Zod needed):
  - `SUPPORTED_DRAIN_SRIDS = [28992, 4326, 4258] as const`; `type DrainSrid`; `NETHERLANDS_BOUNDS = { west: 3.2, south: 50.7, east: 7.3, north: 53.6 } as const`; `MAX_DRAIN_FILE_BYTES = 10 * 1024 * 1024`; `MAX_DRAIN_FILE_ISSUES = 200`; `MAX_FILE_NAME_LENGTH = 200`.
  - `drainFileIssueCodes = ["not_geojson", "empty", "unsupported_crs", "crs_conflict", "missing_id", "duplicate_id", "no_point", "outside_netherlands", "too_large"] as const`; `type DrainFileIssueCode`; `type DrainFileIssue = { path: string; code: DrainFileIssueCode; message: string }` (`message` English, for developers).
  - `type DrainFileFeature = { index: number; municipalId: string; type: string | null; x: number; y: number }`.
  - `parseDrainFile(text: string): { ok: true; srid: DrainSrid | null; features: DrainFileFeature[] } | { ok: false; issues: DrainFileIssue[] }`. Strips a leading BOM. Not JSON or not a `FeatureCollection` with a `features` array: one issue `not_geojson` at `file`. No features: `empty` at `features`. A `crs` member: `sridFromCrsName(crs.properties.name)`; `unsupported` gives `unsupported_crs` at `crs`. Per feature `i`: `properties.id` a string or a finite number, turned into text (`String(123)` is `"123"`) and trimmed; absent, null or empty is `missing_id` at `features.{i}.properties.id`; an ID seen before is `duplicate_id` at the same path (the later one); `geometry` not a `Point` with at least two finite numbers is `no_point` at `features.{i}.geometry` (a third value is ignored); `properties.type` a string or number, trimmed, empty becomes `null`. Issues are listed in feature order, at most `MAX_DRAIN_FILE_ISSUES`.
  - `sridFromCrsName(name: string): DrainSrid | "unsupported"`: `urn:ogc:def:crs:EPSG::{n}`, `urn:ogc:def:crs:EPSG:{version}:{n}`, `EPSG:{n}` give `n` when supported; `urn:ogc:def:crs:OGC:1.3:CRS84` and `urn:ogc:def:crs:OGC::CRS84` give 4326; anything else `"unsupported"`.
  - `drainFileName(name: string): string`: the part after the last `/` or `\`, control characters and line breaks replaced by a space, spaces collapsed, trimmed, cut to `MAX_FILE_NAME_LENGTH`; empty becomes `putten.geojson`.
- Produces in `drains.ts`:
  - `FAR_FROM_STREET_M = 15`, `DRAINS_PAGE_SIZE = 50`.
  - `drainSchema` (`Drain`, meta id `Drain`): `{ id, organizationId, municipalId, type: string | null, street: string | null, houseNumber: string | null, location: { longitude, latitude }, distanceToStreetM: number | null, farFromStreet: boolean, transects: { id, name, color }[] }`.
  - `drainListFilterSchema = z.enum(["all", "farFromStreet"])` (meta id `DrainListFilter`).
  - `drainListQuerySchema = z.strictObject({ search: z.string().trim().max(100).optional(), filter: drainListFilterSchema.default("all"), cursor: z.string().max(400).optional() })`.
  - `drainListResponseSchema = { drains: Drain[], nextCursor: string | null, matchingCount: int, organizationCount: int }`.
  - `drainMapPointSchema = { id, municipalId, longitude, latitude, farFromStreet: boolean, transectColor: string | null }`; `drainMapResponseSchema = { drains: DrainMapPoint[] }`; the map query is `drainListQuerySchema` without `cursor` (`drainMapQuerySchema`).
- Produces in `drain-imports.ts`:
  - `MOVE_THRESHOLD_M = 0.5`, `DRAIN_IMPORT_ROWS_PAGE_SIZE = 50`, `DRAIN_IMPORT_EXPIRY_DAYS = 7`.
  - `drainImportStatusSchema = z.enum(["preparing", "ready", "failed", "applied", "discarded", "expired"])`; `drainImportStageSchema = z.enum(["fetching_streets", "building_overview"])`; `drainImportChangeSchema = z.enum(["new", "changed", "unchanged", "missing"])`.
  - `drainImportCountsSchema = { all, new, changed, unchanged, missing, farFromStreet }` (integers; `all` counts every row the table holds, missing rows too).
  - `drainImportSchema` (`DrainImport`, meta id `DrainImport`): `{ id, organizationId, fileName, rowCount, srid: DrainSrid, sridSource: "file" | "form", status, stage: DrainImportStage | null (only while preparing), createdAt, readyAt: nullable, appliedAt: nullable, counts: DrainImportCounts | null (null until ready) }`; moments are `z.iso.datetime({ offset: true })`.
  - `drainImportRowFilterSchema = z.enum(["all", "new", "changed", "unchanged", "missing", "farFromStreet"])`.
  - `drainImportRowSchema = { id, municipalId, change, typeFrom: string | null, typeTo: string | null, typeChanged: boolean, movedM: number | null, street: string | null, houseNumber: string | null, farFromStreet: boolean }` (`typeFrom` is the stored type, `typeTo` the file's; `movedM` only for a move).
  - `drainImportRowsQuerySchema = z.strictObject({ filter: drainImportRowFilterSchema.default("all"), cursor: z.string().max(400).optional() })`; `drainImportRowsResponseSchema = { rows, nextCursor: string | null }`.
  - `drainImportMapChangeSchema = { id, municipalId, longitude, latitude, change, previous: { longitude, latitude } | null }` (shaped for the map's `MapImportChange`); `drainImportMapResponseSchema = { changes }`; query `{ filter }`.
- `errors.ts`: `invalidDrainFile: "invalid_drain_file"`, `coordinateSystemRequired: "coordinate_system_required"`, `importOutdated: "import_outdated"`, `importNotReady: "import_not_ready"`, `importClosed: "import_closed"` (applied, discarded or expired), each with a one-line comment; `apiErrorSchema`'s issue object gains `code: z.string().optional()` (backward compatible: a field added).
- `events.ts`: `drainsChangedEventSchema = { type: "drains-changed", organizationId: z.uuid() }` in the union; audience `organization`.
- `audit-log.ts`: action `"drain_import.applied"`; group `drains` with prefixes `["drain_import.", "drain."]`. `packages/ui/src/lib/audit-log.ts`: label `drains: "Putten"`, sentence `Putten geïmporteerd: {newCount} nieuw, {changedCount} gewijzigd` (numbers from `details.newCount` and `details.changedCount`, `0` when absent).

- [ ] **Step 1: Write the failing tests.**

```ts
// drain-file.test.ts
const feature = (id: unknown, coordinates: unknown = [155000.12, 463000.34], type?: unknown) => ({
  type: "Feature", properties: { id, ...(type === undefined ? {} : { type }) },
  geometry: { type: "Point", coordinates } });
const file = (features: unknown[], crs?: string) => JSON.stringify({
  type: "FeatureCollection", ...(crs ? { crs: { type: "name", properties: { name: crs } } } : {}), features });

test("reads the features, the ID as text and the type", () => {
  expect(parseDrainFile(file([feature(123, [155000.12, 463000.34], "kolk rond"), feature(" P-2 ")], "urn:ogc:def:crs:EPSG::28992")))
    .toEqual({ ok: true, srid: 28992, features: [
      { index: 0, municipalId: "123", type: "kolk rond", x: 155000.12, y: 463000.34 },
      { index: 1, municipalId: "P-2", type: null, x: 155000.12, y: 463000.34 } ] });
});
test("a file from QGIS on Windows reads the same", () => {
  const text = "\uFEFF" + file([feature("1", [5.1, 52.1, 3.2])], "urn:ogc:def:crs:OGC:1.3:CRS84").replaceAll("\n", "\r\n");
  expect(parseDrainFile(text)).toMatchObject({ ok: true, srid: 4326, features: [{ x: 5.1, y: 52.1 }] });
});
test("without a crs member the coordinate system is null", ...);       // srid: null
test("lists every bad row, in order, with its path and code", () => {
  const result = parseDrainFile(file([feature("1"), feature(""), feature("1"), { type: "Feature", properties: { id: "4" }, geometry: null }]));
  expect(result).toEqual({ ok: false, issues: [
    { path: "features.1.properties.id", code: "missing_id", message: expect.any(String) },
    { path: "features.2.properties.id", code: "duplicate_id", message: expect.any(String) },
    { path: "features.3.geometry", code: "no_point", message: expect.any(String) } ] });
});
test.each(["not json", "{}", '{"type":"Feature"}'])("%s is not GeoJSON", ...);   // one issue at "file", code not_geojson
test("an empty collection is refused", ...);                             // code empty at "features"
test("an unsupported crs is refused", ...);                              // EPSG::3857 -> unsupported_crs at "crs"
test("stops listing at 200 issues", ...);                                // 300 rows without id -> 200 issues
test.each([["urn:ogc:def:crs:EPSG::28992", 28992], ["urn:ogc:def:crs:EPSG:6.9:4258", 4258], ["EPSG:4326", 4326],
  ["urn:ogc:def:crs:OGC::CRS84", 4326], ["EPSG:3857", "unsupported"]])("sridFromCrsName(%s) is %s", ...);
test.each([["C:\\fakepath\\putten.geojson", "putten.geojson"], ["a/b/c.json", "c.json"], ["twee\nregels.geojson", "twee regels.geojson"],
  ["", "putten.geojson"]])("drainFileName(%j) is %j", ...);
test("drainFileName cuts a long name to 200 characters", ...);
// drain-imports.test.ts
test("the rows query defaults to all", () => expect(drainImportRowsQuerySchema.parse({})).toEqual({ filter: "all" }));
test("the rows query refuses an unknown key", ...);
// packages/ui/src/lib/audit-log.test.ts (add)
test("an applied import reads with its counts", () => {
  expect(auditLogSentence(entry({ action: "drain_import.applied", details: { newCount: 18, changedCount: 3 } })))
    .toBe("Putten geïmporteerd: 18 nieuw, 3 gewijzigd");
});
```

- [ ] **Step 2: Run.** `pnpm test packages/contracts packages/ui/src/lib/audit-log.test.ts`. Expected: FAIL (missing modules and action).
- [ ] **Step 3: Implement** the files above; export them from `packages/contracts/src/index.ts`; add `code?: string` to `ApiErrorIssue` and pass it through `apiError` and `apiErrorBody`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS (`organizationAdminActionGroups` in the portal's audit log page now offers Putten to organization admins too; that is intended: the entry has the organization).
- [ ] **Step 5: Commit.** `git commit -m "Add the contracts of drains and drain imports, and the drain file parser"`

---

### Task 2: The permissions

**Files:**

- Modify: `apps/api/src/permissions/rules.ts`
- Test: `apps/api/src/permissions/rules.test.ts`

**Interfaces:**

- Produces in `rules.ts`:
  - `Permission` gains `{ action: "drain.view"; target: OrganizationTarget }`, `{ action: "drain.import"; target: OrganizationTarget; apply: boolean }`, `{ action: "drain.download"; target: OrganizationTarget }`, `{ action: "streetNetwork.view"; target: OrganizationTarget }`.
  - `memberRelationTo(actor: Actor, target: OrganizationTarget): "platformAdmin" | "organizationAdmin" | "coordinator" | "volunteer" | "outsider"`: platform admin, admin of the organization, else coordinator when a membership in the organization has `isCoordinator`, volunteer when it has any membership there, else outsider. (Memberships of inactive groups are not in the actor.)
  - Rules in `decideByRoles`: `drain.view`: anything but outsider is `allowed`, outsider `hidden`. `drain.import` and `drain.download`: the two admin relations `allowed`, coordinator and volunteer `forbidden`, outsider `hidden`. `streetNetwork.view`: admins and coordinator `allowed`, volunteer `forbidden`, outsider `hidden`.
  - `requiredConfirmation`: `drain.import` with `apply` is `recent`, without it `confirmed`; `drain.view`, `drain.download` and `streetNetwork.view` are `confirmed`.

- [ ] **Step 1: Write the failing tests** (`rules.test.ts`, with the file's existing actor builders):

```ts
test("every member of the organization sees its drains; an outsider gets hidden", () => {
  for (const actor of [platformAdmin, orgAdmin, coordinatorInOrg, volunteerInOtherGroupOfOrg])
    expect(decide(actor, { action: "drain.view", target: { organizationId: org } })).toBe("allowed");
  for (const actor of [volunteerInOtherOrg, applicant, adminOfOtherOrg])
    expect(decide(actor, { action: "drain.view", target: { organizationId: org } })).toBe("hidden");
});
test("only admins import and download; members get forbidden", ...);
test("applying an import needs a recent confirmation; preparing one a confirmed session", () => {
  const confirmedAnHourAgo = { ...orgAdmin, passkeyVerifiedAt: new Date(orgAdmin.now.getTime() - 60 * 60 * 1000) };
  expect(decide(confirmedAnHourAgo, { action: "drain.import", target, apply: false })).toBe("allowed");
  expect(decide(confirmedAnHourAgo, { action: "drain.import", target, apply: true })).toBe("confirm");
});
test("an unconfirmed admin who is a volunteer there still sees the drains, and must confirm to import", ...);
test("an unconfirmed admin who is no member there must confirm to see the drains", ...);   // "confirm", not "hidden"
test("the street network is for admins and coordinators of the organization", ...);       // volunteer forbidden, outsider hidden
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/permissions`. Expected: FAIL (type errors on the new actions count as failures).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the drain and street network permissions"`

---

### Task 3: Tables, the line column type, and the migration

**Files:**

- Create: `packages/db/src/schema/geometry.ts`, `packages/db/src/schema/drains.ts`, `packages/db/src/schema/street-network.ts`, the custom migration `natural_order_collation` (by `pnpm --filter @padvinder/db exec drizzle-kit generate --custom --name=natural_order_collation`, then the SQL below written into it), the generated migration `drains_and_street_network` (by `pnpm db:generate --name=drains_and_street_network`)
- Modify: `packages/db/src/schema/index.ts`, `packages/db/src/audit-log.ts` (`AuditSubject["type"]` gains `"drain_import"`)
- Test: `packages/db/src/schema/geometry.test.ts`, `packages/db/src/migrate.test.ts`

**Interfaces:**

- Produces `geoJsonLineString(name: string)` in `geometry.ts`: a `customType<{ data: LineString; driverData: string }>` with `dataType() => "geometry(LineString, 4326)"`, `toDriver(value) => sql\`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(value)}), 4326)\``, `fromDriver(hex) => parseEwkbLineString(hex)`. `parseEwkbLineString(hex: string): LineString`reads PostGIS's hex EWKB (either byte order, the SRID flag`0x20000000`, type 2) and refuses anything else with an error naming the type number. `LineString`from`@types/geojson`(add`@types/geojson ^7946.0.16`to`packages/db` `devDependencies` if the map plan has not put it in the root).
- The custom migration holds exactly: `CREATE COLLATION IF NOT EXISTS natural_order (provider = icu, locale = 'und-u-kn-true');` (ICU numeric ordering: "P-2" before "P-10").
- Tables (Drizzle names in parentheses; every `id` is `uuid` with `default uuidv7()`; moments `timestamptz`, `created_at`/`updated_at` default `now()`; points use `geometry(name, { type: "point", mode: "xy", srid: 4326 })`):
  - `drains` (`drains`): `id`, `organization_id` (fk `organizations`), `municipal_id text not null`, `location point not null`, `original_x double precision not null`, `original_y double precision not null`, `original_srid integer not null`, `type text`, `street text`, `house_number text`, `distance_to_street_m double precision`, `far_from_street boolean generated always as (distance_to_street_m is null or distance_to_street_m > 15) stored`, `created_by_import_id uuid not null` (fk `drain_imports`), `created_at`, `updated_at`. Indexes: unique `drains_municipal_id_key` on `(organization_id, municipal_id)`; `drains_organization_order_idx` on `(organization_id, municipal_id collate natural_order, id)`; GiST `drains_location_idx`.
  - `drain_imports` (`drainImports`): `id`, `organization_id` (fk), `created_by` (fk `users`, not null), `created_at`, `updated_at`, `file_name text not null`, `file_gzip bytea` (null once discarded or expired), `file_size_bytes integer not null`, `srid integer not null`, `srid_source text not null` (check `in ('file','form')`), `status text not null default 'preparing'` (check `drain_imports_status_check` on the six statuses), `row_count integer not null`, `streets_ready_at`, `ready_at`, `failed_at`, `applied_at`, `applied_by` (fk `users`), `new_count`, `changed_count`, `unchanged_count`, `missing_count`, `far_from_street_count` (integers, null until ready), `overview_drains_stamp text`. Index `drain_imports_organization_created_idx` on `(organization_id, created_at)`; index on `status`.
  - `drain_import_rows` (`drainImportRows`): `id`, `drain_import_id` (fk, `on delete cascade`), `feature_index integer` (null for a missing row), `municipal_id text not null`, `type text`, `original_x`, `original_y double precision` (null for missing), `location point not null` (the file's converted point; the stored one for missing), `drain_id uuid` (fk `drains`; null for new), `change text` (null until the overview; check on the four values), `type_changed boolean not null default false`, `moved_m double precision`, `previous_location point`, `street text`, `house_number text`, `distance_to_street_m double precision`, `far_from_street boolean not null default false`. Unique `drain_import_rows_municipal_id_key` on `(drain_import_id, municipal_id)`; index `drain_import_rows_order_idx` on `(drain_import_id, municipal_id collate natural_order, id)`.
  - `drain_revisions` (`drainRevisions`): `id`, `drain_id` (fk), `drain_import_id` (fk), `before jsonb not null`, `after jsonb not null`, `created_at`. Index on `drain_id`.
  - `street_segments` (`streetSegments`): `id`, `osm_way_id bigint not null` (mode number), `segment_index integer not null`, `node_ids bigint[] not null`, `geom geoJsonLineString not null`, `highway text not null`, `name text`, `cell_x integer not null`, `cell_y integer not null`, `fetched_at`. Unique `street_segments_way_key` on `(osm_way_id, segment_index)`; GiST `street_segments_geom_idx`; GIN `street_segments_node_ids_idx` on `node_ids`; btree on `name`.
  - `street_addresses` (`streetAddresses`): `id`, `osm_type text not null` (check `in ('node','way','relation')`), `osm_id bigint not null`, `street text not null`, `house_number text not null`, `location point not null`, `cell_x`, `cell_y integer not null`, `fetched_at`. Unique `street_addresses_osm_key` on `(osm_type, osm_id)`; GiST on `location`; btree on `street`.
  - `street_network_cells` (`streetNetworkCells`): `cell_x integer`, `cell_y integer`, primary key `(cell_x, cell_y)`, `loaded_at timestamptz not null default now()`, `source text not null` (the instance's host, or `seed`).
- Comments in the schema files state: drains are scoped by organization and identified by `municipal_id`, never by coordinates; `original_*` are untouched; the street tables are platform-wide like `species` and hold OpenStreetMap data only.

- [ ] **Step 1: Write the failing tests.**

```ts
// geometry.test.ts (against a test database)
test("a line goes in as GeoJSON and comes back as the same GeoJSON", async () => {
  const line = { type: "LineString", coordinates: [[5.17, 52.03], [5.171, 52.0305]] } as const;
  await t.db.insert(streetSegments).values({ osmWayId: 1, segmentIndex: 0, nodeIds: [1, 2], geom: line, highway: "residential", name: null, cellX: 517, cellY: 5203 });
  const [row] = await t.db.select({ geom: streetSegments.geom }).from(streetSegments);
  expect(row!.geom).toEqual(line);
});
test("parseEwkbLineString refuses a point", ...);
// migrate.test.ts (add)
test("the drains migration applies to a database that holds organizations, users and audit entries", async () => {
  const { old, cleanUp } = await migratedBefore("_natural_order_collation");
  // insert an organization with its admin and an audit entry, as earlier tests do; then:
  await runMigrations(old.url);
  // the organization is still there; the tables exist; far_from_street follows from the distance:
  // insert a drain_imports row and drains with distance 10, 20 and null -> far_from_street false, true, true
});
test("natural_order sorts drain numbers as people read them", async () => {
  const { rows } = await t.pool.query(
    "select v from unnest(array['P-10','P-2','p-3','100','20']) as v order by v collate natural_order");
  expect(rows.map((r) => r.v)).toEqual(["20", "100", "P-2", "p-3", "P-10"]);
});
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/schema packages/db/src/migrate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Make the custom migration first, so it sorts before the tables. Then the schema and `pnpm db:generate --name=drains_and_street_network`. Read the generated SQL: it must create `geometry(point,4326)`, `geometry(LineString, 4326)`, the generated column, the checks and the indexes above (with `collate natural_order` in the two order indexes); if drizzle-kit writes any of them wrong, fix the schema, never the SQL.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS (`check:generated` finds nothing to regenerate).
- [ ] **Step 5: Commit.** `git commit -m "Add the drain, drain import and street network tables"`

---

### Task 4: The street network: cells, Overpass responses, cutting ways, storing

**Files:**

- Create: `packages/db/src/street-network/cells.ts`, `packages/db/src/street-network/overpass-query.ts` (import-free), `packages/db/src/street-network/overpass.ts`, `packages/db/src/street-network/cut-ways.ts`, `packages/db/src/street-network/store.ts`, `packages/db/src/street-network/fixture-area.ts` (import-free), `packages/db/src/street-network/fixtures/overpass-houten.json` (written by the script), `packages/db/src/street-network/fixtures/README.md`, `scripts/record-overpass-fixture.ts`
- Modify: `packages/db/src/index.ts`, `.oxfmtrc.json` (ignore `packages/db/src/street-network/fixtures/*.json`)
- Test: `packages/db/src/street-network/cells.test.ts`, `overpass.test.ts`, `cut-ways.test.ts`, `store.test.ts`

**Interfaces:**

- `cells.ts`: `STREET_CELL_SIZE_DEGREES = 0.01`, `STREET_MARGIN_M = 500`, `type StreetCell = { cellX: number; cellY: number }`, `type Bounds = [west: number, south: number, east: number, north: number]`.
  - `cellOf({ longitude, latitude }): StreetCell`: `Math.floor(Math.round(value * 1e7) / 1e5)` per axis, so `5.17` is cell 517 (plain `Math.floor(5.17 * 100)` is 516).
  - `cellsAround(positions: readonly { longitude: number; latitude: number }[], marginM: number): StreetCell[]`: for each position, every cell touched by its box of ± `marginM` (latitude by `marginM / 111_320` degrees, longitude by `marginM / (111_320 * cos(latitude))`); unique, sorted by `cellY` then `cellX`.
  - `cellBounds(cell): Bounds`: `[cellX / 100, cellY / 100, (cellX + 1) / 100, (cellY + 1) / 100]`.
  - `requestBoxes(cells: readonly StreetCell[]): { bounds: Bounds; cells: StreetCell[] }[]`: cells grouped by blocks of 4 × 4 aligned to multiples of 4 (`Math.floor(cellX / 4)`, `Math.floor(cellY / 4)`); one box per block, the bounds of that block's given cells. Sorted.
  - `missingStreetCells(db: Db, cells: readonly StreetCell[]): Promise<StreetCell[]>`: those not in `street_network_cells`.
- `overpass-query.ts` (no imports, so the script can run it with Node's type stripping): `WALKABLE_HIGHWAYS` (the 13 values of "Global Constraints", in that order), `overpassQuery(bounds: [number, number, number, number]): string`: `[out:json][timeout:90];` then the ways with `highway` matching `^(…)$` in the box (Overpass order `south,west,north,east`) as `.ways`, `.ways out body; .ways >; out skel qt;`, then nodes and ways with `addr:housenumber` and `addr:street` in the box, `out center tags qt;`. Coordinates written with 7 decimals. `STREET_FIXTURE_BOUNDS` lives in `fixture-area.ts`: `[5.171, 52.03, 5.179, 52.035]` (Houten centre, inside the map fixture tile).
- `overpass.ts`:
  - `isWalkable(tags: Record<string, string>): boolean` (the rule of "Global Constraints").
  - `type OsmWay = { id: number; highway: string; name: string | null; nodes: { id: number; longitude: number; latitude: number }[] }`; `type OsmAddress = { osmType: "node" | "way" | "relation"; osmId: number; street: string; houseNumber: string; longitude: number; latitude: number }`.
  - `parseOverpassResponse(json: unknown): { ways: OsmWay[]; addresses: OsmAddress[] }`: a loose Zod schema over `elements`. A way with `nodes` and a walkable `highway` is a street (its nodes resolved from the skeleton nodes; a way with a missing node is dropped); an element with `addr:housenumber` and `addr:street` (a node's own position, a way's or relation's `center`) is an address. Throws `OverpassResponseError` when `remark` contains `runtime error` or `runtime remark`, or when the JSON has no `elements` array.
- `cut-ways.ts`:
  - `type SegmentDraft = { osmWayId: number; segmentIndex: number; nodeIds: number[]; coordinates: [number, number][]; highway: string; name: string | null }`.
  - `cutWays(ways: readonly OsmWay[], keepCutNodeIds: ReadonlySet<number>): SegmentDraft[]`: each way is cut at every inner node that another way in `ways` also uses, that the way itself repeats, or that is in `keepCutNodeIds`; segments numbered from 0 along the way; coordinates taken from the node, so a crossing has identical coordinates in all its segments.
  - `reassembleWays(segments: readonly { osmWayId: number; segmentIndex: number; nodeIds: number[]; coordinates: [number, number][]; highway: string; name: string | null }[]): OsmWay[]`: the stored segments of each way joined in `segmentIndex` order (the shared joint once).
- `store.ts`: `storeStreetNetwork(db: Db, input: { response: { ways: OsmWay[]; addresses: OsmAddress[] }; cells: readonly StreetCell[]; source: string }): Promise<{ segments: number; addresses: number }>`. One transaction under `pg_advisory_xact_lock(7_301_100_002)` (`STREET_NETWORK_LOCK`): load the stored segments of the fetched ways and of every stored way sharing a node with them (`node_ids && $1`); reassemble those stored ways that were not fetched again; keep every stored segment end node as a cut node; `cutWays(fetched ∪ reassembled, keep)`; delete the old segments of all those way IDs and insert the new ones (`cell_x`, `cell_y` the cell of the segment's first coordinate); upsert the addresses on `street_addresses_osm_key`; insert the cells (`on conflict do nothing`) with `source`.
- `scripts/record-overpass-fixture.ts`: fetches `overpassQuery(STREET_FIXTURE_BOUNDS)` from `https://overpass-api.de/api/interpreter` once, with `User-Agent: PadVinder street network fixture (https://github.com/PadVinder-net/PadVinder)`; keeps on each element only `type`, `id`, `lat`, `lon`, `nodes`, `center` and the tags `highway`, `name`, `foot`, `access`, `motorroad`, `addr:street`, `addr:housenumber`; writes compact JSON with `{ "fetchedOn", "bounds", "elements" }` (no `remark`); fails above 1 MB. The README: what it is (a recorded Overpass response for the box, for tests and the seed), the attribution (© OpenStreetMap contributors, Open Database License, <https://www.openstreetmap.org/copyright>), the box, the date, and how to remake it.

- [ ] **Step 1: Write the failing tests.**

```ts
// cells.test.ts
test.each([[5.17, 517], [5.1699999, 516], [-0.005, -1]])("the cell of longitude %d is %d", ...);
test("cellsAround covers 500 m around each drain and nothing twice", () => {
  expect(cellsAround([{ longitude: 5.175, latitude: 52.0325 }], 500)).toEqual([
    { cellX: 516, cellY: 5202 }, { cellX: 517, cellY: 5202 }, { cellX: 518, cellY: 5202 },
    { cellX: 516, cellY: 5203 }, { cellX: 517, cellY: 5203 }, { cellX: 518, cellY: 5203 }]);
});
test("requestBoxes groups cells by blocks of four by four", ...);  // cells 515 and 516 (blocks 128 and 129) -> two boxes
// overpass.test.ts
test("keeps exactly the walkable ways", () => {
  expect(isWalkable({ highway: "residential" })).toBe(true);
  for (const tags of [{ highway: "motorway" }, { highway: "trunk_link" }, { highway: "residential", motorroad: "yes" },
    { highway: "footway", foot: "no" }, { highway: "service", access: "private" }, { highway: "track", access: "no" }])
    expect(isWalkable(tags)).toBe(false);
  expect(isWalkable({ highway: "service", access: "private", foot: "yes" })).toBe(true);
});
test("reads streets and addresses from the recorded response", () => {
  const { ways, addresses } = parseOverpassResponse(readFixture());
  expect(ways.length).toBeGreaterThan(20);
  expect(ways.every((way) => WALKABLE_HIGHWAYS.includes(way.highway))).toBe(true);
  expect(addresses.some((address) => address.osmType === "way")).toBe(true);   // a building's centre
});
test("a runtime-error remark is an error, not an empty network", ...);
test("the query asks for the box in Overpass order and only the walkable types", ...);  // contains "(52.0300000,5.1710000,52.0350000,5.1790000)"
// cut-ways.test.ts (hand-made ways)
test("two ways crossing at a shared node become four segments sharing that coordinate", ...);
test("a way ending on another's middle node cuts the other there", ...);
test("a way through its own node twice is cut there", ...);
test("a kept cut node cuts the way although no other way in the input uses it", ...);
test("reassembleWays gives back the way that cutWays cut", ...);   // round trip
// store.test.ts (test database)
test("stores the recorded response and marks the cells", ...);   // segments > 0, addresses > 0, cells with source "test"
test("a way fetched again replaces its segments instead of doubling them", ...);   // store twice: same count
test("a crossing way loaded later cuts a stored way at the shared node", ...);
// store way A (nodes 1-2-3); then store way B (nodes 4-2-5) alone: A is now two segments ending and starting at node 2
```

- [ ] **Step 2: Run** `node scripts/record-overpass-fixture.ts` once (the only Overpass call in this plan; expect a few hundred kilobytes), write the README, then `pnpm test packages/db/src/street-network`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the street network: cells, Overpass responses, cutting and storing, with a recorded response"`

---

### Task 5: Uploading an import

**Files:**

- Create: `packages/db/src/drain-imports.ts`, `packages/db/src/drain-import-jobs.ts`, `packages/db/src/drains-lock.ts`
- Modify: `packages/db/src/index.ts`
- Test: `packages/db/src/drain-imports.test.ts`

**Interfaces:**

- `drain-import-jobs.ts`: `drainImportJobSchema = z.strictObject({ drainImportId: z.uuid() })`, `type DrainImportJob`, `type QueueDrainImport = (tx: DbTransaction, job: DrainImportJob) => Promise<void>`.
- `drains-lock.ts`: `lockOrganizationDrains(tx, organizationId)`: `pg_advisory_xact_lock(7301200, hashtext(organizationId))` (the two-key form; `DRAINS_LOCK_NAMESPACE = 7_301_200`). `drainsStamp(tx, organizationId): Promise<string>`: `count(*)` and `max(updated_at)` of the organization's drains with six decimals in UTC (`to_char(... at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')`), as `"{count}:{moment}"` (`"0:"` for none). Every insert raises the count and every update sets `updated_at`, so any change to the drains changes the stamp. `organizationExists(db, organizationId): Promise<boolean>`.
- `transformToWgs84(db: Db | DbTransaction, points: readonly { x: number; y: number }[], srid: DrainSrid): Promise<{ longitude: number; latitude: number }[]>`: one query, `unnest($xs::float8[], $ys::float8[]) with ordinality` and `ST_Transform(ST_SetSRID(ST_MakePoint(x, y), srid), 4326)`, in input order.
- `createDrainImport(db: Db, input: { organizationId: string; createdBy: string; fileName: string; file: Buffer; srid?: DrainSrid }, options: { queueDrainImport: QueueDrainImport }): Promise<CreateDrainImportResult>` where `CreateDrainImportResult = { outcome: "created"; drainImport: DrainImportRecord } | { outcome: "invalid_file"; issues: DrainFileIssue[] } | { outcome: "coordinate_system_required" }`.
  - Over `MAX_DRAIN_FILE_BYTES`: `invalid_file` with `too_large` at `file` (the route also stops it earlier).
  - `parseDrainFile(file.toString("utf8"))`; issues are returned as they are. The file's `srid` wins: with both and a different form `srid`, `invalid_file` with `crs_conflict` at `crs`. Neither: `coordinate_system_required`.
  - Converts every point, and lists `outside_netherlands` at `features.{index}.geometry` for each converted point outside `NETHERLANDS_BOUNDS` (at most `MAX_DRAIN_FILE_ISSUES`); any issue means nothing is written.
  - Otherwise, in one transaction: insert `drain_imports` (status `preparing`, `file_name` `drainFileName(fileName)`, `file_gzip` `gzipSync(file)`, `file_size_bytes`, `srid`, `srid_source` `file` or `form`, `row_count`), insert one `drain_import_rows` row per feature (`feature_index`, `municipal_id`, `type`, `original_x`, `original_y`, `location`), and `queueDrainImport(tx, { drainImportId })`.
- `type DrainImportRecord` (the row's fields the API needs, camelCase, without the file) and `getDrainImport(db, drainImportId): Promise<DrainImportRecord | null>`.

- [ ] **Step 1: Write the failing tests** (test database; an organization and user made with `createOrganization`; a memory queue `{ jobs, queueDrainImport }` made inline):

```ts
const rd = (features: [string, number, number][]) => Buffer.from(JSON.stringify({ type: "FeatureCollection",
  crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::28992" } },
  features: features.map(([id, x, y]) => ({ type: "Feature", properties: { id, type: "kolk 300x500" }, geometry: { type: "Point", coordinates: [x, y] } })) }));

test("RD New converts to where Amersfoort's reference point lies", async () => {
  const [p] = await transformToWgs84(t.db, [{ x: 155000, y: 463000 }], 28992);
  // RD's origin, about 5.38720621, 52.15517440; within 2 m whatever PROJ pipeline the server has
  expect(await meters(p!, { longitude: 5.38720621, latitude: 52.1551744 })).toBeLessThan(2);
});
test("a file in RD New and the same drains in WGS84 give the same location, and keep the original coordinates exactly", async () => {
  // upload rd([["1", 136912.34, 453711.08]]); convert those with transformToWgs84 and upload them as a WGS84 file without crs, srid 4326
  // both rows' locations within 0.001 m; the RD row keeps original_x 136912.34, original_y 453711.08, srid 28992, srid_source "file"
});
test("refuses a file with a point outside the Netherlands and stores nothing", async () => {
  const result = await createDrainImport(t.db, { ...base, file: rd([["1", 136912.34, 453711.08], ["2", 20, 30]]) }, { queueDrainImport });
  expect(result).toEqual({ outcome: "invalid_file", issues: [{ path: "features.1.geometry", code: "outside_netherlands", message: expect.any(String) }] });
  expect(await count(drainImports)).toBe(0);
  expect(jobs).toEqual([]);
});
test("a WGS84 file uploaded as RD New is refused, not guessed", ...);          // every row outside_netherlands
test("without a coordinate system in the file or the form the answer says so", ...);
test("a crs in the file and another in the form is a conflict", ...);
test("stores the file gzipped, its rows, and queues one job", ...);            // gunzipSync(file_gzip) equals the upload; jobs = [{ drainImportId }]
test("the file name is the base name, on one line, at most 200 characters", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/drain-imports.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Upload a drain import: parse, convert with PostGIS, check, store"`

---

### Task 6: The two mails

**Files:**

- Create: `packages/mail/src/drain-import-mails.ts`
- Modify: `packages/db/src/mail-jobs.ts`, `packages/mail/src/job-mail.ts`, `packages/mail/src/index.ts`
- Test: `packages/db/src/mail-jobs.test.ts`, `packages/mail/src/drain-import-mails.test.ts`, `packages/mail/src/job-mail.test.ts`

**Interfaces:**

- `mailJobSchema` gains `{ kind: "drain-import-ready", drainImportId: id }` and `{ kind: "drain-import-failed", drainImportId: id }` (IDs only; the receiver is the import's `created_by`, loaded when sent).
- `MailJobData` gains `{ kind: "drain-import-ready" | "drain-import-failed"; to: string; recipientName: string; fileName: string; drainImportId: string }`.
- `loadMailJobData` for both kinds: the import joined with its `created_by` user, not deleted; null when the import is gone or its status is no longer `ready` (for the ready mail) or `failed` (for the failed mail), so a mail never says "klaar" about an import that was applied, discarded, retried or expired before it went out.
- `buildDrainImportReadyMail(input: { to; recipientName; fileName; overviewUrl }): Mail` and `buildDrainImportFailedMail(same): Mail`, through the same `compose` pattern as `appointment-mails.ts` (greeting, blocks, a link block), with the exact texts of "Global Constraints"; the file name through `singleLine`. `buildMailForJob` builds `overviewUrl` as `${portalUrl}drains/imports/${drainImportId}`.

- [ ] **Step 1: Write the failing tests.**

```ts
// drain-import-mails.test.ts
test("the ready mail says nothing was imported yet, with the link", () => {
  const mail = buildDrainImportReadyMail({ to: "a@example.test", recipientName: "Bram", fileName: "putten.geojson",
    overviewUrl: "https://padvinder.test/drains/imports/0193…" });
  expect(mail.subject).toBe("Het overzicht van je import staat klaar");
  expect(mail.text).toBe("Hallo Bram,\n\nHet overzicht van je import van putten.geojson staat klaar. Bekijk wat er verandert en bevestig de import:\nhttps://padvinder.test/drains/imports/0193…\n\nEr is nog niets geïmporteerd. Dat gebeurt pas als je op Importeer drukt.");
});
test("the failed mail asks to try again later, with the link", ...);
test("a file name is on one line and escaped in the HTML", ...);
// mail-jobs.test.ts (add); imports made with createDrainImport (Task 5), statuses set with SQL updates
test("the ready mail goes to whoever uploaded, while the import is ready", ...);
test("the ready mail is dropped once the import was applied or discarded", ...);
test("the failed mail is dropped once the import is tried again", ...);
test("both are dropped when the uploader's account was deleted", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/mail packages/db/src/mail-jobs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the mails for a ready and a failed drain import"`

---

### Task 7: The overview

**Files:**

- Create: `packages/db/src/drain-import-overview.ts`
- Modify: `packages/db/src/index.ts`
- Test: `packages/db/src/drain-import-overview.test.ts`

**Interfaces:**

- Consumes: Tasks 3 to 6 (the mail kinds `drain-import-ready` and `drain-import-failed`).
- `markDrainImportStreetsReady(db, drainImportId): Promise<void>`: sets `streets_ready_at` while `preparing`.
- `failDrainImport(db, drainImportId, options: { queueMail: QueueMail }): Promise<"failed" | "skipped">`: from `preparing` only: status `failed`, `failed_at`, queue `drain-import-failed`; otherwise `skipped`.
- `buildDrainImportOverview(db, drainImportId, options: { queueMail: QueueMail }): Promise<"ready" | "skipped">`. One transaction: lock the import row (`for update`) and return `skipped` unless it is `preparing`; `lockOrganizationDrains`; delete its `missing` rows and reset the others' results; then set-based SQL:
  - **Compare** each file row with the drain of the same `municipal_id` in the organization. None: `new`. Else `type_changed` = `drain.type is distinct from row.type`; when `original_x`, `original_y` and the SRID are all identical, it is not a move, without measuring; otherwise `moved_m` = `ST_Distance(drain.location::geography, row.location::geography)`, a move from `MOVE_THRESHOLD_M` (0.5), else `moved_m` null. `changed` when the type changed or it moved, else `unchanged`. A moved row gets `previous_location` = the drain's location.
  - **Streets** for `new` and moved rows: the nearest segment (the 20 nearest by `geom <-> location`, then the smallest `ST_Distance` on `geography`) gives `distance_to_street_m`; its name is the street, or, when it has none, the nearest named segment within 50 m (prefilter `geom && ST_Expand(location, 0.0008)`, then `ST_DWithin` on `geography`), else null; the house number is that of the nearest `street_addresses` row with the same street within 100 m (prefilter `ST_Expand(location, 0.0016)`), else null. No segment at all: distance null. `far_from_street` = distance null or above 15. Other rows copy `street`, `house_number`, `distance_to_street_m` from their drain and get `far_from_street` false (the warning is about what this import brings).
  - **Missing:** insert a `missing` row for each drain of the organization whose `municipal_id` is not in the file (`drain_id`, its `location`, `type`, street, house number).
  - **Counts** (`new_count`, `changed_count`, `unchanged_count`, `missing_count`, `far_from_street_count` = rows that are `new` or `changed` with `far_from_street`), `overview_drains_stamp` = `drainsStamp`, status `ready`, `ready_at`, and `queueMail(tx, { kind: "drain-import-ready", drainImportId })`.
- Moments: the same `now()` of the transaction for `ready_at` and `updated_at`.

- [ ] **Step 1: Write the failing tests.** Use `storeStreetNetwork` with hand-made ways: a named street `Esdoornlaan` along latitude 52.0320 from 5.1720 to 5.1760, a nameless footway 30 m north of it, an address `Esdoornlaan 14` at 5.1741, 52.03205. Stored drains are made through `importTestDrains` of Task 8 once it exists; until then insert drains through an applied import made in the test with SQL inserts on `drain_imports` and `drains` (a helper in the test file).

```ts
test("a new drain gets its street, the house number nearby, and its distance", async () => {
  // drain 3 m south of the street at 5.1741
  await buildDrainImportOverview(t.db, id, { queueMail });
  expect(await rowsOf(id)).toEqual([expect.objectContaining({ municipalId: "1", change: "new", street: "Esdoornlaan", houseNumber: "14", farFromStreet: false })]);
});
test("a drain on the nameless path takes the named street within 50 m", ...);
test("a drain 40 m from every way is far from a street", ...);                       // farFromStreet true, far_from_street_count 1
test("a changed type is a change; the same type and place is unchanged", ...);
test("a move of 4 m is a change with its old place; 0.3 m is unchanged", ...);       // movedM ≈ 4, previous location set
test("identical original coordinates are unchanged even when the stored location differs", ...);   // update the stored drain's location by 3 m in SQL first
test("an ID given as a number matches the stored text ID", ...);                     // file id 123, stored "123" -> unchanged
test("a drain missing from the file is listed as missing and kept", ...);
test("the overview marks the import ready, counts, stamps and queues the ready mail", ...);   // jobs = [{ kind: "drain-import-ready", drainImportId }]
test("an import that is not preparing is skipped and queues nothing", ...);
test("failDrainImport marks it failed and queues the failed mail once", ...);         // second call: skipped
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/drain-import-overview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Build the overview of a drain import"`

---

### Task 8: Apply, discard, retry, expire, and a test helper

**Files:**

- Modify: `packages/db/src/drain-imports.ts`, `packages/db/src/notifications.ts` (`notifyDrainsChanged`), `packages/db/src/testing.ts`
- Create: `packages/db/src/drains-testing.ts` (exported through `@padvinder/db/testing`)
- Test: `packages/db/src/drain-imports.test.ts`

**Interfaces:**

- `applyDrainImport(db, input: { drainImportId: string }, actor: AuditActor, options: { queueDrainImport: QueueDrainImport }): Promise<ApplyDrainImportResult>`, `ApplyDrainImportResult = { outcome: "applied" | "already_applied" | "outdated" | "not_ready" | "closed"; drainImport: DrainImportRecord } | { outcome: "not_found" }`. One transaction: lock the import row; `applied` gives `already_applied` (nothing changes); `preparing` or `failed` gives `not_ready`; `discarded` or `expired` gives `closed`; then `lockOrganizationDrains`, and when `drainsStamp` differs from `overview_drains_stamp`: status `preparing`, `streets_ready_at`, counts and stamp cleared, `queueDrainImport`, outcome `outdated` (committed, so the overview is made again). Otherwise: insert the `new` rows as drains (`created_by_import_id` this import); update each `changed` drain (type when `type_changed`; for a move `location`, `original_x`, `original_y`, `original_srid`, `street`, `house_number`, `distance_to_street_m`) with `updated_at = now()`, and write one `drain_revisions` row with `before` and `after` holding only the changed fields (keys `type`, `location` as `{ longitude, latitude }`, `originalX`, `originalY`, `originalSrid`, `street`, `houseNumber`, `distanceToStreetM`); set status `applied`, `applied_at`, `applied_by` (the user, null for the system). When anything was inserted or updated: `recordAudit` `drain_import.applied` (subject `{ type: "drain_import", id }`, organization, details `{ newCount, changedCount, unchangedCount, missingCount }`) and `notifyDrainsChanged(tx, organizationId)`; an import that changes nothing writes neither.
- `discardDrainImport(db, drainImportId): Promise<{ outcome: "discarded" | "unchanged" | "closed"; drainImport } | { outcome: "not_found" }>`: from `preparing`, `ready` or `failed`: status `discarded`, rows deleted, `file_gzip` null. Already `discarded` or `expired`: `unchanged`. `applied`: `closed`.
- `retryDrainImport(db, drainImportId, options: { queueDrainImport }): Promise<{ outcome: "queued" | "unchanged" | "closed"; drainImport } | { outcome: "not_found" }>`: `failed` becomes `preparing` (`failed_at`, `streets_ready_at` cleared) and is queued; `preparing` and `ready` are `unchanged`; the rest `closed`.
- `expireDrainImports(db, now: Date): Promise<number>`: every `preparing`, `ready` or `failed` import whose `coalesce(ready_at, created_at)` is more than `DRAIN_IMPORT_EXPIRY_DAYS` days before `now` becomes `expired`, its rows deleted and `file_gzip` null; returns how many.
- `notifyDrainsChanged(tx, organizationId)` sends `{ type: "drains-changed", organizationId }`.
- `importTestDrains(db, input: { organizationId: string; createdBy: string; drains: { municipalId: string; longitude: number; latitude: number; type?: string | null }[] }): Promise<{ drainImportId: string; drainIds: string[] }>`: a WGS84 file through `createDrainImport`, `buildDrainImportOverview` and `applyDrainImport` with the system as actor, no-op queues.

- [ ] **Step 1: Write the failing tests.**

```ts
test("applying inserts the new drains, writes one audit entry and one event", async () => {
  // ready import of 2 new drains; capture notifications with the existing test listener of notifications.test.ts
  const result = await applyDrainImport(t.db, { drainImportId }, { kind: "user", userId: admin }, { queueDrainImport });
  expect(result).toMatchObject({ outcome: "applied", drainImport: { status: "applied" } });
  expect(await drainsOf(org)).toHaveLength(2);
  expect(await auditEntries()).toEqual([expect.objectContaining({ action: "drain_import.applied", subjectType: "drain_import",
    details: { newCount: 2, changedCount: 0, unchangedCount: 0, missingCount: 0 } })]);
  expect(events).toEqual([{ type: "drains-changed", organizationId: org }]);
});
test("the same file twice: the second import is all unchanged and applying it changes nothing", ...);  // no audit entry, no event, no revisions, same updated_at
test("a changed type and a moved drain each get a revision with before and after", ...);
test("a drain missing from the file stays", ...);
test("applying an applied import again answers already_applied and changes nothing", ...);
test("two imports applied in turn: the second is outdated, goes back to preparing and is queued", ...);
test("two applies at the same moment insert the drains once", ...);   // Promise.all of two applies of one import: one applied, one already_applied
test("an import that is not ready cannot be applied; a discarded one is closed", ...);
test("discarding deletes the rows and the file, and is safe to repeat", ...);
test("retrying a failed import queues it again", ...);
test("an overview older than 7 days expires; an applied import never does", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/drain-imports.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Apply, discard, retry and expire drain imports"`

---

### Task 9: The drain reads

**Files:**

- Create: `packages/db/src/drains.ts`
- Modify: `packages/db/src/drain-imports.ts` (row and map reads), `packages/db/src/index.ts`
- Test: `packages/db/src/drains.test.ts`, `packages/db/src/drain-imports.test.ts`

**Interfaces:**

- Cursor: `encodeOrderCursor(municipalId: string, id: string): string` and `decodeOrderCursor(cursor: string): { municipalId: string; id: string } | null` (base64url of a JSON pair; null for anything that does not decode to two strings with a UUID second), in `packages/db/src/order-cursor.ts`. A page asks for `pageSize + 1` rows ordered by `(municipal_id collate natural_order, id)` after `row(municipal_id collate natural_order, id) > row($1 collate natural_order, $2)`; `nextCursor` is that of the last row shown when there was one more.
- Search: `municipal_id ilike '%q%' or street ilike '%q%'`, with `%`, `_` and `\` in `q` escaped.
- `type DrainRecord` (the fields of `Drain` except `transects`, plus `createdAt`) ; `listDrains(db, { organizationId, search?, filter, cursor?, pageSize }): Promise<{ drains: DrainRecord[]; nextCursor: string | null; matchingCount: number; organizationCount: number }>`; `listDrainMapPoints(db, { organizationId, search?, filter }): Promise<{ id; municipalId; longitude; latitude; farFromStreet }[]>`; `getDrain(db, drainId): Promise<DrainRecord | null>`. `filter: "farFromStreet"` keeps `far_from_street`.
- `listDrainImportRows(db, { drainImportId, filter, cursor?, pageSize })` and `listDrainImportMap(db, { drainImportId, filter })`, with the shapes of the contract (`typeFrom` from the drain, `typeTo` from the row; `previous` from `previous_location`). Filter `farFromStreet` keeps rows with `far_from_street`; the others match `change`.
- An invalid cursor throws `InvalidCursorError` (the route answers 400 `invalid_request` with an issue at `cursor`).

- [ ] **Step 1: Write the failing tests.**

```ts
test("pages of 50 in natural order, without skipping or repeating", async () => {
  // importTestDrains with 120 drains "P-1".."P-120"
  const pages = await allPages((cursor) => listDrains(t.db, { organizationId, filter: "all", cursor, pageSize: 50 }));
  expect(pages.map((page) => page.drains.length)).toEqual([50, 50, 20]);
  expect(pages.flatMap((p) => p.drains.map((d) => d.municipalId)).slice(0, 3)).toEqual(["P-1", "P-2", "P-3"]);
});
test("searches the number and the street, and counts the matches and the organization", ...);
test("a search with % matches a literal percent sign only", ...);
test("the far filter keeps drains far from a street; the map gets every match", ...);
test("never lists a drain of another organization", ...);
test("an import's rows filter by change and by far from a street; the map holds the old place of a move", ...);
test("a cursor that does not decode is refused", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/drains.test.ts packages/db/src/drain-imports.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Read drains and import rows in pages"`

---

### Task 10: The drain import queue in the API and the worker's job

**Files:**

- Create: `packages/mail/src/drain-import-queue.ts`, `apps/worker/src/jobs/overpass-client.ts`, `apps/worker/src/jobs/drain-import.ts`
- Modify: `packages/mail/src/index.ts`, `apps/api/src/mail/mail-queue.ts` (`MailQueue.queueDrainImport`), `apps/api/src/app.ts` (`AppDeps.queueDrainImport`), `apps/api/src/start-api.ts`, `apps/api/src/testing/login.ts` (`ctx.drainImportQueue`), `apps/worker/src/env.ts` (`OVERPASS_ENDPOINTS`), `apps/worker/src/start-worker.ts`, `.env.example`
- Test: `packages/mail/src/drain-import-queue.test.ts`, `apps/api/src/mail/mail-queue.test.ts`, `apps/worker/src/jobs/overpass-client.test.ts`, `apps/worker/src/jobs/drain-import.test.ts`, `apps/worker/src/env.test.ts`

**Interfaces:**

- `packages/mail/src/drain-import-queue.ts` (the second queue the API and the worker share; it lives beside the mail queue because that is where both import pg-boss helpers from): `DRAIN_IMPORT_QUEUE = "drain-import"`, `DRAIN_IMPORT_QUEUE_OPTIONS = { retryLimit: 2, retryDelay: 60, expireInSeconds: 1800, deleteAfterSeconds: 86_400 } satisfies QueueOptions`, `ensureDrainImportQueue(boss, options?)` (create then update, as `ensureMailQueue`), `createQueueDrainImport(boss): QueueDrainImport` (validates with `drainImportJobSchema`, sends on the transaction with `fromDrizzle`), `createMemoryDrainImportQueue(): { queueDrainImport: QueueDrainImport; jobs: DrainImportJob[] }`.
- `startMailQueue` returns `queueDrainImport` too; its lazy start also calls `ensureDrainImportQueue`. Its comment and AGENTS.md say the API's pg-boss now queues mails and drain import jobs.
- `apps/worker/src/jobs/overpass-client.ts`:
  - `OVERPASS_USER_AGENT = "PadVinder (https://github.com/PadVinder-net/PadVinder)"`, `DEFAULT_OVERPASS_ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]`.
  - `createOverpassClient(options: { endpoints: readonly string[]; fetch?: typeof fetch; sleep?: (ms: number) => Promise<unknown>; logger: Logger; retryPauseMs?: number /* 30_000 */; attemptsPerEndpoint?: number /* 5 */; timeoutMs?: number /* 120_000 */ }): { fetchBox(bounds: Bounds): Promise<{ response: { ways: OsmWay[]; addresses: OsmAddress[] }; source: string }> }`. Per endpoint in order, up to `attemptsPerEndpoint` attempts: `POST` with `content-type: application/x-www-form-urlencoded`, body `data=<encodeURIComponent(overpassQuery(bounds))>`, the User-Agent, and `AbortSignal.timeout(timeoutMs)`. 200 with a parsable response: done, `source` is the endpoint's host. 429, 504, any other 5xx, a network error, a timeout, a body that is not JSON, or an `OverpassResponseError`: log at `warn` (host, attempt, status), sleep `retryPauseMs`, try again (no sleep after the last attempt of an endpoint). 400 and any other 4xx: no more attempts on that endpoint. After the last endpoint: throw `OverpassUnavailableError` (message without the box). With no endpoints it throws at once.
- `apps/worker/src/jobs/drain-import.ts`:
  - `DRAIN_IMPORT_EXPIRY_QUEUE = "drain-import-expiry"`, scheduled `"30 3 * * *"` with `tz: "Europe/Amsterdam"`, `deleteAfterSeconds: 86_400`.
  - `runDrainImport(deps: { db: Db; overpass: { fetchBox: … }; queueMail: QueueMail; logger: Logger }, drainImportId: string): Promise<"ready" | "failed" | "skipped">`: load the import; not `preparing`: `skipped`. `cellsAround` of its rows' locations with `STREET_MARGIN_M`, `missingStreetCells`, `requestBoxes`; for each box in turn `fetchBox`, then `storeStreetNetwork` with the box's cells and `source`; on `OverpassUnavailableError`: `failDrainImport`, return `failed`. Then `markDrainImportStreetsReady` and `buildDrainImportOverview`. Logs hold the import ID, the number of missing cells and boxes, never a box.
  - `registerDrainImportJobs(boss, deps)`: `ensureDrainImportQueue`; `boss.work(DRAIN_IMPORT_QUEUE, { batchSize: 1, localConcurrency: 1, includeMetadata: true }, …)` wrapping each job in `runJobInSpan`; an invalid job is logged and dropped; an unexpected error is rethrown for pg-boss to retry, and on the last try (`retryCount >= retryLimit`) the job calls `failDrainImport` first and logs at `error`. The expiry queue: `createQueue`/`updateQueue`, `schedule`, and a worker that calls `expireDrainImports(db, new Date())` and logs the count at `info`.
- `apps/worker/src/env.ts`: `OVERPASS_ENDPOINTS`, optional: unset means `DEFAULT_OVERPASS_ENDPOINTS`; `none` means no endpoints (every fetch fails at once: for CI and offline work); otherwise a comma-separated list of `https://` URLs (else a startup error naming the variable). `startWorker` builds `createOverpassClient` from it and `createQueueMail(boss)`, and calls `registerDrainImportJobs` after the mail job.
- `.env.example`, optional section: `# Overpass instances the worker fetches streets from: unset for the two public ones, "none" to never call one (CI), or a comma-separated list of https URLs.` and `# OVERPASS_ENDPOINTS=none`.

- [ ] **Step 1: Write the failing tests.**

```ts
// overpass-client.test.ts (fake fetch returning queued answers; sleep records its pauses)
test("sends the query with PadVinder's User-Agent and nothing about a person", ...);   // headers, body starts with "data=%5Bout%3Ajson%5D"
test("on 429 and 504 waits 30 seconds and tries again", ...);                           // [429, 504, 200]: pauses [30000, 30000]
test("after five failed attempts goes to the second instance", ...);                    // 5 × 504 then 200 from the second; source "overpass.private.coffee"
test("a 400 goes to the second instance at once", ...);
test("both instances failing throws OverpassUnavailableError without the box in its message", ...);
test("treats a runtime-error remark as a failed attempt", ...);                          // 200 with remark, then 200 with elements
test("with no endpoints fails at once", ...);
// drain-import.test.ts (test database; fake overpass client answering with the recorded fixture)
test("fetches the missing cells once, builds the overview, and queues the ready mail", ...);   // fetchBox called for each box; cells marked
test("a second import in the same area fetches nothing", ...);
test("when Overpass stays unavailable the import fails and the failed mail is queued", ...);
test("a job for an import that is no longer preparing does nothing", ...);
test("the expiry job expires old overviews", ...);
// drain-import-queue.test.ts
test("the memory queue validates and keeps the job", ...);
test("a job with more than the import ID is refused", ...);
// env.test.ts (add)
test.each([[undefined, DEFAULT_OVERPASS_ENDPOINTS], ["none", []], ["https://a.test/api/interpreter,https://b.test/x", ["https://a.test/api/interpreter", "https://b.test/x"]]])(
  "OVERPASS_ENDPOINTS %j", ...);
test("an http Overpass address is refused", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/worker packages/mail apps/api/src/mail`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Then by hand: `pnpm dev`, and in the worker's log a line that the drain import and expiry queues were registered. Expected: PASS and the log line. Stop `pnpm dev`.
- [ ] **Step 5: Commit.** `git commit -m "Fetch streets for a drain import in the worker, and expire old overviews"`

---

### Task 11: The drain read routes

**Files:**

- Create: `apps/api/src/routes/drains.ts`, `apps/api/src/serializers/drains.ts`, `apps/api/src/testing/drains.ts`
- Modify: `apps/api/src/app.ts`, `packages/api-client/openapi.json` and `src/generated/**` (by `pnpm api:generate`)
- Test: `apps/api/src/routes/drains.test.ts`

**Interfaces:**

- `drainRoutes: FastifyPluginAsyncZod<{ db: Db }>` with `GET /organizations/:organizationId/drains` (`listDrains`, query `drainListQuerySchema`), `GET /organizations/:organizationId/drains/map` (`listDrainMapPoints`), `GET /drains/:drainId` (`getDrain`). Each: `preHandler: app.requireActor`; for the two organization routes `authorize(actor, { action: "drain.view", target: { organizationId } })` first, then 404 when `!(await organizationExists(db, organizationId))` (only a platform admin gets that far for an unknown organization); for one drain: load it (404 when absent), then authorize on its organization. `transects: []` and `transectColor: null` (the transects plan fills them). Responses with `errorResponses(400, 401, 403, 404)`.
- `apps/api/src/testing/drains.ts`: `createCastDrains(ctx: TestApp, cast: Cast): Promise<{ drainId: string; foreignDrainId: string }>`: three made-up drains in `cast.organization` and one in `cast.otherOrganization` through `importTestDrains`, inside `MAP_FIXTURE_BOUNDS`-like made-up coordinates (5.17x, 52.03x).

- [ ] **Step 1: Write the failing tests.**

```ts
const viewers: ExpectedStatuses = { platformAdmin: 200, platformAdminUnconfirmed: "passkey_required", organizationAdmin: 200,
  organizationAdminUnconfirmed: 200, coordinator: 200, volunteer: 200, volunteerOtherGroup: 200,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 };
test("who sees an organization's drains", () =>
  expectStatuses(cast, viewers, (headers) => ctx.app.inject({ url: `/api/organizations/${cast.organization.id}/drains`, headers })));
test("who sees the map points", ...);   // same table
test("who sees one drain", ...);        // same table, /api/drains/{drainId}
test("a drain of another organization is 404 for everyone but platform admins", ...);   // foreignDrainId as organizationAdmin: 404
test("an unknown organization is 404, also for a platform admin", ...);
test("lists the drains with transects empty, and pages with nextCursor", ...);   // raw JSON: transects [], no original_* fields
test("a bad cursor is 400", ...);
test("an unknown query key is 400", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/routes/drains.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** register the routes, run `pnpm api:generate`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the routes that read drains"`

---

### Task 12: The import routes

**Files:**

- Create: `apps/api/src/routes/drain-imports.ts`
- Modify: `apps/api/package.json` (`@fastify/multipart` `^10.1.9`), `pnpm-lock.yaml`, `apps/api/src/app.ts`, `apps/api/src/serializers/drains.ts`, `apps/api/src/testing/drains.ts`, `packages/api-client/openapi.json` and `src/generated/**`
- Test: `apps/api/src/routes/drain-imports.test.ts`

**Interfaces:**

- `drainImportRoutes: FastifyPluginAsyncZod<{ db: Db; queueDrainImport: QueueDrainImport }>`. Registers `@fastify/multipart` inside its own scope only, with `limits: { fileSize: MAX_DRAIN_FILE_BYTES, files: 1, fields: 1, parts: 2 }`.
- `POST /organizations/:organizationId/drain-imports` (`createDrainImport`): `consumes: ["multipart/form-data"]`, no Zod body (the `description` names the parts `file` and optional `srid`), route `bodyLimit: MAX_DRAIN_FILE_BYTES + 1024 * 1024`. Authorize `drain.import` (`apply: false`), then 404 for an unknown organization, then read `request.parts()`: a field `srid` that is not one of `SUPPORTED_DRAIN_SRIDS` as text is 400 `invalid_request` with an issue at `srid`; no file part is 400 `invalid_drain_file` with `{ path: "file", code: "not_geojson" }`; `RequestFileTooLargeError` is 400 `invalid_drain_file` with `{ path: "file", code: "too_large" }`. Outcomes: `created` 201 `DrainImport`; `invalid_file` 400 `invalid_drain_file` with the issues (path, code, message); `coordinate_system_required` 400 `coordinate_system_required`.
- `GET /drain-imports/:drainImportId` (`getDrainImport`), `GET /drain-imports/:drainImportId/rows` (`listDrainImportRows`), `GET /drain-imports/:drainImportId/map` (`listDrainImportMap`), `POST /drain-imports/:drainImportId/retry` (`retryDrainImport`), `POST /drain-imports/:drainImportId/discard` (`discardDrainImport`): load the import (404 when absent), authorize `drain.import` with `apply: false` on its organization. Retry and discard answer 200 with the import for `queued`, `unchanged` and `discarded`, 409 `import_closed` for `closed`. Rows and map of an import that is not `ready` or `applied` answer `{ rows: [], nextCursor: null }` and `{ changes: [] }`.
- `POST /drain-imports/:drainImportId/apply` (`applyDrainImport`): authorize `drain.import` with `apply: true`; `applied` and `already_applied` 200; `outdated` 409 `import_outdated`; `not_ready` 409 `import_not_ready`; `closed` 409 `import_closed`.
- `apps/api/src/testing/drains.ts` gains `multipartBody(parts: { file?: { name: string; content: string | Buffer }; srid?: string }): Promise<{ payload: Buffer; headers: Record<string, string> }>` (through `FormData` and `Response`, `srid` appended before the file) and `readyImport(ctx: TestApp, organizationId: string, cookie: string, drains: { municipalId: string; longitude: number; latitude: number }[]): Promise<string>` (uploads a WGS84 file through the API as that admin, then runs `buildDrainImportOverview` directly; returns the import ID).
- `toDrainImport(record): DrainImport` derives `stage`: `preparing` without `streets_ready_at` is `fetching_streets`, with it `building_overview`, any other status null; `counts.all` = new + changed + unchanged + missing.

- [ ] **Step 1: Write the failing tests.**

```ts
const importers: ExpectedStatuses = { platformAdmin: 201, platformAdminUnconfirmed: "passkey_required", organizationAdmin: 201,
  organizationAdminUnconfirmed: "passkey_required", coordinator: 403, volunteer: 403, volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 };
test("who uploads an import", () => expectStatuses(cast, importers, async (headers) => {
  const body = await multipartBody({ file: { name: "putten.geojson", content: wgs84File }, srid: "4326" });
  return ctx.app.inject({ method: "POST", url: `/api/organizations/${cast.organization.id}/drain-imports`, payload: body.payload, headers: { ...headers, ...body.headers } });
}));
test("who reads an import, its rows and its map", ...);       // 200 instead of 201; three expectStatuses
test("who retries and discards", ...);
test("who applies, and an admin confirmed 11 minutes ago must confirm again", async () => {
  // table with 200; then stampSession(ctx, organizationAdmin cookie, new Date(Date.now() - 11 * 60_000)): apply -> passkey_required, GET -> 200
});
test("an upload queues one drain import job and stores nothing else", ...);   // ctx.drainImportQueue.jobs, no drains
test("a refused file answers every bad row and stores nothing", async () => {
  // features: no id, duplicate id -> 400, code invalid_drain_file, issues [{ path: "features.1.properties.id", code: "missing_id", ... }, ...]
});
test("a file without a coordinate system and without srid is 400 coordinate_system_required", ...);
test("a file over 10 MB is refused as too large", ...);
test("an unsupported srid is 400 invalid_request at srid", ...);
test("the import shows its stage while preparing, and counts when ready", ...);
test("applying twice answers the same result; a second import applied after the first is outdated", ...);
test("applying an import that is still preparing is 409 import_not_ready; after discarding, 409 import_closed", ...);
test("the raw JSON of an import holds no address, no name and no coordinates", ...);   // no "@", no createdBy, no original_x
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/routes/drain-imports.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** `pnpm --filter @padvinder/api add @fastify/multipart@^10.1.9`, register the routes with `queueDrainImport: deps.queueDrainImport`, `pnpm api:generate`. Read the generated `createDrainImport`: plan 3b calls the endpoint with its own `FormData` upload, not the generated function.
- [ ] **Step 4: Run.** `pnpm check && pnpm release:build --allow-dirty && node -e "require('node:fs').accessSync('release/api/node_modules/@fastify/multipart')"`. Expected: PASS, and the release holds the plugin. Remove `release/` and the tarball.
- [ ] **Step 5: Commit.** `git commit -m "Add the drain import routes"`

---

### Task 13: Seed, CI, and AGENTS.md

**Files:**

- Create: `packages/db/src/seed-data/drains-voorbeeldstad.geojson`, `packages/db/src/seed-drains.ts`
- Modify: `packages/db/src/seed.ts`, `packages/db/src/seed.test.ts`, `.github/workflows/ci.yml` (e2e job: `- run: pnpm db:seed` after `pnpm db:migrate`; `env` `OVERPASS_ENDPOINTS: none`), `AGENTS.md`, `infra/alwaysdata/README.md` ("Verification": a row for the drain import job and its Overpass fetch from the worker)
- Test: `packages/db/src/seed.test.ts`, `packages/db/src/seed-drains.test.ts`

**Interfaces:**

- The seed file: 24 made-up drains of "Paddentrek Voorbeeldstad" in RD New with a `crs` member, IDs `VBS-001` to `VBS-024`, types `kolk 300x500` and `kolk rond`, coordinates rounded to 0.01 m; each within 3 to 8 m of a named way of the recorded fixture, except `VBS-024`, about 40 m from every way; all inside `STREET_FIXTURE_BOUNDS` shrunk by 50 m. Make them once with a throwaway script in your scratch directory (pick points along named ways of `overpass-houten.json`, offset sideways, convert with `transformToWgs84`'s inverse in PostGIS, `ST_Transform(…, 28992)`), commit only the file.
- `seedDrains(db: Db, input: { organizationId: string; createdBy: string }): Promise<void>` in `seed-drains.ts`: nothing when the organization has any drain; otherwise `storeStreetNetwork` with the fixture (read with `readFileSync(new URL("./street-network/fixtures/overpass-houten.json", import.meta.url))`, never imported, so no bundle holds it) for `cellsAround(the seed drains, STREET_MARGIN_M)` with `source: "seed"`, then `createDrainImport` (the seed file, `createdBy` Bram Beheer), `markDrainImportStreetsReady`, `buildDrainImportOverview` and `applyDrainImport` with the system as actor and no-op queues (the seed sends nothing). `seed()` calls it for Voorbeeldstad.
- AGENTS.md:
  - "Current state": one sentence with the date and this plan's path: drains exist on the server (tables, importer, street network from Overpass in the worker, mails, apply with audit and `drains-changed`, read routes, seed); the portal pages follow in plan 3b.
  - Repository layout: `packages/mail` also holds the drain import queue helpers; `packages/db` the street network.
  - Tech stack: "Line geometry columns" Decided: `geoJsonLineString` in `packages/db/src/schema/geometry.ts`; points use Drizzle's `geometry` with `mode: "xy"`. Backend: "Background jobs" names the drain import job; "The API's only pg-boss use is queueing mails" becomes "queueing mails and drain import jobs".
  - A new section "### Drains" after "Species": the tables and what identifies a drain (`municipal_id`, never coordinates); originals untouched; the importer (`parseDrainFile` in contracts, the three systems, `ST_Transform`, the box, whole-file refusal with issues carrying `code`); what counts as a change (identical originals are unchanged without measuring; else 0.5 m on `geography`); the overview job and its two mails; applying under `lockOrganizationDrains` with the stamp and 409 `import_outdated`; `drain_import.applied` only when something changed; `drains-changed`; expiry after 7 days at 03:30; paging by cursor in `natural_order`; the permissions and their windows (apply `recent`).
  - A new section "### Street network": the three platform-wide tables (the second exception after species, OpenStreetMap data only), cells of 0.01°, 500 m around each drain, `requestBoxes`, the walkable ways, cutting and re-cutting (`storeStreetNetwork`), the Overpass client (User-Agent, retries, the second instance, `OVERPASS_ENDPOINTS`, `none` in CI), the remark rule, never logging a box, the recorded fixture and its script, and that cells are never refreshed in v1.
  - "Mail": the two new kinds; the worker's drain import job queues mails too, so "Only the API's endpoints queue mails" names it as the second place.
  - "Seed data": Voorbeeldstad's 24 drains in Houten with the street cells from the fixture, so nothing calls Overpass locally.
  - Glossary rows: `putnummer` / `municipalId` ("The municipality's own ID of a drain; identifies it across imports"), `import` / `drainImport` ("A file of drains from the municipality, shown as an overview before anything changes"), `straten en paden` / `streetSegments` ("The walkable ways of OpenStreetMap, cut at every crossing; platform-wide"), `ver van een straat` / `farFromStreet` ("A drain more than 15 m from every street and path. Not "ver van een pad": pad reads as a toad"), `coördinatenstelsel` / `srid` ("The EPSG code of a file's coordinates: 28992, 4326 or 4258").
  - "Open technical points": the drain data bullet says the importer reads one GeoJSON format we make from the municipality's file; the property names may still change once the real file is known (`parseDrainFile` reads them in one place).

- [ ] **Step 1: Write the failing tests.**

```ts
// seed-drains.test.ts
test("every seed drain lies inside the recorded street network's box, and one is far from a street", ...);
// seed.test.ts (add)
test("the seed gives Voorbeeldstad 24 drains with streets, and a second run changes nothing", async () => {
  await seed(t.db); await seed(t.db);
  const drains = await listDrains(t.db, { organizationId: voorbeeldstad, filter: "all", pageSize: 50 });
  expect(drains.organizationCount).toBe(24);
  expect(drains.drains.filter((d) => d.street !== null).length).toBeGreaterThanOrEqual(23);
  expect((await listDrains(t.db, { organizationId: voorbeeldstad, filter: "farFromStreet", pageSize: 50 })).matchingCount).toBe(1);
  expect(await missingStreetCells(t.db, cellsAround(seedDrainPositions(), 500))).toEqual([]);
});
test("the seed queues no mail and no job", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/seed`. Expected: FAIL.
- [ ] **Step 3: Implement,** then `pnpm db:seed` on the dev database and look: `pnpm admin list` still works, and `psql` (or `curl` on `/api/organizations/{id}/drains` as `beheerder@example.test`) shows the 24 drains.
- [ ] **Step 4: Run.** `pnpm format && pnpm check && pnpm lint:workflows`. Expected: PASS.
- [ ] **Step 5: Commit, push, open the pull request.** `git commit -m "Seed made-up drains with a recorded street network, and document drains"`; push the branch and open a pull request "Drains on the server: tables, importer, street network, API" whose body lists "What later plans use" and the names left to the transects plan, says that no user can start an import before plan 3b, and ends with the line your session's instructions give.

## Decisions made while planning

Author's calls, in the spirit of the design:

1. **Two pull requests** (3a server, 3b portal), because the server alone is about thirteen tasks; 3a changes nothing a user sees.
2. **`apply` is a flag on `drain.import`**, not a fifth permission: the design names four permissions, and the window is the only difference (`passkeys.add` with `hasPasskey` is the precedent).
3. **The street network route is the transects plan's;** 3a adds its permission. Its response size depends on the route editor proof.
4. **Identical original coordinates are unchanged without measuring**, before the 0.5 m rule, so a different PROJ pipeline on the server never turns a re-import into hundreds of moves.
5. **Outdated is detected with a stamp of the drains** (count and newest `updated_at`), taken under the same advisory lock as applying, not with clocks or the last import's ID: any future writer of drains (an undo) changes it too.
6. **Rows of the file are stored at upload,** converted and checked; the job only enriches and compares. "Probeer opnieuw" and `import_outdated` reuse them; the gzipped file stays for traceability (applied) and is cleared when an import is discarded or expires.
7. **`all` counts every row the table shows, missing ones too,** so a badge's number always equals the rows under it (the design's example shows 24 beside 2 missing).
8. **`ver van een straat` warns only for what the import brings** (new and moved rows); a drain already stored keeps its own flag on the drains page.
9. **An import that changes nothing is applied without an audit entry or event,** as "a save that changes nothing writes no entry".
10. **A ready or failed mail is dropped when the import moved on before it went out,** the pattern of the other queued mails; otherwise it is always sent.
11. **Overpass: 4 × 4 cell blocks per request; 400 skips to the next instance; other failures retry; a timeout remark is a failure;** `OVERPASS_ENDPOINTS=none` keeps CI offline.
12. **Cutting stays correct across requests:** a way fetched again replaces its segments, and a stored way is cut again where a later way meets it, so a crossing is always a segment end.
13. **Issues carry a `code`** (an optional field added to the error format), so the portal shows a Dutch text per row without reading `message`.
14. **Drain numbers sort in ICU numeric order** (`natural_order`): "P-2" before "P-10", "20" before "100".
15. **The seed runs the real import path** on the recorded fixture, and CI's e2e job now seeds, so the end-to-end test of 3b never needs Overpass.
16. **The file's `crs` and a different form `srid` are refused as a conflict** rather than silently picking one.

## Deviations

Recorded on 1 December 2026 while building.

- The overview's nearest-street lookup ignores segments more than `STREET_MARGIN_M` (500 m) away; with none nearer, `distance_to_street_m` is null (far from a street). The network is only loaded 500 m around drains, so a larger distance would be an accident of what other drains loaded.
- `drain_import_rows.type_from` stores the type the drain had when the overview was made; `typeFrom` reads it. A live join showed the new type after applying.
- A dead-letter queue `drain-import-dead` fails an import whose job died without running its last-try handler (worker killed, deploy restart), so no import stays `preparing` without a mail.
- `parseDrainFile` refuses an ID with a control character or longer than 100 characters with the new issue code `invalid_id`, and cleans control characters from `type`: PostgreSQL refuses NUL in text, and a long ID made a cursor longer than the query schema allows. Plan 3b needs a Dutch text for `invalid_id`.
- `applyDrainImport` also clears `ready_at` and `far_from_street_count` when the overview is outdated.
- The import row and map reads live in `packages/db/src/drain-import-rows.ts` and the cursor helpers (`encodeOrderCursor`, `decodeOrderCursor`, `InvalidCursorError`, `escapeLike`) in `packages/db/src/order-cursor.ts`, to keep `drain-imports.ts` readable; the exported names are unchanged.
- `pageSize` of `listDrains` and `listDrainImportRows` is optional and defaults to the contract's page size.
- Extra export `drainSridSchema` in `packages/contracts/src/drain-imports.ts`; the database's status check is built from `drainImportStatusSchema`.
- 400 `coordinate_system_required` carries an issue at `srid`, so the form can point at the field.
- `storeStreetNetwork` drops doubled addresses of one response before the upsert (PostgreSQL refuses to touch a row twice in one `ON CONFLICT`).
- `scripts/record-overpass-fixture.ts` sends the query as a `POST` form body, like the worker's client. Recording the fixture took two calls: the first answered 502.
- `compose` and `Block` are exported from `packages/mail/src/appointment-mails.ts` for the two new mails.
- `seedDrainPositions(db)` is async and takes the database, because conversion only goes through PostGIS.
- Task 1 also changed the audit log fixture and three tests that count actions or list filter options, and ran `pnpm api:generate` (`AuditActionGroup` gained `drains`).
- Review Focus 1's test is in Task 10 (the Overpass client), not Task 9.
- Task 13 did not push or open the pull request; the orchestrating session did, with base `martijnthe/map-component` (stacked on #62).
- The dead-letter queue retries its own handler twice (`retryLimit: 2`), so a database failure there does not lose the job.
- `e2e/portal-audit-log-and-accounts.spec.ts` expects "Putten" in an organization admin's Actie filter, and the two audit log table screenshots were remade: the audit log fixture gained a `drain_import.applied` entry (Task 1, step 4 says the option is intended).

After the maintainer's review of the pull request (1 December 2026):

- `@padvinder/queues` (`packages/queues`) holds both pg-boss queues, the mail queue and the drain import queue; the plan's "What later plans use" lists them under `packages/mail`. The names are unchanged. The API's `startMailQueue` is now `startJobQueue` in `apps/api/src/queues/job-queue.ts`, and its type `JobQueue`.
- `drain_import_rows.type_changed`, `moved_m` and `far_from_street` are generated columns (`previous_location` stays written, set only for a move); the overview no longer writes them, and a new row with no street within 500 m is far from a street also in tests that insert rows by hand.
- `drain_imports.error_log_gzip` holds the gzipped log lines of the run that failed an import, only while it is `failed`, read with `pnpm admin drain-import-error-log --id <id>`; never in an API answer.
- One logger per job: `DrainImportDeps` holds what lives as long as the worker, each handler makes one job logger with `collectLines` (`@padvinder/logging`) and passes it down (`runDrainImport(deps, id, logger)`); the Overpass client takes the logger per call, `fetchBox(bounds, logger)`, and has no `logger` option.
- A `pg_dump`/`pg_restore` round trip of a database with a moved import row was tried on 1 December 2026 and recomputes `moved_m` identically.
