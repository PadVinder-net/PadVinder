# The App's Queue and Safety Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build step 2 of "Order of work" in the slice 4 design: the queue on the phone that keeps every field write until the server has it, the connection bar with its sheet of refused items, a toaster for the app, and the safety test with its action sheet and its place in Meer.

**Architecture:** The queue is a device feature in `apps/mobile/src/lib/field-queue/`: IndexedDB through `idb`, items that describe their own HTTP request (so a service worker can send them later, #72), a pure classifier of answers, and one sender per account that sends oldest first under a Web Lock. A React provider in the auth gate exposes it. The test is an overlay rendered once by a host in the auth gate, opened by `useSafetyGate().requireClearance(next)`, which runs `next` at once with a valid clearance and otherwise shows the action sheet, the test, and then `next`. Screens and sheets are components in `packages/ui` with stories.

**Tech Stack:** The existing stack, plus `idb` 8.0.4 (exact, ISC) in `apps/mobile` and `fake-indexeddb` 6.2.8 (exact, Apache-2.0, dev) for tests.

**Spec:** `docs/superpowers/specs/2026-12-03-drain-routes-and-drain-checks-design.md`, mainly "The safety test", "Writes and the queue" and "What browsers do". Read it, `AGENTS.md` in full and the topic guides in `docs/agents/` that it names for the areas you touch before any task.

**This is plan 2 of 4. Builds on** plan 1, `docs/superpowers/plans/2026-12-03-drain-checks-server.md`, merged: read its "What the later plans build on" and "Deviations" and use the built names. The round plan (`2026-12-03-app-round.md`) builds on this one through "What the round plan builds on".

## What was looked up

On 3 December 2026, in the repository at `f7ec332`, on npm and on the web:

- **The tree:** `main.tsx` renders `VersionGate` › `AuthGate` › `RouterProvider` (a data router, `createBrowserRouter`); hosts that live outside the router (`PasskeyConfirmationHost`) are mounted in `AuthGate` (`apps/mobile/src/auth/auth-gate.tsx`). `AppLayout` (`apps/mobile/src/app.tsx`) is the only layout; the app has no toaster (`Toaster` and `showToast` exist in `packages/ui/src/components/toast.tsx`, sonner 2.0.8, `bottom-right`). `requestApi` (`packages/api-client/src/raw-request.ts`) sends a request with the session cookie through the generated client's base URL. `newId` (`apps/mobile/src/lib/new-id.ts`) makes UUIDv7s.
- **IndexedDB library:** `idb` 8.0.4 (npm, published 6 October 2026; 8.0.3 May 2025) is Jake Archibald's promise wrapper (~1 kB), works in windows and service workers; the lockfile already holds `idb` 7.1.1 through Workbox, which is untouched. `fake-indexeddb` 6.2.8 (8 November 2026) gives a full IndexedDB in Node (`import "fake-indexeddb/auto"`). Both are older than pnpm's minimum release age, so no `minimumReleaseAgeExclude` entry is needed.
- **Storage on an iPhone:** WebKit's "Updates to Storage Policy" (webkit.org, Safari 17): a Home Screen web app has the same quota as the site in Safari, its own days-of-use counter, and is not under Safari's 7-day deletion of script-writable storage; an origin with an active page or in persistent mode is excluded from eviction; `navigator.storage.persist()` is granted by heuristics that include running as a Home Screen app. MDN "Storage quotas and eviction criteria" agrees. A WebKit bug (266559) reports Safari 17.2 on macOS clearing IndexedDB of all sites at random; unconfirmed. So: the queue lives in IndexedDB, asks `navigator.storage.persist()` once (best effort), and shows waiting items in the bar, so a person sees what has not been sent.
- **`navigator.onLine`** (MDN): in Chrome and Safari `false` means no network at all; `true` does not prove the server can be reached. The `online` and `offline` events follow the same signal. So the app counts as offline when `onLine` is false **or** its last request failed on the network (design), and `online` is only a moment to try again.
- **Web Locks** (`navigator.locks`): in Safari and iOS Safari from 15.4, Baseline, also in workers (MDN, caniuse), secure contexts only (`localhost` counts). The sender takes the lock `padvinder-field-queue` with `ifAvailable`, so a second tab, and later the service worker of #72, never send the same item at once; without `navigator.locks` (jsdom) it sends without one.
- **Playwright:** `context.setOffline(true)` makes `navigator.onLine` false, fires `offline` and fails every request on the network.

## Global Constraints

- `AGENTS.md` and its topic guides (`docs/agents/`) apply in full: phone only, Dutch with "je", sentence case, device features in their own module, `pnpm check` before every commit, new stories with reference images from `pnpm screenshots:update` (Docker), committed.
- **A queued item is never thrown away silently.** It leaves the queue only after a 2xx, or when the person taps Verwijder on a refused item and confirms.
- **The queue belongs to one account.** Items carry `accountId`; only the logged-in account's items are sent or shown. Logging out keeps them; logging in as the same account sends them; another account never sends or sees them.
- **Passing the test is not queued:** "Ik ga akkoord" sends directly and needs a connection.
- **No position, name or note in a log line or a Sentry breadcrumb.** The queue logs nothing; errors go through the existing crash handling only.
- **Targets at least 44 by 44 CSS pixels;** answer buttons and the action sheet's buttons use the large button size.
- Commit after every task, message in English, ending with the co-author line your session's instructions give.

Dutch texts (from the design, except _plan_):

| Where                      | Text                                                                                                                                                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bar, offline               | `Offline`; subtitle `1 controle nog te versturen` / `{n} controles nog te versturen`                                                                                                                                               |
| Bar, sending               | `Versturen…` with the same subtitle                                                                                                                                                                                                |
| Bar, refused               | `1 controle is niet bewaard` / `{n} controles zijn niet bewaard` (_plan_: the design's "controle(s) is" split by number); only round items refused: `Je ronde is niet bewaard` (_plan_)                                            |
| Refused sheet              | heading `Niet bewaard` (_plan_); per item `Put {putnummer} · {tijd} · {uitkomst}` and the reason; `Verwijder`; question `Weet je zeker dat je deze controle verwijdert? Hij is niet bewaard.` (_plan_)                             |
| Reasons by code (_plan_)   | `safety_test_required`: `Je veiligheidstoets is niet meer geldig.`; `check_locked`: `Deze controle kan niet meer worden gewijzigd.`; `not_found`: `Deze put of ronde bestaat niet meer.`; other: `PadVinder kon dit niet bewaren.` |
| Action sheet               | `Doe eerst de veiligheidstoets. Je mag putten pas controleren als je de toets van dit seizoen hebt gedaan.`; `Start de toets`, `Niet nu`                                                                                           |
| Test                       | `Voorlopige tekst` on every screen; `Sluit`; the texts of `SAFETY_TEST`; `Verder`, `Ik ga akkoord`; wrong answer `Dat klopt niet. Lees deze stap nog eens:` (_plan_) and `Probeer opnieuw` (_plan_)                                |
| Offline at "Ik ga akkoord" | `Je bent offline. Probeer het opnieuw als je weer verbinding hebt.`                                                                                                                                                                |
| Meer                       | item `Veiligheidstoets`; done `Gedaan op {datum}. Geldig tot en met 31 oktober {jaar}.`; `Lees de uitleg opnieuw` (_plan_); not done `Start de toets`                                                                              |

## Review Focus

1. **The app is closed (or the iPhone ends it) with items waiting, and opened later.** Expected: the bar shows them at once and they are sent, oldest first, once. Pinned in Task 2 (`a reload in the middle sends the rest once`).
2. **A 401 in the middle of the queue** (the session ended). Expected: nothing is marked refused; after the same account logs in, sending resumes; another account sees nothing. Pinned in Task 2.
3. **A round's start is refused for good** (the person left the group while it waited). Expected: its checks are sent without the round, its stop is dropped, the start shows as refused. Pinned in Task 2 (`a refused start sends its checks on their own`).
4. **Two tabs of the app on one phone.** Expected: one sender at a time, no item sent twice at once. Pinned in Task 2 (`the lock keeps a second sender out`).
5. **The test closed halfway, or "Ik ga akkoord" offline.** Expected: closing keeps nothing; offline keeps the answers and ticks on screen with the message, and a later tap sends the same clearance ID. Pinned in Task 5.

---

### Task 1: The store and the answer classifier

**Files:**

- Create: `apps/mobile/src/lib/field-queue/queue-item.ts`, `queue-store.ts`, `queue-outcome.ts`
- Modify: `apps/mobile/package.json` (`idb` 8.0.4, `fake-indexeddb` 6.2.8 dev, both exact), `apps/mobile/vitest.setup.ts` (`import "fake-indexeddb/auto"`), `pnpm-lock.yaml`
- Test: `apps/mobile/src/lib/field-queue/queue-store.test.ts`, `queue-outcome.test.ts`

**Interfaces:**

- `queue-item.ts` (the storage format, version 1; a service worker must be able to send an item with `fetch` alone):

```ts
export const FIELD_QUEUE_DB = "padvinder-field-queue";
export const FIELD_QUEUE_DB_VERSION = 1;
export type FieldWriteKind =
  | "round.start"
  | "round.stop"
  | "drainCheck.create"
  | "drainCheck.change"
  | "drainCheck.remove";
export type FieldQueueItem = {
  id: string; // a UUIDv7 made when queued: the queue's order
  format: 1;
  accountId: string;
  kind: FieldWriteKind;
  request: { method: "POST" | "PATCH" | "DELETE"; path: string; body: unknown | null }; // path under /api, e.g. "/api/drain-checks"
  subject: {
    roundId?: string;
    checkId?: string;
    drainId?: string;
    municipalId?: string;
    transectName?: string;
    outcome?: DrainCheckOutcome;
  };
  queuedAt: string; // ISO
  state: "waiting" | "refused";
  attempts: number;
  refusal: { status: number; code: string | null } | null;
};
```

- `queue-store.ts`: `openFieldQueueStore(): Promise<FieldQueueStore>` over `idb`'s `openDB(FIELD_QUEUE_DB, 1, { upgrade })`: object store `items` (keyPath `id`), index `byAccount` on `["accountId", "id"]`. `FieldQueueStore`: `put(item)`, `get(id)`, `list(accountId): Promise<FieldQueueItem[]>` (by `id`), `delete(id)`, `update(id, change: (item) => FieldQueueItem | null)` (null deletes; one read-write transaction).
- `queue-outcome.ts`: `type SendResult = "done" | "retry" | "loggedOut" | "refused"`; `classifyAnswer(status: number, code: string | null): SendResult` (2xx `done`; 401 `loggedOut`; 408, 429, 5xx, 409 `round_unknown` `retry`; every other status `refused`); network error `retry` (the sender's catch).

- [ ] **Step 1: Write the failing tests.** `queue-outcome.test.ts`: a table over 200, 201, 204, 401, 403 `safety_test_required`, 404, 408, 409 `round_unknown`, 409 `check_locked`, 409 `id_in_use`, 429, 500, 503. `queue-store.test.ts`: `list` returns one account's items in `id` order and never another's; `update` with null deletes; items survive closing and reopening the database.
- [ ] **Step 2: Run.** `pnpm install && pnpm test apps/mobile/src/lib/field-queue`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Store field writes in IndexedDB"`

---

### Task 2: The sender

**Files:**

- Create: `apps/mobile/src/lib/field-queue/field-queue.ts`, `field-writes.ts`
- Test: `apps/mobile/src/lib/field-queue/field-queue.test.ts`, `field-writes.test.ts`

**Interfaces:**

- `field-writes.ts`, the one place that turns a field action into an item (the round plan calls only these): `startRoundItem(accountId, body: StartRoundRequest, subject)`, `stopRoundItem(accountId, roundId, body: StopRoundRequest, subject)`, `createCheckItem(accountId, body: CreateDrainCheckRequest, subject)`, `changeCheckItem(accountId, checkId, body: UpdateDrainCheckRequest, subject)`, `removeCheckItem(accountId, checkId, subject)`; each returns a `FieldQueueItem` with `id: newId()`, `state: "waiting"`, `attempts: 0`.
- `field-queue.ts`: `createFieldQueue(deps: { store: FieldQueueStore; send(request: FieldQueueItem["request"]): Promise<{ status: number; code: string | null }>; locks?: LockManager; onChange(): void; onDone(item: FieldQueueItem): void; onNetwork(ok: boolean): void; setTimer?: typeof setTimeout }): FieldQueue` with:
  - `start(accountId)` / `stop()`: sending happens only between them, for that account.
  - `enqueue(item)`: stores it, calls `onChange`, then `kick()`. The first `enqueue` of a page load also calls `navigator.storage?.persist?.()` and ignores its answer.
  - `kick()`: one run under `locks.request("padvinder-field-queue", { ifAvailable: true }, …)` (no lock without `locks`; no run when the lock is held): items of the account in order, `waiting` only; per item `send`; `done` deletes it and calls `onDone`; `refused` sets `state`, `refusal`, and, for a `round.start`, rewrites every waiting `drainCheck.create` with that `roundId` to `body.roundId: null` and deletes the waiting `round.stop` of that round; `retry` ends the run and schedules the next after `nextDelayMs(attempts)`; `loggedOut` ends the run and schedules nothing (sending resumes on the next `start`). A network error is `retry` and `onNetwork(false)`; any answer is `onNetwork(true)`.
  - `nextDelayMs(attempts: number): number`: 2 000, 4 000, 8 000, 16 000, then 30 000.
  - `remove(itemId)`: only for a `refused` item.
- A `drainCheck.change` or `drainCheck.remove` queued behind the `drainCheck.create` of the same check stays behind it (order is enough; nothing is merged).

- [ ] **Step 1: Write the failing tests** (fake store from Task 1 over `fake-indexeddb`, a fake `send`, fake timers):

```ts
test("sends one at a time, oldest first", ...);
test("a network error or a 503 keeps the item and tries again after 2, 4, 8, 16, then 30 seconds", ...);
test("409 round_unknown waits like a network error", ...);
test("a 403 safety_test_required is kept as refused with its code, and the next item is sent", ...);
test("a 401 keeps every item, marks none refused, and sending resumes after start(sameAccount)", ...);
test("another account's items are neither sent nor listed", ...);
test("a refused start sends its checks on their own and drops its stop", async () => {
  // queue: start R, check C1 (roundId R), stop R; send answers 403 for the start
  // then: start refused; C1 sent with body.roundId null; no stop request sent
});
test("a reload in the middle sends the rest once", async () => {
  // three items; the first is sent, then the queue is dropped (new createFieldQueue on the same store)
  // the second run sends items two and three, each once
});
test("the lock keeps a second sender out", ...); // two queues on one store with a fake LockManager
test("remove deletes a refused item and refuses to delete a waiting one", ...);
```

- [ ] **Step 2: Run.** `pnpm test apps/mobile/src/lib/field-queue`. Expected: FAIL.
- [ ] **Step 3: Implement.** `send` is not part of this file: Task 3 passes one built on `requestApi`.
- [ ] **Step 4: Run.** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Send queued field writes in order and keep refused ones"`

---

### Task 3: The provider, the connection and the bar

**Files:**

- Create: `apps/mobile/src/lib/field-queue/field-queue-provider.tsx`, `apps/mobile/src/hooks/use-connection.ts`, `apps/mobile/src/components/root-layout.tsx`, `packages/ui/src/components/field/connection-bar.tsx`, `refused-items-sheet.tsx`, `bottom-sheet.tsx`, their stories and tests
- Modify: `apps/mobile/src/auth/auth-gate.tsx`, `apps/mobile/src/router.tsx` (a root route with `RootLayout` around `AppLayout`), `apps/mobile/src/app.tsx`, `packages/ui/src/components/toast.tsx`, `packages/ui/src/lib/messages.ts`, `packages/ui/src/index.ts`, the reference images
- Test: `apps/mobile/src/lib/field-queue/field-queue-provider.test.tsx`, `apps/mobile/src/hooks/use-connection.test.ts`, the component tests

**Interfaces:**

- `useConnection(): { online: boolean; reportNetwork(ok: boolean): void }` (`apps/mobile/src/hooks/use-connection.ts`, the device feature "connection"): offline when `navigator.onLine` is false or the last reported request failed on the network; `online` events clear the failure and are passed on (`onBackOnline`).
- `FieldQueueProvider({ accountId, children })`, mounted in `AuthGate` around its children while me is known; it opens the store, creates the queue with `send` over `requestApi` (JSON body, reads `code` from an error body), `start(accountId)`, and kicks on mount, on `online`, and on `visibilitychange` to visible. `onDone` refetches the app map, the rounds and the check (`refetchAppMap`, `refetchRounds`, `refetchDrainCheck`).
- `useFieldQueue(): { items: FieldQueueItem[]; waiting: FieldQueueItem[]; refused: FieldQueueItem[]; online: boolean; enqueue(item): Promise<void>; remove(itemId): Promise<void> }`.
- `ConnectionBar({ online, waitingCount, waitingCheckCount, refusedCheckCount, refusedRoundCount, onOpenRefused })` (`packages/ui`): sticky at the top, `role="status"`; nothing when online, nothing waiting and nothing refused; the subtitle counts waiting check items only (none when only round items wait); a broken-wifi icon with `Offline`; `Versturen…`; the refused line as a button, which wins over the other two. `connectionBarText(...)` exported for tests.
- `BottomSheet({ title, onClose, children })` (`packages/ui/src/components/field/bottom-sheet.tsx`): a sheet over the lower part of the screen, with a backdrop and `Sluit`; used here, by the action sheet (Task 4) and by the round plan.
- `RefusedItemsSheet({ items: { id; label; time; reason }[]; onRemove(id) })` asks with `ConfirmDialog` before `onRemove`. `fieldWriteRefusalMessage(code: string | null): string` in `messages.ts`.
- `Toaster` gains `placement?: "corner" | "app"`; `"app"` is `bottom-center`, above the tab bar (`offset` of the tab bar's height plus the safe area). `RootLayout` renders `ConnectionBar`, the refused sheet, `<Toaster placement="app" />` and the `Outlet`; `AppLayout` stays the tabbed layout inside it, so full-screen routes of the round plan get the bar too.

- [ ] **Step 1: Write the failing tests.** `connection-bar.test.tsx`: the four states and the plural texts. `field-queue-provider.test.tsx`: an item enqueued while `fetch` fails shows `Offline` and `1 controle nog te versturen`; after `online` and a working `fetch` the bar is gone; a 403 shows `1 controle is niet bewaard`, the sheet lists `Put {putnummer}` with `Je veiligheidstoets is niet meer geldig.`, and Verwijder after the question removes it. `use-connection.test.ts`: `onLine` false, a reported failure, and `online` clearing it.
- [ ] **Step 2: Run.** `pnpm test apps/mobile packages/ui/src/components/field`. Expected: FAIL.
- [ ] **Step 3: Implement.** Stories `ConnectionBar` (Offline, Sending, Refused) and `RefusedItemsSheet` with two items.
- [ ] **Step 4: Run.** `pnpm screenshots:update`, then `pnpm check`. Expected: PASS; only the new stories' images are new.
- [ ] **Step 5: Commit.** `git commit -m "Show the queue in a connection bar on every screen"`

---

### Task 4: The safety test screens

**Files:**

- Create in `packages/ui/src/components/safety-test/`: `safety-test-explanation.tsx`, `safety-test-question.tsx`, `safety-test-declaration.tsx`, `safety-test-action-sheet.tsx`, `safety-clearance-done.tsx`, `safety-test-frame.tsx`, a `.stories.tsx` and `.test.tsx` for each but the frame
- Modify: `packages/ui/src/index.ts`, the reference images

**Interfaces:**

- `SafetyTestFrame({ title, onClose, footer, children })`: full screen, above the tab bar, `Sluit` at the top left, `Voorlopige tekst` under the title while `SAFETY_TEST.provisional`, the footer's button anchored at the bottom.
- `SafetyTestExplanation({ explanation, onNext })`: the numbered steps and the unsafe paragraph; `Verder`.
- `SafetyTestQuestion({ question, number, total, explanation, onCorrect })`: large answer buttons; a wrong answer shows `Dat klopt niet. Lees deze stap nog eens:` with the step of `aboutStep` (or the unsafe paragraph for 0) and `Probeer opnieuw`; the right one calls `onCorrect(answerId)`.
- `SafetyTestDeclaration({ declaration, sending, error, onAccept })`: three checkboxes, the insurance text with its link, `Ik ga akkoord` enabled when all three are ticked; `error` shows above the button.
- `SafetyTestActionSheet({ onStart, onLater })` on `BottomSheet`.
- `SafetyClearanceDone({ passedAt, season, onReadAgain })`: `Gedaan op {datum}. Geldig tot en met 31 oktober {season}.`

- [ ] **Step 1: Write the failing tests:** a wrong answer shows its step and keeps the question; `Ik ga akkoord` is disabled until three ticks; the done text for season 2027 says `31 oktober 2027`.
- [ ] **Step 2: Run.** `pnpm test packages/ui/src/components/safety-test`. Expected: FAIL.
- [ ] **Step 3: Implement** with stories from `SAFETY_TEST` (explanation, question 3 answered wrong, declaration with two ticks, declaration offline error, action sheet, done).
- [ ] **Step 4: Run.** `pnpm screenshots:update`, then `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add the safety test screens"`

---

### Task 5: The safety gate in the app, Meer, end-to-end test, agent guides, pull request

**Files:**

- Create: `apps/mobile/src/safety/safety-gate.tsx` (provider, host and hook), `apps/mobile/src/safety/safety-test-flow.tsx`, `apps/mobile/src/screens/more/safety-test-screen.tsx`, `e2e/mobile-safety-test.spec.ts`, `e2e/helpers/safety.ts`
- Modify: `apps/mobile/src/auth/auth-gate.tsx`, `apps/mobile/src/router.tsx` (`more/safety-test`), `apps/mobile/src/screens/more/more-menu.tsx`, `AGENTS.md`, `docs/agents/drain-checks.md`, `docs/agents/frontend.md`, `docs/agents/testing.md`
- Test: `apps/mobile/src/safety/safety-gate.test.tsx`, `apps/mobile/src/screens/more/safety-test-screen.test.tsx`

**Interfaces:**

- `hasCurrentClearance(me: MeResponse, now: Date): boolean`: `me.safetyClearance?.season === seasonOf(now)` (in `apps/mobile/src/safety/safety-gate.tsx`).
- `SafetyGateProvider` (in `AuthGate`, beside `PasskeyConfirmationHost`, outside the router) and `useSafetyGate(): { current: boolean; requireClearance(next: () => void): void; openTest(next?: () => void): void }`: `requireClearance` runs `next` at once when `current`; otherwise shows `SafetyTestActionSheet`; `Start de toets` opens the test; passing runs `next`. Opening the test pushes a history entry; the back gesture and `Sluit` close it and keep nothing.
- `SafetyTestFlow({ onPassed, onClose })`: explanation, the six questions, the declaration. It makes the clearance's ID with `newId()` at the first tap on `Ik ga akkoord` and keeps it for every retry; `passedAt` is that tap. It sends with `usePassSafetyTest` directly; a network failure shows the offline text and keeps answers and ticks; a 400 shows `connectionMessage`. Passing refetches me before `onPassed`.
- `/more/safety-test` (`SafetyTestScreen`): `SafetyClearanceDone` with `Lees de uitleg opnieuw` (opens `SafetyTestExplanation` read-only) when current, else `Start de toets` (`openTest()`). Meer gets the item `Veiligheidstoets` for everyone who has a membership or an admin row.
- `e2e/helpers/safety.ts`: `grantSafetyClearance(address: string)` inserts a clearance for the current season through `pg` in the dev database, like `confirmSession` (a test helper only); the round plan uses it.

- [ ] **Step 1: Write the failing tests.** `safety-gate.test.tsx`: with a clearance `next` runs at once; without one the sheet shows, `Niet nu` runs nothing, passing runs `next` once; `Sluit` halfway keeps nothing (opening again starts at the explanation); offline at `Ik ga akkoord` shows the text and a retry sends the same ID. `e2e/mobile-safety-test.spec.ts` (Pixel 7): a new volunteer opens Meer, Veiligheidstoets, answers question 1 wrong once, finishes, ticks three, is offline at `Ik ga akkoord` (`context.setOffline(true)`) and sees the text, goes online, accepts, and sees `Gedaan op`.
- [ ] **Step 2: Run.** `pnpm test apps/mobile/src/safety apps/mobile/src/screens/more`, and with `pnpm dev` running `pnpm test:e2e e2e/mobile-safety-test.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: AGENTS.md and the topic guides** (no progress notes).
  - `docs/agents/drain-checks.md`, a section "## The field queue": `apps/mobile/src/lib/field-queue/` (the storage format `FieldQueueItem` version 1 in `padvinder-field-queue`, the classifier, the sender under the Web Lock `padvinder-field-queue`, `field-writes.ts` as the one place that makes items, `useFieldQueue`); every field write goes through it, never through a generated mutation; passing the test does not.
  - `docs/agents/drain-checks.md`, a section "## The safety test in the app": `useSafetyGate().requireClearance`, the overlay, `/more/safety-test`. `docs/agents/frontend.md`: the `RootLayout` with the bar and the toaster, `BottomSheet`.
  - `docs/agents/testing.md`: `fake-indexeddb/auto` in the app's Vitest setup; `grantSafetyClearance` in `e2e/helpers/safety.ts`.
  - `AGENTS.md`, "Tech stack" table, Frontend: a row "Field queue storage: IndexedDB through `idb` 8.0.4 (exact); `fake-indexeddb` 6.2.8 in tests (exact)", Decided.
- [ ] **Step 5: Run.** `pnpm format && pnpm check && pnpm build`, and `pnpm test:e2e`. Expected: PASS.
- [ ] **Step 6: Commit, push, open the pull request** "The app's queue, connection bar and safety test (slice 4)", whose body lists "What the round plan builds on" and ends with the line your session's instructions give.

## What the round plan builds on

- `useFieldQueue()` (`items`, `waiting`, `refused`, `online`, `enqueue`, `remove`) and the item makers of `apps/mobile/src/lib/field-queue/field-writes.ts`: `startRoundItem`, `stopRoundItem`, `createCheckItem`, `changeCheckItem`, `removeCheckItem`. The round's screens combine the server's answer with `items` (each item's `request.body` and `subject`).
- `useConnection().online` and `reportNetwork`.
- `useSafetyGate().requireClearance(next)`, `.current`, `hasCurrentClearance(me, now)`.
- `RootLayout` (the bar and `<Toaster placement="app" />` around every route; a full-screen route sized to the viewport subtracts `--connection-bar-height`); `showToast` from `@padvinder/ui`; `BottomSheet`.
- `grantSafetyClearance(address)` in `e2e/helpers/safety.ts`.

## Deploy

Nothing beyond the usual merge: no migration, no environment variable. Two new packages (`idb` in the app bundle, `fake-indexeddb` in tests).

## Decisions made while planning

1. **`idb` over raw IndexedDB or Dexie:** a 1 kB wrapper that works in a service worker, so #72 can read the same store; Dexie brings its own schema layer for one object store.
2. **Items describe their own request** (`method`, `path`, `body`) and carry `format: 1`, so #72 can send them from a service worker with `fetch` and the same classifier, without the app's code; a later format adds a version, never changes this one.
3. **One sender at a time through a Web Lock** with `ifAvailable`, so a second tab, and later the service worker, cannot send an item twice at once; the server's idempotency covers the rest.
4. **A refused round start drops its stop** (there is nothing to stop) and sends its checks without the round (design, "Writes and the queue"); the start itself stays as refused.
5. **The test is an overlay with a callback,** not a route, so passing from the action sheet goes on to exactly the action that was asked for, which the round plan passes as `next`.
6. **The refused bar counts refused checks by number** ("1 controle is niet bewaard", "{n} controles zijn niet bewaard"); when only a round's start or stop was refused it says "Je ronde is niet bewaard". The sheet lists round items as `Ronde op {route}`.
7. **`navigator.storage.persist()` is asked once,** silently; a refusal changes nothing.

## Deviations

Recorded while building. One line each: what, and why.

- 3 December 2026: `start(accountId)` returns the promise of the run it starts, so tests await it instead of a second kick, which would count as an extra pass.
- 3 December 2026: when another tab holds the Web Lock, the queue looks again after 2 s, because that tab may be sending for another account and would leave this item waiting.
- 3 December 2026: a check or stop queued after its round's start was refused is detached in the run (`roundId` null, the stop dropped), and `remove()` of a refused start detaches its round's waiting items first, so nothing waits forever on 409 `round_unknown`.
- 3 December 2026: a kick during a run earns exactly one more pass, also after a failed send, so `online` during a failing request sends again at once.
- 3 December 2026: `FieldQueueStore` has `close()`, so a provider that unmounts (logging out, another account) releases the database.
- 3 December 2026: `send` has a 20 s timeout, counted as a network error, so a hung request cannot hold the queue and the lock.
- 3 December 2026: `RefusedItemsSheet` has `onClose`; its items carry `kind` and `outcome`; round items ask `Weet je zeker dat je deze ronde verwijdert? Hij is niet bewaard.` (a text the plan left open).
- 3 December 2026: `@padvinder/api-client` exports `requestApi`; it was not exported, and the queue sends its own requests.
- 3 December 2026: `useConnection` takes `{ onBackOnline? }` and keeps one state for the whole app, so a failure the queue reports shows on every screen.
- 3 December 2026: Explanation, Question and Declaration take `onClose`, because they render the frame; the visual-test harness runs a story's `play`, so a story can show ticked boxes; own copy `Verklaring` and `Meer informatie over de verzekering`.
- 3 December 2026: `UpdatePrompt` stays in `AppLayout`, so the full-screen routes of the round plan do not show it.
- 3 December 2026: `useSafetyGate()` also has `readExplanation()`, so the explanation read again from Meer is the same modal overlay with its own history entry, not a second copy of that logic in the screen.
- 3 December 2026: `SafetyTestFrame` is `aria-modal` and takes the focus, and `SafetyGateProvider` makes the app behind an open overlay `inert`, so the page behind cannot be reached.
- 3 December 2026: `mockFetch` (`@padvinder/api-client/testing`) also takes a function answer, so a test can read a request's body and fail a request without an answer.
- 3 December 2026: `grantSafetyClearance` makes the ID with PostgreSQL's `uuidv7()` and imports `seasonOf` and `SAFETY_TEST` from the contracts' source by path, because the root has no workspace packages.
- 3 December 2026: the existing field-queue bullet of `docs/agents/drain-checks.md` moved into the new section "The field queue", so its rule lives in one place.
- 3 December 2026: `usePassSafetyTest` gives up after 20 s (`PASS_SAFETY_TEST_TIMEOUT_MS`, an `AbortSignal.timeout` on the request), shown as offline, so a hung request does not leave "Ik ga akkoord" sending for good.
- 3 December 2026: `SafetyGateProvider` reads me with `refetchOnMount: false`, because `AuthGate` keeps me current and the gate must not add a request.
- 3 December 2026: the action sheet pushes the history entry the test then takes over, so the back gesture closes the sheet too, running nothing.
- 3 December 2026 (final review): the queue's deps have `onLoggedOut()`, called on a 401; the provider calls `refetchMe`, because the queue sends through `requestApi`, past the query client's 401 handling, and would otherwise never lead to the login screen.
- 3 December 2026 (final review): the store keeps one lazy connection that it opens again when the browser drops it (`terminated`, or an `InvalidStateError`, retried once) and closes on `blocking`, so a dropped connection does not stop the queue for the session and a later version is not blocked.
- 3 December 2026 (final review): a failed store open, run (`start`, `kick`) or read of the list goes to Sentry through the new `captureHandledError` in `packages/ui`, the error alone; the constraint "errors go through the existing crash handling only" left queue failures without a trace.
- 3 December 2026 (final review): `RootLayout` wraps the bar in a sticky element and publishes its height as `--connection-bar-height`; the map and `AppLayout`'s `main` subtract it, so the bar does not push the map under the tab bar.
- 3 December 2026 (final review): coming to the front also reads the store again, so a bar in a second tab shows what the first changed.
- 3 December 2026 (final review): a wrong answer about the unsafe paragraph (`aboutStep: 0`) says `Dat klopt niet. Lees dit nog eens:`, as that paragraph is not a step (own copy).
- 3 December 2026 (final review): `useFieldQueue().enqueue` rejects an item of another account, and `remove` refuses one, so a caller cannot put or remove another account's item.
- 4 December 2026 (maintainer, on #84): the fallback reason for a refused item is `PadVinder kon dit niet bewaren.`, for checks and rounds alike, instead of the plan's `De server wilde deze controle niet bewaren.` ("server" is jargon, and the text also shows under a round).
- 4 December 2026 (maintainer, after trying it): Meer's Veiligheidstoets says what the test is and how long it counts before `Start de toets`; the done text has a check mark, with the end of its validity on a line of its own; the test's button panel casts a shadow on the text above it while there is more to scroll to, retracting with the last 24 px of scrolling.
- 4 December 2026 (maintainer): step 7 reads `Als je met de put klaar bent, sluit je de put weer goed af.` and the third statement `Ik werk zoals in de uitleg en de toets staat.` (there was nothing "hierboven"); `SAFETY_TEST.version` is 2 for the changed texts, `minimumVersion` stays 1, because the rules did not change.
