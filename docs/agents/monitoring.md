# Logging, monitoring and problem reports

Read this before touching logging, Sentry (server or browser), the Sentry tunnel, source maps or problem reports.

Design: `docs/superpowers/specs/2026-11-26-logging-and-monitoring-design.md`.

## Logging

Code: `packages/logging`.

- **One logger.** API and worker log JSON lines through `createLogger({ service, level })` from `@padvinder/logging`; every line has `service`, `level` and `msg`. Level from `LOG_LEVEL` (default `info`). Both install `installCrashHandlers`.
- **One logger per job.** `collectLines(logger, bindings)` derives it: same service, level, serializers and `scrub`, `bindings` on every line. It writes each line to the parent's output and keeps it (`lines()`, at most 1 MB, oldest dropped first); the drain import job stores a failed import's error log this way ([drains.md](drains.md)). Make one per job and pass it down, never children of it.
- **Errors go in as `{ err }`.** The `err` serializer (`serializeError`) keeps an allowlist of fields and never throws. A thrown non-`Error` is logged as its type and, for an object, its keys only, never its values. Never put an error's own properties or a request object in a line yourself.
- **Database errors lose their message.** Drizzle's `DrizzleQueryError` message holds the query (and with `paramsInErrors`, which `createDb` leaves off, its parameters); PostgreSQL's can quote a value. Both keep only name, stack frames, SQLSTATE `code`, `constraint`, `table` and `column`, also as a cause (`withoutDatabaseValues`, `packages/logging/src/database-error.ts`). The `logMethod` hook swaps such an `err` before writing, so Sentry's pino integration captures the copy too; Better Auth's lines get the same through `forwardLog` (`apps/api/src/auth/auth.ts`).
- **Addresses are scrubbed as a safety net.** `scrub` removes email addresses from every finished line via pino's `streamWrite` hook (`packages/logging/src/logger.ts`); `serializeError` also scrubs `message`, `stack` and kept text fields. A net, not permission: do not log an address.
- **One line per request.** Fastify's "incoming request" line is off. `OneLinePerRequest` (`apps/api/src/app.ts`) writes one `info` line, "request completed", with `req` (method, path without query or fragment, host), `res.statusCode`, `responseTime` and `reqId`; never the client's address or headers.
- **Health checks stay quiet:** the `/api/health` route has `logLevel: "warn"`, which `request.log` follows.
- **Tests** read the log with `createTestLogger` (`@padvinder/logging/testing`): `entries()` parsed, `text()` raw.
- **`pnpm dev` pretty-prints** through `pino-pretty`; staging and production write JSON.

### Levels

- **`error`:** a person must look at it; it becomes a Sentry issue. An unexpected error behind a 500, a mail dropped after its last try, a pool error, a failed job.
- **`warn`:** unusual but handled, often retried. A mail to be tried again, the notification listener reconnecting, the health check not reaching the database.
- **`info`:** process life (start, stop) and one line per request.
- **`debug`:** detail for development.
- **Never in a log line or an error message:** a name, an email address, a phone number, an IP address, a cookie or header, a login code, a request body, or a coordinate. IDs are fine. When a value would help, log its kind or its length.

## Sentry on the server

Code: `packages/monitoring`. Two projects: `padvinder-server` (API, worker, uptime monitor; `SENTRY_DSN`; the tag `service` tells API and worker apart) and `padvinder-browser` (app, portal, problem reports; `SENTRY_BROWSER_DSN`, used only by the API; the worker checks it at start-up through `readMonitoringSettings` but does not use it). Without `SENTRY_DSN` server Sentry is off; without `SENTRY_BROWSER_DSN` the tunnel and problem reports drop what they get (locally, in tests, in CI, in the container smoke test). Organization checklist, secrets and rollout: `infra/alwaysdata/README.md`, "Sentry".

