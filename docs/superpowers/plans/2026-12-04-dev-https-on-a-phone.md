# `pnpm dev:https` on a phone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pnpm dev:https` sets the https origins, the public origin and the rate limits itself, so a phone on the local network can log in without editing `.env.local`.

**Architecture:** A launcher `scripts/dev-https.ts` finds the Mac's hosts, builds the env with a pure function in `scripts/lib/dev-https-env.ts`, and starts the existing parallel `dev` with those values as real environment variables (they win over `.env` and `.env.local`). Both Vite configs pass the hosts to mkcert.

**Tech Stack:** Node 24 running TypeScript directly (`node scripts/….ts`), Vitest, Vite with `vite-plugin-mkcert` 2.1.0.

**Spec:** `docs/superpowers/specs/2026-12-04-dev-https-on-a-phone-design.md`

## Global Constraints

- No file is written: the values reach the apps only as environment variables of the child process.
- `PUBLIC_ORIGIN` uses the `.local` name, never an IP address (WebAuthn rejects an IP as relying party ID).
- `LOGIN_RATE_LIMITS=on`. The API's origin check and rate limits stay unchanged.
- Plain `pnpm dev` behaves exactly as before.
- Comments only for what the code cannot say (AGENTS.md, "Comments and documentation"). Code and docs in English.

## Review Focus

- Hostname with uppercase letters (`MacBook-Pro-9`): browsers lowercase the host in `Origin`, so the origins must be lowercased or `isOrigin` matching fails. Test in Task 1.
- No LAN address (offline laptop): the env still has `localhost` and the `.local` name. Test in Task 1.
- Duplicate hosts (`os.hostname()` already ends in `.local`): no `.local.local`, no duplicate origins. Test in Task 1.
- `MOBILE_PORT` missing because setup never ran: the launcher stops with the same advice as the Vite configs ("Run scripts/setup-workspace.sh to create .env."). Test in Task 1 via the function throwing.
- Ctrl-C: the child process group stops and the launcher exits with the child's code (manual check in Task 2).

---

### Task 1: Build the dev https env

**Files:**

- Create: `scripts/lib/dev-https-env.ts`
- Test: `scripts/lib/dev-https-env.test.ts`

**Interfaces:**

- Produces:
  - `localName(hostName: string): string`: lowercase; appends `.local` unless present.
  - `devHttpsEnv(input: { localName: string; addresses: string[]; mobilePort: string | undefined; portalPort: string | undefined }): Record<"DEV_HTTPS" | "DEV_HTTPS_HOSTS" | "ALLOWED_ORIGINS" | "PUBLIC_ORIGIN" | "LOGIN_RATE_LIMITS", string>`. Hosts are `localhost`, `localName`, then the addresses, deduplicated in that order. Throws `Error` mentioning `MOBILE_PORT` or `PORTAL_PORT` and "Run scripts/setup-workspace.sh to create .env." when a port is missing or not an integer.

- [ ] **Step 1: Write the failing tests**

```ts
test("builds origins for every host and both ports", () => {
  expect(
    devHttpsEnv({
      localName: "mac.local",
      addresses: ["192.168.1.25"],
      mobilePort: "4101",
      portalPort: "4102",
    }),
  ).toEqual({
    DEV_HTTPS: "1",
    DEV_HTTPS_HOSTS: "localhost,mac.local,192.168.1.25",
    ALLOWED_ORIGINS:
      "https://localhost:4101,https://localhost:4102,https://mac.local:4101,https://mac.local:4102,https://192.168.1.25:4101,https://192.168.1.25:4102",
    PUBLIC_ORIGIN: "https://mac.local:4101",
    LOGIN_RATE_LIMITS: "on",
  });
});
test("lowercases and adds .local once", () => {
  expect(localName("MacBook-Pro-9")).toBe("macbook-pro-9.local");
  expect(localName("Mac.local")).toBe("mac.local");
});
test("works without a network address", () => {
  expect(
    devHttpsEnv({ localName: "mac.local", addresses: [], mobilePort: "4101", portalPort: "4102" })
      .DEV_HTTPS_HOSTS,
  ).toBe("localhost,mac.local");
});
test("drops duplicate hosts", () => {
  expect(
    devHttpsEnv({
      localName: "mac.local",
      addresses: ["10.0.0.2", "10.0.0.2"],
      mobilePort: "4101",
      portalPort: "4102",
    }).DEV_HTTPS_HOSTS,
  ).toBe("localhost,mac.local,10.0.0.2");
});
test("refuses a missing port", () => {
  expect(() =>
    devHttpsEnv({
      localName: "mac.local",
      addresses: [],
      mobilePort: undefined,
      portalPort: "4102",
    }),
  ).toThrow(/MOBILE_PORT.*setup-workspace\.sh/);
});
```

