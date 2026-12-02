# The App's Map on the Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build pull request 1 of "Order of work" in the design for drains in the app: viewing drains and transects needs no passkey, and one new endpoint, `GET /api/map`, answers everything the app's Kaart tab draws for the person asking, with its contract, database function, tests, generated client and query hook.

**Architecture:** `requiredConfirmation` answers `none` for `drain.view` and `transect.view`; nothing else changes window. `GET /api/map` takes no parameters: the route takes the organizations from the actor's memberships and admin rows (never from the platform admin flag), decides `drain.view` and `transect.view` for each through `decide`, and calls one function in `packages/db` that reads the organizations, all their drains (each with the active transects it is on and whether that transect is "shown") and the person's own active transects with their lines. Which transects are the person's own is decided in `packages/db` from the memberships and admin rows.

**Tech Stack:** The existing stack. No new dependency, no migration.

**Spec:** `docs/superpowers/specs/2026-12-01-drains-in-the-app-design.md`, mainly "Who sees what", "What 3b needs from 3a", "The endpoint" and "Tests". Read it and `AGENTS.md` in full before any task.

**This is plan 1 of 2.** The app (`docs/superpowers/plans/2026-12-01-app-map.md`) builds on it. This plan does not touch `MapView`, the mobile app or `useAccessLiveUpdates`, so it can be built while the transect pages (`docs/superpowers/plans/2026-12-01-transects-pages.md`, plan 4b) are being built; 4b changes nothing on the server.

## What was looked up

Checked on 1 December 2026 in the repository at `a65cf64`:

- `requiredConfirmation` (`apps/api/src/permissions/rules.ts`) answers `confirmed` for `drain.view` and `transect.view`. The tests that pin it: `apps/api/src/permissions/rules.test.ts` ("an unconfirmed admin who is no member there must confirm to see the drains", the two `requiredConfirmation` tests, and the `transect.view` line in "an unconfirmed admin who coordinates the group needs no passkey; one who does not must confirm"); `apps/api/src/routes/drains.test.ts` (`viewers`: `platformAdminUnconfirmed: "passkey_required"`) and `apps/api/src/routes/transects.test.ts` (`viewers`, the same). `organizationAdminUnconfirmed` is already 200 there because the cast makes them a volunteer of `cast.workingGroup`. `downloaders`, `makers`, the street network and the import tables keep `passkey_required`.
- The routes that decide `drain.view`: `GET /organizations/{id}/drains`, `/drains/map`, `GET /drains/{id}`. `transect.view`: both transect lists, `GET /transects/{id}`, and first in `POST` and `PATCH` (then `transect.create` or `transect.update`, which keep `confirmed`).
- The portal needs no change: `drainOrganizationsFor` (`apps/portal/src/pages/organization-chooser.tsx`) reads me for anyone but a platform admin, so an unconfirmed organization admin now reads Putten without the modal; a platform admin's chooser still loads `GET /api/organizations` (`admin.listAdministered`), which keeps its window.
- `getAccess` (`packages/db/src/access.ts`) leaves out memberships of inactive working groups; `Actor.memberships` carries `workingGroupId` and `organizationId`.
- 3a's `activeTransectsOfDrain` (`packages/db/src/drains.ts`) counts active transects whatever their working group; this endpoint also leaves out transects of a working group that is switched off (design, "Who sees what").
- `updateTransect` sends `transects-changed` for every change, switching on and off and moving included (`packages/db/src/transects.ts`; tested in `packages/db/src/transects.test.ts` for create, rename and move, route). "What 3b needs from 3a", point 2, holds; Task 2 pins the switch.
- `createCastTransects` (`apps/api/src/testing/transects.ts`): "Rondje Noord" in `cast.workingGroup` through the drains T-1, T-2, T-10; "Stationsroute" in `cast.otherGroup` 100 m north, without drains; "Dorpsroute" in `cast.foreignGroup` through F-1. `routeThrough` and `northOf` are exported there.

## Global Constraints

