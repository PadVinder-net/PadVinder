# The App's Kept Log and Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build part 3 of "Order of work" in the export and backup design: the app keeps a copy of every field write the server accepted (and of a passed safety test) for 14 days, and sends the copies again, once, when `GET /api/me` reports a new restore, visible in the connection bar.

**Architecture:** The field queue's IndexedDB database gets version 2 with two new object stores: `sent` (the kept log, its own record format 1) and `restore-markers` (per account, the last `dataRestore.id` seen). The queue moves an item from `items` to `sent` in one transaction after a 2xx, with the server's `Date` as the answer time. A replay module, separate from the queue's loop, shares the queue's `send`, its Web Lock and `classifyAnswer`, never writes to `items`, and stores the new marker only after a whole replay. `FieldQueueProvider` starts it and exposes its progress to the connection bar.

**Tech Stack:** The existing app stack (`idb` 8.0.4, `fake-indexeddb` 6.2.8 in tests, TanStack Query, Playwright).

**Spec:** `docs/superpowers/specs/2026-12-05-export-and-backup-design.md`, "Phones resend after a restore" ("In the app") and "Tests" (the app). Read it, `AGENTS.md` in full, and `docs/agents/drain-checks.md` ("The field queue", "The safety test in the app", "The round in the app"), `frontend.md` and `testing.md` before any task.

**This is plan 3 of 3. Starts after** slice 4's app work is merged (#84, merged; #85, "The round in the app", open when this plan was written: read `main` when you start, and stop and ask if `ownRunningRound` or `FieldQueueValue.loaded` are not there). **Builds on** plan 2, `docs/superpowers/plans/2026-12-06-restore.md`: `dataRestore: { id, backupTakenAt } | null` in `GET /api/me` (treat a missing field as `null`), and `pnpm admin mark-restored --backup-taken-at <ISO>`.

## What was looked up