- **Sentry starts first.** `apps/api/src/main.ts` and `apps/worker/src/main.ts` import only `@padvinder/monitoring`, read the settings, call `startServerMonitoring`, then `await import("./run")`. Sentry's `pg` instrumentation hooks the module at load, and the bundle hoists every static import of an external package to the top, so any other static import in `main.ts` would load `pg` before Sentry. Do not add one: `scripts/server-bundles.test.ts` fails when `dist/main.js`, through its static chunks, loads `pg`, `pg-boss`, `drizzle-orm`, `fastify`, `better-auth` or `nodemailer`.
- **Bad settings stop the service.** An invalid `SENTRY_DSN` (by `parseDsn`, repeated as `isHttpsDsn` in `infra/alwaysdata/src/config.ts`) or `PADVINDER_ENVIRONMENT` (`readMonitoringSettings`) stops it with only that message, never the value, before other env checks.
- **`error` lines are the issues.** The pino integration makes each `error` line one event; the Fastify integration's capture is off (`shouldHandleError: () => false`), so a thrown and logged error is one event, not two. Crash handlers log at `error`, flush with `flushMonitoring`, then exit.
- **Data collection.** `dataCollection` lists and turns off every category: user info, cookies, headers, bodies, query strings, query data, queues, stack frame variables, AI inputs. Since Sentry 11 an unset category is on, so never remove one. The only user field is `{ id }`.
- **Scrubbing.** `beforeSend`, `beforeSendTransaction` and `beforeBreadcrumb` run every string through `scrub`, reading `%40` as `@` (`scrubEvent`, `scrubBreadcrumb`), and cut query and fragment from every URL value (`URL_KEYS`: `url.path`, `url.full`, `http.target`, `http.url`, `url`, wherever they appear), because the Fastify instrumentation puts the raw `request.url` in `url.path` whatever `urlQueryParams` says. `scrubEvent` also drops request headers, cookies, body and query string, user fields but `id`, and `DROPPED_SPAN_ATTRIBUTES` (`user_agent.original`, set by the SDK whatever `dataCollection` says, plus the query and fragment attributes). It passes `sdkProcessingMetadata` unchanged: the SDK never sends it.
- **`beforeBreadcrumb` is load-bearing:** the SDK skips `beforeSend` for its own internal-exception events, which still carry the scope's breadcrumbs.
- **`traceLifecycle: "static"`.** The Sentry 11 default streams spans singly and skips `beforeSendTransaction`, so their text would go out unscrubbed. Static sends one transaction with its spans, which `beforeSendTransaction` scrubs. Do not change it.
- **Tracing.** `tracesSampler` samples every request and job except `/api/health`, `/api/events`, `/api/sentry-tunnel`, everything outside `/api/` (static files) and the worker's `heartbeat` job. Add spans with `withSpan(name, op, attributes, fn)` (the mail send does). `runJobInSpan({ name, id }, fn)` gives a pg-boss job its own trace, tagged `job.name` and `job.id`. Work that outlives its request, like a mail via `sendInBackground`, runs in `runInNewTrace` (own trace, own isolation scope), so its span does not end after the request's transaction was sent. Attributes are IDs and kinds, never a name, address or text.
- **The user.** `setMonitoringUser(id)` sets `{ id }` on the current isolation scope. The API sets it only in `requireActor` (via `identify`, `apps/api/src/permissions/actor.ts`). `loadActor` (event stream, `/api/health`) never does: the event stream reloads its actor outside the request, and Sentry clones the ambient isolation scope into later requests, so the user would land on someone else's events. Never call `setMonitoringUser` from code that can run outside a request.
- **Tests.** `createTestTransport` and `startFakeSentry` (`@padvinder/monitoring/testing`) capture what would be sent, in memory or on a local HTTP server. In a test, pass a transport to `startServerMonitoring` instead of a DSN. Check raw events for personal data, as the API tests do for `POST /api/system/test-error`.
- **`POST /api/system/test-error`** (`system.triggerTestError`, platform admins only) runs a query and throws: 500 `internal_error`, one Sentry issue with a trace holding the query. "Verification" in `infra/alwaysdata/README.md` uses it on staging.
- **Stack frames are relative to the release.** `startServerMonitoring` rewrites each frame's `filename` and `abs_path` to `app:///api/dist/...`, relative to `process.cwd()` (the release directory; option `root` is for tests), so the server account's home directory never reaches Sentry. Source maps match by debug ID, which the SDK reads before the rewrite and writes to `debug_meta` with the new path as `code_file`, so resolution does not depend on the path. A failed API start closes monitoring in a `finally` and again in `run.ts`, so "API failed to start" is sent even when cleanup throws.
- **Refused sends are logged.** The SDK is silent when Sentry refuses, so both services register `onSentrySendFailure` and log "Sentry did not take an event" at `warn` with `sentryStatus` (status or `no answer`) and `eventType`. The tunnel and problem reports log "Sentry did not take a browser envelope" and "Sentry did not take a problem report" with `sentryStatus` and `sentryAnswer`: Sentry's reason from its body (`forwardEnvelope`'s `detail`, scrubbed, at most 300 characters, e.g. `event submission rejected with_reason: ProjectId`), or the network error's code when no answer came. Warnings, never errors, so Sentry does not capture them again.
- **Never blocks the app.** Events go in the background; on shutdown API and worker flush about 2 seconds (`flushMonitoring`, `closeMonitoring`), and neither can reject.

