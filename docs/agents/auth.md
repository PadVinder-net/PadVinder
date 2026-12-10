# Sessions and login

Read this before touching login, sessions, Better Auth, the auth allowlist or the passkey routes.

Design: `docs/superpowers/specs/2026-11-21-accounts-and-access-design.md`, `docs/superpowers/specs/2026-11-26-passkeys-for-admins-design.md`. See also [permissions.md](permissions.md) (passkey confirmation) and [frontend.md](frontend.md) (passkey modal).

## Rules

- **The session cookie is `HttpOnly`, `Secure` and `SameSite=Lax`;** `Secure` only when `PUBLIC_ORIGIN` uses https.
- **A `GET` never changes state.** State-changing requests with a foreign `Origin` are rejected; no cross-origin requests from other sites.
- **Rate-limit requesting and verifying login codes** per email address and per IP address (`apps/api/src/auth/login-rate-limit.ts`). `LOGIN_RATE_LIMITS=off` is for local development and tests only; the API refuses it when `PUBLIC_ORIGIN` uses https. The limits keep nothing longer than 24 hours.
- **Login codes are valid for 15 to 30 minutes** (set: 30) and appear in the mail's subject line. A session lasts 180 days, renewed once a day of use, and stores no IP address or browser.
- Only `requireActor` renews a session, because only it passes the refreshed cookie on; `loadActor` (event stream, `/api/health`) does not. The sign-in answer leaves out the session token.
- Check what Better Auth already provides before building any of this yourself.
- **Account and session IDs are made by the server** (`uuidv7()` defaults): they are not field writes.

## The allowlist

`AUTH_PATHS` (`apps/api/src/auth/auth-routes.ts`) mounts exactly seven `POST` routes: `/api/auth/email-otp/send-verification-otp`, `/api/auth/sign-in/email-otp`, `/api/auth/sign-out`, and `PASSKEY_PATHS` (`apps/api/src/auth/passkey-routes.ts`): `/api/auth/passkey/generate-register-options`, `verify-registration`, `generate-authenticate-options`, `verify-authentication`. Every other Better Auth endpoint answers 404, including `get-session`, profile, password and session-list routes, and the plugin's `list-user-passkeys`, `delete-passkey` and `update-passkey`. These routes bypass our Zod contract and OpenAPI: add one only after checking what it lets a client do.

## Who is logged in

- **Read it from `GET /api/me`,** never from Better Auth's `getSession` or `useSession`. The client in `@padvinder/api-client` (`requestLoginCode`, `logInWithCode`, `logOut`; `createPasskey` and `authenticateWithPasskey` in `passkey-client.ts`, with `@simplewebauthn/browser`) uses only the allowlisted routes.
- `logOut()` resolves `{ ok: false }` when sign-out failed; the app must then not act as logged out.
- `DELETE /api/me` (`useDeleteAccount`) ends the session too. The mobile gate sees the finished mutation (`deleteAccountMutationKey`) and shows the login screen with "Je account is verwijderd." until the next login. Logging out never shows it.

## The passkey routes

`passkeyRoutes` (`apps/api/src/auth/passkey-routes.ts`); the plugin is in `apps/api/src/auth/auth.ts`.

- All four are `POST`, so the Origin check covers them; the two `generate-*` routes are passed to Better Auth as `GET`. Our route rebuilds each body, so Better Auth gets only the credential.
- The registration routes first decide `passkeys.add` (401, 403 `not_allowed`, 403 `passkey_required`, 409 `too_many_passkeys`); Better Auth then refuses a first passkey on a session older than a day (`SESSION_NOT_FRESH`, `freshAge`). A registration writes `passkey.added` and queues its mail (`recordPasskeyAdded`).
- Every verify call makes a new, stamped session (`createSession: true` forced) and deletes the old one, so its cookie stops working. It answers `{ ok: true }` with the new cookie, because Better Auth's answer holds the session token (registration: the public key and credential ID).
- **A passkey only confirms; nobody logs in with one.** Both authentication routes need a session: 401 `not_logged_in` without one; `afterVerification` refuses with 401 `SESSION_REQUIRED` when none is left, also when it ends after the route's read. Another account's passkey is refused (`PASSKEY_OF_OTHER_ACCOUNT`, in the plugin's `authentication.afterVerification`, which fails closed) and the old session stays.
- `sessions.passkey_verified_at` is set only by `databaseHooks.session.create.before` on the two verify paths; a client cannot set it (`input: false`).
- The relying party ID is the host name of `PUBLIC_ORIGIN`; accepted origins are `ALLOWED_ORIGINS`. Passkeys work on `localhost` (both dev ports), not over `pnpm dev:https` on a LAN IP address, and a new domain voids every passkey (`infra/alwaysdata/README.md`, "DNS").
- Passkeys are discoverable and always need user verification. Per-IP limits: `passkeyOptions`, `passkeyVerify` in `login-rate-limit.ts`.
- `forwardLog` redacts double-quoted spans from Better Auth's log lines, because SimpleWebAuthn's errors quote the challenge.
- No login screen has a passkey button (`onPasskey` of `EmailForm` is gone); someone without an admin role never sees the word toegangssleutel.

## The login gate and texts

- Both apps share `useAuthGate()` (`@padvinder/api-client`) with `AuthGateView` (`@padvinder/ui`). Login texts live in `packages/ui/src/lib/messages.ts`; the client reports a `LoginError` code (`@padvinder/contracts`).
- A mail that asks someone to log in links with their address in the fragment, `#email=…` (`withLoginEmail` in `packages/contracts/src/login-link.ts`); never in the query. `EmailForm` keeps its field in that parameter (`useHashParam`, "State in the URL hash" in [frontend.md](frontend.md)), so the link fills it in and a reload on the code step starts with it. `LoginFlow` removes it on "Ander e-mailadres" and once logged in.
- An applicant (`gateState` `choose` or `waiting`) sees what the app passes as `applicant`: in the mobile app the picker, waiting screen and profile (`apps/mobile/src/auth/applicant-shell.tsx`); the portal passes nothing, so applicants see its page.
- Dutch texts for API errors come from `apiErrorMessage(code)` (`packages/ui/src/lib/messages.ts`), with `apiErrorCode(error)` (`@padvinder/api-client`); an unknown code or network failure gives `connectionMessage`. Texts shared by several screens live there too.
