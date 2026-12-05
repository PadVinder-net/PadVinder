import { apiErrorCode } from "@padvinder/api-client";

/** No answer from the server at all: fetch rejected, the request timed out, or the browser is offline. */
export function isNetworkFailure(failure: unknown): boolean {
  if (apiErrorCode(failure) !== null) return false;
  return (
    failure instanceof TypeError ||
    (failure instanceof DOMException && failure.name === "TimeoutError") ||
    !navigator.onLine
  );
}
