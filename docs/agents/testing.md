# Testing

Read this before writing or running tests: Vitest with a test database, API tests and the cast, Playwright end-to-end tests, visual tests, the seed data and the map fixture.

What each change needs: [AGENTS.md](../../AGENTS.md). The administration tool: [administration.md](administration.md).

## Vitest and test databases

- The root config loads env (real env, then `.env.local`, then `.env`) and prepares a test template database once per run.
- Each DB test file calls `createTestDatabase()` from `@padvinder/db/testing` in `beforeAll` and `await t?.drop()` in `afterAll`. Name any other database with `newTestDatabaseName()`, so the next run (`prepareTestTemplate`) and `teardown-workspace.sh` drop it after an interrupted run.
- Never run two `pnpm test` at once in one workspace. `pnpm test` skips the visual tests.
- Component tests use jsdom and Testing Library; tests of the generated client need `@padvinder/api-client/testing`.

## API tests

- `createTestApp()` (`apps/api/src/testing/login.ts`) builds the app with its own test database, `testEnv`, an in-memory mailer, and a memory mail queue `ctx.mailQueue` (its `jobs` are the queued mails). Vitest never uses Mailpit.
- `loginAs(ctx, email, profile?)` runs the real code flow and returns the cookie header.
- `stampSession(ctx, cookie, at)` (`apps/api/src/testing/passkeys.ts`) sets or clears a session's `passkey_verified_at`. No API entry point imports it, so the release cannot do that, and no switch turns the passkey rules off. `addPasskey` and `usePasskey` there make the two calls of a registration, or of a login or confirmation, and return the resulting cookie. `createSoftAuthenticator` (`apps/api/src/testing/soft-authenticator.ts`) is a software passkey on Node's `crypto`.
- `audit_log_entries` rejects `DELETE` and `TRUNCATE`, so a test that counts audit entries needs its own test database.

## Permission tests

