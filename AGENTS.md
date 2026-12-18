# AGENTS.md

Guidance for AI agents and human contributors working in this repository.

PadVinder is a mobile web app (PWA) plus a web portal for volunteer groups that help amphibians cross roads during the spring migration ("paddentrek") and that monitor street drains for trapped animals ("Pad uit de put"). Volunteers count animals in the field; coordinators and admins manage routes, drains and species; reports follow from the counts. The first user is Paddentrek Enschede. `README.md` (Dutch) has the public description.

This file summarizes the technical chapter (section 16) of the project plan of 20 November 2026, which is in Dutch and not in this repository. When the plan and this file disagree, ask the maintainer.

This file holds the rules every change needs. Details per topic live in `docs/agents/` (see "Topic guides" below): read the matching guide before you touch that area. Update this file or the guide in the same pull request when you change a rule, a command or a path it names.

## Status and planning

GitHub is the source of truth for what is done and what comes next: the issues of `PadVinder-net/PadVinder` and the project board https://github.com/orgs/PadVinder-net/projects/1 (status, priority, iteration, milestone). Design specs and plans are in `docs/superpowers/specs/` and `docs/superpowers/plans/`. Do not record progress in this file.

Milestones:

- **v1, January 2027:** drains. Accounts and roles, safety test, drain register, drain routes and drain checks (slices 1–5). The 2027 season is the baseline measurement for the drain project and cannot be redone, so reliability of registration and data safety come before features.
- **v1.1, shortly after:** counting toads on transects, buckets and fences, verification of rare species (slices 6–9). Push notifications come just before slice 7, whose "Emmer niet geteld" is the first push that matters; in v1 coordinators get a mail instead (the maintainer's decision, 6 December 2026).
- **Later:** incidental observations, sign-ups, weather advice, historical import, reports, public results.

Feature freeze around 1 February each year; during the migration season only fixes.

## Topic guides

| Read                                                                   | Before you touch                                                                                                                                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [docs/agents/permissions.md](docs/agents/permissions.md)               | Roles, `authorize`/`decide`, passkey confirmation, admin power, the audit log, account deletion, locks on the last admin                                                                         |
| [docs/agents/auth.md](docs/agents/auth.md)                             | Login, sessions, Better Auth and its allowlist, the passkey routes                                                                                                                               |
| [docs/agents/administration.md](docs/agents/administration.md)         | Organizations, working groups, contact links and the Contact screen, adding people, membership requests in the portal, species, `pnpm admin`                                                     |
| [docs/agents/drains.md](docs/agents/drains.md)                         | Drains, drain imports, the drains pages, the CSV download, the street network and Overpass                                                                                                       |
| [docs/agents/transects.md](docs/agents/transects.md)                   | Transects (drain routes), their pages, the route editor                                                                                                                                          |
| [docs/agents/drain-checks.md](docs/agents/drain-checks.md)             | Rounds, drain checks, the safety test, check status, the field queue                                                                                                                             |
| [docs/agents/map.md](docs/agents/map.md)                               | `MapView`, map layers, the app's Kaart tab, `GET /api/map`                                                                                                                                       |
| [docs/agents/frontend.md](docs/agents/frontend.md)                     | The portal's layout and navigation, the app's layout, the passkey modal in the apps, forwarding between app and portal, the staging ribbon, PWA device features, the scroll shadow, the URL hash |
| [docs/agents/mail.md](docs/agents/mail.md)                             | Mails, the mail queue, the SMTP mailer                                                                                                                                                           |
| [docs/agents/monitoring.md](docs/agents/monitoring.md)                 | Logging, Sentry on server and browser, the tunnel, source maps, problem reports                                                                                                                  |
| [docs/agents/backups.md](docs/agents/backups.md)                       | The nightly encrypted database backup, its settings, the backup command and the deploy's backup step; the restore script, the weekly restore test, `data_restores` and `mark-restored`           |
| [docs/agents/testing.md](docs/agents/testing.md)                       | Writing or running tests: test databases, the cast, Playwright, visual tests, seed data, the map fixture                                                                                         |
| [docs/agents/development.md](docs/agents/development.md)               | Workspace setup, local databases and mail, the release build, CI job rules, deployment, toolchain pins                                                                                           |
| [docs/agents/reference-examples.md](docs/agents/reference-examples.md) | A new feature slice, a live event (SSE), an idempotent write from the field: the example to copy                                                                                                 |

## Language

- **Code is English:** identifiers, file names, database tables and columns, API paths and fields, comments, tests, commit messages, pull requests and technical documentation. American spelling (`organization`, `color`).
- **Everything a user reads is Dutch:** UI copy, emails, push notifications, validation messages, export column headers. No translation layer, no i18n library; write Dutch copy inline.
- **URL paths are English,** also for pages: `/transects`, not `/trajecten`.
- **Domain terms** come from the glossary below: the English identifier in code, the Dutch term in UI copy, exactly as listed. Never invent a second translation. A missing concept goes into the glossary in the same pull request.
- `README.md` stays in Dutch: it addresses volunteers and the public.

### Dutch copy

- Address the user informally with "je", never "u".
- Short, active sentences in plain words. Readers range from children to pensioners, on a phone, outdoors, in the evening.
- Use the glossary terms exactly; do not vary them ("traject" stays "traject", not "route" or "pad").
- No English or technical jargon. Say what the user can do next, not what went wrong inside the system.
- Sentence case for buttons and headings: "Open je mail", "Werk de app bij".

### Glossary

| Dutch (UI)                  | English (code)                             | Meaning                                                                                                                                                                      |
| --------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| organisatie                 | `organization`                             | An organization of working groups, such as Paddentrek Enschede. The tenant boundary                                                                                          |
| contactadres                | `contactEmail`                             | The optional address of an organization that people are told to write to, for example when they cannot delete their account                                                  |
| werkgroep                   | `workingGroup`                             | A local group of volunteers with one or more coordinators                                                                                                                    |
| plaats                      | `city`                                     | The place a working group works in. Belongs to the working group, not the organization                                                                                       |
| lid                         | `member`                                   | A user with a membership of a working group                                                                                                                                  |
| lidmaatschap                | `membership`                               | A user's place in one working group. Every member is a `volunteer`; a coordinator is a member with `isCoordinator` set                                                       |
| traject                     | `transect`                                 | A fixed line that volunteers walk, with its working group, its drains in walking order, and a kind: `drain` or `regular`. Not `route`, to avoid HTTP and React Router routes |
| puttenroute                 | `transect` of kind `drain` ("drain route") | A transect for checking drains; walking it needs the safety test                                                                                                             |
| traject (regular)           | `transect` of kind `regular`               | Every other transect, such as one for the toad migration; checking drains along it is optional. Not made in v1                                                               |
| langs een traject           | `alongLine`                                | Within 15 m of its line, on `geography`                                                                                                                                      |
| put                         | `drain`                                    | A street drain (gully pot) that is checked for trapped animals                                                                                                               |
| putcontrole                 | `drainCheck`                               | Looking into one drain once: animals per species alive/dead, "empty", or "failed" with a reason                                                                              |
| Dieren / Leeg / Niet gelukt | `animals` / `empty` / `failed`             | The three outcomes of a drain check                                                                                                                                          |
| reden                       | `failureReason`                            | Why a check did not succeed                                                                                                                                                  |
| ander dier                  | `otherAnimal`                              | An animal not on the official species list, by name, such as "muis"                                                                                                          |
| poging                      | `attempt`                                  | Any drain check, also one that did not succeed; a route's status follows its drains' newest attempts                                                                         |
| instructie                  | `drainTypeInstruction`                     | How to open a drain of one type, with steps and optionally a video                                                                                                           |
| lediging                    | `emptying`                                 | The municipality emptying a drain, from the yearly calendar                                                                                                                  |
| uittreedvoorziening         | `escapeDevice`                             | A ladder or ramp that lets animals climb out of a drain                                                                                                                      |
| emmer                       | `bucket`                                   | A bucket dug into the ground, usually along a fence                                                                                                                          |
| scherm                      | `fence`                                    | An amphibian fence along a road                                                                                                                                              |
| ronde                       | `round`                                    | Walking one transect once, from start to stop                                                                                                                                |
| waarneming                  | `observation`                              | A counted animal or number of animals: in a round, at a bucket or in a drain                                                                                                 |
| nulwaarneming               | (a `round` without observations)           | Effort with nothing found; always stored                                                                                                                                     |
| losse waarneming            | `incidentalObservation`                    | A report outside a regular round, also by visitors without an account (later)                                                                                                |
| intekening                  | `roundSignup`                              | An optional announcement "I will walk this transect around this time" (later)                                                                                                |
| aanmelding                  | `membershipRequest`                        | A new volunteer asking to join a working group; a coordinator approves                                                                                                       |
| maatregel                   | `protectionMeasure`                        | A fence, bucket, fauna tunnel or escape device                                                                                                                               |
| soort                       | `species`                                  | Official species list, managed by admins                                                                                                                                     |
| levend / dood               | `alive` / `dead`                           |                                                                                                                                                                              |
| onbekend                    | `unknown`                                  | Unknown species (photo required), or a missing value in imported data                                                                                                        |
| controlestatus              | `checkStatus`                              | When a transect, drain or bucket was last checked. Derived, never entered                                                                                                    |
| veiligheidstoets            | `safetyTest`                               | Safety test a volunteer passes before checking drains; versioned, renewed yearly                                                                                             |
| bevoegdheid                 | `safetyClearance`                          | The recorded result: test version, date and acceptance                                                                                                                       |
| seizoen                     | `season`                                   | 1 November to 31 October, named after the year it ends in                                                                                                                    |
| betrouwbaarheidsstatus      | `verificationStatus`                       | Self-registered, checked by coordinator, confirmed by expert, unknown or uncertain                                                                                           |
| betrouwbaarheidscheck       | `needsVerification`                        | Whether a species needs the check for rare species (slice 8). Set per species by platform admins                                                                             |
| standaardtegel              | `defaultTile`                              | Whether a species gets a tile of its own when counting (drain checks, later regular transects); one without is picked through "Ander dier". Set by platform admins           |
| weergave                    | `viewMode`                                 | `beginner`, `standard` or `advanced`. How the input screen looks; not a permission                                                                                           |
| rol                         | `role`                                     | What a user may do                                                                                                                                                           |
| bezoeker                    | `visitor`                                  | No account                                                                                                                                                                   |
| vrijwilliger                | `volunteer`                                |                                                                                                                                                                              |
| coördinator                 | `coordinator`                              | Per working group                                                                                                                                                            |
| profiel                     | `profile`                                  | A user's own name, phone number, email address and working groups; changed on the Profiel screen                                                                             |
| Verwijderd account          | `DELETED_ACCOUNT_NAME`                     | The fixed text shown wherever the name of a deleted account would appear. Not a term to vary                                                                                 |
| Voormalig lid               | `former_member` (an `AuditLogPerson` kind) | The fixed text in the audit log for a person no longer connected to the entry's organization. Not a term to vary                                                             |
| logboek                     | `auditLog`                                 | The record of who changed or decided what (`audit_log_entries`), read in the portal on the page Logboek                                                                      |
| organisatiebeheerder        | `organizationAdmin`                        |                                                                                                                                                                              |
| toegangssleutel             | `passkey`                                  | A key on a phone, laptop or security key that an admin uses to confirm admin power; unlocked with a fingerprint, face or PIN                                                 |
| hoofdbeheerder              | `platformAdmin`                            | PadVinder staff; manages all organizations                                                                                                                                   |
| tik                         | `tap`                                      | One press on a count button                                                                                                                                                  |
| website                     | `websiteUrl`                               | The organization's own website, shown to its members on Contact                                                                                                              |
| WhatsApp-community          | `whatsappCommunityUrl`                     | The invite link of the organization's WhatsApp community. Only members see it                                                                                                |
| WhatsApp-groep              | `whatsappGroupUrl`                         | The invite link of a working group's group in that community. Only the group's members see it                                                                                |
| Contact                     | `contact`                                  | The screen in Meer with a member's WhatsApp links and website, and where to ask                                                                                              |
| Werkt de app niet goed?     | `problemReport`                            | A message about the app that a logged-in user sends to the makers of PadVinder, optionally with their name and address. Was "Meld een probleem"                              |
| putnummer                   | `municipalId`                              | The municipality's own ID of a drain; identifies it across imports                                                                                                           |
| import                      | `drainImport`                              | A file of drains from the municipality, shown as an overview before anything changes                                                                                         |
| straten en paden            | `streetSegments`                           | The walkable ways of OpenStreetMap, cut at every crossing; platform-wide                                                                                                     |
| ver van een straat          | `farFromStreet`                            | A drain more than 15 m from every street and path. Not "ver van een pad": pad reads as a toad                                                                                |
| coördinatenstelsel          | `srid`                                     | The EPSG code of a file's coordinates: 28992, 4326 or 4258                                                                                                                   |
| onderhoud                   | `maintenance`                              | Planned work during which the site serves the maintenance page and the services are off                                                                                      |

Keep these names untranslated: PadVinder, Paddentrek Enschede, Pad uit de put, RAVON.

### Naming

The glossary lists identifiers in camelCase. Adapt the casing to where the name is used:

| Where                                                                   | Convention                         | Example                        |
| ----------------------------------------------------------------------- | ---------------------------------- | ------------------------------ |
| TypeScript variables, functions and object keys; JSON fields in the API | camelCase                          | `drainCheck`, `observedAt`     |
| TypeScript types and React components                                   | PascalCase                         | `DrainCheck`, `DrainCheckForm` |
| Files and directories                                                   | kebab-case                         | `drain-check-form.tsx`         |
| Database tables                                                         | snake_case, plural                 | `drain_checks`                 |
| Database columns                                                        | snake_case                         | `observed_at`                  |
| URL paths, for the API and for pages                                    | kebab-case, plural for collections | `/drain-checks`                |

## Repository layout

One monorepo with pnpm workspaces.

```
apps/
  mobile/           PWA for volunteers, phone only (Vite, served under /app/)
  portal/           Web portal: administration, reports, later public results (Vite)
  api/              Fastify API, SSE, and the static builds of mobile and portal
  worker/           Background jobs and queued mails; no HTTP
packages/
  contracts/        Zod schemas of the API contract, inferred types, the drain file parser
  db/               Drizzle schema, client, migrations, seed, drain import, street network, @padvinder/db/testing
  api-client/       openapi.json and the generated client (committed)
  logging/          The pino logger for API and worker
  monitoring/       Sentry for API and worker, browser envelopes, problem reports, @padvinder/monitoring/testing
  mail/             Mail texts, the SMTP mailer, buildMailForJob
  queues/           The pg-boss queues shared by API and worker (@padvinder/queues)
  ui/               Shared React components (Tailwind, shadcn/ui), Storybook, the map (@padvinder/ui/map) and its fixture
infra/
  alwaysdata/       Provisioning and deploy scripts for Alwaysdata, and their README
  container/        Dockerfile of the release image
  load-test/        The load test against staging (pnpm infra:load-test), run with tsx
  postgis/          Dockerfile of the PostGIS image the restore runs in
e2e/                Playwright tests (portal-*.spec.ts for the portal), helpers in e2e/helpers, uploads in e2e/fixtures
scripts/            Workspace setup and teardown, env loading, Vitest global setup
docs/               Repository settings, specs and plans, agent guides (docs/agents), emergency-procedures.md
.github/            CI workflows, the shared setup action, Dependabot
```

Shared packages export TypeScript source, with no build step. The api and worker bundle with tsdown (to `dist/main.js`), mobile and portal with Vite. A runtime dependency of a server bundle must be a direct dependency of that app, at the same version as in the packages that use it. The Vite apps get the dependencies of `packages/ui` (`sonner`, `radix-ui`, the map) through it, without listing them.

## Tech stack

**Decided** is settled: do not replace it without asking. **Proposed** is the working assumption. **Verify first** must be proven on Alwaysdata before features build on it.

### Frontend (mobile and portal)

| Area                     | Choice                                                                                                                                                                                                                                | Status  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| App form                 | PWA with React and TypeScript, built with Vite; `vite-plugin-pwa`, display `standalone`. No Capacitor for now                                                                                                                         | Decided |
| Styling and components   | Tailwind with shadcn/ui                                                                                                                                                                                                               | Decided |
| Data layer               | Client generated from the OpenAPI description, with TanStack Query. SSE updates the query cache                                                                                                                                       | Decided |
| Field queue storage      | IndexedDB through `idb` 8.0.4 (exact); `fake-indexeddb` 6.2.8 in tests (exact)                                                                                                                                                        | Decided |
| Routing                  | React Router                                                                                                                                                                                                                          | Decided |
| Maps                     | MapLibre GL JS 6.20.0 through react-map-gl 8.1.3 (`react-map-gl/maplibre`), both exact; base map OpenFreeMap vector tiles (style liberty), its URL only in `OPENFREEMAP_STYLE_URL`                                                    | Decided |
| Drawing lines on the map | Our own click handling on `Routing` from `terra-draw-route-snap-mode` 0.4.1 (exact; peer `terra-draw` 1.40.0) with `terra-route` 0.0.19 (exact); no Terra Draw drawing mode (`docs/superpowers/proofs/2026-12-route-editor-proof.md`) | Decided |
| Charts                   | ECharts. Not Recharts                                                                                                                                                                                                                 | Decided |
| Session                  | httpOnly cookie, the same in mobile and portal                                                                                                                                                                                        | Decided |
| Tests                    | Vitest for logic and components, Playwright for whole screens                                                                                                                                                                         | Decided |
| Package manager          | pnpm                                                                                                                                                                                                                                  | Decided |
| Lint and format          | Oxlint and Oxfmt for the whole monorepo; no ESLint, Prettier or Biome. Pinned exactly: `oxlint` 1.96.0, `oxfmt` 0.81.0 (Oxfmt was beta when chosen: review upgrades)                                                                  | Decided |

### Backend and hosting

| Area                   | Choice                                                                                                                                                                                                                                                                                                      | Status       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Language and framework | TypeScript 7 on Node.js 24 LTS (pinned in `.node-version`, `engines` and `devEngines`), with Fastify 5                                                                                                                                                                                                      | Decided      |
| API                    | JSON over HTTP (REST-like), described with OpenAPI, generated from the Zod schemas, never written by hand                                                                                                                                                                                                   | Decided      |
| Validation             | Zod 4; `fastify-type-provider-zod` 7 with `@fastify/swagger`                                                                                                                                                                                                                                                | Decided      |
| API client generator   | `@hey-api/openapi-ts` 0.99.0 (exact, pre-1.0) with its TanStack Query plugin                                                                                                                                                                                                                                | Decided      |
| PostgreSQL driver      | `pg` (pg-boss needs it too, so one driver)                                                                                                                                                                                                                                                                  | Decided      |
| Local HTTPS            | Optional: `pnpm dev:https` with a mkcert certificate                                                                                                                                                                                                                                                        | Decided      |
| Database               | PostgreSQL with PostGIS; separate databases for production and staging                                                                                                                                                                                                                                      | Decided      |
| Database access        | Drizzle ORM and Drizzle Kit `1.0.0-rc.6` (exact; 1.0 changes the migration folder format), Drizzle's runtime migrator. The query builder for every query; helpers in `packages/db/src/sql/` for what it cannot express                                                                                      | Decided      |
| Line geometry columns  | `geoJsonLineString` (`packages/db/src/schema/geometry.ts`) for lines; points use Drizzle's `geometry` with `mode: "xy"`                                                                                                                                                                                     | Decided      |
| Authentication         | Better Auth 1.7 (`better-auth@1.7.29`, exact) inside the API: email OTP plugin, sessions in PostgreSQL, Drizzle adapter, an allowlist of `POST` routes. No passwords ([auth.md](docs/agents/auth.md))                                                                                                       | Decided      |
| Passkeys for admins    | `@better-auth/passkey@1.7.29` (exact) in the API; `@simplewebauthn/browser` 13.3.0 (exact) in `packages/api-client` and both apps                                                                                                                                                                           | Decided      |
| Push                   | Web Push with `web-push` and our own VAPID key pair; subscriptions per device in PostgreSQL                                                                                                                                                                                                                 | Decided      |
| Hosting                | Alwaysdata Plus Small (1 CPU, 1 GB RAM), production and staging on the same plan                                                                                                                                                                                                                            | Decided      |
| Source and CI          | GitHub with GitHub Actions; the repository is public                                                                                                                                                                                                                                                        | Decided      |
| Error tracking         | Sentry (SaaS, EU region, free Developer plan), projects `padvinder-server` and `padvinder-browser`; `@sentry/node` 11.21.0 (exact) in `packages/monitoring`, `@sentry/react` in `packages/ui`; process metrics only (see [monitoring.md](docs/agents/monitoring.md)); no Sentry Logs, Replay or AI features | Decided      |
| Realtime               | Server-Sent Events on the API, fed by PostgreSQL `LISTEN`/`NOTIFY`. Verified on Alwaysdata (`infra/alwaysdata/README.md`, "Verification")                                                                                                                                                                   | Decided      |
| Background jobs        | pg-boss in the worker: cron, delayed jobs, retries; the API only queues jobs                                                                                                                                                                                                                                | Verify first |
| Processes              | Two services per environment, `padvinder-api` and `padvinder-worker`, talking only through PostgreSQL                                                                                                                                                                                                       | Verify first |
| Deployment             | CI builds one artifact with all dependencies, copies it with rsync over SSH, restarts the services through the Alwaysdata API; the same run builds and smoke-tests a container image                                                                                                                        | Proposed     |
| Files and photos       | Local disk behind a storage interface with a disk driver and an S3 driver; access through the API with temporary links                                                                                                                                                                                      | Proposed     |
| Email                  | Alwaysdata's own SMTP, with a mailbox on the account. Lettermint or Brevo if delivery fails                                                                                                                                                                                                                 | Verify first |
| Secrets                | GitHub Actions Secrets, set as environment variables on the services                                                                                                                                                                                                                                        | Proposed     |
| Extra backups          | Nightly encrypted `pg_dump` of the production database to Backblaze B2 (EU), all year, kept 35 days under Object Lock; one before every production deploy                                                                                                                                                   | Decided      |

## Constraints behind these choices

Weigh every new dependency or service against these:

- **Running costs stay very low.** Target under € 200 per year; the current design costs about € 70–75.
- **No vendor lock-in.** Plain Linux processes against a standard PostgreSQL. Moving host stays dump and restore, copying files and changing DNS. No provider-specific features.
- **As little third-party SaaS as possible** inside the application, unless free. Prefer our own backend and database. No Firebase, no Redis, no hosted auth.
- **Mainstream, debuggable technology.** Most code is written by AI; humans and agents must debug it with browser tools and `curl`.
- **Data stays in the EU.**
- **Phone only** for the mobile app. No tablet or desktop layouts there.

## Architecture rules

### Data integrity

- **Never lose or double-count a registration.** The app buffers registrations and resends them after a short connection drop, so every write from the field (a tap, an observation, a round, a drain check) is idempotent.
- **The client generates the ID, as a UUIDv7.** It is the record's primary key and its idempotency key: made once when the user acts, sent unchanged on every resend. A `POST` with an ID the server already has returns the stored record and changes nothing. The server never replaces a client-generated ID. (Administration records, accounts and sessions get server IDs: they are not field writes.)
- **There is no offline mode.** Buffering covers brief interruptions only. Build no sync or conflict resolution, but make no choice that rules out offline registration later.
- **Effort is always recorded.** A round without observations and an empty drain check are stored like any other; "nothing found" stays distinguishable from "not checked".
- **Check status is derived, never entered.** It follows from the latest round, drain check or bucket count. A round in progress shows as "being walked now", with start time and who. A background job closes a round without activity.
- **Transects, drains and buckets behave alike:** each has a check status and appears in the same lists and on the same map.
- **Corrections keep history.** The original stays traceable; the audit log records who changed or approved what. Exception: a person's own drain check is changed in place within 24 hours, without earlier versions (slice 4 design, "Corrections").
- **Missing values in imported data stay `unknown`.** Never fill them with assumptions.

### Time

- **The time of an action is not the time it arrived.** The client records when the user acted (`observedAt`, `startedAt`); the server records `receivedAt`. Reports and check status use the action time. Keep both, so a wrong phone clock can be detected.
- **Never read the time from a UUIDv7.**
- **Store every moment as `timestamptz`;** send ISO 8601 with an offset.
- **Day boundaries use Europe/Amsterdam,** never the server's time zone: "up to and including yesterday", scheduled jobs, sunset-based time blocks.

### Location and geometry

- **Store all geometry in WGS84 (EPSG:4326).** API, GeoJSON and MapLibre use the same.
- **Coordinate order is longitude, latitude.** Never pass a bare number pair: use GeoJSON or named `longitude` and `latitude` fields.
- **Distances and lengths are in meters,** computed on PostGIS `geography` or in a projected system, never in degrees.
- **Store the GPS accuracy in meters** with every position, as the device reports it.
- **Imports state their source coordinate system.** The importer reads it from the file or requires it as input, transforms to WGS84 in PostGIS and checks plausibility before saving. Never guess it from the values ([drains.md](docs/agents/drains.md)).

### Multi-tenancy, permissions and privacy

- **Organizations are strictly separated:** PadVinder → organization → working group → transects and volunteers. Scope every query by organization. The exceptions are the species list and the platform-wide street network tables; the street network is read only through an organization (`GET /api/street-network?organizationId=`, never a client-chosen box). A volunteer can belong to several working groups.
- **Role and view mode are separate.** Role and safety clearance decide what a user may do; the view mode only changes how the input screen looks. Never authorize on the view mode.
- **Enforce permissions on the server,** per row and per field. Risky actions on drains require a valid safety clearance.
- **Who sees names** (decided by the maintainer):
  - Fellow members of a shared working group see your name and role, nothing else.
  - Coordinators of that group and admins of that organization see name, email address and phone number, also of someone with a pending request to their group.
  - Platform admins see everything.
  - Names never appear in an export or download, for any role.
- **Not public:** drains, buckets, exact locations of observations, personal data. Public pages show transects and aggregated numbers only.
- **Photos are private until moderated.** Strip metadata and GPS from photos that become public.
- **Collect minimal personal data:** name, email (required), phone (optional), working group. No address, no date of birth. Children have no accounts.
- **Location:** GPS per observation and per drain check, in the foreground, after explicit consent. Never record a walked track; never use location in the background.
- **This repository is public.** Never commit secrets, real personal data, or real locations of drains, buckets or observations. Fixtures and seed data are made up.

### Permissions in code

Full rules in [permissions.md](docs/agents/permissions.md).

- **Routes reach the user only through `request.actor`.** A route that needs a login has `preHandler: app.requireActor` (401 `not_logged_in` otherwise). Never read the session cookie or call Better Auth from a route.
- **Decide only through `authorize(actor, permission)` or `decide(actor, permission)`** (`apps/api/src/permissions/rules.ts`). A route that compares a role itself is a defect. A new rule is a member of the `Permission` union, a case in `decide` and a case in `requiredConfirmation`; a missing case is a type error. Work in the field (`round.start`, `drainCheck.record`) decides on `fieldRelationTo`, where a platform admin's flag gives nothing; one's own round or check (`round.stop`, `round.view`, `drainCheck.change`) only its owner ([drain-checks.md](docs/agents/drain-checks.md)).
- **401, 403, 404:** 401 `not_logged_in` without a login; 404 `not_found` for a record the actor may not see at all, including everything in another organization, so its existence does not leak; 403 `not_allowed` for a record the actor may see but not change. 403 `passkey_required` means only an admin's passkey confirmation is missing; 403 `safety_test_required` that only a safety clearance for the season of the action is missing (`Decision` `safetyTest`, for `round.start` and `drainCheck.record`).
- **Admin power needs a passkey confirmation:** 10 minutes for the risky actions listed in `requiredConfirmation`, none for a first passkey, for viewing drains and transects, and for field actions (rounds, drain checks, the safety test) and `drainCheck.list`, 24 hours for the rest. An unconfirmed admin falls back to their other roles. Never read the window in a route.
- **Record an audit entry** (`recordAudit(tx, entry)`, in the transaction of the change) when one person decides or changes something about another person or about shared data. People appear by ID only: never a person's name, email address or phone number in `details` (names of things only under `THING_NAME_AUDIT_KEYS`).
- **An organization always has an admin, and an active working group a coordinator.** Code that removes an admin, a coordinator or a membership, or changes `active`, takes the organization's or group's lock, then counts and rereads under it.

### API and versioning

- **Zod schemas are the single source for the API contract,** in `packages/`. Fastify validates with them, OpenAPI is generated from them, the client from OpenAPI. Infer types; never write a shape twice. Never edit the generated OpenAPI description or client: change the schema and run `pnpm api:generate`.
- **The API is backward compatible.** An open app runs old code. Only add fields; never rename or remove one an old app uses.
- **Database migrations go in two steps:** add the new thing first, remove the old in a later release.
- **One error format,** `apiErrorSchema` (`packages/contracts/src/errors.ts`): `statusCode`, `error`, `message` (English, for developers) and `code`, a stable identifier from `apiErrorCodes`. Throw `apiError(status, code, message, issues?)` (`apps/api/src/errors.ts`); `issues` (`[{ path, message }]`) points at the field (apps read it with `apiErrorIssues`). List each route's errors with `...errorResponses(400, 401)` in `schema.response`. Validation failure is 400 `invalid_request` with `issues`. Apps choose their Dutch text from `code` (`apiErrorMessage` in `packages/ui/src/lib/messages.ts`) and never show `message`.
- **A typed email address** has one rule, `emailAddressSchema` (`isEmailAddress`) in `packages/contracts/src/email.ts`: trimmed, lowercased, valid, at most 254 characters, never the replaced address of a deleted account. The request schemas, the forms in `packages/ui` and `parseEmail` in `admin.ts` all use it; never write a second check.
- **An email address goes in the body of a request, never in its path or query** (request logs hold path and query). Example: `POST /api/users/lookup` with `{ email }`, not `GET /users?email=…`; it matches one whole address, never a part.
- **Page long lists by a cursor on their sort key, never by an offset** (an offset skips or repeats rows written between pages). Example: `listAuditLogEntries` sorts on (`occurred_at`, `id`) descending, answers `nextCursor` as `{occurredAt}_{id}` of the last entry (`momentCursorSchema` in `packages/contracts/src/moment-cursor.ts`, the one format for every list paged on a moment and an ID), and compares that pair as a row, served by the index on `audit_log_entries (occurred_at, id)`. A timestamp in a cursor has six decimals, made by PostgreSQL (`to_char` in UTC) and read back as `timestamptz`, never through a JavaScript `Date` (milliseconds only).
- **`PATCH` takes a partial object.** Present fields change, absent fields stay, `null` empties a field that may be empty. An unknown field or an empty body is 400 (`z.strictObject` plus a refine, as `updateMeRequestSchema`). The same body twice gives the same result. No JSON Patch, no `PUT`.
- **A role-dependent field** is left out of the answer (keys absent, not null) when the roles do not allow it or when only the passkey confirmation is missing; in the second case the response names it in `passkeyReveals`, never a 403 (`fieldAccess` in `apps/api/src/permissions/fields.ts`, see [permissions.md](docs/agents/permissions.md)). Test the raw JSON.
- **Minimum version:** the API reports the minimum app version; an older app shows "Werk de app bij" and reloads.
- **App version** is CalVer `YYYY.N.P`, for example `2027.1.0`; the year is the migration season, not the release date (December 2026 for the 2027 season is `2027.x`). It lives in `apps/mobile/package.json`; `PADVINDER_APP_VERSION` overrides it and must be plain `YYYY.N.P`. The build number is `PADVINDER_BUILD_NUMBER` (CI run number, default `dev`). Portal and API are identified by git commit.

### Backend

- **Connect to PostgreSQL on port 5432, not through pgBouncer (5433).** pgBouncer breaks `LISTEN`/`NOTIFY`.
- **Prefer Drizzle's query builder and operators over ``sql`…` ``.** Write queries, updates, check constraints, index conditions and test queries with `select`, `update`, `$with`, `eq`, `and`, `or`, `isNull`, `inArray`, `notExists`, `countDistinct`, `.desc()` and the like, so tables and columns are type-checked. A builder for a fragment without a `db` is `new QueryBuilder()` from `drizzle-orm/pg-core` (`sqlDrainIsDue`). What Drizzle has no API for (PostGIS functions, window functions, aggregates with `filter`, collations, `at time zone`, advisory locks, a column default from a database function) is a shared helper in `packages/db/src/sql/`: a small fragment inside a builder query that names its columns through the schema, never a whole `db.execute(sql`select …`)`. Oxlint (`no-restricted-imports`) rejects importing `sql` anywhere else; add a helper there instead.
- **Fastify listens on `::`.** Alwaysdata services are reachable over IPv6 only.
- **Prefer Drizzle's query builder and operators over ``sql`…` ``.** Write queries, updates, check constraints, index conditions and test queries with `select`, `update`, `$with`, `eq`, `and`, `or`, `isNull`, `inArray`, `notExists`, `countDistinct`, `.desc()` and the like, so tables and columns are type-checked. Use ``sql`…` `` only for what Drizzle has no API for (PostGIS functions, window functions, aggregates with `filter`, collations, `at time zone`, advisory locks, a column default from a database function), as a small fragment inside a builder query that names its columns through the schema; never a whole ``db.execute(sql`select …`)``. A builder for a fragment without a `db` is `new QueryBuilder()` from `drizzle-orm/pg-core` (`sqlDrainIsDue`).
- **API and worker communicate only through PostgreSQL.** The worker has no HTTP interface. Scheduling lives in pg-boss, not the host's cron. The API only queues jobs.
- **Live events and mails go in the transaction of the change:** `notify(tx, …)` and `queueMail(tx, job)` accept no plain `db`, so nothing is sent on rollback ([reference-examples.md](docs/agents/reference-examples.md), [mail.md](docs/agents/mail.md)).
- **File access goes through the storage interface.** Never read or write uploads directly from feature code.
- **Remove expired push subscriptions** when the push service answers 410.

### Frontend

- **Device features each live in their own module or hook** (position, wake lock, push, camera, vibration), so a later move to Capacitor touches few places. No general abstraction layer on top. Check the PWA limits per platform in [frontend.md](docs/agents/frontend.md) before designing a feature that depends on one; service worker, camera and push need HTTPS, also locally.
- **Shared code goes in `packages/`:** UI components, map, types and validation are written once for mobile, portal and API. Never duplicate types between frontend and backend.
- **UI components get Storybook stories with fixture data.** Stories are also the visual regression tests.
- **The input screen works with one hand and wet fingers,** for users young and old: large targets, high contrast, few steps.
- **Content is managed in the portal, not in code:** species, choice lists, count categories, drain types, help texts, FAQ, colors, settings and safety test versions. Never hard-code what an admin should be able to change.
- **The portal asks the API, never decides itself.** Hiding a button or menu item is convenience only.
- **Import the map from `@padvinder/ui/map`,** never from `@padvinder/ui`, so MapLibre stays out of bundles without a map.

### Logging

Details in [monitoring.md](docs/agents/monitoring.md). Log through `createLogger` from `@padvinder/logging`; pass errors as `{ err }`.

- **`error`:** a person must look at it; it becomes a Sentry issue. **`warn`:** unusual but handled. **`info`:** process life and one line per request. **`debug`:** development detail.
- **Never in a log line or error message:** a name, email address, phone number, IP address, cookie or header, login code, request body or coordinate. IDs are fine; log a value's kind or length when it would help.

## Development workflow

Needs Docker and pnpm 12 (it downloads Node 24). Run commands from the repository root. Setup, ports, local mail and the release are in [development.md](docs/agents/development.md).

| Command                                                  | What it does                                                                                                                                                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./scripts/setup-workspace.sh`                           | One-time setup per workspace, safe to repeat: `.env`, `pnpm install`, shared database and Mailpit containers, this workspace's databases, migrations, seed, Playwright Chromium                         |
| `pnpm dev`                                               | API, worker, mobile and portal with hot reload, in one process group                                                                                                                                    |
| `pnpm dev:https`                                         | Same over HTTPS, for an iPhone on the local network (POSIX shells)                                                                                                                                      |
| `pnpm check`                                             | Type check (also `scripts/`, `e2e/` and the root configs), Oxlint, Oxfmt check, `check:generated`, Vitest. **Every agent runs it before finishing**                                                     |
| `pnpm check:generated`                                   | Regenerates the OpenAPI description, the client and the migrations and fails if a file changed (review and commit the result)                                                                           |
| `pnpm test`, `pnpm test:e2e`                             | Vitest only; Playwright (needs plain `pnpm dev`, not `dev:https`)                                                                                                                                       |
| `pnpm test:visual:docker`                                | Storybook visual tests in the Playwright Docker image                                                                                                                                                   |
| `pnpm screenshots:update`                                | Same, rewriting the reference images in `packages/ui/src/__screenshots__`. The only way to make them                                                                                                    |
| `pnpm format`                                            | Oxfmt writes (also Markdown)                                                                                                                                                                            |
| `pnpm db:generate`, `db:migrate`, `db:seed`              | Create a migration after a schema change; apply migrations; seed made-up data                                                                                                                           |
| `pnpm api:generate`                                      | Regenerate `openapi.json` and the client after any API schema change                                                                                                                                    |
| `pnpm restore:backup`                                    | Restores a decrypted backup into an empty database or a local container ([docs/emergency-procedures.md](docs/emergency-procedures.md); the weekly test is in [backups.md](docs/agents/backups.md))      |
| `pnpm admin <command>`                                   | Organizations, working groups and roles against `DATABASE_URL` ([administration.md](docs/agents/administration.md))                                                                                     |
| `pnpm storybook`, `pnpm build`                           | Storybook for `packages/ui`; production builds of the apps                                                                                                                                              |
| `pnpm release:build`                                     | Builds everything into `release/` and `padvinder-release.tar.gz` (refuses a dirty tree; `--allow-dirty` for a local test)                                                                               |
| `pnpm release:image`, `pnpm release:smoke`               | Build the container image `padvinder:local` from the tarball; start it against a fresh database and check `/api/health`, `/app/` and `/`                                                                |
| `pnpm scan:secrets`, `pnpm lint:workflows`               | Gitleaks over the whole git history; actionlint with shellcheck over `.github/workflows` (both in Docker)                                                                                               |
| `pnpm infra:provision`, `infra:deploy`, `infra:services` | Plan or apply an environment's Alwaysdata resources; deploy a release tarball; switch or restart services, or turn maintenance on or off. Need the account's credentials (`infra/alwaysdata/README.md`) |
| `pnpm infra:load-test`                                   | Simulates up to 100 volunteers against staging and writes a result; never production ("Load test" in [infra/alwaysdata/README.md](infra/alwaysdata/README.md))                                          |
| `pnpm test:fake-host`                                    | `infra/alwaysdata` over SSH against a fake host container: `*.fake-host.test.ts`, not in `pnpm test`                                                                                                    |
| `./scripts/teardown-workspace.sh`                        | Drops this workspace's databases                                                                                                                                                                        |

- **Generated files are never edited by hand:** `packages/db/drizzle/**` (`pnpm db:generate`), `packages/api-client/openapi.json` and `src/generated/**` (`pnpm api:generate`). Commit them.
- **Every change goes through a pull request and CI,** on a short-lived branch from `main`. CI runs `check` and `scan` on every pull request, and `visual`, `e2e`, `release / build` and `deploy-test` when the change touches what they test (`scripts/lib/ci-jobs.ts`). Merging to `main` deploys to staging; production after the maintainer approves. Never install dependencies on the server.

### Comments and documentation

- **Comment only what the code cannot say:** a reason, a decision (with who made it and when), a constraint that is not visible, a unit. No comment that restates the code, an assertion or a test's name, and no JSDoc on a test's variables or on a helper whose name already says what it does.
- **Write a rule down in one place.** Each rule lives in this file or in the guide that owns its topic. Other guides, code comments, specs and plans link to it and add only what is specific to them; they never restate it. When a rule changes, only that place changes.
- **Cite a section by its document and its exact heading or bold lead:** `AGENTS.md, "Data integrity"`, `[testing.md](docs/agents/testing.md), "Seed data"` or `"Release" in [development.md](docs/agents/development.md)`. `scripts/lib/doc-sections.test.ts` fails when a section cited from code, `AGENTS.md`, `docs/agents/`, `.github` or an infra README no longer exists. Moving or renaming a section means updating its citations in the same pull request.

### Tests

Every change has tests, with no exception for small changes. How to write them: [testing.md](docs/agents/testing.md).

| Change                                    | Test it needs                                                                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Logic, validation, calculations           | A Vitest unit test                                                                                                                                                                               |
| API endpoint                              | A test against a real PostgreSQL with PostGIS, not a mock: the success case, a rejected invalid request, and the permission cases below                                                          |
| Anything behind a permission              | A test for each role that may, one for a role that may not, and one showing that a user from another organization is denied. Where working groups matter, also a user from another working group |
| Endpoint that takes writes from the field | A test that sends the same ID twice and finds one record                                                                                                                                         |
| Export or download                        | A test that the output contains no volunteer names                                                                                                                                               |
| UI component                              | A Storybook story with fixture data, which is its visual test; a Vitest component test for behavior                                                                                              |
| Flow across several screens               | A Playwright test                                                                                                                                                                                |
| Bug fix                                   | A test that fails without the fix                                                                                                                                                                |
| Database migration                        | Run it against a database that already holds data in the old shape                                                                                                                               |

## Open technical points

Do not assume an answer to these; ask or leave a clear note. Settled: the Zod, Fastify and OpenAPI library, Better Auth with Fastify, the Drizzle line column type, and Oxlint/Oxfmt (Oxlint's `correctness` category as errors; type checking separately through `tsc`).

- Whether pg-boss works reliably on Alwaysdata, and whether four processes fit in 1 GB. It works locally.
- Whether the mail queue works on Alwaysdata: the worker sending over Alwaysdata's SMTP, a list of twenty at the pause without landing in spam, and the API's own pg-boss instance ("Mail from the worker" under "Verification" in `infra/alwaysdata/README.md`).
- Whether Oxfmt sorts Tailwind classes, and whether type-aware linting is worth its cost in CI.
- Whether Alwaysdata's SMTP delivers well enough; otherwise Lettermint or Brevo.
- The format and coordinate system of the municipality's real drain data. The importer reads one GeoJSON format we make from it; its property names (`id`, `type`) may change once the real file is known (`parseDrainFile` in `packages/contracts/src/drain-file.ts` reads them in one place).
- Accessibility requirements (possibly WCAG), and the visual identity (red, white and a little black; exact colors, logo and typography not yet set).