- `AGENTS.md` applies in full: English code, `pnpm check` before every commit, `pnpm api:generate` after the route and contract change, committed.
- **Only the two view permissions change window.** `drain.import` (24 hours, 10 minutes with `apply`), `drain.download`, `streetNetwork.view`, `transect.create` and `transect.update` keep `confirmed`.
- **`GET /api/map` does not decide `admin.listAdministered`** (design, "What 3b needs from 3a", point 3), and says why in a comment.
- **Who sees what** (design table): organizations from memberships of active working groups and admin rows only; a platform admin's flag adds nothing. An admin row of the organization shows every active transect of its active working groups; otherwise the active transects of the groups the person is a member of. A coordinator gets what a volunteer gets.
- **Nothing about people** in the answer: no names of persons, no addresses, no IDs of users. No `farFromStreet`, no original coordinates, no waypoints, no walking order.
- **Positions are named fields** (`longitude`, `latitude`); the line is a GeoJSON LineString in WGS84.
- **No paging** (design: tens to hundreds of drains per organization).
- Commit after every task with a message in English, ending with the co-author line your session's instructions give.

## Review Focus

1. **An organization admin who is also a volunteer of one group** expects every route of the organization, not only that group's. Pinned in Task 2 (`an admin row shows every route, also of groups the admin is not in`) and Task 3 (`organizationAdminUnconfirmed` gets both cast routes).
2. **A platform admin without a membership** expects an empty map in the app, though `decide` allows them everything. Pinned in Task 3 (`a platform admin without a membership gets no organization`).
3. **A transect of a working group that is switched off** must vanish from `transects` and from every drain's `transects`, for the organization's admins too. Pinned in Task 2 (`a switched-off group's transect is nowhere in the answer`).
4. **A drain on another group's route** names it with `shown: false`, and that route's line is nowhere in the answer. Pinned in Task 3 (`a drain on another group's route names it, not shown, without its line`).
5. **Someone admin of one organization and volunteer in another** expects the admin scope only where they are admin. Pinned in Task 2 (`the scope is per organization`).

---

### Task 1: Viewing drains and transects needs no passkey

**Files:**

- Modify: `apps/api/src/permissions/rules.ts`, `AGENTS.md`
- Test: `apps/api/src/permissions/rules.test.ts`, `apps/api/src/routes/drains.test.ts`, `apps/api/src/routes/transects.test.ts`

**Interfaces:**

- Produces: `requiredConfirmation({ action: "drain.view" | "transect.view", ... })` is `"none"`; a comment there names the maintainer's decision of 1 December 2026 ("passkey is unnecessary for viewing routes/drains").

- [ ] **Step 1: Change the tests first.**
  - `rules.test.ts`: the test "an unconfirmed admin who is no member there must confirm to see the drains" becomes "an unconfirmed admin sees the drains without a passkey, but must confirm to import or download": `drain.view` is `allowed` for `unconfirmed(actors.organizationAdmin)` and `unconfirmed(actors.platformAdmin)`; `drain.import` (`apply: false`) and `drain.download` stay `confirm`. Both `requiredConfirmation` tests expect `none` for `drain.view` and `transect.view`, and still `confirmed` for `drain.download`, `streetNetwork.view`, `transect.create`, `transect.update`, `confirmed` and `recent` for `drain.import`. The `transect.view` line in "an unconfirmed admin who coordinates the group needs no passkey; one who does not must confirm" expects `allowed`. An outsider still gets `hidden` for both views.
  - `drains.test.ts` and `transects.test.ts`: `viewers.platformAdminUnconfirmed` is `200`. Leave `downloaders` and `makers` as they are.
