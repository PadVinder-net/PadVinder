# Drain Checks in the Portal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build step 4 of "Order of work" in the slice 4 design: on Putten the status columns and the filters "Aan de beurt" and "3x niet gelukt", a drain's checks of this season, and on Trajecten each route's status and its running round.

**Architecture:** The server adds fields to the 3a endpoints from plan 1's `drainCheckStats`, `toDrainCheckStatus` and `routeStatusFor`, two filters in SQL (`sqlDrainIsDue` and a "three failed" condition), and one endpoint for a drain's checks, with names by plan 1's `describeCheckPerson`. The portal shows them in the existing table, filter badges and pages; components live in `packages/ui` with stories. The portal changes no checks.

**Tech Stack:** The existing stack. No new dependency, no migration.

**Spec:** `docs/superpowers/specs/2026-12-03-drain-routes-and-drain-checks-design.md`, mainly "The portal", "Check status" and "API". Read it, `AGENTS.md` in full and the topic guides in `docs/agents/` that it names for the areas you touch before any task.

**This is plan 4 of 4. Builds on** plan 1 (`2026-12-03-drain-checks-server.md`), merged: read its "What the later plans build on" and "Deviations" and use the built names, among them `StatusChip` and the texts of `packages/ui/src/lib/drain-checks.ts`. It does not need plans 2 and 3 and can be built beside them; it touches `useAccessLiveUpdates` only to add one refetch.

## What was looked up

In the repository at `f7ec332` (3 December 2026):

- Putten: `drainSchema`, `drainListFilterSchema` (`all | notInTransect | farFromStreet`) and `drainListQuerySchema` in `packages/contracts/src/drains.ts`; `listDrains`, `listDrainMapPoints`, `getDrain` and their `columns` and `conditions` in `packages/db/src/drains.ts`; the routes in `apps/api/src/routes/drains.ts`; `useDrains`, `useDrainMap`, `useDrain`, `refetchDrains` in `packages/api-client/src/drains.ts`; the page `apps/portal/src/pages/drains-page.tsx` (`filterItems`, the filter read from `?filter=`, `MapSplitLayout` with `DrainTable` and the map with `DrainPopup`).
- Trajecten: `transectSummarySchema` and `transectSchema` (`packages/contracts/src/transects.ts`), `listTransects` and `getTransect` (`packages/db/src/transects.ts`), `TransectTable` (`packages/ui/src/components/transects/transect-table.tsx`), the pages `transects-page.tsx` and `transect-page.tsx`.
- `drainCheck.list` (plan 1): coordinators of a group of the organization, its admins and platform admins; volunteers 403; outsiders 404; no passkey.
- The CSV of "Download putten" (`drainsCsv`) is not changed: no export of checks in v1 (design, "Non-goals").

## Global Constraints

- `AGENTS.md` and its topic guides (`docs/agents/`) apply in full; the portal is for laptops (stories with `visualViewport`); `pnpm check` before every commit; reference images from `pnpm screenshots:update` (Docker).
- **Names follow "Who sees names"** through `describeCheckPerson` with `effectiveActor(actor)` as the viewer; every answer that carries a person is tested on its raw JSON. No email address, phone number or user ID in any new field.
- **A removed check counts nowhere and shows nowhere**; a changed one is marked `gewijzigd`.
- **This season** is `seasonOf(now)` from contracts; counts and the list use it.
- **New fields only** on the 3a endpoints (an open portal and app keep working).
- Commit after every task, message in English, ending with the co-author line your session's instructions give.

Dutch texts (from the design, except _plan_):

| Where               | Text                                                                                                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drain table headers | `Status`, `Laatste controle`, `Controles dit seizoen`, `Laatste poging` (_plan_: shows `Niet gelukt ({reden}), {wanneer}` or nothing)                                                                                                        |
| Filters             | `Aan de beurt`, `3x niet gelukt`                                                                                                                                                                                                             |
| A drain's checks    | heading `Controles dit seizoen` (_plan_); columns `Wanneer`, `Wie`, `Uitkomst`, `Dieren` (_plan_); `gewijzigd`; empty `Nog geen controles dit seizoen.` (_plan_); animals `gewone pad: 2 levend, 1 dood`, `onbekend: 1 dood`, `muis: 1 dood` |
| Trajecten           | the status chip; `Laatste controle {n} dagen geleden`; `Wordt nu gelopen door {naam}, sinds {tijd}`                                                                                                                                          |

## Review Focus

