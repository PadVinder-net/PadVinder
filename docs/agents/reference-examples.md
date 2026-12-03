# Reference examples

Read this when adding a feature slice, a live event (SSE), an idempotent write from the field, or anything listed below: copy the matching example.

See also [AGENTS.md](../../AGENTS.md), [permissions.md](permissions.md), [mail.md](mail.md).

## The health endpoint

Copy this slice for a new feature; it touches every layer: `packages/contracts/src/health.ts` (Zod schema) -> `packages/db` (diagnostics, worker heartbeats) -> `apps/api/src/routes/health.ts` -> `openapi.json` -> `@padvinder/api-client` (`healthQueryOptions()`, `useHealthLiveUpdates()`) -> `packages/ui` `HealthStatus` with stories -> mobile "Meer" tab and portal `/system` -> `e2e/mobile-system-status.spec.ts`.

- Use `healthQueryOptions()`, not `getHealthOptions()`: a 503 with a degraded body is data, not an error.
- `/api/health` is public; its `database` details (versions, latest migration) are for platform admins only (`decide(actor, { action: "system.viewDatabaseDetails" })`), everyone else gets `detailsHidden: true`. The `worker-heartbeat` event's audience is `platform-admins`. The "Meer" tab and `/system` show the status only to platform admins; the e2e test makes its platform admin with `runAdmin`.
- The idempotent write is the membership request (below); `PATCH /api/me` is idempotent by the `PATCH` rule.

## Live events

The worker sends `NOTIFY`, the API notification hub `LISTEN`s (with a `select 1` liveness check, reconnecting with capped backoff), `/api/events` streams SSE, and the client patches the TanStack Query cache and refetches when the stream (re)opens.

All events use one channel, `liveEventsChannel` (`live_events`, in `packages/db/src/notifications.ts`), whose payload is the `liveEventSchema` union in `packages/contracts/src/events.ts`; the `type` is the SSE event name. Each type has one audience (`shouldDeliver` in `apps/api/src/realtime/audience.ts`):

- `user` (carries `userId`): that user.
- `working-group-coordinators` (carries `workingGroupId` and `organizationId`): the group's coordinators and its organization's admins.
- `working-group-members` (same IDs): the group's members and its organization's admins.
- `organization` (carries `organizationId`): everyone with a membership or admin row there.
- `platform-admins`.

The stream delivers by `effectiveActor({ ...actor, now: new Date() })` at delivery, so an expired confirmation stops admin events at once and an unconfirmed platform admin gets no `worker-heartbeat`. Platform admins get every event except `user` ones, so personal messages stay private. An event missing an ID its audience needs reaches platform admins only (nobody, for `user`).

To add an event:

1. Add a union member in `packages/contracts/src/events.ts` with the IDs its audience needs, and declare its audience in `liveEventAudiences` there. The map is complete: a type without an audience does not compile.
2. Call `notify(tx, liveEventsChannel, {...})` in the transaction that commits the change (it accepts no plain `db`, so nothing is sent on rollback). Keep the payload under 8000 bytes: IDs, not records.
3. Add a handler under `events` in `subscribeToServerEvents`.

A separate channel (`defineChannel(name, zodSchema)`) is only for a different consumer; also add it to `channels` in `apps/api/src/start-api.ts`, otherwise `hub.subscribe` throws.

The stream:

- `/api/events` needs a login (`requireActor`; 401 without one) and delivers only to its audience's connections.
- An open stream reloads its actor at least every 5 minutes (`SESSION_RECHECK_MS` in `apps/api/src/routes/events.ts`), so changed rights take effect; a database failure keeps the old actor until the next interval.
- When the session is gone, the stream ends and the reconnect gets a 401. `subscribeToServerEvents` calls `onClosed` and reopens after a growing pause (also after a 502 during a deploy). Every subscriber invalidates the me query in `onClosed` (as `useHealthLiveUpdates` does), so a logged-out app shows the login screen.
- `useAccessLiveUpdates` (`packages/api-client/src/access-live-updates.ts`; mounted by the mobile gate while logged in and by `apps/portal/src/layout/portal-layout.tsx`) refetches me on `access-changed`, the request lists on `membership-requests-changed`, and both on every (re)open.

## Accounts and access

- **Idempotent write from the app:** `POST /api/membership-requests` (`apps/api/src/routes/membership-requests.ts`, `createMembershipRequest` in `packages/db/src/membership-requests.ts`). The app makes a UUIDv7 on the tap and resends it unchanged; the server answers 201 `created`, 200 `existing` (no change, no second mail), 409 when the ID is someone else's. A per-user advisory lock and one retry after a unique violation cover simultaneous requests.
- **Change, audit entry and live events in one transaction:** `decideMembershipRequest` in `packages/db/src/membership-requests.ts`.
- **Fields left out by permission:** `listMembers` in `packages/db/src/members.ts` (no `email` and `phone` keys at all without `contact`; `apps/api/src/routes/members.test.ts` checks the raw JSON).
- **A rule on the last one, under a lock:** `setCoordinator` in `packages/db/src/admin.ts` (lock the working group, read again, count, change, audit entry, `access-changed`), with tests of two simultaneous changes in `admin.test.ts`.
- **Mails after the commit:** `sendInBackground` in `apps/api/src/mail/send-in-background.ts`, called after the transaction, never awaited; a failure is only logged.
- **A queued mail:** `addMemberByEmail` in `packages/db/src/add-members.ts` queues `added-to-working-group` with `queueMail(tx, job)` in its transaction; the worker's `registerMailJob` sends it.
- **One transaction per address, under the locks of `deleteAccount`:** `addMemberByEmail`, with tests of one list from two people at once in `add-members.test.ts`.
- **Which screen the user sees:** `gateState` in `packages/api-client/src/gate.ts` (login, name, choose, waiting, app), shared by mobile and portal.
- **A client-generated ID:** `newId` in `apps/mobile/src/lib/new-id.ts`, called when the user acts, never while rendering.
