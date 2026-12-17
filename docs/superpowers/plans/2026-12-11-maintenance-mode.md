# Maintenance mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command puts an environment in maintenance: the Alwaysdata site serves a static PadVinder page (HTML for pages, JSON `503 maintenance` for `/api/*`) while the API and worker are off. The app says "Onderhoud" instead of "Offline".

**Architecture:** `infra/alwaysdata` gets a `maintenance.ts` module. It writes a static folder over SSH, switches the environment's site between `reverse_proxy` and a static type, and checks the public answer. `pnpm infra:services` exposes it as `--maintenance-on` and `--maintenance-off`, and provision and deploy refuse while it is on. Whether it is on is read from the site's type. In the app, a small store is fed by every API answer (the generated client's response interceptor and the field queue's `send`). The store drives a new state of `ConnectionBar`. The login gate's retry screen shows the maintenance text when `/api/me` answered `maintenance`.

**Tech Stack:** TypeScript, Alwaysdata REST API (`infra/alwaysdata/src/api.ts`), SSH (`remote.ts`), Apache `.htaccess`, React, the hey-api fetch client, Vitest, Storybook visual tests.

**Spec:** `docs/superpowers/specs/2026-12-11-maintenance-mode-design.md`

## Global Constraints

- Page copy, exact: "PadVinder" (heading), "Momenteel verrichten we onderhoud." and "De app is zo weer terug." Logo: `packages/ui/assets/icon.svg`, inlined at command time, never committed a second time.
- `maintenanceMessage` (app and portal), exact: "Momenteel verrichten we onderhoud. De app is zo weer terug."
- Bar title, exact: "Onderhoud".
- Every maintenance answer is `503` with `Retry-After: 300` and `Cache-Control: no-store`. The JSON body is exact: `{"statusCode":503,"error":"Service Unavailable","message":"PadVinder is in maintenance.","code":"maintenance"}`.
- Maintenance folder: `padvinder/<env>/maintenance/` (relative to the account home).
- Whether maintenance is on is read from Alwaysdata: the environment's site has a `type` other than `reverse_proxy`. Nothing is stored.
- The page loads nothing from outside: no `src=`, `href=` or `url(` pointing anywhere, except the in-page SVG.
- Infra lines that are printed go through `redactForLog`, as the existing CLIs do.
- Code English, UI copy Dutch, `je` form (AGENTS.md, "Language"). `pnpm check` passes before each task is reported done.
- Never run anything against the real Alwaysdata account in Tasks 2–6. Only Task 1 (the maintainer) touches staging.

## Review Focus

