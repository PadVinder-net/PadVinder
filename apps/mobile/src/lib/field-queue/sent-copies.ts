import type { PassSafetyTestRequestInput } from "@padvinder/api-client";
import type { SentCopy } from "./queue-item";

/** The server's `Date` header as an ISO moment; `null` when it is missing or unreadable. */
export function answeredAtOf(response: Response): string | null {
  const date = Date.parse(response.headers.get("date") ?? "");
  return Number.isNaN(date) ? null : new Date(date).toISOString();
}

/** The kept copy of a passed safety test; without an answer's `Date` it takes the phone's time. */
export function clearanceCopy(
  accountId: string,
  body: PassSafetyTestRequestInput,
  queuedAt: string,
  answeredAt: string | null,
): SentCopy {
  return {
    id: body.id,
    format: 1,
    accountId,
    kind: "safetyClearance.pass",
    request: { method: "POST", path: "/api/safety-clearances", body },
    queuedAt,
    answeredAt: answeredAt ?? new Date().toISOString(),
  };
}
