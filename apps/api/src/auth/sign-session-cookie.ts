import { createHmac } from "node:crypto";

/** Better Auth's `advanced.cookiePrefix` (`auth.ts`). */
export const AUTH_COOKIE_PREFIX = "padvinder";

/**
 * The session cookie Better Auth 1.7 would set for this token: `token.signature`, the signature
 * HMAC-SHA256 of the token with the secret in base64, the whole URL-encoded (better-call's
 * `signCookieValue`). With `secure`, the name has Better Auth's `__Secure-` prefix, as when
 * `PUBLIC_ORIGIN` uses https (`useSecureCookies`).
 */
export function signSessionCookie(input: { token: string; secret: string; secure: boolean }): {
  name: string;
  value: string;
} {
  const signature = createHmac("sha256", input.secret).update(input.token).digest("base64");
  return {
    name: `${input.secure ? "__Secure-" : ""}${AUTH_COOKIE_PREFIX}.session_token`,
    value: encodeURIComponent(`${input.token}.${signature}`),
  };
}