`createCast(ctx)` (`apps/api/src/testing/cast.ts`) makes the standard cast through the real login flow and administration functions: two organizations, three working groups, ten logged-in people. They are `platformAdmin`, `organizationAdmin`, `coordinator` and `volunteer` of one group, `volunteerOtherGroup` (same organization), `coordinatorOtherOrganization`, `organizationAdminOtherOrganization` (that organization's only admin), `applicant`, and the unconfirmed admins `platformAdminUnconfirmed` and `organizationAdminUnconfirmed`. Every organization has its admin and every group its coordinator; the other group's coordinator is `OTHER_GROUP_COORDINATOR_EMAIL`, an account that never logs in and is no cast member.

- `platformAdmin`, `organizationAdmin` and `organizationAdminOtherOrganization` have recently confirmed sessions (`stampSession` with now), so admin tests meet no confirmation rule. The unconfirmed two have none; `organizationAdminUnconfirmed` administers `cast.organization` and volunteers in `cast.workingGroup`, so the field rule shows in the member list.
- Every endpoint behind a permission has one `expectStatuses(cast, expected, send)` test. It sends as every cast member and without a cookie; `expected` must name all of them, so no one is skipped. Each entry is a number or `"passkey_required"`, told apart from `not_allowed` by the body's `code`. Every table names both unconfirmed admins.
- Test fields, not only rows: check the raw response for fields a role may not see.
- `recordQueries` (`apps/api/src/testing/query-log.ts`) pins that a list answering `passkey_required` read nothing.

## End-to-end tests

- **Sessions.** A test not about logging in starts with `createSession(context, newAddress("label"))` (`e2e/helpers/session.ts`), skipping the login screens.
- **Mail.** `readLoginCode(address)` and `readMail(address, subjectIncludes)` (`e2e/helpers/mailpit.ts`) read the newest matching Mailpit mail, waiting up to 10 seconds, also for queued mail the worker sends. Pass `{ count: 2 }` when an earlier mail of that kind went to the address. Every test uses its own address from `newAddress`, because the inbox is shared.
- **Working groups.** The picker lists every group in the workspace's dev database, where groups from earlier runs and parallel workers pile up. So a test makes its own organization and group with random names (`createWorkingGroup()` in `e2e/helpers/working-groups.ts`, through the admin tool; `addWorkingGroup(organizationId)` adds another) and finds it by filtering. `createWorkingGroup()` returns `adminAddress` and `coordinatorAddress` (the organization's admin, the group's first coordinator); neither has logged in until a test calls `createSession`. Runs leave these in the local dev database. `makeCoordinator` and `makeVolunteer` there give an address a role. `join(page, workingGroupName)` (`e2e/helpers/joining.ts`) asks for a group on the app's picker; `requestLinkFromMail(address, workingGroupName)` reads the request link from the coordinator's mail. A user without a membership, admin role or request sees the picker, not the tabs.
- **Origin.** `context.request` sends no `Origin`. Our Origin hook rejects only a foreign `Origin`, but Better Auth refuses a cookie-carrying `POST` without `Origin` on its `/api/auth` routes, so helpers always set `Origin` to the app origin.
- **Projects.** Portal tests are `portal-*.spec.ts` and run in the project `portal`: desktop Chrome at 1280×800 with `baseURL` the portal's origin (`PORTAL_PORT`), so `page.goto("/species")` opens the portal. Other specs run in `chromium`, a Pixel 7 on the mobile origin. `createSession` works for both: the cookie is for `localhost` on any port. A portal test that also needs the app, or a second person, opens another context with phone settings and the app's origin (`MOBILE_PORT`), as `e2e/portal-administration.spec.ts` does.
- **Data that stays.** Species cannot be deleted, so a test names its species `e2e-soort <random letters>` and switches it off at the end. Audit entries are never removed and all runs share the dev database, so a test finds its entries by the random name of its own person or group (`createWorkingGroup()` also returns `organizationName`), never by position or a count of the whole log. An admin of a fresh organization sees exactly the four entries `createWorkingGroup()` wrote (`e2e/portal-audit-log-and-accounts.spec.ts`).
- **Admins.** Call `confirmSession(context)` (`e2e/helpers/database.ts`) right after `createSession`; it sets the session's `passkey_verified_at` through `pg` (test helper only; `{ minutesAgo }` backdates it). Home goes to Werkgroepen, so an admin on a code session meets the modal there first.
- **Passkeys.** Passkey tests use the real flow (`e2e/portal-passkeys.spec.ts`, `e2e/portal-admin-power.spec.ts`). `addVirtualAuthenticator(page)` (`e2e/helpers/passkeys.ts`, over CDP) gives a page Chromium's virtual authenticator, which answers every prompt itself on http://localhost. Each page has its own, so a second person needs their own.
- **Logged out by someone else.** An open app whose account someone deleted, or whose admin's passkeys someone reset, shows the login screen only after the event stream's 5-second retry (`SSE_RETRY_MS` in `apps/api/src/routes/events.ts`), so wait longer than Playwright's default 5 seconds.

## Visual tests

- Every story in `packages/ui` is rendered in Chromium and compared with a reference image (Vitest browser mode, `composeStories`, `toMatchScreenshot`; config `packages/ui/vitest.visual.config.ts`, not in `pnpm test`). References: `packages/ui/src/__screenshots__/**/*-chromium-linux.png`.
- Make references only with `pnpm screenshots:update`, which runs the pinned Playwright image (`mcr.microsoft.com/playwright:v1.65.1-noble`, amd64 like CI; emulated on Apple silicon) in Docker, never on the host: fonts and rendering differ per platform, and CI compares in the same image. `pnpm test:visual` on a Mac or Windows host makes ignored `-darwin.png` or `-win32.png` files and fails. After an intended story change, run `pnpm screenshots:update` and commit the images.
- The image tag must equal the exact `@playwright/test` and `playwright` versions (`scripts/playwright-version.test.ts` checks), so a Playwright upgrade also changes the tag (in `ci.yml` and `scripts/visual-tests.sh`) and needs new references.
- Stories render at 390×844. A wider story (a portal component) sets `visualViewport: { width, height }`, as the species table does with 1024×768 (`packages/ui/src/stories.visual.test.tsx`).
- Map stories wait until `data-map-state` leaves `loading` and fail on `error`. WebGL runs on SwiftShader through Playwright's default `--enable-unsafe-swiftshader`. No `visualComparison` tolerance is used (the parameter exists in `stories.visual.test.tsx`); a map story must pass twice in a row before its images are committed.
- On a CI failure the actual and diff images are in the `visual-diffs` artifact (locally `packages/ui/.vitest/attachments`).

## Seed data

`pnpm db:seed` (also run by setup) adds made-up data idempotently. It refuses when `PUBLIC_ORIGIN` uses https, so it never runs on staging or production. Every organization gets its admin and every active group its coordinator; on an existing database it adds what is missing and leaves a group a developer switched off alone.

- **Organizations:** "Paddentrek Voorbeeldstad" (groups Noord and Zuid, in Voorbeeldstad; contact address `contact-voorbeeldstad@example.test`) and "Paddenwerkgroep Fictiefdorp" (group Dorp, in Fictiefdorp; no contact address).
- **People:** `hoofdbeheerder@example.test` (platform admin), `beheerder@example.test` (admin of Voorbeeldstad), `beheerder-fictiefdorp@example.test` (admin of Fictiefdorp), `coordinator@example.test` (Noord), `coordinator-zuid@example.test` (Zuid), `coordinator-dorp@example.test` (Dorp; never logged in and nameless, so the portal shows "(nog niet ingelogd)"), `vrijwilliger@example.test` (volunteer of Noord), `dubbel@example.test` (volunteer of Zuid and Dorp, so in both organizations) and `aanmelder@example.test` (applicant with a pending request for Zuid; its ID is a fixed UUIDv7, so a rerun changes nothing, and a request decided or withdrawn locally stays so).
- **Logging in as one:** enter the address in the app and read the code in Mailpit. All workspaces share the inbox, so take the newest mail to that address.
- **Drains:** Voorbeeldstad gets 24 made-up drains in Houten, `VBS-001` to `VBS-024` (`packages/db/src/seed-data/drains-voorbeeldstad.geojson`, RD New), through the real import path of `seedDrains` (`packages/db/src/seed-drains.ts`) as Bram Beheer. Street cells come from the recorded Overpass response, so nothing calls Overpass locally. `VBS-024` lies about 40 m from every street and shows as far from a street. Skipped when the organization has a drain; queues no mail or job.
- **Drain routes:** then `Rondje Noord` (Noord) and `Stationsroute` (Zuid), from `packages/db/src/seed-data/transects-voorbeeldstad.geojson` through `seedTransects` (`packages/db/src/seed-transects.ts`) as the system. Their lines use only coordinates of the recorded street network, so their street runs name streets; each holds the drains `drainsAlongLine` finds (six and four). `VBS-024` and most drains are on neither, so the filter "Niet in een traject" has rows. Skipped when the organization has a transect.

## Map fixture

`packages/ui/map-fixture/` holds one zoom 14 tile over Houten (`MAP_FIXTURE_TILE`), a style, three glyph ranges per font and the sprites. So Storybook, the visual and browser tests, dev servers with `MAP_STYLE=fixture`, and Playwright against them (CI's e2e job sets it) never call OpenFreeMap; a local `pnpm test:e2e` without it does. It is OpenStreetMap data (attribution and licences in its `README.md`) and never in a release: the CI `release` job skips it and `pnpm release:build` has no copy. Never edit it by hand: remake it with `node scripts/make-map-fixture.ts`, then `pnpm screenshots:update`, and review the images.

## Dev-only routes

`/app/dev/crash` and `/app/dev/crash-outside-router` (app) and `/dev/crash` and `/dev/crash-outside-router` (portal) crash on purpose, inside and outside the router, so `e2e/problem-reports.spec.ts` and `e2e/portal-problem-reports.spec.ts` reach the crash screens. The portal's `/dev/map`, outside the login, is a `MapView` with fixture data only, for `e2e/portal-map.spec.ts`. They exist only under the Vite dev servers (`import.meta.env.DEV`); in production builds the paths are an ordinary not-found screen.
