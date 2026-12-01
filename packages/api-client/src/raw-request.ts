import { client } from "./generated/client.gen";

/**
 * A request the generated client cannot make (a file upload, a CSV download). It goes through the
 * generated client's `fetch` and base URL, with the session cookie.
 */
export function requestApi(path: string, init: RequestInit): Promise<Response> {
  const { baseUrl, fetch: clientFetch } = client.getConfig();
  return (clientFetch ?? globalThis.fetch)(`${baseUrl ?? ""}${path}`, {
    credentials: "include",
    ...init,
  });
}

/**
 * Throws what the generated client throws for a failed call: the parsed JSON error body, so
 * `apiErrorCode`, `apiErrorIssues` and the passkey confirmation read it the same way.
 */
export async function throwApiError(response: Response): Promise<never> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(`The request failed with status ${response.status}`);
  }
  throw body;
}
