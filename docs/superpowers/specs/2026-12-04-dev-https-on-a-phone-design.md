# `pnpm dev:https` on a phone

Approved by the maintainer on 4 December 2026. A small change.

## Intent

`pnpm dev:https` should work from a phone on the local network without editing `.env.local`. Today it only sets `DEV_HTTPS=1`: the API keeps the `http://localhost` origins from `.env`, refuses the phone's origin, and refuses to start with an https origin while `LOGIN_RATE_LIMITS=off`.

## Goals and non-goals

- Goal: start `pnpm dev:https`, open the printed URL on a phone that trusts the mkcert root certificate, log in with a code, and register a passkey.
- Non-goal: installing the root certificate on the phone. That stays a manual, documented step.
- Anti-goal: loosening the API's origin check or rate limits for development.

## Approaches

- **Chosen: a launcher script.** `scripts/dev-https.ts` computes the origins and passes them as real environment variables, which win over `.env` and `.env.local` in both `tsx --env-file` and Vite's `loadEnv`. Nothing is written to disk, and the values follow a changed IP address.
- Rejected: setup writes `.env.local`. It goes stale when the IP changes and would override plain `pnpm dev`.
- Rejected: the API accepts any origin in development. It touches security code to solve a tooling problem.

## Design

- `pnpm dev:https` runs `scripts/dev-https.ts`. It loads the root env, finds the Mac's Bonjour name (`scutil --get LocalHostName`, plus `.local`; fallback `os.hostname()`) and the non-internal IPv4 addresses, and starts `pnpm --parallel --filter "./apps/*" dev` with:
  - `DEV_HTTPS=1`
  - `DEV_HTTPS_HOSTS`: `localhost`, the `.local` name and the IPs, comma-separated
  - `ALLOWED_ORIGINS`: `https://<host>:<port>` for every host and both `MOBILE_PORT` and `PORTAL_PORT`
  - `PUBLIC_ORIGIN`: `https://<name>.local:<MOBILE_PORT>`. Not an IP address: WebAuthn rejects an IP address as the relying party ID, so passkeys would fail
  - `LOGIN_RATE_LIMITS=on`, which the API requires with https
- Both Vite configs pass `DEV_HTTPS_HOSTS` to `mkcert({ hosts })`, so the certificate covers every host.
- The script prints the phone URL (`<PUBLIC_ORIGIN>/app/`) and the root certificate's folder (`mkcert -CAROOT`, when mkcert is on the path).
- Building the origins is a pure function with a Vitest test.
- `docs/agents/development.md` describes the command and the phone's one-time steps, replacing "Not yet tried on a phone".

## Left to the builder

- Signal handling: the child gets the terminal's signals; the script exits with the child's code.
