import { loginEmailFromHash } from "@padvinder/contracts";
import { useState } from "react";

/**
 * The address in the fragment of a mail's link (`withLoginEmail`), or undefined. Removes the
 * fragment, so the address does not stay in the address bar or in a bookmark. Call it once, before
 * the router starts.
 */
export function takeLoginEmail(): string | undefined {
  const { hash, pathname, search } = window.location;
  if (!new URLSearchParams(hash.replace(/^#/, "")).has("email")) return undefined;
  window.history.replaceState(window.history.state, "", pathname + search);
  return loginEmailFromHash(hash) ?? undefined;
}

/**
 * The address for the login screen, as long as nobody has been logged in yet: after logging out,
 * the screen starts empty again. `state` is the login gate's (`useAuthGate`).
 */
export function useLoginEmail(initial: string | undefined, state: string): string | undefined {
  const [email, setEmail] = useState(initial);
  const past = state !== "loading" && state !== "failed" && state !== "login";
  if (past && email !== undefined) setEmail(undefined);
  return email;
}