- [ ] **Step 2: Run.** `pnpm test apps/api/src/permissions apps/api/src/routes/drains.test.ts apps/api/src/routes/transects.test.ts`. Expected: FAIL on the changed expectations only.
- [ ] **Step 3: Implement.** Move `drain.view` and `transect.view` to their own `return "none"` in `requiredConfirmation`.
- [ ] **Step 4: AGENTS.md.** In "Admin power needs the confirmation": after "`none` for a first passkey", add "and for viewing drains and transects (`drain.view`, `transect.view`; the maintainer, 1 December 2026)". In "### Drains", "Permissions": `drain.view` needs no confirmation; the rest as written. In "### Transects", "Permissions": `transect.view` needs none; `transect.create` and `transect.update` keep `confirmed`.
- [ ] **Step 5: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "Let admins view drains and transects without a passkey"`

---

### Task 2: The contract and the database function

**Files:**

- Create: `packages/contracts/src/app-map.ts`, `packages/db/src/app-map.ts`
- Modify: `packages/contracts/src/index.ts`, `packages/db/src/index.ts`
- Test: `packages/db/src/app-map.test.ts`

**Interfaces:**

- Produces in `packages/contracts/src/app-map.ts` (meta ids in brackets):
  - `appMapDrainTransectSchema` [`AppMapDrainTransect`]: `{ id: string, name: string, color: string, workingGroupName: string, shown: boolean }`.
  - `appMapDrainSchema` [`AppMapDrain`]: `{ id, municipalId: string, type: string | null, street: string | null, houseNumber: string | null, longitude: number, latitude: number, transects: AppMapDrainTransect[] }`.
  - `appMapTransectSchema` [`AppMapTransect`]: `{ id, name, kind: transectKindSchema, color, workingGroup: { id, name }, drainCount: int, lengthM: number, line: lineStringSchema }` (`transectKindSchema`, `lineStringSchema` from `transects.ts`).
  - `appMapOrganizationSchema` [`AppMapOrganization`]: `{ id, name, drains: AppMapDrain[], transects: AppMapTransect[] }`.
  - `appMapResponseSchema` [`AppMap`]: `{ organizations: AppMapOrganization[] }`, and the inferred types of all five.
- Produces in `packages/db/src/app-map.ts`:
  - `type AppMapAccess = Pick<Access, "memberships" | "adminOfOrganizationIds">`.
  - `appMapOrganizationIds(access: AppMapAccess): string[]`: the organizations of the memberships and the admin rows, each once. Pure.
  - `getAppMap(db: Db, input: { access: AppMapAccess; organizationIds: readonly string[] }): Promise<AppMap>`: three queries, each `where organization_id = any(...)`:
    1. the organizations by name `COLLATE "nl-NL-x-icu"`, then ID; every ID in `organizationIds` is listed, also without drains or transects;
    2. their drains, by `municipal_id` in `natural_order`, then ID (as `listDrains`), with `transects` as a JSON aggregate over `transect_drains` joined to `transects` and `working_groups`, `where t.active and wg.active`, ordered by name `COLLATE "nl-NL-x-icu"`, then ID, each with `wg.name` as `workingGroupName` and `shown`;
    3. their transects `where t.active and wg.active` and shown, by name `COLLATE "nl-NL-x-icu"`, then ID, with `drainCount` and `lengthM` as in `summaryColumns` of `transects.ts`, and `line`.
  - "Shown", in both places: the transect's organization is in `adminOfOrganizationIds`, or its working group is one of the memberships' `workingGroupId`s.

- [ ] **Step 1: Write the failing tests** (`app-map.test.ts`, its own test database; organizations, groups and people through the administration functions, drains with `importTestDrains`, transects with `createTransect` and `buildTestLine`, as `packages/db/src/transects.test.ts` does):

```ts
test("appMapOrganizationIds takes memberships and admin rows, each once", () => {
  expect(appMapOrganizationIds({ memberships: [m("g1", "o1"), m("g2", "o1")], adminOfOrganizationIds: ["o1", "o2"] }).sort())
    .toEqual(["o1", "o2"]);
});
test("a volunteer gets every drain and only their own group's routes", async () => {
  // org with groups Noord and Zuid; route A (Noord) through d1 and d2; route B (Zuid) through d2; d3 on no route
  const map = await getAppMap(db, { access: volunteerOfNoord, organizationIds: [org] });
  expect(map.organizations[0]!.drains.map((d) => d.municipalId)).toEqual(["D-1", "D-2", "D-3"]);
  expect(map.organizations[0]!.transects.map((t) => t.name)).toEqual(["A"]);
  expect(drain(map, "D-2").transects).toEqual([
    { id: a, name: "A", color: expect.any(String), workingGroupName: "Noord", shown: true },
    { id: b, name: "B", color: expect.any(String), workingGroupName: "Zuid", shown: false },
  ]);
  expect(drain(map, "D-3").transects).toEqual([]);
});
test("an admin row shows every route, also of groups the admin is not in", ...);   // transects A and B, both shown
test("an inactive transect is nowhere in the answer", ...);
test("a switched-off group's transect is nowhere in the answer", async () => {
  // switch Zuid off with updateWorkingGroup (its coordinator stays); the admin's answer has no B, and D-2 lists only A
});
test("the scope is per organization", ...);   // admin of org 1, volunteer of Noord in org 2: org 2 shows only Noord's routes
test("an organization without drains or routes is listed with empty lists", ...);
test("a route carries its working group, kind, drain count, length and line", ...);   // drainCount 2, lengthM > 0, line equals the stored line
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/app-map.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** both files and export them (`app-map.ts` from both `index.ts` files).
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the app map's contract and its database read"`

---

### Task 3: `GET /api/map`, the generated client and the hook

**Files:**