## Process metrics

The API and the worker send process gauges to Sentry (`startProcessMetrics`, `packages/monitoring/src/process-metrics.ts`), so the maintainer can see their capacity on the 1 GB plan and set alerts for the migration season. `startApi` and `startWorker` start the sampler and stop it first on shutdown, before the pool ends. The one-off backup command starts none.

| Gauge                          | Unit          | Source                                                                                                                             | Service     |
| ------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `process.memory.rss`           | `byte`        | `process.memoryUsage().rss`                                                                                                        | API, worker |
| `process.memory.heap_used`     | `byte`        | `process.memoryUsage().heapUsed`                                                                                                   | API, worker |
| `process.cpu.utilization`      | `ratio`       | `process.cpuUsage()` (user and system) since the last sample ÷ wall time; usually 0–1, above 1 when other threads (GC, libuv) work | API, worker |
| `process.event_loop.delay_p99` | `millisecond` | `monitorEventLoopDelay`, reset after each sample                                                                                   | API, worker |
| `sse.connections`              | `none`        | The notification hub's listeners on `liveEventsChannel`                                                                            | API         |
| `db.pool.total`                | `none`        | `pg.Pool` `totalCount`                                                                                                             | API, worker |
| `db.pool.idle`                 | `none`        | `pg.Pool` `idleCount`                                                                                                              | API, worker |
| `db.pool.waiting`              | `none`        | `pg.Pool` `waitingCount`                                                                                                           | API, worker |

- **Every 30 seconds,** on an unreferenced timer, so it never keeps a process alive.
- **One attribute of our own:** `service` (`api` or `worker`). Environment and release come from Sentry's own `environment` and `release`; the SDK adds its `sentry.*` attributes and `server.address`. No user attribute and nothing about a request, also when the scope has a user.
- **Only with Sentry on.** Without `SENTRY_DSN` no sampler starts.
- **Never blocks the app.** A sample that throws is skipped with a `warn`.
- **Check on Alwaysdata:** "Verification" in `infra/alwaysdata/README.md`.

## Sentry over IPv4

Google's front end before Sentry's ingest refuses the Alwaysdata service machines' IPv6 address with a 403 HTML page ("Your client does not have permission…"). The services prefer IPv6, so everything was refused (found 27 November 2026; the SSH host is not refused).

- All Sentry traffic (events, transactions, browser envelopes, problem reports) goes over IPv4. `SENTRY_ADDRESS_FAMILY` (4) in `packages/monitoring/src/sentry-request.ts` is the one place that sets the address family. `postToSentry` (`http.request` or `https.request` with `family`, a timeout, never throwing) carries `forwardEnvelope` for the tunnel and problem reports; `sentryHttpModule` is the server SDK's `transportOptions.httpModule` in `startServerMonitoring` (keep-alive agent kept; a test transport replaces it). Database and SMTP keep Node's default.
- Not through a proxy: with `http_proxy` or `https_proxy` set, the proxy resolves Sentry's host.
- Tests reach a fake Sentry on `::1` only as `localhost` (`startIpv6OnlyFakeSentry`, `@padvinder/monitoring/testing`) and expect nothing to arrive; they skip without an IPv6 loopback or when `localhost` does not resolve to `::1`.
- A refused answer's `detail` from `forwardEnvelope` shows `[key]` instead of the DSN's key, because Google's page can echo the request URL.

## Sentry in the browser