- [ ] **Step 2: Run** `pnpm vitest run --project scripts scripts/lib/dev-https-env.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** both functions in `scripts/lib/dev-https-env.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Add the env builder for dev:https`.

### Task 2: Launcher, mkcert hosts and docs

**Files:**

- Create: `scripts/dev-https.ts`
- Modify: `package.json` (`dev:https` becomes `node scripts/dev-https.ts`)
- Modify: `apps/mobile/vite.config.ts`, `apps/portal/vite.config.ts` (`mkcert()` becomes `mkcert({ hosts })` with `hosts = env.DEV_HTTPS_HOSTS?.split(",")`, `undefined` when unset)
- Modify: `docs/agents/development.md` (the paragraph "Logging in over `pnpm dev:https` from a phone…" under "Login and mail")
- Check: `scripts/lib/ci-jobs.ts` and its test, if a new file in `scripts/` needs a rule (AGENTS.md: "When you add a file a job depends on outside its covered paths, add it to the rules and their test").

**Interfaces:**

- Consumes: `localName`, `devHttpsEnv` from Task 1; `loadRootEnv` from `scripts/load-env.ts`.

- [ ] **Step 1: Implement `scripts/dev-https.ts`.** `loadRootEnv()`; host name from `execFileSync("scutil", ["--get", "LocalHostName"])` on darwin, `os.hostname()` otherwise or on failure; addresses: the non-internal IPv4 entries of `os.networkInterfaces()`. Spawn `pnpm --parallel --filter ./apps/* dev` with `stdio: "inherit"` and `{ ...process.env, ...devHttpsEnv(...) }`; exit with the child's code. Before spawning, print the phone URL `${PUBLIC_ORIGIN}/app/` and, when `mkcert -CAROOT` succeeds, the folder holding `rootCA.pem` to install on the phone.
- [ ] **Step 2: Wire** `package.json` and both Vite configs.
- [ ] **Step 3: Update `development.md`.** Replace the paragraph with: what `pnpm dev:https` sets and why `PUBLIC_ORIGIN` is the `.local` name; the one-time phone steps (copy `rootCA.pem` from `mkcert -CAROOT` to the phone; iOS: install the profile, then Settings > General > About > Certificate Trust Settings, turn on full trust; Android: Settings > Security > Install a certificate > CA certificate); the phone and the Mac on the same network; Android may not resolve `.local`, then open the IP URL (a code login works, passkeys do not).
- [ ] **Step 4: Verify manually.** Run `pnpm dev:https`; expect the printed URL; `curl -sk https://<name>.local:<MOBILE_PORT>/app/` returns HTML; `curl -sk -X POST https://<name>.local:<MOBILE_PORT>/api/auth/email-otp/send-verification-otp -H "origin: https://<name>.local:<MOBILE_PORT>" -H "content-type: application/json" -d '{"email":"x@example.test","type":"sign-in"}'` is not refused for its origin; Ctrl-C stops all four processes.
- [ ] **Step 5: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 6: Commit** `Make pnpm dev:https work from a phone`.