- Create: `apps/api/src/routes/app-map.ts`, `packages/api-client/src/app-map.ts`
- Modify: `apps/api/src/app.ts` (register `appMapRoutes` with `{ db }` beside `drainRoutes`), `packages/api-client/src/index.ts`, `packages/api-client/openapi.json` and `src/generated/**` (by `pnpm api:generate`), `AGENTS.md`
- Test: `apps/api/src/routes/app-map.test.ts`, `packages/api-client/src/app-map.test.tsx`

**Interfaces:**

- Consumes: `appMapOrganizationIds`, `getAppMap`, `appMapResponseSchema` (Task 2); `decide` (`apps/api/src/permissions/rules.ts`).
- Produces:
  - `GET /api/map`, `operationId: "getAppMap"`, `preHandler: app.requireActor`, response `{ 200: appMapResponseSchema, ...errorResponses(401) }`, no querystring. It keeps the organizations of `appMapOrganizationIds(actor)` for which `decide(actor, { action: "drain.view", target })` and `transect.view` are both `allowed` (always so by the rules; a guard, not a filter that is expected to act), then `getAppMap`. A comment says it does not decide `admin.listAdministered` because viewing needs no passkey.
  - `useAppMap()` in `packages/api-client/src/app-map.ts`: `useQuery({ ...getAppMapOptions(), refetchOnMount: "always" })` (the design refetches every time the tab opens).
  - `refetchAppMap(queryClient: QueryClient): Promise<void>`: invalidates the queries whose key `_id` is `"getAppMap"`, skipping one that `waitsForPasskey` (as `refetchDrains`).

- [ ] **Step 1: Write the failing tests.**

```ts
// app-map.test.ts: createTestApp, createCast, createCastTransects in beforeAll; plus "Zijroute" in cast.otherGroup through T-1
// (createTransect with routeThrough([T-1, T-2 points], [T-1 id])) and "Oude route" in cast.workingGroup through T-2, active false
test("everyone logged in gets 200", () =>
  expectStatuses(cast, { platformAdmin: 200, platformAdminUnconfirmed: 200, organizationAdmin: 200, organizationAdminUnconfirmed: 200,
    coordinator: 200, volunteer: 200, volunteerOtherGroup: 200, coordinatorOtherOrganization: 200,
    organizationAdminOtherOrganization: 200, applicant: 200, anonymous: 401 }, (h) => get("/map", h)));
test("a volunteer gets every drain of the organization and only their group's route", ...);   // T-1, T-2, T-10; transects ["Rondje Noord"]
test("the volunteer of the other group gets the same drains and that group's routes", ...);   // ["Stationsroute", "Zijroute"]
test("a drain on another group's route names it, not shown, without its line", async () => {
  // as volunteer: T-1's transects hold { name: "Zijroute", workingGroupName: "Cast Andere werkgroep", shown: false };
  // no transect in the answer has Zijroute's id
});
test("both admins of the organization get every active route, confirmed or not", ...);   // organizationAdmin and organizationAdminUnconfirmed: same body; no "Oude route"
test("a platform admin without a membership gets no organization", ...);   // platformAdmin and platformAdminUnconfirmed: { organizations: [] }
test("someone of the other organization gets none of this organization's drains", ...);   // coordinatorOtherOrganization: only the other organization, with F-1 and Dorpsroute
test("the applicant gets an empty list", ...);
test("someone in two organizations gets both, by name", ...);   // a new login, volunteer of cast.workingGroup and cast.foreignGroup (insert workingGroupMemberships as cast.ts does)
test("the raw answer holds no person's name or address", async () => {
  for (const member of castMembers) {
    const text = (await get("/map", cast.members[member].headers)).body;
    expect(text).not.toContain("@");
    for (const other of castMembers) expect(text).not.toContain(`Cast ${other}`);
  }
});
// packages/api-client/src/app-map.test.tsx
test("useAppMap loads the map and refetches on mount", ...);
test("refetchAppMap refetches the app map and leaves other queries alone", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/routes/app-map.test.ts`. Expected: FAIL (404 for every request).
- [ ] **Step 3: Implement the route,** register it, then `pnpm api:generate`, then the hook and its export.
- [ ] **Step 4: AGENTS.md.**
  - "Current state": one sentence with the date and this plan's path: viewing drains and transects needs no passkey, and `GET /api/map` serves the app's map; the Kaart tab follows in `docs/superpowers/plans/2026-12-01-app-map.md`.
  - "Admin power needs the confirmation": after the list of lists that decide `admin.listAdministered`, "`GET /api/map` is the one such list that does not: viewing drains and transects needs no passkey (see "The app's map")."
  - A new section "### The app's map" after "### Street network": the design's path; `GET /api/map` (`apps/api/src/routes/app-map.ts`, `getAppMap` in `packages/db/src/app-map.ts`, `useAppMap` and `refetchAppMap` in `packages/api-client/src/app-map.ts`); who sees what in four lines (organizations from memberships and admin rows, never the platform admin flag; every drain; the routes of one's own groups, every route for an admin row; inactive transects and switched-off groups nowhere); `shown`; no person, no paging; the confirmation exception.