1. **A coordinator of one group reads the checks of a drain on another group's route.** Expected: a check by someone outside the coordinator's group shows "Een lid van {werkgroep}", never the name. Pinned in Task 3 (`the raw JSON names only people the viewer may see`).
2. **Filter "Aan de beurt" at the day boundary.** Expected: a drain last checked 7 Amsterdam days ago is in it, 6 days ago is not, also around 00:00. Pinned in Task 1 (the filter test reuses plan 1's boundary cases).
3. **A drain with a removed check among its three newest attempts.** Expected: the removed one does not count for "3x niet gelukt" or the season count. Pinned in Task 1.
4. **Two people walking the same route.** Expected: both running rounds listed, oldest first. Pinned in Task 2.
5. **A live event while the drain's checks are open.** Expected: the list refetches without a reload. Pinned in Task 4 (`drain-checks-changed refetches the drain's checks`).

---

### Task 1: Putten's fields and filters on the server

**Files:**

- Modify: `packages/contracts/src/drains.ts`, `packages/db/src/drains.ts`, `packages/db/src/check-status.ts` (add `sqlDrainFailedThreeTimes`), `apps/api/src/routes/drains.ts`
- Test: `packages/db/src/drains.test.ts`, `apps/api/src/routes/drains.test.ts`

**Interfaces:**

- `drainSchema` gains `checkStatus: drainCheckStatusSchema` and `seasonCheckCount: z.number().int()`; `drainMapPointSchema` gains `checkStatus` (for the popup; the map's colors stay).
- `drainListFilterSchema` gains `due` and `failedThreeTimes`.
- `sqlDrainFailedThreeTimes(): SQL`: the drain's three newest not-removed checks (by `observed_at desc, id desc`) exist and are all `failed`.
- `listDrains`, `listDrainMapPoints` and `getDrain` take `now: Date`; the filter `due` is `sqlDrainIsDue(now)`, `failedThreeTimes` is `sqlDrainFailedThreeTimes()`; the fields come from `drainCheckStats(db, { organizationIds: [organizationId], season: seasonOf(now) })` for the page's drains (one query per page, not per drain).

- [ ] **Step 1: Write the failing tests:** a drain checked 7 days ago (Amsterdam) is in `due` and one 6 days ago is not, also with moments at 23:59 and 00:01; a drain never checked is `due`; three failed attempts are `failedThreeTimes`, one removed among them is not; `seasonCheckCount` leaves out removed checks and last season's; the existing `expectStatuses` tables still pass; `matchingCount` follows the new filters.
- [ ] **Step 2: Run.** `pnpm test packages/db/src/drains.test.ts apps/api/src/routes/drains.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add check status and the filters Aan de beurt and 3x niet gelukt to the drains"`

---

### Task 2: Trajecten's status and running rounds on the server

**Files:**

- Modify: `packages/contracts/src/transects.ts`, `packages/db/src/transects.ts`, `apps/api/src/routes/transects.ts`
- Test: `packages/db/src/transects.test.ts`, `apps/api/src/routes/transects.test.ts`

**Interfaces:**

- `transectSummarySchema` (so also `transectMapItemSchema`) and `transectSchema` gain `checkStatus: { status: RouteStatus; decidingAttemptAt: timestamp | null }` and `runningRounds: RunningRoundOnRoute[]` (oldest first).
- `listTransects`, `listTransectMap` and `getTransect` take `{ viewer: CheckViewer; now: Date }`; status by `routeStatusFor` over the newest attempts of the transect's drains (from `drainCheckStats`), people by `loadCheckPeople` and `describeCheckPerson`. The routes pass `effectiveActor(request.actor)` as the viewer.

- [ ] **Step 1: Write the failing tests:** a route whose drains were all attempted yesterday, one of them failed, is `recentlyChecked`; a route with a drain never attempted is `due`; two running rounds are both listed oldest first and make it `beingWalked`; the raw JSON of the list for `cast.volunteerOtherGroup`'s view of a round by `cast.volunteer` holds `memberOf` and not the name, and for `cast.organizationAdmin` holds the name.
- [ ] **Step 2: Run.** `pnpm test packages/db/src/transects.test.ts apps/api/src/routes/transects.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add each route's status and running rounds to the transects"`

---

### Task 3: A drain's checks

**Files:**

- Create: `packages/db/src/drain-check-lists.ts`
- Modify: `packages/contracts/src/drain-checks.ts`, `apps/api/src/routes/drain-checks.ts`, `packages/db/src/index.ts`
- Test: `packages/db/src/drain-check-lists.test.ts`, `apps/api/src/routes/drain-checks.test.ts`

**Interfaces:**

- `drainCheckListItemSchema` [`DrainCheckListItem`]: `{ id, observedAt, person: CheckPerson, outcome, failureReason, failureText, note, changed: boolean, inRound: boolean, animals: { kind, speciesId: string | null, name: string, condition, count }[] }` (`name`: the species' Dutch name, the other name, or `onbekend`); no location, no user ID.
- `drainCheckListQuerySchema`: strict `{ season: z.coerce.number().int().min(2000).max(2100).optional() }`; `drainCheckListResponseSchema` [`DrainCheckListResponse`] `{ season: number; checks: DrainCheckListItem[] }`, newest first by `observed_at`, then ID.
- `listDrainChecks(db, { drainId; season; viewer: CheckViewer }): Promise<DrainCheckListItem[]>`.
- `GET /api/drains/{drainId}/checks` (`listDrainChecks`): 404 for a missing drain; `authorize(drainCheck.list)` on the drain's organization; `season` defaults to `seasonOf(actor.now)`.

- [ ] **Step 1: Write the failing tests.**

```ts
test("who may read a drain's checks", () => expectStatuses(cast, { platformAdmin: 200, platformAdminUnconfirmed: 200,
  organizationAdmin: 200, organizationAdminUnconfirmed: 200, coordinator: 200, volunteer: 403, volunteerOtherGroup: 403,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 }, ...));
test("this season's checks, newest first; removed ones left out; changed ones marked", ...);
test("?season=2026 gives last season's", ...);
test("animals carry their Dutch names, other names and onbekend", ...);
test("the raw JSON names only people the viewer may see", async () => {
  // a check by cast.volunteerOtherGroup on T-1; cast.coordinator (other group) gets memberOf "Cast Andere werkgroep";
  // cast.organizationAdmin gets the name; neither body contains "@" or the person's user ID
});
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/drain-check-lists.test.ts apps/api/src/routes/drain-checks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, then `pnpm api:generate`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "List a drain's checks for coordinators and admins"`

---

### Task 4: The components and the hook

**Files:**

- Create: `packages/ui/src/components/drains/drain-checks-panel.tsx` (with story and test), `packages/api-client/src/drain-check-lists.ts`
- Modify: `packages/ui/src/components/drains/drain-table.tsx`, `drain-popup.tsx`, `packages/ui/src/components/transects/transect-table.tsx`, their stories and fixtures, `packages/api-client/src/access-live-updates.ts`, `packages/api-client/src/index.ts`, the reference images
- Test: the component tests, `packages/api-client/src/drain-check-lists.test.tsx`, `access-live-updates.test.tsx`

**Interfaces:**

- `DrainTable` rows gain four cells: `StatusChip`, `lastCheckText`, `seasonCheckCount`, `lastAttemptText`.
- `DrainPopup` gains the status chip and `Laatste controle …`.
- `DrainChecksPanel({ municipalId, checks: DrainCheckListItem[] | undefined, error, onRetry, onClose })`: heading, a table (`Wanneer` with `formatDateTime`, `Wie` with `checkPersonText`, `Uitkomst` with the reason, the note under it, `gewijzigd`; `Dieren` one line per animal), the empty text.
- `TransectTable` gains a `Status` column (chip and `Laatste controle …` or `Wordt nu gelopen door {naam}, sinds {tijd}`).
- `useDrainChecks(drainId: string | undefined)` and `refetchDrainChecks(queryClient, drainId?)` (skip `waitsForPasskey`); `useAccessLiveUpdates` refetches them on `drain-checks-changed` (that drain) and on every (re)open.

- [ ] **Step 1: Write the failing tests:** the table's four cells for a due, a recent and a "3x niet gelukt" drain; the panel's rows, `gewijzigd` and the empty text; `drain-checks-changed refetches the drain's checks`.
- [ ] **Step 2: Run.** `pnpm test packages/ui packages/api-client`. Expected: FAIL.
- [ ] **Step 3: Implement** with stories (`visualViewport` 1280×800): `DrainTable` with statuses, `DrainChecksPanel` with four checks (one changed, one by "Een lid van Zuid") and empty, `TransectTable` with each status.
- [ ] **Step 4: Run.** `pnpm screenshots:update`, then `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Show check status and a drain's checks in the portal's components"`

---

### Task 5: The pages, end-to-end test, agent guides, pull request

**Files:**

- Modify: `apps/portal/src/pages/drains-page.tsx`, `transects-page.tsx`, `transect-page.tsx`, `docs/agents/drains.md`, `docs/agents/transects.md`
- Create: `e2e/portal-drain-checks.spec.ts`
- Test: `apps/portal/src/pages/drains-page.test.tsx`, `transect-page.test.tsx`

**Interfaces:**

- Putten: `filterItems` gains `{ value: "due", label: "Aan de beurt" }` and `{ value: "failedThreeTimes", label: "3x niet gelukt" }`; the `?filter=` reader accepts them. With a drain selected (`/drains/{drainId}`), `DrainChecksPanel` shows above the table in the table column, from `useDrainChecks(drainId)`; its close does what the popup's close does.
- Trajecten: the table's column; `/transects/{id}` shows the chip and the line under the title.

- [ ] **Step 1: Write the failing tests:** the page reads `?filter=due`; a selected drain shows its checks and closing removes `drainId` from the address; the transect page shows `Wordt nu gelopen door …`. `e2e/portal-drain-checks.spec.ts` (laptop): a fresh organization with drains and a route (`importDrains`, `createDrainRoute`), a volunteer with `grantSafetyClearance` who posts a check through the API (`context.request` with `Origin`), then the admin (`confirmSession` not needed: no passkey) opens Putten, sees `Net gecontroleerd` on that drain, filters `Aan de beurt` and no longer sees it, opens it and sees the check with the volunteer's name.
- [ ] **Step 2: Run.** `pnpm test apps/portal`, and with `pnpm dev` running `pnpm test:e2e e2e/portal-drain-checks.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: The topic guides** (no progress notes).
  - `docs/agents/drains.md`, "Drains in the portal": the new columns, the filters `due` and `failedThreeTimes`, `DrainChecksPanel` and `GET /api/drains/{drainId}/checks` (`drainCheck.list`).
  - `docs/agents/transects.md`, "Transects in the portal": the status column and the running round line.
- [ ] **Step 5: Run.** `pnpm format && pnpm check && pnpm build`, `pnpm test:e2e`. Expected: PASS.
- [ ] **Step 6: Commit, push, open the pull request** "Drain checks in the portal: status, filters and a drain's checks (slice 4)", ending with the line your session's instructions give.

## Deploy

Nothing beyond the usual merge: no migration, no environment variable, no dependency.

## Decisions made while planning

1. **The portal plan adds its own server fields,** so plan 1 stays the field slice and this plan is one pull request from database to page.
2. **"Laatste poging" is a column of its own** with the failed attempt only (empty otherwise), matching the design's "the newest failed attempt".
3. **A drain's checks show beside the table** while the drain is selected, not in a modal, so the map and the list stay usable; no season chooser in v1 (the endpoint takes `season` for later).
4. **The drain list's map points carry `checkStatus`** for the popup only; the colors stay those of the routes (design, "Drain colors on the map").
5. **The note of a check is shown** to coordinators and admins in the list; it is the volunteer's own remark about the drain.

## Deviations

Recorded while building. One line each: what, and why.

3 December 2026:

- `seasonCheckCount` counts every not-removed check of the season, failed attempts included, as plan 1's `drainCheckStats` does: a putcontrole includes "Niet gelukt".
- `drainCheckStats` gained an optional `drainIds`, used by `getDrain`, so one drain's page does not aggregate the whole organization; the lists still read the organization's stats in one query.
- The drain routes, like the transect and check routes, take `now` from `request.actor.now`.
- `runningRoundOnRouteSchema` moved from `contracts/src/rounds.ts` to `contracts/src/transects.ts` (same schema and OpenAPI ID), because `rounds.ts` imports `transects.ts` and the other way round would be a cycle.
- The route status and running rounds of `getAppMap` moved to `packages/db/src/route-check-status.ts` (`routeCheckInfo`), so the app's map and the transects endpoints share one implementation.
- `GET /api/drains/{drainId}/checks` answers 404 for an unknown drain also to a platform admin, and 400 for a `season` outside 2000–2100.
- The drain table's `Laatste controle` cell shows the age only (`lastCheckAgeText`: `gisteren`, `4 dagen geleden`, `Nog niet`), because the header already says "Laatste controle"; the popup and the transects keep `lastCheckText`.
- `packages/ui/src/lib/drain-checks.ts` gained `failedAttemptText` (the `Laatste poging` cell; `lastAttemptText` builds on it), `runningRoundText` and `lastCheckAgeText`. In `Wordt nu gelopen door {naam}`, "een lid van …" and "een beheerder" start lowercase.
- `{tijd}` and `Wanneer` use the portal's `formatDateTime`, with seconds, like the rest of the portal.
- `retryCheckQuery` is exported from `packages/api-client/src/drain-checks.ts`, so `useDrainChecks` reuses it.
- `DrainChecksPanel` picks its error text by code (`apiErrorMessage`) and offers `Probeer opnieuw` only for a network error or a 5xx; a failed refetch keeps the checks already shown.
- The status cell of `TransectTable` is exported as `RouteStatusSummary` and reused under the title of `/transects/{id}`, for drain routes only; it has no story of its own (the `TransectTable` stories show it). (Changed on 4 December, below.)
- The `?filter=` reader of Putten accepts the values of the page's own `filterItems`.
- `e2e/portal-drain-checks.spec.ts` passes the safety test through `POST /api/safety-clearances`, because `grantSafetyClearance` belongs to plan 2 and is not merged; the admin still uses `confirmSession`, because `importDrains` and `createDrainRoute` need it.

4 December 2026, after review by the maintainer:

- `DrainPopup` shows the status chip and `Laatste controle …` last, after the drain's details: the maintainer's review.
- `TransectTable` has a column `Laatste controle` right of `Status`, for drain routes only, with the age only (`lastCheckAgeText`), empty while the route is walked; `Status` holds only the chip: the maintainer's review.
- In `TransectTable` the `Wordt nu gelopen door …` lines moved into a tooltip on the chip (new shadcn `ui/tooltip.tsx`), which is focusable and carries them as its description; `RouteStatusSummary` keeps them visible under the title of `/transects/{id}` and got its own stories: the maintainer's review.
- The `gewijzigd` badge in `DrainChecksPanel` is smaller, white on grey, and last in the `Uitkomst` cell on a line of its own: the maintainer's review.

5 December 2026, after review by the maintainer:

- `DrainPopup`'s close button (`.drain-popup` in `packages/ui/src/styles.css`) is twice as large and as far from the right edge as from the top: the maintainer's review.
- `DrainPopup` shows the address beside the number, then a grid (`<dl>`) of name and value: Type, Trajecten, Status, Laatste controle (the age only, `lastCheckAgeText`) and, when present, Laatste poging (`failedAttemptText`): the maintainer's review.
- `StatusChip` takes the font size and line height of the text around it, with no size set where it is used: the maintainer's review.
- `MapSplitLayout` gives the map a third of a wide screen; the transect editor keeps half through `mapShare="half"`, for drawing on the map: the maintainer's review.

5 December 2026, after review by the maintainer (drain page):

- `DrainChecksPanel` on Putten is replaced by the drain's own page, `/drains/{drainId}` (`drain-page.tsx`), with `DrainDetails` (the popup's grid, one copy for both) and `DrainChecksTable` (column `In ronde` added); Putten keeps the map selection in `?drain=` and a row opens the page: the maintainer's review.
- `GET /api/drains/{drainId}/checks` pages by a cursor (pages of 50). The audit log's cursor format moved to `momentCursorSchema` (`packages/contracts/src/moment-cursor.ts`), which both lists use; `auditLogCursorSchema` stays as its name for the audit log and `splitAuditLogCursor` became `splitMomentCursor`, so there is one format.
- `listDrainChecks` reads a page of IDs first (with the cursor's moment from `utcMicrosText`), then those checks through `selectDrainChecks`, so the check reader stays one function.
- `DrainPopup` has no router: it takes the link as a `link` prop, and Putten passes React Router's `Link` "Bekijk put".
- A `?drain=` that is gone or not visible is dropped from the address in place, without the earlier notice "Deze put bestaat niet.": the drain's page shows the not-found page for a link to it.
- The breadcrumb's `aria-label` is `Kruimelpad` (shadcn's is the English "breadcrumb"); the portal wraps it in `PageBreadcrumb`.
- On the drain page `Ver van een straat` shows the value `Ja`; the button for the next page is `Toon meer controles`, after Putten's `Toon meer putten`; a click on another drain on its map opens that drain's page, a click on a route opens the route.
- `DrainPopup` ignores the `onClose` that react-map-gl fires when the popup unmounts: leaving Putten through `Bekijk put` otherwise "closed" the drain on the next page's address, adding a history entry, so the back button stayed on the drain's page. `useChosenOrganization` now leaves the organization alone while `?drain=` is set (it read the old `/drains/{drainId}` path parameter).
- An open portal from before this change shows only the newest 50 checks of a season until it reloads, because it ignores `nextCursor`.
- The breadcrumb's list links (`Putten`, `Trajecten`) carry `?organization=` of the drain or transect, so a person in several organizations lands on its own list, not the first one's; closing Putten's popup replaces the history entry instead of pushing one.
