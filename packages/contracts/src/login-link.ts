/**
 * A link in a mail with the recipient's address in its fragment, where the login screen reads it
 * (`useHashParam("email")` in `EmailForm`). A fragment, not a query: the browser never sends it to
 * the server, so the address stays out of the request logs (AGENTS.md, "API and versioning").
 */
export function withLoginEmail(url: string, email: string): string {
  return `${url}#${new URLSearchParams({ email }).toString()}`;
}
