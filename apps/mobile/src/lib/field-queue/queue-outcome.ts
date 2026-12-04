export type SendResult = "done" | "retry" | "loggedOut" | "refused";

// A network error is `retry` too; the sender catches it.
export function classifyAnswer(status: number, code: string | null): SendResult {
  if (status >= 200 && status < 300) return "done";
  if (status === 401) return "loggedOut";
  if (status === 408 || status === 429 || status >= 500) return "retry";
  if (status === 409 && code === "round_unknown") return "retry";
  return "refused";
}