1. **`--maintenance-on` when the public check fails** (Alwaysdata slow to apply, wrong `.htaccess`): the services must stay on and the command must exit 1 with a clear next step. Pinned in Task 3 ("public check fails leaves services on").
2. **`--maintenance-off` when the API never gets healthy** (a bad Node upgrade): the site must stay on the maintenance page, and the command must exit 1, never switching the site back to a dead proxy. Pinned in Task 3 ("unhealthy API keeps the page").
3. **Running either mode twice** (the maintainer retries after a failure halfway): `on` when on, `off` when off must succeed and change nothing needlessly. Pinned in Task 3 ("on twice", "off when off").
4. **A 503 from the real API** (Alwaysdata's proxy, or a crash) without `code: "maintenance"`: it must not show "Onderhoud". Pinned in Task 5 ("plain 503 is not maintenance").
5. **Offline while the store still says maintenance:** "Offline" wins. Pinned in Task 4 (`connectionBarText` precedence test).

---

### Task 1: Maintainer gate: prove the site switch on staging

**This task is for the maintainer, not an agent.** The controller asks the maintainer to do it and waits. It is the go/no-go gate in the spec ("Approaches"). If any check fails, stop all work and bring the findings to the maintainer.

- [x] **Step 1: Read the staging site as it is.** Run `pnpm infra:provision --environment staging --inspect`, and write down the site's `id`, `type`, `addresses`, `ssl_force`, `url` and every other field.
- [x] **Step 2: Put a test folder on the account.** Over SSH, make `padvinder/staging/maintenance/` with three files: `index.html` (any text), `maintenance.json` (the exact body under "Global Constraints"), and this `.htaccess`:

```apache
RewriteEngine On
RewriteCond %{ENV:REDIRECT_STATUS} ^$
RewriteRule ^ - [R=503,L]
<If "%{REQUEST_URI} =~ m#^/api/#">
  ErrorDocument 503 /maintenance.json
</If>
<Else>
  ErrorDocument 503 /index.html
</Else>
Header always set Retry-After "300"
Header always set Cache-Control "no-store"
```

- [x] **Step 3: Switch the site type through the API.** Use a `PATCH /v1/site/<id>/` with `{"type":"static","path":"/home/<account>/padvinder/staging/maintenance/"}`. Watch the site in the panel meanwhile. Write down:
  - whether the API accepts the switch in place (same `id`), or which other type works if `static` ignores `.htaccess`. Alwaysdata's Apache types are the candidates; the docs are at https://help.alwaysdata.com/en/api/,
  - the exact field names for the type and the folder,
  - how many seconds until the public address answers from the folder.
- [x] **Step 4: Check the answers from outside.**

Run: `curl -si https://staging.padvinder.net/api/health; curl -si https://staging.padvinder.net/app/kaart; curl -si https://staging.padvinder.net/`

Expected: each answers `503` with `Retry-After: 300` and `Cache-Control: no-store`. The first answers with the JSON body and a `Content-Type` of `application/json`, the other two with the HTML. If the JSON's content type is wrong, adjust the `.htaccess` (`<Files maintenance.json> ForceType application/json </Files>`) and write the final version down.

- [x] **Step 5: Check the service's own address from the server.** Over SSH, run `curl -fsS http://services-<account>.alwaysdata.net:8301/api/health` while the staging API runs. Expected: the health JSON. This is how Task 3 checks health during `--maintenance-off`. If `curl` is missing, try `node -e` with `fetch` and write down which works.
- [x] **Step 6: Switch back.** `PATCH` the site with the fields from Step 1 (`type: "reverse_proxy"`, `url`, `addresses`, `ssl_force`). Check that `https://staging.padvinder.net/api/health` answers `200` and the certificate is still valid. Write down whether any field had to be sent again, and whether Alwaysdata's own error page showed at any moment.
- [x] **Step 7: Record.** Put the results in a comment on issue #94: the type and field names, the final `.htaccess`, the delay, the health command and any field to resend. The controller copies them into Tasks 2 and 3 before dispatching them.

**Results (maintainer, 17 December 2026): go.**

- The staging site is `id` 1108610. The switch happens in place: the `id` stays the same, and there is no noticeable delay.
- The maintenance fields are `{"type":"static","path":"/home/<account>/padvinder/<env>/maintenance/"}`, as in Step 3. Tasks 2 and 3 use them as proven.
- The `.htaccess` from Step 2 works unchanged: status, headers, the JSON's content type and deep links. It is the final version, with no `ForceType` needed.
- The health check without the public address works: `curl -fsS http://services-<account>.alwaysdata.net:<apiPort>/api/health` over SSH.
- Switching back works with the fields of `proxySiteFields` (`type`, `addresses`, `ssl_force`, `url`).
- The test folder `padvinder/staging/maintenance/` is still on the account. The first `--maintenance-on` overwrites its three files.

---

### Task 2: The maintenance files

**Files:**

- Create: `infra/alwaysdata/maintenance/index.html` (template, `{{logo}}` placeholder where the SVG goes)
- Create: `infra/alwaysdata/maintenance/.htaccess` (the final version from Task 1)
- Create: `infra/alwaysdata/maintenance/maintenance.json` (the exact body)
- Create: `infra/alwaysdata/src/maintenance-files.ts`
- Test: `infra/alwaysdata/src/maintenance-files.test.ts`

**Interfaces:**

- Produces: `maintenanceFiles(): Promise<{ name: "index.html" | ".htaccess" | "maintenance.json"; content: string }[]>`. It reads the three templates and `packages/ui/assets/icon.svg` (paths resolved from `import.meta.dirname`) and replaces `{{logo}}` with the SVG's markup (the XML declaration stripped, if present).

The HTML: `<html lang="nl">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<title>PadVinder</title>`, and inline CSS only. Centered: the logo (about 96 px), an `<h1>` "PadVinder", then the two sentences as paragraphs. White background, black text, the heading in `#c8102e`, system font stack. Readable on a phone and on a desktop.

- [ ] **Step 1: Write the failing tests** in `maintenance-files.test.ts`:
  - `"the page holds the copy and the inline logo"`: `index.html` contains `Momenteel verrichten we onderhoud.`, `De app is zo weer terug.` and `<svg`, and no `{{logo}}`.
  - `"the page loads nothing from outside"`: `index.html` does not match `/\b(src|href)\s*=|url\(/` (the logo's SVG has none; check `icon.svg` first, and narrow the regex to outside `<svg>…</svg>` if it does).
  - `"the JSON is a maintenance error"`: `JSON.parse(maintenance.json)` equals the exact body, and `apiErrorSchema.parse` (from `@padvinder/contracts`) accepts it. Task 4 adds the `maintenance` code to the contract; until then, compare `code` to the string `"maintenance"` and add the schema check in Task 4.
  - `"the .htaccess answers 503 with Retry-After"`: contains `R=503`, `Retry-After "300"` and `Cache-Control "no-store"`.
- [ ] **Step 2: Run them to see them fail.** Run `pnpm vitest run infra/alwaysdata/src/maintenance-files.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Write the three templates and `maintenanceFiles()`.**
- [ ] **Step 4: Run them to see them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git add infra/alwaysdata/maintenance infra/alwaysdata/src/maintenance-files*` and `git commit -m "Add the maintenance page and its Apache rules"`. If `.htaccess` is ignored or not packaged, check `.gitignore` and the oxfmt ignore list.

---

### Task 3: Turn maintenance on and off; provision and deploy refuse meanwhile

**Files:**

- Modify: `infra/alwaysdata/src/resources.ts` (extract the site's fields)
- Create: `infra/alwaysdata/src/maintenance.ts`
- Test: `infra/alwaysdata/src/maintenance.test.ts`
- Modify: `infra/alwaysdata/src/cli/services.ts` and `cli/services.test.ts`
- Modify: `infra/alwaysdata/src/cli/provision.ts` and `cli/provision.test.ts`
- Modify: `infra/alwaysdata/src/deploy.ts` and `deploy.test.ts`
- Create: `infra/alwaysdata/src/maintenance.fake-host.test.ts`
- Modify: `infra/alwaysdata/README.md`, `AGENTS.md`

**Interfaces:**

- Consumes: `maintenanceFiles()` (Task 2); `setServicesEnabled`, `findServices`, `restartServices`, `enableDisabledServices` (`services.ts`); `Remote.writeFile`, `Remote.exec` (`remote.ts`); `environments`, `environmentDirectory` (`environments.ts`).
- Produces, in `resources.ts`: `proxySiteFields(account: string, env: EnvironmentName): Record<string, unknown>`, the `fields` object that `desiredResources` now uses for the site (unchanged values); and `siteIdentity(env: EnvironmentName): Identity`.
- Produces, in `maintenance.ts`:
  - `maintenanceDirectory(env: EnvironmentName): string`, which gives `padvinder/<env>/maintenance`.
  - `maintenanceSiteFields(account: string, env: EnvironmentName): Record<string, unknown>`, the type and folder fields from Task 1. Mark any field name not proven in Task 1 `UNVERIFIED`, as `resources.ts` does.
  - `findSite(api: AlwaysdataApi, env: EnvironmentName): Promise<Resource>`, with the same one-match rule and message style as `findServices`.
  - `isMaintenanceOn(site: Resource): boolean`, which gives `site.type !== "reverse_proxy"`.
  - `assertNotInMaintenance(api, env, what: string): Promise<void>`. It throws `"<env> is in maintenance: <what> would end it. Run pnpm infra:services --environment <env> --maintenance-off first."`
  - `turnMaintenanceOn(options: MaintenanceOptions): Promise<void>` and `turnMaintenanceOff(options: MaintenanceOptions): Promise<void>`.
  - `type MaintenanceOptions = { api: AlwaysdataApi; remote: Remote; env: EnvironmentName; account: string; log(line: string): void; fetch?: typeof fetch; timeoutMs?: number; intervalMs?: number }`. Defaults: `timeoutMs` 180 000 and `intervalMs` 5 000, as in `health-check.ts`.

The order of steps is the spec's ("The command"). The public check fetches `<publicOrigin>/api/health`. For `on` it expects 503 with `code` `"maintenance"`; for `off` it expects 200 with `status` `"ok"`. It retries until the timeout, with each request capped at 10 s. `off`'s health check before switching runs the command from Task 1 Step 5 through `remote.exec`, with the same loop.

- [ ] **Step 1: Write the failing tests** in `maintenance.test.ts`, against `startFakeAlwaysdata()` with a staging site (`type: "reverse_proxy"`) and the two services. Use a stub `Remote` that records `writeFile` and `exec` calls (and answers `exec` with a health body), and a stub `fetch`:
  - `"on writes the folder, switches the site, checks, then disables the services"`: the `writeFile` paths are `padvinder/staging/maintenance/{index.html,.htaccess,maintenance.json}`. The site's fields then equal `maintenanceSiteFields`, both services are `is_disabled: true`, and the site PATCH comes before the service PATCHes.
  - `"public check fails leaves services on"`: `fetch` keeps answering 502, with `timeoutMs` 50 and `intervalMs` 10. It rejects with a message naming the address, and the services are still `is_disabled: false`.
  - `"on twice"`: a second `on` rewrites the folder, checks again and succeeds.
  - `"off enables, waits for health over SSH, then switches back"`: the services end enabled and restarted, the site's fields equal `proxySiteFields`, and the site PATCH comes after the health `exec`.
  - `"unhealthy API keeps the page"`: the health `exec` keeps failing. It rejects, and the site is still the maintenance type.
  - `"off when off"`: with the site already `reverse_proxy`, it sends no site PATCH, still enables the services and checks health, and succeeds.
  - `"assertNotInMaintenance throws only while on"`.
- [ ] **Step 2: Run them to see them fail.** Run `pnpm vitest run infra/alwaysdata/src/maintenance.test.ts`. Expected: FAIL.
- [ ] **Step 3: Extract `proxySiteFields` and `siteIdentity`** in `resources.ts`. The existing `resources.test.ts` and `provision.test.ts` must pass unchanged.
- [ ] **Step 4: Implement `maintenance.ts`.** After each site PATCH, read the site back and compare the fields, as `setServicesEnabled` does. On a difference, throw and name the field.
- [ ] **Step 5: Run them to see them pass.** Same command. Expected: PASS.
- [ ] **Step 6: The CLI.** In `cli/services.ts`:
  - Add the actions `maintenance-on` and `maintenance-off` (flags `--maintenance-on` and `--maintenance-off`), and extend `usage` and the "Choose exactly one" message.
  - For these two actions only, `main` loads the config with `ssh: true` and makes the remote as `cli/deploy.ts` does.
  - `runServices` takes an optional `remote` and `fetch`.
  - It prints `"Maintenance is on for <env>: the site shows the maintenance page and the services are off."` and `"Maintenance is off for <env>: the services run and the site proxies to the API."`

  Tests in `cli/services.test.ts`: both flags parse, and two flags together are a `UsageError`. A `--maintenance-on` run with stubs exits 0 and prints the line. A failure exits 1 with a redacted `Failed:` line.

- [ ] **Step 7: The refusals.**
  - `runProvision`: when `args.apply` and the site exists and `isMaintenanceOn`, print the `assertNotInMaintenance` message and return 1 before `applyPlan` or any SSH write. Without `--apply`, print it as a `Warning:` line and go on with the plan.
  - `deploy()`: call `assertNotInMaintenance(api, env, "a deploy")` right after `findServices`, before any remote command.

  Tests: provision with `--apply` and a maintenance site has no writing request in `fake.requests` and exits 1. Provision without `--apply` warns and exits 0. A deploy with a maintenance site rejects before any `remote.exec`.

- [ ] **Step 8: The fake-host test** `maintenance.fake-host.test.ts`. Follow the pattern of `deploy.fake-host.test.ts`. Run `turnMaintenanceOn`'s folder write (the real `createSshRemote` against the fake host) and check the three files and their content on the host. Run it with `pnpm test:fake-host`. Expected: PASS.
- [ ] **Step 9: Docs.**
  - `infra/alwaysdata/README.md`: add the two flags to the commands table row of `infra:services`.
  - The same file gets a section `### Maintenance` under "Operating notes". It covers when to use it, and to check first that no Deploy or Provision runs or waits for that environment in GitHub Actions. It gives the order of `on` and `off`, says that provision (`--apply`) and deploy refuse meanwhile and that a staging deploy merged meanwhile fails (re-run it after), and says that `--maintenance-off` leaves the services on. It also covers the Sentry uptime alert to expect or mute.
  - The README's "Verification" gets a row for Task 1's proof, with its date and result.
  - `AGENTS.md`: the `infra:services` row in the command table mentions maintenance. The glossary gets the row `| onderhoud | \`maintenance\` | Planned work during which the site serves the maintenance page and the services are off |`.
- [ ] **Step 10: Verify.** Run `pnpm check`. Expected: exit 0. This includes `scripts/lib/doc-sections.test.ts`.
- [ ] **Step 11: Commit.** `git commit -m "Add maintenance mode to infra:services; provision and deploy refuse during it"`

---

### Task 4: The maintenance code, its texts and the bar's state

**Files:**

- Modify: `packages/contracts/src/errors.ts` (`apiErrorCodes.maintenance`)
- Modify: `packages/contracts/src/login.ts` (`loginErrors` gets `"maintenance"`)
- Modify: `packages/api-client/src/auth-client.ts` (`toLoginError`)
- Modify: `packages/ui/src/lib/messages.ts`
- Modify: `packages/ui/src/components/field/connection-bar.tsx`, `.test.tsx` and `.stories.tsx`
- Modify: `infra/alwaysdata/src/maintenance-files.test.ts` (the `apiErrorSchema` check from Task 2)
- Screenshots: `packages/ui/src/__screenshots__/…connection-bar-maintenance…png`, made by `pnpm screenshots:update`

**Interfaces:**

- Produces:
  - `apiErrorCodes.maintenance = "maintenance"`, commented: "Answered by the static maintenance site (infra/alwaysdata/maintenance), never by the API."
  - `maintenanceMessage` (exported from `messages.ts`), and `apiErrorMessage("maintenance") === maintenanceMessage`.
  - The login error `"maintenance"` maps to `maintenanceMessage` in `loginErrorMessages`.
  - `ConnectionBarCounts` gets `maintenance: boolean`.
  - `ConnectionBarText.kind` gets `"maintenance"`.

The order in `connectionBarText`: refused, then `!online` gives "Offline", then `maintenance` gives `{ kind: "maintenance", title: "Onderhoud", subtitle }`, then the existing "Versturen…" or hidden. The subtitle is computed as today, from the replay or the waiting checks. The `maintenance` kind shows even when nothing waits. It is styled like "offline" (`bg-foreground text-background`), with a wrench icon (lucide's `wrench` path, `aria-hidden`) in place of the wifi icon.

- [ ] **Step 1: Write the failing tests.**
  - `connection-bar.test.tsx`: `"maintenance shows Onderhoud with nothing waiting"` (`online: true, maintenance: true, waitingCount: 0`, which gives title "Onderhoud" and subtitle `null`). Then `"maintenance shows the waiting checks"` (subtitle `"2 controles nog te versturen"`). Then `"offline wins over maintenance"`, and `"refused wins over maintenance"`.
  - `messages` test (the existing one in `packages/ui/src/lib/`): `apiErrorMessage("maintenance")` equals `"Momenteel verrichten we onderhoud. De app is zo weer terug."`
  - `auth-client` test (existing file): a failure `{ status: 503, code: "maintenance" }` gives `"maintenance"`.
  - Add `maintenance: false` to every existing `ConnectionBarCounts` in tests and stories.
- [ ] **Step 2: Run them to see them fail.** Run `pnpm vitest run packages/ui/src/components/field/connection-bar.test.tsx packages/ui/src/lib packages/api-client/src/auth-client`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add stories `Maintenance` (nothing waiting) and `MaintenanceWaiting` (2 checks).
- [ ] **Step 4: Run them to see them pass.** Same command. Expected: PASS. Then run `pnpm screenshots:update`, and check the new images and that no other image changed.
- [ ] **Step 5: Verify.** Run `pnpm check`. Expected: exit 0. `RootLayout` fails to type-check until Task 5. Pass `maintenance={false}` there for now, and say so in the commit message.
- [ ] **Step 6: Commit.** `git commit -m "Add the maintenance error code, its Dutch text and the bar's Onderhoud state"`

---

### Task 5: The app follows maintenance

**Files:**

- Create: `apps/mobile/src/hooks/use-maintenance.ts` and `use-maintenance.test.ts`
- Create: `apps/mobile/src/lib/maintenance-interceptor.ts` and `.test.ts`
- Modify: `apps/mobile/src/main.tsx` (register the interceptor once)
- Modify: `apps/mobile/src/lib/field-queue/field-queue-provider.tsx` (wrap `send`)
- Modify: `apps/mobile/src/components/root-layout.tsx` (pass `maintenance`)
- Modify: `apps/mobile/src/auth/auth-gate.tsx` and `auth-gate.test.tsx`
- Modify: `docs/agents/frontend.md`, "The app's layout"

**Interfaces:**

- Consumes: `connectionBarText`, `ConnectionBar` with `maintenance`, and `maintenanceMessage` (Task 4); `apiErrorCode` (`@padvinder/api-client`); the generated `client` (`@padvinder/api-client`, from `generated/client.gen`).
- Produces:
  - `reportServerAnswer(status: number, code: string | null): void`. It sets the state to `status === 503 && code === "maintenance"`, and notifies only on a change.
  - `useMaintenance(): boolean`, through `useSyncExternalStore`, built like `use-connection.ts`.
  - `registerMaintenanceInterceptor(client: { interceptors: { response: { use(fn: (response: Response) => Response | Promise<Response>): unknown } } }): void`. For a 503 it reads `code` from `response.clone().json()`, and a body that fails to parse counts as `null`. It calls `reportServerAnswer` and returns the response unchanged.

Every answer that reaches the server's side counts: queries and mutations through the generated client, and field queue and replay sends through the wrapped `send`. The live events stream (`EventSource`) cannot read a status, so it is left out. Note that in the spec's "The app" section in this task's commit.

- [ ] **Step 1: Write the failing tests.**
  - `use-maintenance.test.ts`: `"a maintenance answer sets it"`, `"any other answer clears it"`, and `"plain 503 is not maintenance"` (`reportServerAnswer(503, null)` keeps it `false`).
  - `maintenance-interceptor.test.ts`: a `503` with the maintenance JSON sets the store. A `503` with an HTML body does not, and the interceptor does not throw. A `200` clears it. The returned response's body is still readable.
  - `auth-gate.test.tsx`: `"the retry screen shows the maintenance text"`. Here `/api/me` answers 503 with the maintenance JSON and no data is cached; the screen shows `maintenanceMessage`, not `OFFLINE_COLD_START_TEXT` or `connectionMessage`. Use the file's existing way of faking `/api/me`.
- [ ] **Step 2: Run them to see them fail.** Run `pnpm vitest run apps/mobile/src/hooks/use-maintenance.test.ts apps/mobile/src/lib/maintenance-interceptor.test.ts apps/mobile/src/auth/auth-gate.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The store and the interceptor. Register the interceptor in `main.tsx` before the first render.
  - In `field-queue-provider.tsx`, the `send` given to `createFieldQueue` and `createReplay` calls `reportServerAnswer(answer.status, answer.code)` after each answer (not on a thrown network error).
  - `RootLayout` passes `maintenance={useMaintenance()}`.
  - In `AuthGate`, `failedText` becomes `offline ? OFFLINE_COLD_START_TEXT : apiErrorCode(me.error) === "maintenance" ? maintenanceMessage : undefined`.
- [ ] **Step 4: Run them to see them pass.** Same command. Expected: PASS. Then run `pnpm vitest run apps/mobile` to check that the existing provider and layout tests still pass.
- [ ] **Step 5: Docs.** In `frontend.md`, "The app's layout", the `ConnectionBar` sentence lists "maintenance" among the bar's states. Add one line: the maintenance store (`use-maintenance.ts`) is fed by the client's response interceptor and the queue's `send`.
- [ ] **Step 6: Verify.** Run `pnpm check`. Expected: exit 0.
- [ ] **Step 7: Commit.** `git commit -m "Show Onderhoud in the app while the site is in maintenance"`

---

### Task 6: End-to-end check of the page and the app against a local Apache

**Files:**

- Create: `e2e/mobile-maintenance.spec.ts`
- Create: `e2e/helpers/maintenance-server.ts`

Run the folder from `maintenanceFiles()` in a container (`httpd:2.4-alpine` pinned by tag, `AllowOverride All`, `mod_rewrite` and `mod_headers` on), so the `.htaccess` itself is tested and not only its text. Use Playwright's `page.route` to send the app's `/api/**` to that container after the app has loaded once (logged in, as the existing mobile specs do).

- [ ] **Step 1: Write the spec.**
  - `"the maintenance site answers 503 JSON on /api and the page elsewhere"`: a `request.get` on the container: `/api/health` gives 503, JSON `code` `"maintenance"`, `retry-after` `300`. `/app/kaart` gives 503, HTML with "Momenteel verrichten we onderhoud."
  - `"an open app shows Onderhoud"`: after the switch, a refetch (bring the page to the front, or reload a query) shows the bar with "Onderhoud".
- [ ] **Step 2: Run it.** With `pnpm dev` running, run `pnpm test:e2e e2e/mobile-maintenance.spec.ts`. Expected: PASS.
- [ ] **Step 3: Verify.** Run `pnpm check`. Expected: exit 0.
- [ ] **Step 4: Commit.** `git commit -m "Test the maintenance site and the app's Onderhoud bar end to end"`

If CI's e2e job cannot start a container, the controller asks the maintainer before dropping the first test. Task 2's text checks then stay the only automated check of the `.htaccess`, besides Task 1's proof.