- [ ] **Step 5: Run.** `pnpm format && pnpm check`. Expected: PASS.
- [ ] **Step 6: Commit, push, open the pull request.** `git commit -m "Serve the app's map: GET /api/map"`; push the branch and open "The app's map on the server: no passkey to view, GET /api/map" whose body lists "What the app plan builds on" and ends with the line your session's instructions give.

## What the app plan builds on

- `GET /api/map`, `operationId` `getAppMap`; generated `getAppMapOptions`.
- `useAppMap()` and `refetchAppMap(queryClient)` (`@padvinder/api-client`).
- Types `AppMap`, `AppMapOrganization`, `AppMapDrain`, `AppMapDrainTransect`, `AppMapTransect` (`@padvinder/contracts`); `AppMapTransect.line` is `{ type: "LineString", coordinates: [longitude, latitude][] }`.
- Order in the answer: organizations by name; drains by municipal number (natural order); a drain's `transects` and the organization's `transects` by name. "The first of the drain's shown transects by name" is therefore `drain.transects.find((t) => t.shown)`.
- No passkey anywhere on the Kaart tab: no `passkey_required` from `GET /api/map` for anyone.

## Deploy

Nothing beyond the usual merge: no migration, no environment variable, no new dependency. The confirmation change takes effect on deploy; an open portal keeps working (a request that used to answer `passkey_required` now answers 200).

## Decisions made while planning

1. **The organizations come from the actor, and `decide` guards them,** rather than asking `decide` for every organization: the platform admin's power is not used here (design), and the rule "the route decides through the permission module" still holds for each organization it reads.
2. **"Shown" is computed in SQL** in both the drain's list and the transect list from one rule, so the two cannot disagree.
3. **The hook lives in this plan,** in its own file; wiring it into `useAccessLiveUpdates` is the app plan's, because plan 4b changes that file now.
4. **No `Cache-Control` header:** the answer changes with every import and route save, and the app refetches on events.
5. **A platform admin still meets the passkey modal on the portal's Putten page,** through the organization chooser (`GET /api/organizations` decides `admin.listAdministered`, which keeps its window). Left as it is, for now (decided by the maintainer on 1 December 2026).

## Deviations

Recorded while building. One line each: what, and why.

**2 December 2026** (while building; "What the app plan builds on" is unchanged):

- `getAppMap` is written with Drizzle's query builder, not raw SQL (the maintainer's review, 2 December 2026): four reads (organizations, drains, a drain's routes, the shown routes), one after the other in one read-only `repeatable read` transaction, so a transect saved between two reads cannot give a drain a `shown: true` route that is missing from `transects` (decision 2). "Shown" is one Drizzle condition used in both reads; a drain's routes are grouped and `drainCount` counted from the third read in TypeScript instead of a `jsonb_agg` and a subquery. Only the two collations stay `sql`.
- A drain's `transects` also require `t.organization_id = d.organization_id`, so the tenant rule holds in the query itself, not only through the save checks.
- The line is read through the `geoJsonLineString` column, the same parser `getTransect` uses, so both give the same coordinates (`st_asgeojson` rounds them).
- `export * from "./app-map"` is the last line of both `index.ts` files: an export earlier in the list registers `transects.ts`'s schemas earlier and reorders thousands of lines of `openapi.json`, which would make the parallel branch of plan 4b hard to rebase.
- Tests beyond the plan: organizations ordered by name against their creation order; a member of a switched-off group gets `{ organizations: [] }` (the design's "Tests"); `transects-changed` on switching a transect off and on again, pinned in `packages/db/src/transects.test.ts` ("What was looked up" said Task 2 would).
- Task 3, Step 6: the branch was pushed and the pull request opened after the whole-branch review and `pnpm check && pnpm build && pnpm test:e2e`, not inside the task.
