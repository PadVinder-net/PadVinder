import { emailAddressSchema } from "./email";

/**
 * A link in a mail with the recipient's address in its fragment, so the login screen can fill it
 * in. A fragment, not a query: the browser never sends it to the server, so the address stays out
 * of the request logs (AGENTS.md, "API and versioning").
 */
export function withLoginEmail(url: string, email: string): string {
  return `${url}#${new URLSearchParams({ email }).toString()}`;
}

/** The address from a fragment that `withLoginEmail` made, or null when there is no valid one. */
export function loginEmailFromHash(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/, "")).get("email");
  if (value === null) return null;
  const parsed = emailAddressSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