On 6 December 2026, in the repository at `87e9244` (#84) and on the branch of #85 (`martijnthe/app-round`, `origin`):

- **Taken from #84** (`apps/mobile/src/lib/field-queue/`): `FIELD_QUEUE_DB = "padvinder-field-queue"`, `FIELD_QUEUE_DB_VERSION = 1`, store `items` (key `id`, index `byAccount` on `[accountId, id]`), `FieldQueueItem` format 1 with `request: { method, path, body }`, `accountId`, `queuedAt`, `kind` (`round.start`, `round.stop`, `drainCheck.create`, `drainCheck.change`, `drainCheck.remove`); `openFieldQueueStore()` with its reconnect rule; `createFieldQueue(deps)` whose `run()` deletes an item on `done` (`store.delete(next.id)`), `deps.send(request): Promise<{ status, code }>`, the lock `padvinder-field-queue` taken with `ifAvailable`; `classifyAnswer(status, code)`; `FieldQueueProvider` (`send` through `requestApi` with a 20 s timeout) mounted by `AuthGate` with `key={me.data.user.id}`, `SafetyGateProvider` inside it; `ConnectionBar` and `connectionBarText(counts)` in `packages/ui/src/components/field/connection-bar.tsx`, fed by `RootLayout` (`apps/mobile/src/components/root-layout.tsx`) with `isCheck`.
- **Taken from #85:** `ownRunningRound(round, items)` (`apps/mobile/src/screens/round/use-reopen-running-round.ts`), the person's running round from the server's `GET /api/me/running-round` (`{ round: … | null }`) and the queue; `FieldQueueValue.loaded`; `knownChecks` reads only the queue's `items`, so the kept log does not change what screens show.
- **The safety test** is sent by `usePassSafetyTest` (`packages/api-client/src/drain-checks.ts`) through the generated `passSafetyTest` (`POST /api/safety-clearances`), not through the queue; `SafetyTestFlow` (`apps/mobile/src/safety/safety-test-flow.tsx`) makes the clearance's ID and `passedAt` at the first tap. The generated call returns `{ data, response }`.
- **The answer's time:** the API is on the app's origin, so the `Date` response header is readable from `fetch` (it is not a CORS-safelisted header, but no CORS applies). Node's HTTP server sets `Date` on every answer; resolution is one second, far below the 10-minute window.

## Calls made where the design left a choice

1. **Store names and record:** object store `sent`, key `id` (the queue item's ID; the clearance's own ID for a clearance), index `byAccount` on `[accountId, id]`; record `SentCopy` format 1: `{ id, format: 1, accountId, kind: FieldWriteKind | "safetyClearance.pass", request, queuedAt, answeredAt }`. Object store `restore-markers`, key `accountId`: `{ accountId, dataRestoreId: string | null }`. Database version 2; the upgrade only adds stores, so an open tab on version 1 is asked to close (`blocking`, as today).
2. **No `Date` header** (should not happen): the copy takes the phone's time; documented as a known gap in `drain-checks.md`.
3. **Order of a replay:** by `queuedAt`, then `id`.
4. **When the replay waits:** while `ownRunningRound(serverRound, queueItems)` is not `null`; it looks again when the app comes to the front, when the connection is back, when `me` changes and after the queue sends a `round.stop`. No timer of its own.
5. **The bar during a replay:** "Versturen…" (offline: "Offline") with the subtitle "{n} controles opnieuw versturen" / "1 controle opnieuw versturen", counting copies of kind `drainCheck.*` still to send; with no checks among them, no subtitle. Refused items of the queue still win the bar, as today. The replay subtitle wins over "nog te versturen" while a replay runs (the queue waits for the lock then).
6. **Report of refused replays:** one `captureHandledError(new ReplayRefusedError(count, codes))` per replay run, message `Replay after a restore: <count> refused (<code> ×<n>, …)`, codes only.

## Global Constraints

- `AGENTS.md` and its topic guides apply in full; Dutch with "je", sentence case; `pnpm check` before every commit; stories with reference images from `pnpm screenshots:update`; commit messages in English, ending with the co-author line your session's instructions give.
- **The queue's behavior and tests stay as slice 4 built them:** `items` is still "what is waiting"; the count "{n} controles nog te versturen", the sender and the refused sheet read only `items`. The replay never writes to `items`.
- **The queue's storage rule:** a new format adds a version; `FieldQueueItem` format 1 is not changed.
- **A copy belongs to one account:** only the logged-in account's copies are replayed, counted or pruned; logging out keeps them.
- **Exact values from the design:** keep copies 14 days after their answer, removed at start and after each send; replay copies answered after `backupTakenAt` minus 10 minutes (server times on both sides); requests unchanged (original `observedAt`, `startedAt`); the marker is stored only after the whole replay; the first sight of a marker (or `null`) stores it and replays nothing.
- **Nothing of a request's content** goes to Sentry, a log or a breadcrumb.

Dutch texts (from the design):

| Where                | Text                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Bar, replay, online  | `Versturen…`; subtitle `1 controle opnieuw versturen` / `{n} controles opnieuw versturen` |
| Bar, replay, offline | `Offline` with the same subtitle                                                          |

## For the maintainer

Nothing before the merge. After the deploy, on staging: record a few checks on a phone, then restore staging's newest nightly backup by the runbook (or run `mark-restored` alone with a time before those checks) and open the app: the bar shows "controles opnieuw versturen" and the checks are back once each. Record it under "Verification" in `infra/alwaysdata/README.md`.

## Review Focus

1. **The app is closed in the middle of a replay.** Expected: the marker is not stored; the next start replays again, and the server's idempotency keeps every check once. Pinned in Task 3 (`a cut-short replay runs again`).
2. **A person logs in as another account on the same phone after a restore.** Expected: only that account's copies are replayed; the other's stay, with their own marker. Pinned in Task 3.
3. **A replayed change of a check meets `check_locked`, or a membership the restore took away.** Expected: never in the refused sheet, never in `items`; one Sentry report per replay with counts and codes. Pinned in Task 3.
4. **A version-1 database with waiting items is opened by the new app.** Expected: the upgrade keeps every item and adds the two stores; sending goes on. Pinned in Task 1 (`upgrading from version 1 keeps the items`).
5. **A safety clearance passed after the backup, then a round.** Expected: the clearance is replayed before the round start (its `queuedAt` is earlier). Pinned in Task 3 (order test with a clearance copy).

---

### Task 1: The kept log in the store, and the queue moving items into it

**Files:**

- Modify: `apps/mobile/src/lib/field-queue/queue-item.ts` (version 2, `SentCopy`, `RestoreMarker`), `queue-store.ts`, `queue-store.test.ts`, `field-queue.ts`, `field-queue.test.ts`, `field-queue-provider.tsx` (`send` returns `answeredAt`)

**Interfaces:**

- Produces: `FIELD_QUEUE_DB_VERSION = 2`; `KEEP_SENT_DAYS = 14`; `type SentCopy = { id: string; format: 1; accountId: string; kind: FieldWriteKind | "safetyClearance.pass"; request: FieldQueueItem["request"]; queuedAt: string; answeredAt: string }`; `type RestoreMarker = { accountId: string; dataRestoreId: string | null }`.
- Produces on `FieldQueueStore`: `complete(itemId: string, answeredAt: string): Promise<void>` (one transaction over `items` and `sent`: read the item, delete it, put its copy; a missing item does nothing); `keep(copy: SentCopy): Promise<void>`; `listSent(accountId: string): Promise<SentCopy[]>`; `pruneSent(accountId: string, before: Date): Promise<number>`; `getMarker(accountId: string): Promise<RestoreMarker | undefined>`; `putMarker(marker: RestoreMarker): Promise<void>`.
- Changes: `FieldQueueDeps.send` resolves `{ status, code, answeredAt: string | null }` (ISO 8601 from the `Date` header); on `done` the queue calls `store.complete(next.id, answeredAt ?? new Date().toISOString())`, then prunes the account's copies older than 14 days.

- [ ] **Step 1: Write the failing tests**

- `queue-store.test.ts`: `upgrading from version 1 keeps the items` (open version 1 with `idb` as #84 did, put two items, close, open the store: both items listed, `listSent` empty); `complete moves an item in one transaction` (after `complete`, `get` is `undefined` and `listSent` has the copy with the item's `request`, `queuedAt`, `kind` and the given `answeredAt`); `copies are per account`; `pruneSent removes copies answered before the time` and returns the count; markers round-trip per account.
- `field-queue.test.ts`: `a 2xx keeps a copy with the server's time` (fake `send` answers `{ status: 201, code: null, answeredAt: "2027-03-12T20:15:00.000Z" }`); a refused item makes no copy; the existing tests pass unchanged except where they read `send`'s answer type.

- [ ] **Step 2: Run and see them fail**

Run: `pnpm test apps/mobile/src/lib/field-queue`
Expected: FAIL.

- [ ] **Step 3: Implement**. The upgrade callback switches on `oldVersion`: below 1 makes `items`, below 2 makes `sent` and `restore-markers`. In the provider's `send`, `answeredAt` is `new Date(response.headers.get("date")).toISOString()` when the header parses, else `null`.

- [ ] **Step 4: Run and see them pass**, then commit

```bash
git add apps/mobile/src/lib/field-queue
git commit -m "Keep a copy of every field write the server accepted, for 14 days"
```

### Task 2: The passed safety test goes into the kept log

**Files:**

- Modify: `packages/api-client/src/drain-checks.ts` (`usePassSafetyTest` option `onSent`), its test
- Modify: `apps/mobile/src/lib/field-queue/field-queue-provider.tsx` (value `keep(copy)`), `apps/mobile/src/safety/safety-test-flow.tsx`, its test
- Create: `apps/mobile/src/lib/field-queue/sent-copies.ts` (`clearanceCopy`)

**Interfaces:**

- Produces: `usePassSafetyTest({ onPassed?, onSent?(sent: { body: PassSafetyTestRequestInput; answeredAt: string | null }): void })`, `onSent` called after a 2xx before `onPassed`; `FieldQueueValue.keep(copy: SentCopy): Promise<void>` (rejects outside a provider); `clearanceCopy(accountId: string, body: PassSafetyTestRequestInput, queuedAt: string, answeredAt: string | null): SentCopy` with `kind: "safetyClearance.pass"`, `id` the clearance's ID, `request: { method: "POST", path: "/api/safety-clearances", body }`.

- [ ] **Step 1: Write the failing tests**: a passed test writes one copy whose `id` is the clearance's ID, `queuedAt` the first tap's time (`passedAt`), `answeredAt` the response's `Date`; a refused or offline pass writes none; a resend after a timeout writes one copy (same key).
- [ ] **Step 2: Run and see them fail**

Run: `pnpm test apps/mobile/src/safety packages/api-client`
Expected: FAIL.

- [ ] **Step 3: Implement**; a failing `keep` goes to `captureHandledError` and never blocks the pass.
- [ ] **Step 4: Run and see them pass**, then commit

```bash
git add apps/mobile packages/api-client
git commit -m "Keep a copy of a passed safety test"
```

### Task 3: The replay

**Files:**

- Create: `apps/mobile/src/lib/field-queue/replay.ts`, `replay.test.ts`
- Modify: `apps/mobile/src/lib/field-queue/field-queue.ts` (export `LOCK_NAME` and `nextDelayMs` for reuse; no change to `run`)

**Interfaces:**

- Produces: `REPLAY_WINDOW_MS = 10 * 60_000`; `decideReplay(marker: RestoreMarker | undefined, dataRestore: { id: string; backupTakenAt: string } | null): { kind: "store" } | { kind: "none" } | { kind: "replay"; since: Date }` (no marker: `store`; same ID: `none`; new non-null ID: `replay` from `backupTakenAt` minus 10 minutes; a new `null`: `store`); `copiesToReplay(copies: SentCopy[], since: Date): SentCopy[]` (answered after `since`, ordered by `queuedAt`, then `id`); `createReplay(deps: ReplayDeps): Replay` with `type ReplayDeps = { store: FieldQueueStore; send: FieldQueueDeps["send"]; locks?: LockManager; runningRound(): Promise<boolean>; report(error: Error): void; onProgress(progress: { checksLeft: number } | null): void; onLoggedOut(): void }` and `type Replay = { run(accountId: string, dataRestore: { id: string; backupTakenAt: string } | null): Promise<"stored" | "nothing" | "waiting" | "done" | "interrupted"> }`; `class ReplayRefusedError extends Error`.

- [ ] **Step 1: Write the failing tests** (`fake-indexeddb`, a fake `send`)

- `decideReplay`: first sight stores only (also for `null`); the same ID does nothing; a new ID replays from `backupTakenAt` minus 10 minutes.
- `replays in order only what was answered after the window`: copies answered at `backupTakenAt` − 11 min, − 9 min and + 1 h, plus a clearance copy queued before a round start; `send` sees the − 9 min and + 1 h copies and the clearance before the start, each request unchanged (`deepEqual` with the stored `request`); the marker is stored after the last.
- `a running round makes it wait`: `runningRound` resolves `true`; nothing sent, marker unchanged, result `waiting`.
- `a cut-short replay runs again`: `send` fails on the network at the second copy; result `interrupted`, marker unchanged; a second `run` sends from the first copy again and stores the marker.
- `refused replays are reported once and never queued`: two answers 409 `check_locked`, one 403 `not_allowed`; one `report` call with a `ReplayRefusedError` whose message is `Replay after a restore: 3 refused (check_locked ×2, not_allowed ×1)` and no request content; `store.list(accountId)` (the queue) unchanged; the marker is stored.
- `only the account's copies`: another account's copies are neither sent nor counted, and keep their own marker.
- `a 401 stops and asks for the login`: `onLoggedOut` called, marker unchanged.
- `progress counts checks only`: `onProgress` reports `checksLeft` counting `drainCheck.*` copies still to send, then `null` when done.
- `holds the queue's lock`: with a fake `LockManager`, the replay requests `padvinder-field-queue` (not `ifAvailable`, so it waits for a run of the queue to end).

- [ ] **Step 2: Run and see them fail**

Run: `pnpm test apps/mobile/src/lib/field-queue/replay.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** `createReplay`: read the marker, `decideReplay`; for `store` put the marker and return; check `runningRound()`; take the lock; send each copy from `copiesToReplay` through `deps.send`, sorting each answer with `classifyAnswer`: `done` and `refused` go on (refused are counted by code), `retry` and a network error end the run as `interrupted`, `loggedOut` calls `onLoggedOut` and ends it; after the last copy report the refused once, put the marker, `onProgress(null)`.

- [ ] **Step 4: Run and see them pass**, then commit

```bash
git add apps/mobile/src/lib/field-queue
git commit -m "Replay the kept copies once after a restore"
```

### Task 4: The provider starts the replay, and the bar shows it

**Files:**

- Modify: `apps/mobile/src/auth/auth-gate.tsx` (pass `dataRestore={me.data.dataRestore ?? null}`), `apps/mobile/src/lib/field-queue/field-queue-provider.tsx`, `field-queue-provider.test.tsx`
- Modify: `packages/ui/src/components/field/connection-bar.tsx`, `connection-bar.test.tsx`, `connection-bar.stories.tsx` (+ reference images via `pnpm screenshots:update`)
- Modify: `apps/mobile/src/components/root-layout.tsx`

**Interfaces:**

- Consumes: `createReplay` (Task 3), `ownRunningRound` (#85), `requestApi`.
- Produces: `FieldQueueProvider` prop `dataRestore: { id: string; backupTakenAt: string } | null`; `FieldQueueValue.replay: { checksLeft: number } | null`; `ConnectionBarCounts` gains `replaying: boolean` and `replayCheckCount: number`.

- [ ] **Step 1: Write the failing tests**

- `connection-bar.test.tsx`: `replaying` online with 3 checks gives `Versturen…` and `3 controles opnieuw versturen`; 1 gives `1 controle opnieuw versturen`; offline gives `Offline` with the same subtitle; replaying with 0 checks gives `Versturen…` without subtitle; a refused check still wins; not replaying is unchanged (existing cases).
- `field-queue-provider.test.tsx`: mounting with a `dataRestore` the phone has not seen before stores it and sends nothing; changing the prop to a new ID replays (fake fetch sees the kept requests) while `replay` reports `checksLeft`, then `null`; the copies older than 14 days are pruned on mount; with a running round from `GET /api/me/running-round`, nothing is replayed until the round's stop has been sent.
- A story `ConnectionBar` "Replaying" (online, 3 checks) and "Replaying offline".

- [ ] **Step 2: Run and see them fail**

Run: `pnpm test packages/ui/src/components/field apps/mobile/src/lib/field-queue`
Expected: FAIL.

- [ ] **Step 3: Implement.** The provider makes one `createReplay` per store with the same `send` and `navigator.locks`; `runningRound` asks `GET /api/me/running-round` through `requestApi` and applies `ownRunningRound` with the store's items; it calls `replay.run(accountId, dataRestore)` on mount, when `dataRestore?.id` changes, when the app becomes visible, when the connection is back, and in `onDone` after a `round.stop`; a run in progress is joined, not started twice; failures go to `captureHandledError`. `RootLayout` passes `replaying={replay !== null}` and `replayCheckCount={replay?.checksLeft ?? 0}`.

- [ ] **Step 4: Run, `pnpm screenshots:update`, and see them pass**, then commit

```bash
git add apps/mobile packages/ui
git commit -m "Start the replay from the app and show it in the connection bar"
```

### Task 5: The whole flow in Playwright, and the documentation

**Files:**

- Create: `e2e/mobile-restore-replay.spec.ts`
- Modify: `e2e/helpers/database.ts` (a helper that deletes drain checks by ID, for this test only), `docs/agents/drain-checks.md` (a section "Replay after a restore"), `docs/agents/backups.md` (a line pointing to it)

**Interfaces:**

- Consumes: `runAdmin` (`e2e/helpers/admin.ts`), the round helpers of `e2e/mobile-round.spec.ts`.

- [ ] **Step 1: Write the test** `a restore makes the phone send its checks again, once each`: a volunteer with a clearance walks a route of its own and records three checks (Leeg, Dieren, Niet gelukt) and stops the round; the test deletes those three `drain_checks` rows (and the round row) as a restore would have lost them, and runs `runAdmin("mark-restored", "--backup-taken-at", <a time 1 hour before the round>)`; the page is hidden and shown again (`page.evaluate` dispatching `visibilitychange` after `document.visibilityState` is stubbed, as other specs do, or a reload); the bar shows `controles opnieuw versturen`; then disappears; the database holds each of the three checks once, with their original `observed_at`, and the round once.
- [ ] **Step 2: Run it and see it pass** (`pnpm dev` running)

Run: `pnpm test:e2e e2e/mobile-restore-replay.spec.ts`
Expected: PASS.

- [ ] **Step 3: Write the section** in `docs/agents/drain-checks.md`: the stores `sent` and `restore-markers` (database version 2), the record, 14 days, the marker rule, the window, the order, the wait for a running round, refused replays to Sentry only, the bar; and the gap of a missing `Date` header. Link the design for the why.
- [ ] **Step 4: `pnpm format && pnpm check`**, then commit

```bash
git add e2e docs
git commit -m "Test the replay after a restore end to end, and document it"
```

## Deviations

Recorded 9 December 2026.

- Task 2: the `Date` header is read by `answeredAtOf` in `apps/mobile/src/lib/field-queue/sent-copies.ts` (the queue's `send` uses it too) and once more inside `usePassSafetyTest`, because `packages/api-client` cannot import from the app. `FieldQueueValue.keep` made the test fake `apps/mobile/src/testing/fake-field-queue.ts` gain `keep`.
- Task 3: a refusal without a code is counted as `status <n>` in the Sentry message (for example `status 400 ×1`). The replay looks at the marker and the running round before it waits for the lock, and decides again inside the lock, so two triggers or two tabs never replay twice. `onProgress(null)` comes at the end of every run that started sending, also an interrupted one. A 401 calls `onLoggedOut` and ends the run as `interrupted`.
- Task 3, after the whole-branch review: `ReplayDeps` gains `stopped(): boolean` (checked when the lock is granted and before each send; the provider passes its `closed`), so a replay never sends one account's copies under the next account's session after a logout; and an optional `onNetwork(online)`, fed into the provider's connection state like the queue's.
- Task 4: when `GET /api/me/running-round` cannot be read, the replay counts the round as running and waits for its next trigger (no Sentry noise from an offline phone). A trigger during a run (any of the five, not only a new `dataRestore.id`) makes the provider run the replay once more when the run ends.
- Task 5: the round helpers of `e2e/mobile-round.spec.ts` moved to `e2e/helpers/rounds.ts` so the new spec can share them; `drizzle-orm` `1.0.0-rc.6` (the same exact pin as `packages/db`) is a root devDependency so `e2e/helpers/database.ts` can use the query builder. The test starts the replay with a reload, not a visibility event. Its `mark-restored` adds a restore to the shared dev database, so phones of e2e tests running at the same moment may replay too; the server's idempotency keeps that harmless.
- Changes to what other work builds on: none beyond the interfaces above (additive only).
