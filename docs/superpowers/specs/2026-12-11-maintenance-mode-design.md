# Maintenance mode

Issue: [#94](https://github.com/PadVinder-net/PadVinder/issues/94). Design of 11 December 2026.

## Intent

Some planned work stops the API and the worker for a while: upgrading Node or PostgreSQL on Alwaysdata, moving to a larger plan, and similar jobs. Today the site is a reverse proxy to the API service, and the API serves the portal (`/`), the app (`/app/`) and itself (`/api/`). With the services off, nothing of ours answers, and a visitor gets Alwaysdata's own error page. The installed app opens from its service worker cache but only says "Offline".

The maintainer wants one command that puts an environment in maintenance and back. Meanwhile, everyone who opens PadVinder sees a short PadVinder page saying that maintenance is going on.

## Goals

- One command switches an environment (staging or production) into maintenance and back.
- While maintenance is on, every page request gets a PadVinder maintenance page, and every API request gets a JSON error the app recognizes. This works with the API and the worker fully off.
- The installed app keeps its field writes in the queue and says "Onderhoud" instead of "Offline".
- No visitor sees Alwaysdata's error page during the switch, in either direction.

## Non-goals

- **No advance notice** in the app or portal ("maandag onderhoud"). Coordinators announce planned maintenance in the WhatsApp groups (the maintainer's decision, 11 December 2026).
- **No end time or message per maintenance:** the page text is fixed (maintainer's decision).
- **Not for unplanned outages.** "An outage on a migration night" in `docs/emergency-procedures.md` stays as it is. The restore procedure may use maintenance mode later, but this design does not change that procedure.
- **No maintenance switch inside the API** (a flag that refuses writes while the API runs). The cases this design covers stop the API, so such a flag would not help them.

## Anti-goals

- A field write lost or refused because of maintenance. The app must treat maintenance as "try again later", never as a refusal.
- A provision run or deploy that silently ends maintenance while the maintainer is still working.
- A page that loads anything from the stopped API (scripts, styles, images).

## Constraints

- Hosting stays as is: Alwaysdata, no extra service, no extra running process, no third-party host (AGENTS.md, "Constraints behind these choices").
- User-facing copy is Dutch; code, comments and docs are English (AGENTS.md, "Language").
- The API is backward compatible: an app on old code must behave sensibly during maintenance. An old app sees a 503 and retries its queue as it does for any 5xx (`classifyAnswer` in `apps/mobile/src/lib/field-queue/queue-outcome.ts`). A 503 is an answer, not a network failure, so the old app's bar shows "Versturen…" with its waiting items, not "Offline".
- The brand icon has one source, `packages/ui/assets/icon.svg` ([frontend.md](../../agents/frontend.md), "App icon"). Do not copy it into the repository a second time.

## Approaches

1. **Switch the site itself (chosen).** During maintenance, the environment's Alwaysdata site stops being a reverse proxy. It serves a static folder on the account, with Apache and an `.htaccess`. It needs no running process and costs nothing, and it works with the services fully off. Risk: the Alwaysdata API must be able to switch a site's type and back cleanly. This is unverified and is the first thing to prove on staging.
2. **A tiny standby service** (a minimal Node process with no database) that the site points to during maintenance. Full control, but it costs RAM from the 1 GB that production and staging share, and it is one more process to deploy and keep healthy. It buys nothing that approach 1 does not give.
3. **Switching DNS** to a static page elsewhere. Rejected: DNS changes spread slowly, and it adds a third-party host.

The maintainer chose approach 1 (11 December 2026).

**The staging proof is a go/no-go gate** _(my call)_. The plan's first step proves on staging that the site switches to a type that honors `.htaccess` and back. The site must keep its id, its addresses, its certificate and its proxy `url`, with no window of Alwaysdata's error page. If the proof fails, the work stops and goes back to the maintainer with what was found. The plan does not fall back to approach 2 on its own.

## Design

### The page

Fixed Dutch text (the maintainer's wording):

```
        [logo]
      PadVinder

Momenteel verrichten we onderhoud.
De app is zo weer terug.
```

- One self-contained HTML file: inline CSS, the logo inlined as SVG from `packages/ui/assets/icon.svg`, no external requests. Red, white and a little black, with the brand red `#c8102e` (the colors of the app icon). The `<title>` is "PadVinder". It reads well on a phone, and also on the portal's desktop.
- _(Builder's call:)_ whether the HTML is built from a template at command time (the icon read from its source file) or at release build time. Either way, the icon is never committed a second time, and a unit test checks that the page holds both sentences and the inline logo and references no URL.

### What answers what

While maintenance is on, the site serves a folder on the account (_my call:_ `padvinder/<env>/maintenance/`, next to `current` and the releases), through an `.htaccess`:

| Request        | Answer                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/api/*`       | `503`, `Content-Type: application/json`, a body in `apiErrorSchema`'s shape with `code: "maintenance"`, `Retry-After: 300` |
| any other path | `503`, the HTML page, `Retry-After: 300`, `Cache-Control: no-store`                                                        |

- _(My call:)_ status `503` everywhere, so search engines and the uptime monitor see a temporary state, and the app's queue retries.
- The JSON body is fixed: `{"statusCode":503,"error":"Service Unavailable","message":"PadVinder is in maintenance.","code":"maintenance"}`.
- The `.htaccess` mechanism (`RewriteRule … [R=503]` with `ErrorDocument`, or another way) is the builder's call. The first plan step proves it on staging: the site type that honors `.htaccess` on Alwaysdata, the status, the headers, the JSON content type, and that `/app/…` and deep links get the page.

### The command

Two new modes of `pnpm infra:services` (`infra/alwaysdata/src/cli/services.ts`), beside `--enable`, `--disable` and `--restart`:

- **`--maintenance-on`**, in this order:
  1. Write the maintenance folder over SSH (the page, the JSON body, the `.htaccess`), replacing what is there.
  2. Switch the environment's site from `reverse_proxy` to the static type with that folder as its root, then read the site back to check that the API applied it (as `setServicesEnabled` does for services).
  3. Check from outside that the public address answers `503` with `code: "maintenance"` on `/api/health`. Retry for a short while, since Alwaysdata applies site changes with a delay. Stop with an error, and leave the services running, if it does not.
  4. Turn off the API and the worker (`setServicesEnabled(…, false)`).
- **`--maintenance-off`**, in this order:
  1. Turn on the API and the worker, and restart them.
  2. Wait until the API is healthy, without going through the public address (it still answers the maintenance page). _(Builder's call:)_ how. One way is to ask `/api/health` from the server over SSH, at the service's own address and port.
  3. Switch the site back to `reverse_proxy` with its usual settings (the same values as `resources.ts` gives provisioning), read it back, and check from outside that `/api/health` answers `200`.
  4. Leave the maintenance folder in place; the next `--maintenance-on` overwrites it.

Both modes are safe to run again: `on` while already on rewrites the folder and checks again; `off` while already off only checks the services and the site.

**Whether maintenance is on** is read from Alwaysdata, not stored anywhere: the environment's site is not of type `reverse_proxy` (_my call_: one source of truth, nothing to get out of step).

**Other commands while maintenance is on** (the maintainer agreed to provisioning refusing):

- `pnpm infra:provision` (and the Provision workflow) refuses for that environment, before any change, and says to run `--maintenance-off` first. Otherwise it would set the site back to `reverse_proxy`.
- _(My call:)_ `pnpm infra:deploy` (and the Deploy workflow) refuses the same way. A deploy turns on disabled services (`enableDisabledServices`) and checks health through the public address, so it would fail anyway, after restarting services in the middle of maintenance.
- _(My call:)_ `--enable`, `--disable` and `--restart` stay allowed, so the maintainer can start the services to check them while visitors still get the page.
- _(My call:)_ the refusal only guards runs that start during maintenance. A Deploy or Provision already running when `--maintenance-on` starts is not detected. The runbook says to check in GitHub Actions that none is running or queued for that environment first. A staging Deploy started by a merge during staging maintenance fails red with the refusal. That is intended: re-run it after `--maintenance-off`.
- _(My call:)_ `--maintenance-off` always leaves the services on, also on staging when they were off before. The maintainer turns staging off again with `--disable` or the Staging services workflow if wanted. Remembering the earlier state would need storage, against "nothing stored".

A GitHub workflow for maintenance is not part of this design: the maintainer runs the command from the laptop, as with `--enable` and `--disable` today.

### The app

- **Contract.** `maintenance` joins `apiErrorCodes` (`packages/contracts/src/errors.ts`), with a comment that the static maintenance site answers it, not the API.
- **The queue.** `classifyAnswer` already retries a 503, so the queue logic does not change.
- **The maintenance state** _(my call)_ comes from every API answer the app gets: queue and replay sends, and queries and mutations through the generated client. The live events stream is left out, because `EventSource` cannot read a status (the controller's ruling). It does not come from queue sends only, because with an empty queue nothing would ever be sent and "Onderhoud" would never show. It is a small app-wide store, like the connection state in `use-connection.ts`. An answer with `code: "maintenance"` sets it, and any other answer from the server clears it.
- **The connection bar** shows "Onderhoud" while the state is set, also when nothing waits. Refused items still win the bar, as they do today. _(My call:)_ the second line works as it does for "Offline": the count of waiting items ("N controles nog te versturen"), and none when nothing waits.
- **Other requests** that fail during maintenance (login, Start ronde, the safety test, any query) get the Dutch text through `apiErrorMessage` (`packages/ui/src/lib/messages.ts`): "Momenteel verrichten we onderhoud. De app is zo weer terug."
- **Opening the app** while maintenance is on:
  - A browser without the app cached gets the HTML page, because every path answers it.
  - An installed app that is already open keeps working: an open round and its checks go into the queue. `VersionGate` already lets the app render when `/api/version` fails.
  - An installed app that starts from scratch stops at the login gate. `/api/me` fails, so `useAuthGate` gives `failed`, and the queue provider is not mounted. This is the same as a cold start without a connection today. The retry screen (`AuthGateView`) shows the maintenance text as its `failedText` when the failed `/api/me` answered `code: "maintenance"`, instead of the connection message. Letting a known account into the app without the server is out of scope (the maintainer's decision, 11 December 2026): it would be a step toward offline mode. Waiting items stay in IndexedDB and are sent once the app gets past the gate.
- The portal needs no change: a page load gets the HTML page; an open portal tab's requests get the JSON, and its error text comes from `apiErrorMessage` as above.

### Monitoring

The Sentry uptime monitor on `https://padvinder.net/api/health` will alert during production maintenance. _(My call:)_ accept it. The runbook says to expect the alert, or to mute the monitor in Sentry for the duration. No code change.

## Documentation

- `infra/alwaysdata/README.md`: the new modes in the commands table, and a section "Maintenance" in "Operating notes": when to use it, the order of steps, that provision and deploy refuse meanwhile, the uptime alert, and a line in "Verification" for the staging proof.
- AGENTS.md: the `infra:services` row names the new modes, and the glossary gets **onderhoud** / `maintenance` ("Planned work during which the site serves the maintenance page and the services are off").
- [frontend.md](../../agents/frontend.md), "The app's layout": the connection bar's maintenance state.

## Tests

- **Infra:** unit tests of the command's order and of the refusals (provision, deploy) against the fake Alwaysdata API in `infra/alwaysdata/src/testing`. A fake-host test (`*.fake-host.test.ts`) that writes the maintenance folder over SSH.
- **Page:** a unit test of the generated page and JSON (both sentences, inline logo, no URL, JSON parses as `apiErrorSchema` with `code: "maintenance"`).
- **App:** unit tests of the maintenance state (set by a maintenance answer, cleared by any other), a Vitest component test and a Storybook story of the connection bar in its maintenance state (with and without waiting items), a test of the gate's retry screen with a maintenance answer, and a test of `apiErrorMessage("maintenance")`.
- **Real host:** the staging proof (see "What answers what") is manual and recorded in the README's "Verification", as other Alwaysdata behavior is.

## Left to the builder

- How the page is built (template at command time or at release build time).
- The `.htaccess` rules and the Alwaysdata site type that serves them, once proven on staging.
- How `--maintenance-off` checks the API's health without the public address.
- How every API answer reaches the maintenance store (a fetch wrapper in the client, the query cache's error handler, or another way).
