# Drain Checks on the Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build step 1 of "Order of work" in the slice 4 design: seasons and the safety test (table, endpoint, permission rule, `GET /api/me`); rounds and drain checks (tables, idempotent writes, corrections, live events, automatic closing); check status and the additions to `GET /api/map`; the seed.

**Architecture:** Pure rules live in `packages/contracts` (seasons, the safety test, check status, request and response schemas), so the app grades the test and shows a status with the same code. `packages/db` holds four tables and the functions that write them, each write following the reference example (`createMembershipRequest`: a client-made UUIDv7, a stored ID answers `existing`, someone else's ID `id_in_use`). Routes decide through `decide`; the safety clearance is part of `Access`, so `decide` needs no database. The worker closes idle rounds every 5 minutes.

**Tech Stack:** The existing stack. No new dependency; one migration.

**Spec:** `docs/superpowers/specs/2026-12-03-drain-routes-and-drain-checks-design.md`. Read it, `AGENTS.md` in full and the topic guides in `docs/agents/` that it names for the areas you touch before any task.

**This is plan 1 of 4.** The app's foundation (`2026-12-03-app-queue-and-safety-test.md`), the app's round (`2026-12-03-app-round.md`) and the portal (`2026-12-03-drain-checks-portal.md`) build on it through "What the later plans build on". The portal plan adds the portal's fields and filters to the drains and transects endpoints itself; this plan does not touch them.

## What was looked up

In the repository at `f7ec332` (3 December 2026):

- The idempotent write to copy: `createMembershipRequest` (`packages/db/src/membership-requests.ts`: per-user advisory lock, read the stored row first, one retry after a unique violation) and its route (201 `created`, 200 `existing`, 409 `id_in_use`).
- `decide` (`apps/api/src/permissions/rules.ts`) returns `allowed | forbidden | hidden | confirm`; `authorize` maps them to 404, 403 `not_allowed`, 403 `passkey_required`. `fieldAccess` (`fields.ts`) is the only other reader of `Decision`. `memberRelationTo` answers `platformAdmin` first, so the field rules need a variant that ignores the platform flag (design: "only a membership or an admin row counts").
- `Access` (`packages/db/src/access.ts`) is loaded with the actor on every request (`readSession` in `actor.ts`); memberships of inactive groups are left out.
- `expectStatuses` (`apps/api/src/testing/cast.ts`) takes a number or `"passkey_required"` per member; `createCastTransects` (`apps/api/src/testing/transects.ts`) gives `Rondje Noord` (cast.workingGroup, drains T-1, T-2, T-10), `Stationsroute` (cast.otherGroup, no drains) and `Dorpsroute` (cast.foreignGroup, F-1).
- Live events: `liveEventSchema` and `liveEventAudiences` (`packages/contracts/src/events.ts`), `notifyDrainsChanged` (`packages/db/src/notifications.ts`) as the model; `useAccessLiveUpdates` (`packages/api-client/src/access-live-updates.ts`).
- Worker schedules: `registerHeartbeatJob` and the expiry in `registerDrainImportJobs` (`createQueue`, `updateQueue`, `schedule(..., { tz: "Europe/Amsterdam" })`, `work`), registered in `apps/worker/src/start-worker.ts`.
- `officialSpeciesIds` lives in `packages/db/src/species.ts`; the app cannot import `packages/db`, so it moves to contracts (Task 1).
- The seed's drain types are `kolk rond` and `kolk 300x500` (`packages/db/src/seed-data/drains-voorbeeldstad.geojson`); `seedTransects` makes `Rondje Noord` (Noord) and `Stationsroute` (Zuid).
- Amsterdam day arithmetic: Node's full ICU gives `Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" })`; PostgreSQL gives `(t at time zone 'Europe/Amsterdam')::date`. Both are pinned against each other in Task 7.

## Global Constraints

- `AGENTS.md` and its topic guides (`docs/agents/`) apply in full: English code, Dutch copy, client-made UUIDv7 for every field write, `observedAt`/`receivedAt` kept apart, `timestamptz`, Amsterdam day boundaries, `pnpm check` before every commit, `pnpm db:generate` and `pnpm api:generate` committed.
- **The time of the action comes from the phone** (`startedAt`, `endedAt`, `observedAt`, `passedAt`); the server writes `received_at`, `last_activity_at`, `updated_at`, `ended_by`. A phone moment more than 5 minutes after the server's clock is 400 `invalid_request` at that field (`MAX_CLOCK_AHEAD_MS = 5 * 60_000`).
- **Thresholds are constants in `packages/contracts`:** `DRAIN_RECHECK_DAYS = 2`, `DRAIN_DUE_DAYS = 7`, `CHECK_CHANGE_WINDOW_MS = 24 * 60 * 60_000`, `ROUND_IDLE_CLOSE_MS = 60 * 60_000`, `FAILED_ATTEMPTS_FLAG = 3`.
- **No passkey for any of this:** `requiredConfirmation` is `none` for every new permission.
- **A platform admin's flag gives nothing in the field** (rounds, checks, names): only a membership of an active working group or an admin row counts.
- **No audit entries** in this slice (design, "History and the audit log").
- **Never log a position, a name or a note.** Log IDs and kinds.
- **The repository is public:** seed rounds and checks are made up, positions come from the seeded drains.
- Commit after every task, message in English, ending with the co-author line your session's instructions give.

## Review Focus

1. **A resend after a lost answer, also after the season turned or the person lost their membership.** Expected: a stored ID answers 200 with the stored record before any permission or clearance is decided. Pinned in Task 5 and Task 6 (`a resend answers the stored record even without a clearance now`).
2. **A check that arrives after the system closed its round, with an `observedAt` after `ended_at`.** Expected: stored in that round; the round stays closed with its first `ended_at`. Pinned in Task 6 and Task 8.
3. **Two starts of the same person** (two phones, or a forgotten round). Expected: the earlier round ends at its `last_activity_at` with `ended_by` `system`, one running round remains. Pinned in Task 5 (`a new start ends the earlier round`), with the unique partial index as the backstop.
4. **The day boundary:** a check at 23:59 and at 00:01 Amsterdam time, and the week around the change to winter time. Expected: whole calendar days in Amsterdam, the same in TypeScript and SQL. Pinned in Task 1 and Task 7.
5. **A person who sees a check or running round of someone outside their groups.** Expected: "Een lid van {werkgroep}" or "Een beheerder", never the name, in the raw JSON. Pinned in Task 7 (`the raw map answer names only fellow members`).

---

### Task 1: Seasons, check status and the safety test in contracts

**Files:**

- Create: `packages/contracts/src/seasons.ts`, `check-status.ts`, `safety-test.ts`, `official-species.ts`
- Modify: `packages/contracts/src/index.ts`, `packages/db/src/species.ts` (re-export `officialSpeciesIds` from contracts, no second copy)
- Test: `packages/contracts/src/seasons.test.ts`, `check-status.test.ts`, `safety-test.test.ts`

**Interfaces:**

- `seasons.ts`: `amsterdamDate(moment: Date): string` (`YYYY-MM-DD`); `amsterdamDaysBetween(earlier: Date, later: Date): number` (calendar days between the two Amsterdam dates); `seasonOf(moment: Date): number` (1 November 00:00 Amsterdam starts season `year + 1`); `seasonBounds(season: number): { start: Date; end: Date }` (start inclusive, end exclusive, both Amsterdam midnight).
- `check-status.ts`: the constants of "Global Constraints"; `drainStatusSchema = z.enum(["recentlyChecked", "canRecheck", "due"])`; `routeStatusSchema = z.enum(["due", "beingWalked", "canRecheck", "recentlyChecked"])` (in this order, the Vanavond sort); `drainStatusFor(lastCheckedAt: Date | null, now: Date): DrainStatus` (0–1 days `recentlyChecked`, 2–6 `canRecheck`, else `due`); `routeStatusFor(input: { drainLastAttemptAt: (Date | null)[]; hasRunningRound: boolean; now: Date }): { status: RouteStatus; decidingAttemptAt: Date | null }` (running round wins; any `null` or no drains gives `due` with `decidingAttemptAt` null; else the oldest of the newest attempts decides).
- `safety-test.ts`: `SAFETY_TEST` (`version: 1`, `minimumVersion: 1`, `provisional: true`, `explanation: { title, steps: string[], unsafe: string }`, `questions: { id: string; text: string; aboutStep: number; answers: { id: string; text: string }[]; correctAnswerId: string }[]`, `declaration: { statements: string[]; insurance: { title: string; paragraphs: string[]; steps: string[]; moreInformationUrl: string } }`), with the Dutch texts of the design word for word; `aboutStep` is the 1-based explanation step a wrong answer shows (q1→1, q2→3, q3→the `unsafe` paragraph, use 0, q4→6, q5→8, q6→7). `gradeSafetyTest(answers: { questionId: string; answerId: string }[]): { passed: boolean; wrongQuestionIds: string[] }` (every question answered once, right). `isClearanceCurrent(clearance: { season: number; testVersion: number }, now: Date): boolean`.
- `official-species.ts`: `officialSpeciesIds` (moved as is).

- [ ] **Step 1: Write the failing tests.**

```ts
test("seasonOf turns at 1 November 00:00 in Amsterdam", () => {
  expect(seasonOf(new Date("2026-10-31T22:59:59Z"))).toBe(2026); // 23:59:59 CET
  expect(seasonOf(new Date("2026-10-31T23:00:00Z"))).toBe(2027); // 00:00 CET
});
test("seasonBounds(2027) is 1 Nov 2026 to 1 Nov 2027, Amsterdam midnight", () =>
  expect(seasonBounds(2027)).toEqual({ start: new Date("2026-10-31T23:00:00Z"), end: new Date("2027-10-31T23:00:00Z") }));
test("amsterdamDaysBetween counts calendar days, also across the change to winter time", () => {
  expect(amsterdamDaysBetween(new Date("2026-10-24T21:59:00Z"), new Date("2026-10-25T23:01:00Z"))).toBe(2); // 23:59 CEST to 00:01 CET
  expect(amsterdamDaysBetween(new Date("2027-03-10T22:59:00Z"), new Date("2027-03-10T23:00:00Z"))).toBe(1);
});
test("drainStatusFor: today and yesterday recent, 2–6 days can recheck, 7 and never due", ...);
test("routeStatusFor: a stuck drain's failed attempt last night counts, so the route is recent", ...);
test("routeStatusFor: a never-attempted drain makes the route due; a running round wins", ...);
test("gradeSafetyTest passes only all six right, and names the wrong ones", ...);
test("isClearanceCurrent needs this season and at least minimumVersion", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/contracts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the four files and export them.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add seasons, check status and the safety test to contracts"`

---

### Task 2: Contracts for the writes and reads; events and error codes

**Files:**

- Create: `packages/contracts/src/drain-checks.ts`, `rounds.ts`, `safety-clearances.ts`
- Modify: `packages/contracts/src/errors.ts`, `events.ts`, `me.ts`, `app-map.ts`, `index.ts`
- Test: `packages/contracts/src/drain-checks.test.ts`, `events.test.ts`

**Interfaces** (meta ids in brackets; `timestampSchema` = `z.iso.datetime({ offset: true })`):

- `drain-checks.ts`:
  - `drainCheckOutcomeSchema` [`DrainCheckOutcome`] `animals | empty | failed`; `failureReasonSchema` [`FailureReason`] `car_on_drain | grate_stuck | traffic | water_or_leaves | other`.
  - `normalizeOtherAnimalName(text: string): string` (trim, collapse spaces, lowercase) and `otherAnimalNameSchema` (after it: 1–50 characters, no `@`).
  - `drainCheckAnimalSchema` [`DrainCheckAnimal`]: discriminated on `kind`: `{ kind: "species", speciesId: uuid, condition, count }`, `{ kind: "unknown", condition, count }`, `{ kind: "other", otherName, condition, count }`; `condition` `alive | dead`; `count` int 1–999.
  - `drainCheckContentSchema`: `{ outcome, failureReason: FailureReason | null, failureText: string | null (1–200 after trim, only with other), note: string | null (≤ 500), animals: DrainCheckAnimal[] (≤ 50) }` with a `superRefine`: `animals` non-empty exactly for `animals`; `failureReason` exactly for `failed`; `failureText` exactly for `other`; no two animals with the same kind, species or name and condition. Issues at the field's path.
  - `checkLocationSchema`: `{ longitude, latitude, accuracyM: number ≥ 0 }`.
  - `createDrainCheckRequestSchema` [`CreateDrainCheckRequest`]: strict, content plus `id: z.uuidv7()`, `drainId: uuid`, `roundId: uuid | null`, `observedAt`, `location: checkLocationSchema | null`.
  - `updateDrainCheckRequestSchema` [`UpdateDrainCheckRequest`]: strict, every content field optional (`AGENTS.md`'s `PATCH` rule: a present field is changed, an absent one stays, `null` empties `failureReason`, `failureText` or `note`; `animals` replaces the whole list), with a refine that needs at least one field. The `superRefine` rules of `drainCheckContentSchema` are checked on the check after the change is merged (Task 6), not on the body. `PATCH` twice gives the same result.
  - `drainCheckSchema` [`DrainCheck`]: `{ id, drainId, roundId, observedAt, receivedAt, updatedAt, changed: boolean (updatedAt > receivedAt), outcome, failureReason, failureText, note, animals, location: checkLocation | null, mayChangeUntil: timestamp }`. Only ever answered to the person who made it.
  - `checkPersonSchema` [`CheckPerson`]: discriminated on `kind`: `named { name }`, `memberOf { workingGroupName }`, `organizationAdmin`, `formerMember`, `deletedAccount`.
  - `drainCheckStatusSchema` [`DrainCheckStatus`]: `{ status: DrainStatus, lastCheckedAt: timestamp | null, lastAttempt: { observedAt, outcome, failureReason } | null, failedThreeTimes: boolean }`.
  - `animalSuggestionsResponseSchema` [`AnimalSuggestions`]: `{ suggestions: ({ kind: "species", speciesId, uses } | { kind: "other", otherName, uses })[] }`.
- `rounds.ts`: `startRoundRequestSchema` [`StartRoundRequest`] strict `{ id: z.uuidv7(), transectId: uuid, startedAt }`; `stopRoundRequestSchema` [`StopRoundRequest`] strict `{ endedAt }`; `roundSchema` [`Round`] `{ id, organizationId, transectId, startedAt, endedAt | null, endedBy: "person" | "system" | null, lastActivityAt }`; `roundDrainSchema` [`RoundDrain`] `{ id, municipalId, type, street, houseNumber, longitude, latitude, position }`; `roundDetailSchema` [`RoundDetail`] `round` + `{ transect: { id, name, color, lengthM, line }, drains: RoundDrain[] (walking order), checks: DrainCheck[] (this round's, extra drains included, by observedAt), extraDrains: RoundDrain[] (drains checked in this round that are not on the route; position null) }`; `runningRoundResponseSchema` [`RunningRoundResponse`] `{ round: (Round & { transectName: string }) | null }`; `runningRoundOnRouteSchema` [`RunningRoundOnRoute`] `{ id, startedAt, isOwn: boolean, person: CheckPerson }`.
- `safety-clearances.ts`: `passSafetyTestRequestSchema` [`PassSafetyTestRequest`] strict `{ id: z.uuidv7(), testVersion: int, passedAt, answers: { questionId, answerId }[] }`; `safetyClearanceSchema` [`SafetyClearance`] `{ id, season, testVersion, passedAt }`.
- `me.ts`: `safetyClearance: z.object({ season, passedAt }).nullable()` (for the current season only).
- `app-map.ts`: `AppMapDrain` gains `checkStatus: DrainCheckStatus` and `ownChecks: DrainCheck[]` (the person's checks of that drain that may still change); `AppMapTransect` gains `checkStatus: { status: RouteStatus; decidingAttemptAt: timestamp | null }` and `runningRounds: RunningRoundOnRoute[]`.
- `errors.ts`: `safetyTestRequired: "safety_test_required"`, `transectNotWalkable: "transect_not_walkable"`, `roundUnknown: "round_unknown"`, `checkLocked: "check_locked"`.
- `events.ts`: `rounds-changed` `{ organizationId, transectId }` and `drain-checks-changed` `{ organizationId, drainId }`, both audience `organization`.

- [ ] **Step 1: Write the failing tests.** `drain-checks.test.ts`: each `superRefine` rule with its issue path (`animals`, `failureReason`, `failureText`); `normalizeOtherAnimalName("  Grote  MUIS ")` is `"grote muis"`; an `@` or 51 characters refused; a duplicate animal refused; `updateDrainCheckRequestSchema` refuses an unknown key and an empty body, and accepts `{ note: "x" }` alone. `events.test.ts`: both new types parse and have audience `organization`.
- [ ] **Step 2: Run.** `pnpm test packages/contracts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep the new `app-map.ts` fields required: an old app ignores them.
- [ ] **Step 4: Fill the new fields** so the type check passes: `appMapFixture` (`@padvinder/contracts/fixtures`) gets `checkStatus` `due` with nulls, `ownChecks: []` and `runningRounds: []`; `GET /api/me` answers `safetyClearance: null` until Task 4, and `getAppMap` the same defaults until Task 7, each marked `// Filled in Task 4` or `// Filled in Task 7`. Run `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the contracts for rounds, drain checks and the safety clearance"`

---

### Task 3: The tables, the migration and the clearance in `Access`

**Files:**

- Create: `packages/db/src/schema/drain-checks.ts`
- Modify: `packages/db/src/schema/index.ts`, `packages/db/src/access.ts`, `packages/db/drizzle/**` (by `pnpm db:generate`)
- Test: `packages/db/src/access.test.ts`, `packages/db/src/schema/drain-checks.test.ts`

**Interfaces:**

- `safety_clearances`: `id uuid pk` (no default), `user_id → users`, `season int`, `test_version int`, `passed_at`, `received_at default now()`; index `(user_id, season)`.
- `rounds`: `id uuid pk` (no default), `organization_id`, `transect_id → transects`, `user_id → users`, `started_at`, `ended_at`, `ended_by text` (check `in ('person','system')`, and `(ended_at is null) = (ended_by is null)`), `last_activity_at`, `received_at default now()`; unique `rounds_one_running_key` on `(user_id) where ended_at is null`; index `(transect_id) where ended_at is null`; index `(last_activity_at) where ended_at is null`.
- `drain_checks`: the design's columns; `location` is `geometry(point, 4326)` mode `xy` as in `drains`; checks: outcome in the three, `failure_reason` set exactly when `failed`, `failure_text` exactly when `other`, `(deleted_at is null) = (deleted_by is null)`; index `drain_checks_drain_idx` on `(drain_id, observed_at desc, id desc) where deleted_at is null`; index `(round_id)`; index `(organization_id, observed_at)`.
- `drain_check_animals`: `drain_check_id → drain_checks on delete cascade`, `kind`, `species_id → species`, `other_name`, `condition`, `count int check (count >= 1)`; checks that `species_id` is set exactly for `species` and `other_name` exactly for `other`; primary key on an `id uuid default uuidv7()` (the server makes it: a part of the check, not a field write of its own).
- `Access` gains `safetyClearanceSeasons: number[]`: every `season` of the user's clearances with `test_version >= SAFETY_TEST.minimumVersion`, each once. Every literal `Access` or `Actor` in tests gains `safetyClearanceSeasons: []`.

- [ ] **Step 1: Write the failing tests.** `access.test.ts`: `safetyClearanceSeasons` is empty without a clearance, lists each season with one, and ignores a clearance below `minimumVersion` (stub `SAFETY_TEST` through `vi.mock` of `@padvinder/contracts` with `minimumVersion: 2`). `drain-checks.test.ts` (schema): a second running round for one user violates `rounds_one_running_key`; `failed` without a reason violates its check; an animal row with `count` 0 is refused.
- [ ] **Step 2: Run.** `pnpm test packages/db/src/access.test.ts packages/db/src/schema`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema and `getAccess`, then `pnpm db:generate` and read the SQL: four `create table`, the partial indexes, no change to other tables.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the tables for safety clearances, rounds and drain checks"`

---

### Task 4: The permissions, the safety rule and the clearance endpoint

**Files:**

- Create: `packages/db/src/safety-clearances.ts`, `apps/api/src/routes/safety-clearances.ts`
- Modify: `apps/api/src/permissions/rules.ts`, `fields.ts`, `apps/api/src/testing/cast.ts`, `apps/api/src/routes/me.ts`, `apps/api/src/app.ts`, `packages/db/src/index.ts`
- Test: `apps/api/src/permissions/rules.test.ts`, `apps/api/src/routes/safety-clearances.test.ts`, `apps/api/src/routes/me.test.ts`

**Interfaces:**

- `Permission` gains: `{ action: "round.start"; target: WorkingGroupTarget; at: Date }` (the transect's group; `at` is `startedAt`), `{ action: "round.stop" | "round.view"; ownerId: string }`, `{ action: "drainCheck.record"; target: OrganizationTarget; at: Date }` (`at` is `observedAt`), `{ action: "drainCheck.change"; ownerId: string }`, `{ action: "safetyTest.pass" }`, `{ action: "drainCheck.list"; target: OrganizationTarget }`. All `none` in `requiredConfirmation`. (`round.view` is added for `GET /api/rounds/{id}`: the owner only.)
- `fieldRelationTo(actor, target: OrganizationTarget)`: `memberRelationTo` on the actor with `isPlatformAdmin: false`.
- Roles: `round.start`: outsider to the organization (by `fieldRelationTo`) `hidden`; an admin row or a membership of the target group `allowed`; another member of the organization `forbidden`. `drainCheck.record`: `fieldRelationTo` outsider `hidden`, else `allowed`. `round.stop`, `round.view`, `drainCheck.change`: `actor.userId === ownerId` `allowed`, else `hidden`. `safetyTest.pass`: `allowed`. `drainCheck.list`: `memberRelationTo` (platform admins count here) outsider `hidden`, volunteer `forbidden`, else `allowed`.
- `Decision` gains `"safetyTest"`. In `decide`, after `decideByRoles` allows `round.start` or `drainCheck.record`: `actor.safetyClearanceSeasons.includes(seasonOf(permission.at))` or answer `"safetyTest"`. The season is that of the action, not of the arrival (the maintainer, 3 December 2026): a check made on 31 October and sent on 1 November counts under the clearance of the season it was made in. `authorize` throws 403 `safety_test_required` for it; `fieldAccess` treats it as neither include nor reveal.
- `ExpectedStatuses` values gain `"safety_test_required"`, checked by the body's `code` like `passkey_required`.
- `recordSafetyClearance(db, input: { id; userId; testVersion; passedAt: Date; now: Date }): Promise<{ outcome: "created" | "existing"; clearance: SafetyClearanceRecord } | { outcome: "id_in_use" }>`; `season` is `seasonOf(passedAt)`.
- `POST /api/safety-clearances` (`operationId: "passSafetyTest"`): 400 at `testVersion` unless it equals `SAFETY_TEST.version`; 400 at `answers` unless `gradeSafetyTest(answers).passed`; 400 at `passedAt` beyond `MAX_CLOCK_AHEAD_MS`; then 201 `created`, 200 `existing`, 409 `id_in_use`. Response `safetyClearanceSchema`.
- `currentSafetyClearance(db, { userId; season }): Promise<{ season: number; passedAt: Date } | null>`: the newest clearance of that season with a version at least `minimumVersion`. `GET /api/me` answers it for `seasonOf(actor.now)` as `safetyClearance`.

- [ ] **Step 1: Write the failing tests.**

```ts
// rules.test.ts
test("round.start: members of the route's group and admins; others of the organization 403; outsiders and platform admins 404", ...);
test("round.start and drainCheck.record need this season's clearance, after the roles", () => {
  expect(decide({ ...actors.volunteer, safetyClearanceSeasons: [] }, start(cast.workingGroup, now))).toBe("safetyTest");
  expect(decide({ ...actors.coordinatorOtherOrganization, safetyClearanceSeasons: [] }, start(cast.workingGroup, now))).toBe("hidden");
});
test("the clearance counts for the season of the action, not of the arrival", () => {
  const sent = { ...actors.volunteer, safetyClearanceSeasons: [2026], now: new Date("2026-11-01T00:05:00+01:00") };
  expect(decide(sent, record(org, new Date("2026-10-31T23:55:00+01:00")))).toBe("allowed");
  expect(decide(sent, record(org, new Date("2026-11-01T00:01:00+01:00")))).toBe("safetyTest");
});
test("drainCheck.change, round.stop and round.view are the owner's only", ...);
test("drainCheck.list: coordinators, admins and platform admins; volunteers 403", ...);
test("every new permission needs no passkey", ...);
// safety-clearances.test.ts
test("everyone logged in may pass", () => expectStatuses(cast, { /* every member 201 */ anonymous: 401 }, (h) => post(fresh(), h)));
test("the same ID twice stores one clearance and answers 200 the second time", ...);
test("someone else's ID is 409 id_in_use", ...);
test("a wrong answer is 400 at answers; an old testVersion is 400 at testVersion", ...);
test("passedAt 6 minutes ahead is 400 at passedAt", ...);
// me.test.ts
test("me carries this season's clearance, and null for last season's", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/api/src/permissions apps/api/src/routes/safety-clearances.test.ts apps/api/src/routes/me.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Register `safetyClearanceRoutes` with `{ db }` in `app.ts`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Require this season's safety test for rounds and checks"`

---

### Task 5: Rounds

**Files:**

- Create: `packages/db/src/rounds.ts`, `apps/api/src/routes/rounds.ts`
- Modify: `packages/db/src/notifications.ts`, `packages/db/src/index.ts`, `apps/api/src/app.ts`
- Test: `packages/db/src/rounds.test.ts`, `apps/api/src/routes/rounds.test.ts`

**Interfaces:**

- `notifyRoundsChanged(tx, organizationId, transectId)` and (for Task 6) `notifyDrainChecksChanged(tx, organizationId, drainId)`.
- `getRoundTarget(db, transectId): Promise<{ organizationId; workingGroupId; kind: TransectKind } | null>`.
- `startRound(db, input: { id; userId; transectId; startedAt: Date; now: Date }): Promise<{ outcome: "created" | "existing"; round: RoundRecord } | { outcome: "id_in_use" | "transect_not_found" | "transect_not_walkable" }>`: under the per-user advisory lock (new lock class `7_310_003`), the stored row first; a running round of the same user is ended at its `last_activity_at` with `system` (and `rounds-changed` for it); insert with `last_activity_at = started_at`; `rounds-changed`. An inactive transect is accepted (design).
- `stopRound(db, { roundId; userId; endedAt: Date }): Promise<{ outcome: "stopped" | "unchanged"; round } | { outcome: "not_found" | "invalid_end" }>`: row lock; an ended round is `unchanged` with its first `ended_at`; `endedAt` before `started_at` is `invalid_end` (400 at `endedAt`).
- `getRoundDetail(db, roundId): Promise<RoundDetail & { userId } | null>`; `getRunningRound(db, userId)`.
- `closeIdleRounds(db, now: Date): Promise<number>`: one statement `update rounds set ended_at = last_activity_at, ended_by = 'system' where ended_at is null and last_activity_at < now - ROUND_IDLE_CLOSE_MS returning organization_id, transect_id`, and `rounds-changed` per distinct pair, in one transaction.
- Routes (all `requireActor`): `POST /api/rounds` (`startRound`): the stored round first (`existing` answers 200 without deciding: a resend never fails on a lost membership or clearance; 409 `id_in_use` for someone else's), else `getRoundTarget` (404 when missing), `authorize` `round.start` with `at: startedAt`, then 201; `transect_not_walkable` 409. `POST /api/rounds/{roundId}/stop` (`stopRound`): 404 unless `round.stop` allows; 200 with the round. `GET /api/rounds/{roundId}` (`getRound`, `round.view`, 404 otherwise). `GET /api/me/running-round` (`getRunningRound`).

- [ ] **Step 1: Write the failing tests.**

```ts
// rounds.test.ts (db)
test("a new start ends the earlier round at its last activity, by the system", ...);
test("starting the same ID twice is one round", ...);
test("stopping twice keeps the first endedAt", ...);
test("closeIdleRounds ends rounds idle over an hour at their last activity, and leaves the rest", ...); // fake now
test("closeIdleRounds sends rounds-changed once per transect", ...);
// rounds.test.ts (api), createCastDrains + createCastTransects, every cast member given a clearance
test("who may start a round on Rondje Noord", () =>
  expectStatuses(cast, { platformAdmin: 404, platformAdminUnconfirmed: 404, organizationAdmin: 201,
    organizationAdminUnconfirmed: 201, coordinator: 201, volunteer: 201, volunteerOtherGroup: 403,
    coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 },
    (h) => post("/rounds", { id: newId(), transectId: noord, startedAt: now() }, h)));
test("without this season's clearance the same members get safety_test_required", ...);
test("a resend answers the stored round even without a clearance now", ...);
test("a regular transect is 409 transect_not_walkable", ...); // insert kind 'regular' directly
test("only the owner may stop or read a round; others 404", ...);
test("startedAt 6 minutes ahead is 400 at startedAt", ...);
test("running-round answers the own running round with its route's name, or null", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/rounds.test.ts apps/api/src/routes/rounds.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Start, stop and close rounds"`

---

### Task 6: Drain checks and corrections

**Files:**

- Create: `packages/db/src/drain-checks.ts`, `apps/api/src/routes/drain-checks.ts`
- Modify: `packages/db/src/index.ts`, `apps/api/src/app.ts`
- Test: `packages/db/src/drain-checks.test.ts`, `apps/api/src/routes/drain-checks.test.ts`

**Interfaces:**

- `recordDrainCheck(db, input: CreateDrainCheckRequest & { userId; now: Date }): Promise<{ outcome: "created" | "existing"; check: DrainCheckRecord } | { outcome: "id_in_use" | "drain_not_found" | "round_unknown" | "round_not_own" | "drain_outside_round" }>`: per-user lock; stored row first; the drain (its organization); with `roundId`: a round that does not exist is `round_unknown`, another person's `round_not_own`, a drain of another organization than the round's `drain_outside_round`; inserts the check and its animals; a running round's `last_activity_at` becomes `greatest(last_activity_at, observed_at)`, a closed round is left closed; `drain-checks-changed`. Takes no drains lock: drains are never deleted.
- `getDrainCheckTarget(db, drainId): Promise<{ organizationId } | null>`.
- `changeDrainCheck(db, { checkId; userId; now; change: UpdateDrainCheckRequest }): Promise<{ outcome: "changed" | "unchanged"; check } | { outcome: "not_found" | "locked" } | { outcome: "invalid"; issues }>`: row lock; `deleted_at` set or another owner is `not_found`; `now - received_at > CHECK_CHANGE_WINDOW_MS` is `locked`; the present fields are merged over the stored content and the result checked with `drainCheckContentSchema` (`invalid`, 400 `invalid_request` with its issues, for example `outcome: "empty"` without `animals: []` on a check with animals); an equal result is `unchanged` (no `updated_at`, no event); else write the content (the animals only when `animals` was sent), `updated_at = now()`, event.
- `removeDrainCheck(db, { checkId; userId; now }): Promise<"removed" | "unchanged" | "not_found" | "locked">`: an already removed own check is `unchanged` (204 again, also after 24 hours); else as `changeDrainCheck`; sets `deleted_at`, `deleted_by`; event.
- `getOwnDrainCheck(db, { checkId; userId })` for `GET /api/drain-checks/{checkId}` (owner only; 404 otherwise, removed included).
- `toDrainCheck(record, now)`: `mayChangeUntil = received_at + CHECK_CHANGE_WINDOW_MS`, `changed`.
- Routes: `POST /api/drain-checks` (`recordDrainCheck`): stored first (200, 409 `id_in_use`), then `getDrainCheckTarget` (404), `authorize` `drainCheck.record` with `at: observedAt`, `observedAt` ahead check, then 201; `round_unknown` 409, `round_not_own` 400 at `roundId`, `drain_outside_round` 400 at `drainId`. `PATCH /api/drain-checks/{checkId}` (`changeDrainCheck`): 200, 404, 409 `check_locked`. `DELETE /api/drain-checks/{checkId}` (`removeDrainCheck`): 204, 404, 409. `GET /api/drain-checks/{checkId}` (`getDrainCheck`).

- [ ] **Step 1: Write the failing tests.**

```ts
test("who may record a check of T-1", () => expectStatuses(cast, { platformAdmin: 404, platformAdminUnconfirmed: 404,
  organizationAdmin: 201, organizationAdminUnconfirmed: 201, coordinator: 201, volunteer: 201, volunteerOtherGroup: 201,
  coordinatorOtherOrganization: 404, organizationAdminOtherOrganization: 404, applicant: 404, anonymous: 401 }, ...));
test("without a clearance: safety_test_required for the same members", ...);
test("the same check twice is one record; someone else's ID is 409", ...);
test("a resend answers the stored check even without a clearance now", ...);
test("an empty check is stored like any other, with no animals", ...);
test("a check for a round the server does not know is 409 round_unknown", ...);
test("a check after the system closed its round joins it and does not reopen it", ...);
test("a check in a running round moves its last activity forward, never back", ...);
test("PATCH changes only the fields it sends; twice changes nothing the second time", ...); // { note } alone keeps outcome and animals
test("a PATCH whose merged check breaks a rule is 400 at that field", ...); // { outcome: "empty" } on a check with animals: 400 at animals
test("PATCH after 24 hours is 409 check_locked; another person's check is 404", ...); // set received_at back in SQL
test("DELETE twice answers 204 twice; a removed check is 404 for GET and PATCH", ...);
test("observedAt 6 minutes ahead is 400 at observedAt", ...);
test("an animal with a species that does not exist is 400 at animals.0.speciesId", ...);
```

- [ ] **Step 2: Run.** `pnpm test packages/db/src/drain-checks.test.ts apps/api/src/routes/drain-checks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Record, change and remove drain checks"`

---

### Task 7: Check status, names, `GET /api/map` and the animal suggestions

**Files:**

- Create: `packages/db/src/check-status.ts`, `packages/db/src/check-people.ts`, `packages/db/src/animal-suggestions.ts`
- Modify: `packages/db/src/app-map.ts`, `apps/api/src/routes/app-map.ts`, `apps/api/src/routes/drain-checks.ts`
- Test: `packages/db/src/check-status.test.ts`, `check-people.test.ts`, `app-map.test.ts`, `apps/api/src/routes/app-map.test.ts`, `drain-checks.test.ts`

**Interfaces:**

- `drainCheckStats(db, { organizationIds: string[]; season: number }): Promise<Map<string, { lastCheckedAt: Date | null; lastAttempt: { observedAt; outcome; failureReason } | null; lastThreeOutcomes: DrainCheckOutcome[]; seasonCheckCount: number }>>`: one query, removed checks left out; `lastThreeOutcomes` by `observed_at desc, id desc` (a `row_number()` window). Used here and by the portal plan.
- `toDrainCheckStatus(stats | undefined, now): DrainCheckStatus` (`failedThreeTimes`: three outcomes, all `failed`).
- `sqlDrainIsDue(now: Date): SQL` in `check-status.ts`: the same rule as `drainStatusFor === "due"` on `(observed_at at time zone 'Europe/Amsterdam')::date`; the portal plan filters with it Built with `new QueryBuilder()` and operators; the `at time zone` part is a helper in `packages/db/src/sql/` (AGENTS.md, Backend).
- `check-people.ts`: `type CheckViewer = { userId; memberships: { workingGroupId; organizationId }[]; adminOfOrganizationIds: string[]; isPlatformAdmin: boolean }`; `loadCheckPeople(db, { organizationId; userIds }): Promise<Map<userId, { name; deleted: boolean; workingGroups: { id; name }[] (active groups of that organization, by name nl-NL); isAdmin: boolean }>>`; pure `describeCheckPerson(viewer: CheckViewer, organizationId, person): CheckPerson`: `deletedAccount`; `named` when the viewer is the person, a platform admin, an admin of the organization, or shares one of the person's groups; else `memberOf` the first group, else `organizationAdmin` when the person is an admin there, else `formerMember`. The route passes `effectiveActor(actor)` as the viewer, so an admin without a passkey confirmation sees what they see as a member (decided in planning).
- `getAppMap` input gains `userId`, `viewer: CheckViewer`, `now: Date`; each drain gets `checkStatus` and `ownChecks` (the person's not-removed checks of that drain with `received_at > now - 24 h`); each shown transect gets `checkStatus` from `routeStatusFor` over its drains' newest attempts (`lastAttempt.observedAt`) and `runningRounds` (every running round on it, oldest first, `person` by `describeCheckPerson`, `isOwn`). Read inside the same `repeatable read` transaction.
- `listAnimalSuggestions(db, organizationId): Promise<AnimalSuggestions>`: species and other names of the organization's not-removed checks, by count of checks desc, then species ID or name; `unknown` is not listed (the app puts "Onbekend" first itself).
- `GET /api/organizations/{organizationId}/animal-suggestions` (`getAnimalSuggestions`): `authorize(drain.view)`.

- [ ] **Step 1: Write the failing tests.**

```ts
test("drainCheckStats leaves removed checks out and counts this season only", ...);
test("a drain whose three newest attempts failed is failedThreeTimes; an empty check in between clears it", ...);
test("sqlDrainIsDue agrees with drainStatusFor at 23:59 and 00:01 Amsterdam, 6 and 7 days back", ...); // same rows, both sides
test("describeCheckPerson: fellow member and admin see the name; others see the group or Een beheerder", ...);
test("the map carries each drain's status and the person's own changeable checks only", ...);
test("a route with one stuck drain checked last night is recentlyChecked; a running round makes it beingWalked", ...);
test("the raw map answer names only fellow members", async () => {
  // volunteerOtherGroup starts a round on Stationsroute; organizationAdmin sees the name; volunteer (other group) gets
  // { kind: "memberOf", workingGroupName: "Cast Andere werkgroep" } and the body does not contain the person's name
});
test("animal suggestions are by use; other organizations' checks do not count", ...);
test("who may read the animal suggestions", () => expectStatuses(cast, { /* drain.view statuses */ }, ...));
```

- [ ] **Step 2: Run.** `pnpm test packages/db apps/api/src/routes/app-map.test.ts apps/api/src/routes/drain-checks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and remove the `// Filled in Task 7` defaults.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Derive check status and add it to the app's map"`

---

### Task 8: Closing idle rounds in the worker

**Files:**

- Create: `apps/worker/src/jobs/round-closing.ts`
- Modify: `apps/worker/src/start-worker.ts`, `apps/worker/src/main.test.ts` (if it lists queues)
- Test: `apps/worker/src/jobs/round-closing.test.ts`

**Interfaces:**

- `ROUND_CLOSING_QUEUE = "round-closing"`, `ROUND_CLOSING_QUEUE_OPTIONS = { deleteAfterSeconds: 60 * 60 }`; `registerRoundClosingJob(boss, { db, logger, now?: () => Date })`: `createQueue`, `updateQueue`, `schedule(ROUND_CLOSING_QUEUE, "*/5 * * * *", null, { tz: "Europe/Amsterdam" })`, `work` calling `closeIdleRounds(db, now())` inside `runJobInSpan`, logging `{ closed }` at `info` only when it closed something; an error is logged at `error` and rethrown.

- [ ] **Step 1: Write the failing test** (against a test database and pg-boss, as `heartbeat.test.ts`): a round idle for 61 minutes is closed by one run of the handler with a fake `now`; one idle for 59 minutes stays running; a check arriving afterwards joins the closed round (through `recordDrainCheck`).
- [ ] **Step 2: Run.** `pnpm test apps/worker`. Expected: FAIL.
- [ ] **Step 3: Implement** and register it in `startWorker` after the drain import jobs.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Close rounds idle for an hour"`

---

### Task 9: Status texts and the status chip

**Files:**

- Create: `packages/ui/src/lib/drain-checks.ts`, `packages/ui/src/components/drain-check/status-chip.tsx`, `status-chip.stories.tsx`
- Modify: `packages/ui/src/index.ts`, the reference images
- Test: `packages/ui/src/lib/drain-checks.test.ts`, `packages/ui/src/components/drain-check/status-chip.test.tsx`

**Interfaces** (used by the app's round plan and the portal plan; Dutch texts from the design):

- `drainStatusLabel(status: DrainStatus)` and `routeStatusLabel(status: RouteStatus)`: `Net gecontroleerd`, `Kan weer`, `Aan de beurt`, `Wordt nu gelopen`.
- `failureReasonLabel(reason: FailureReason)`: `Auto op de put`, `Rooster zit vast`, `Te druk verkeer`, `Vol water of blad`, `Anders`.
- `ageText(at: string, now: Date)`: `vandaag`, `gisteren`, `{n} dagen geleden` (by `amsterdamDaysBetween`); `lastCheckText(at: string | null, now: Date)`: `Laatste controle {ageText}`, or `Nog niet gecontroleerd`.
- `lastAttemptText(status: DrainCheckStatus, now: Date): string | null`: `Laatste poging: niet gelukt ({reden}), {ageText}` when the newest attempt failed and is newer than `lastCheckedAt`, else null.
- `checkResultText(check: Pick<DrainCheck, "outcome" | "failureReason" | "animals">)`: `Leeg`; `{n} levend, {m} dood` (one part when the other is 0); `Niet gelukt: {reden in lower case}`.
- `checkPersonText(person: CheckPerson)`: the name, `Een lid van {werkgroep}`, `Een beheerder`, `Voormalig lid`, `Verwijderd account`.
- `StatusChip({ status: DrainStatus | RouteStatus })`: a chip with the label; `due` stands out (the brand red), `beingWalked` blue, the others grey.

- [ ] **Step 1: Write the failing tests:** each label; `ageText` at 23:59 and 00:01 Amsterdam and across the change to winter time; `lastAttemptText` null when a later check succeeded; `checkResultText` for the four shapes; the chip's accessible text.
- [ ] **Step 2: Run.** `pnpm test packages/ui/src/lib/drain-checks.test.ts packages/ui/src/components/drain-check`. Expected: FAIL.
- [ ] **Step 3: Implement** with the story `StatusChip` showing all four.
- [ ] **Step 4: Run.** `pnpm screenshots:update`, then `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the status texts and the status chip"`

---

### Task 10: Seed, client hooks, live updates, agent guides, pull request

**Files:**

- Create: `packages/db/src/seed-drain-checks.ts`, `packages/api-client/src/drain-checks.ts`
- Modify: `packages/db/src/seed.ts`, `packages/api-client/src/access-live-updates.ts`, `packages/api-client/src/index.ts`, `packages/api-client/openapi.json` and `src/generated/**` (by `pnpm api:generate`), `AGENTS.md`, `docs/agents/permissions.md`, `docs/agents/testing.md`
- Create: `docs/agents/drain-checks.md`
- Test: `packages/db/src/seed-drain-checks.test.ts`, `packages/api-client/src/drain-checks.test.tsx`, `access-live-updates.test.tsx`

**Interfaces:**

- `seedDrainChecks(db, { organizationId; now: Date })`: does nothing when the organization has a round or a check. Through `recordSafetyClearance`, `startRound`, `recordDrainCheck`, `stopRound` with IDs from `uuid` v7: clearances for `vrijwilliger@example.test` and `coordinator@example.test` for `seasonOf(now)`; a finished round on `Rondje Noord` by the volunteer yesterday 21:00 Amsterdam (`net gecontroleerd`): one `empty`, one `animals` with gewone pad 2 alive, 1 dead and other `muis` 1 dead, the rest `empty` except one drain `failed` `grate_stuck`; that drain also gets failed attempts 3 and 5 days ago, so it is "3x niet gelukt"; a finished round on `Stationsroute` by `coordinator-zuid@example.test` 9 days ago (`aan de beurt`; give that coordinator a clearance for that moment's season). Run from `seed` after `seedTransects`.
- `packages/api-client/src/drain-checks.ts`: `useRound(roundId)`, `useRunningRound()`, `useDrainCheck(checkId)`, `useAnimalSuggestions(organizationId)`, `usePassSafetyTest({ onPassed })` (a mutation over the generated `passSafetyTest`; on success it refetches me); `refetchRounds(queryClient)` (round detail and running round queries) and `refetchDrainCheck(queryClient, checkId?)`; all skip a query that `waitsForPasskey`.
- `useAccessLiveUpdates`: `rounds-changed` and `drain-checks-changed` refetch the app map, the drains and transects of the organization (`refetchDrains`, `refetchTransects`) and the rounds; every (re)open refetches the rounds too.

- [ ] **Step 1: Write the failing tests.** The seed test: after `seed` on an empty database, `Rondje Noord`'s map status is `recentlyChecked`, `Stationsroute`'s `due`, one drain `failedThreeTimes`, both people have a current clearance; a second run adds nothing. The hook tests: `useRunningRound` loads; `rounds-changed` refetches the app map and the running round.
- [ ] **Step 2: Run.** `pnpm test packages/db/src/seed-drain-checks.test.ts packages/api-client`. Expected: FAIL.
- [ ] **Step 3: Implement**, then `pnpm api:generate`.
- [ ] **Step 4: AGENTS.md and the topic guides** (progress is not recorded there: GitHub is the source of truth).
  - `AGENTS.md`, "Data integrity", "Corrections keep history": add "Exception: a person's own drain check is changed in place within 24 hours, without earlier versions (slice 4 design, "Corrections")."
  - `AGENTS.md`, Glossary: the six rows of the design's "Glossary additions".
  - `AGENTS.md`, "Topic guides": a row for `docs/agents/drain-checks.md` ("Rounds, drain checks, the safety test, check status, the field queue").
  - `docs/agents/permissions.md`, "The permission module" (and `AGENTS.md`, "Permissions in code", where it lists permissions): the six permissions, `round.view`, `Decision` `safetyTest` and 403 `safety_test_required` (checked against the season of the action, `at`), `fieldRelationTo`.
  - A new guide `docs/agents/drain-checks.md`, in the form of the other guides, section "## Rounds and drain checks": the design's path; the tables and functions; the write rules (stored ID first, then permission; `round_unknown`; a check after closing; corrections in 24 hours; removal); check status from `packages/contracts/src/check-status.ts`; whose name shows (`describeCheckPerson`, `effectiveActor`); the worker's `round-closing`; the seed.
  - `docs/agents/testing.md`, "Seed data": the seeded rounds, checks and clearances; "Permission tests": `expectStatuses` takes `"safety_test_required"`.
- [ ] **Step 5: Run.** `pnpm format && pnpm check`, then `pnpm dev` once and `pnpm db:seed` on the workspace database. Expected: PASS, and the seed runs twice without error.
- [ ] **Step 6: Commit, push, open the pull request** "Drain checks on the server: safety clearance, rounds, checks and status (slice 4)", whose body lists "What the later plans build on" and ends with the line your session's instructions give.

## What the later plans build on

- **Contracts** (`@padvinder/contracts`): `seasonOf`, `seasonBounds`, `amsterdamDate`, `amsterdamDaysBetween`; `DRAIN_RECHECK_DAYS`, `DRAIN_DUE_DAYS`, `CHECK_CHANGE_WINDOW_MS`, `ROUND_IDLE_CLOSE_MS`, `FAILED_ATTEMPTS_FLAG`; `drainStatusFor`, `routeStatusFor`, `DrainStatus`, `RouteStatus`; `SAFETY_TEST`, `gradeSafetyTest`, `isClearanceCurrent`; `officialSpeciesIds`; the schemas and types `CreateDrainCheckRequest`, `UpdateDrainCheckRequest`, `DrainCheck`, `DrainCheckAnimal`, `DrainCheckOutcome`, `FailureReason`, `normalizeOtherAnimalName`, `CheckPerson`, `DrainCheckStatus`, `AnimalSuggestions`, `StartRoundRequest`, `StopRoundRequest`, `Round`, `RoundDetail`, `RoundDrain`, `RunningRoundResponse`, `RunningRoundOnRoute`, `PassSafetyTestRequest`, `SafetyClearance`; `MeResponse.safetyClearance`; `AppMapDrain.checkStatus`, `.ownChecks`, `AppMapTransect.checkStatus`, `.runningRounds`.
- **Endpoints** (operationIds): `POST /api/safety-clearances` (`passSafetyTest`), `POST /api/rounds` (`startRound`), `POST /api/rounds/{roundId}/stop` (`stopRound`), `GET /api/rounds/{roundId}` (`getRound`), `GET /api/me/running-round` (`getRunningRound`), `POST /api/drain-checks` (`recordDrainCheck`), `PATCH /api/drain-checks/{checkId}` (`changeDrainCheck`), `DELETE /api/drain-checks/{checkId}` (`removeDrainCheck`), `GET /api/drain-checks/{checkId}` (`getDrainCheck`), `GET /api/organizations/{organizationId}/animal-suggestions` (`getAnimalSuggestions`).
- **Answers the queue sorts by** (plan 2): 201/200/204 done; 409 `round_unknown`, 408, 429, 5xx retry; 401 keep; every other 4xx refused, among them 403 `safety_test_required`, 409 `check_locked`, 409 `id_in_use`, 404, 400 `invalid_request`, 409 `transect_not_walkable`.
- **Client** (`@padvinder/api-client`): `useRound`, `useRunningRound`, `useDrainCheck`, `useAnimalSuggestions`, `usePassSafetyTest`, `refetchRounds`, `refetchDrainCheck`; `useAppMap` carries the new fields.
- **Events:** `rounds-changed` `{ organizationId, transectId }`, `drain-checks-changed` `{ organizationId, drainId }`, already handled in `useAccessLiveUpdates`.
- **UI** (`@padvinder/ui`, Task 9): `StatusChip`, `drainStatusLabel`, `routeStatusLabel`, `failureReasonLabel`, `ageText`, `lastCheckText`, `lastAttemptText`, `checkResultText`, `checkPersonText`.
- **For the portal** (`packages/db`): `drainCheckStats`, `toDrainCheckStatus`, `sqlDrainIsDue`, `loadCheckPeople`, `describeCheckPerson`, `CheckViewer`; the permission `drainCheck.list`.
- **Seed:** `Rondje Noord` recently checked, `Stationsroute` due, one drain "3x niet gelukt", clearances for `vrijwilliger@example.test` and `coordinator@example.test`.

## Deploy

One migration (four new tables, nothing changed), run by the deploy before the restart. The worker registers `round-closing` on start. No environment variable, no new dependency. An open app of 3b ignores the new map fields.

## Decisions made while planning

1. **The stored record answers before any permission or clearance is decided** on every `POST`, so a resend of a check made before the season turned, or before the person left their group, never turns into a refusal.
2. **The clearance is part of `Access`** (`safetyClearanceSeasons`), so `decide` stays pure and the rule holds on every request. It is checked against the season of the action (`startedAt`, `observedAt`), decided by the maintainer on 3 December 2026.
3. **`Decision` gains `safetyTest`** instead of reusing `forbidden`, so `authorize` can answer the code `safety_test_required`.
4. **`round.view` and `GET /api/drain-checks/{checkId}`** are added (the owner only), so the round and edit screens survive a reload.
5. **A check's round must be the person's own** (400 otherwise), and the drain of a round check must be of the round's organization.
6. **Status is computed in TypeScript from one aggregate query,** with the same pure functions the app uses; only the `due` filter is SQL, pinned to the TypeScript rule.
7. **Names follow `effectiveActor`:** an admin without a passkey confirmation sees names as a member would. No `passkeyReveals` for names.
8. **`unknown` is not in the animal suggestions:** the app always shows "Onbekend" first.
9. **The safety test's server check needs `testVersion === SAFETY_TEST.version`;** an older app meets the minimum app version first.
10. **`PATCH /api/drain-checks/{checkId}` takes any subset of the content fields** (`AGENTS.md`'s rule, the maintainer on 3 December 2026); the rules on outcome, reason and animals are checked on the merged check.
11. **The status texts and `StatusChip` are built here** (Task 9), so the portal plan needs only this plan and can be built beside the app plans (the maintainer, 3 December 2026).

## Deviations

Recorded while building. One line each: what, and why.

3 December 2026:

- `POST /api/safety-clearances` answers a stored ID (200 own, 409 other) before checking `testVersion`, `answers` and `passedAt`, so a resend never turns into a refusal (decision 1); `findSafetyClearance` was added for it.
- One shared `isUniqueViolation(error, constraintName?)` in `packages/db/src/unique-violation.ts` replaces the copies in `admin.ts` and `membership-requests.ts`, so the new writes do not add more copies.
- Lock classes: rounds and drain checks share `7_310_003` per user, so a person's start and checks serialize (for `last_activity_at`); clearances use `7_310_004`.
- `selectDrainChecks` and `toDrainCheck` were made in Task 5, because the round detail needs them; `toDrainCheck(record)` has no `now` parameter, because nothing in a `DrainCheck` depends on it.
- `otherAnimalNameSchema` normalizes with `.overwrite` instead of `.transform`: Zod's encode refused the one-way transform, so any answer holding an `other` animal failed with 500.
- An unknown species is refused (400 at `animals.{i}.speciesId`) by the route before `recordDrainCheck`, and inside `changeDrainCheck`; a switched-off species is accepted, because a phone may hold the old list.
- A `POST /api/drain-checks` resend of one's own removed check answers 200 with the stored check, so the queue treats it as done.
- `routeStatusFor` answers `decidingAttemptAt: null` while a round runs, because the running round decides the status, not an attempt.
- The raw-names map test uses `organizationAdminUnconfirmed` as the viewer, because `volunteer` never sees Stationsroute.
- `drainCheckStats.seasonCheckCount` counts every not-removed check of the season, failed attempts included, because a putcontrole includes "failed"; the portal plan may decide otherwise.
- A new start ends whichever round of the person is running, by arrival, even if the new round's `startedAt` is earlier, so one running round per person always holds.
- `DELETED_ACCOUNT_NAME` moved from `packages/db` to `packages/contracts` (`person-names.ts`, re-exported by `@padvinder/db`), beside a new `FORMER_MEMBER_NAME`, so `checkPersonText` and the audit log's texts in `packages/ui` use the same constants.
- `packages/db` gained a dependency on `uuid` (`^14.0.3`, already used by `apps/api` and `apps/mobile`), because the brief has `seedDrainChecks` make its IDs with `uuid` v7; neither server bundle includes the seed.
- `seedDrainChecks` gives each person a clearance for every season their seeded actions fall in (so `vrijwilliger@example.test`'s failed attempts 3 and 5 days ago are covered just after 1 November too), passed an hour before their first action of that season; each seeded write arrives at its own moment (`now` is the action time), so the checks look like ones sent with a good connection.
- After review by the maintainer: queries, schema checks, index conditions and tests use Drizzle's query builder and operators instead of ``sql`…` `` (rule added to `AGENTS.md`, "Backend"); `sql` stays only for the window function and `filter` aggregates of `drainCheckStats`, the Amsterdam date in `sqlDrainIsDue`, collations, advisory locks and the `uuidv7()` default. The animal suggestions now break ties by species ID, then by other name, instead of by one text of both.
- After review by the maintainer: one `assertNotAhead` (`apps/api/src/clock.ts`) checks the phone's clock in every field route, always after `authorize` and before the content checks.