- **Start.** `startBrowserMonitoring` (`packages/ui/src/monitoring/browser-monitoring.ts`) runs at the top of each app's `main.tsx`, before the first render, in production builds only; off under the Vite dev servers, so a developer's crash never reaches Sentry.
- **No real DSN.** The bundle holds `https://public@padvinder.invalid/1` (`PLACEHOLDER_DSN`) and sends everything to `tunnel: "/api/sentry-tunnel"`, so the DSN never reaches a browser and an ad blocker that knows Sentry's host sees nothing.
- **Same rules as the server:** every category off, `traceLifecycle: "static"`; `beforeSend`, `beforeSendTransaction` and `beforeBreadcrumb` scrub through `scrubBrowserEvent` and `scrubBrowserBreadcrumb`, which also strip attribute values from selectors.
- **At most 10 error events per page load** (`MAX_ERRORS_PER_PAGE_LOAD`), so an error loop costs 10 events, not hundreds.
- **Little from the page.** Console integration off; INP web vital off (it sends the tapped element's selector). `ui.click` and `ui.input` breadcrumbs keep only the element path as tag names plus a few attribute names (`elementPath`), never text, id, classes or attribute values.
- **Handled errors.** `captureHandledError(error)` reports an error the app handled but a person must look at (the field queue's failures); pass the error alone, never the data it was working on.
- **Ignored and recovered.** Offline network errors ("Failed to fetch" and its Safari and Firefox forms) are ignored as the whole message; the API reports its own 5xx. A failed chunk load after a deploy reloads once (`reloadOnPreloadError`).
- **Tags and release.** `service` (`app` or `portal`) and `app_version`; release is the build's commit (`__GIT_COMMIT__`, from `GIT_COMMIT`, set by `scripts/build-release.sh`; else `dev`).
- **User.** Only `{ id }`: each app's `AuthGate` sets it via `useBrowserMonitoringUser` (`setBrowserMonitoringUser`) and clears it on logout.
- **Source maps.** The release build injects debug IDs into the mobile and portal bundles and moves their maps to `release/sourcemaps/mobile` and `release/sourcemaps/portal` ("Release" in [development.md](development.md)). Browsers never get a map; Sentry finds one by debug ID.

## The tunnel

`POST /api/sentry-tunnel` (`apps/api/src/routes/sentry-tunnel.ts`) needs no login. As defence in depth, so the browser's scrubbing is not the only line, it rescrubs every envelope (`prepareBrowserEnvelope`, `packages/monitoring/src/envelope.ts`):

- keeps only item types `event`, `transaction`, `session`, `sessions`, `client_report`; drops replays, attachments and the rest;
- runs every string through `scrub`;
- removes session attributes `user_agent` and `ip_address`, and `sdkProcessingMetadata` everywhere;
- sets the browser project's DSN and environment;
- keeps the browser's release (events, transactions, sessions, the header's trace) when it is a full 40-character commit, because an installed app runs its old build until updated and its errors belong to that release; otherwise (`dev`, anything else) sets the server's;
- forwards to the ingest address of `SENTRY_BROWSER_DSN` without the phone's headers, so Sentry sees Alwaysdata's address, not the phone's.

Sentry's answer passes through for 2xx and 429 (with rate limit headers, which the SDK obeys); anything else is 502 `sentry_unavailable`. Without `SENTRY_BROWSER_DSN`: 204, envelope dropped. Body limit 200 KiB (413). Rate limit 120 envelopes a minute per client address (429 `too_many_requests`, `SENTRY_TUNNEL_LIMIT`), in process memory. The client address is `clientAddress`: a single-valued `X-Forwarded-For`, else one bucket shared by everyone (open row in `infra/alwaysdata/README.md`, "Verification"). Hidden from OpenAPI (`hide: true`), so not in the generated client; the browser SDK is its only caller.

## Problem reports

Design: the same spec, "Problem reports".

"Werkt de app niet goed?" sends a logged-in user's text to the makers of PadVinder as Sentry user feedback in the browser project. Contract: `problemReportRequestSchema` (`packages/contracts/src/problem-reports.ts`, strict): `message` (1 to 2000 characters), `includeContact`, `page`, `appVersion`, `app`, and optionally `eventId`, the crash event the report is about. Route `POST /api/problem-reports` (`apps/api/src/routes/problem-reports.ts`); hook `useReportProblem` (`packages/api-client/src/problem-reports.ts`).

- **Posted directly.** `buildFeedbackEnvelope` (`packages/monitoring/src/feedback.ts`) builds the envelope and `forwardEnvelope` posts it, instead of `captureFeedback` in the background, so the API knows Sentry's answer: 204 when taken, 502 `report_not_sent` when not (the form keeps the text and says so), 429 `too_many_reports` after 10 per account per hour. Without `SENTRY_BROWSER_DSN` it only logs the length, never the text, and answers 204.
- **Contact only by opt-in, from the profile.** Message and page go through `scrub`. Name and address are never in the body: with `includeContact` the server takes them from the actor's profile (a name only if set), and they are the one thing not scrubbed. Without it the report holds only the account ID, like every event. On production an alert rule mails the maintainer for every new report ("Sentry" in `infra/alwaysdata/README.md`).
- **Screens.** `ProblemReportForm` and `CrashFlow` live in `packages/ui/src/components/problem-report/`, with stories. App: "Werkt de app niet goed?" in the Meer menu (`/more/report-problem`). Portal: a header button next to the user's name opens the form in a modal.
- **Crashes.** `CrashScreen`'s "Vertel wat er gebeurde" opens the form in place, because the router may be what crashed; the report links to the crash event when it was sent (`captureCrash`, `sentErrorEventId`). Before login there is no report button, since the endpoint needs an account. The app also has a not-found screen.
