/** The `retry` the API sends on `GET /api/events`, as a browser would honor it. */
export const RECONNECT_DELAY_MS = 5_000;

/** Runs a callback of the caller; one that throws must not stop the stream or go unhandled. */
function safely(callback: () => void): void {
  try {
    callback();
  } catch {
    // The caller's own failure; the stream carries on.
  }
}

/**
 * Keeps `GET /api/events` open as the app does, with `fetch` and a streaming body: Node has no
 * `EventSource`. The events themselves are read and dropped. When the stream ends, fails or is
 * refused, it calls `onReconnect` and opens it again after `reconnectDelayMs`, until `close()`.
 * A refusal (an answer other than 2xx, or a connection that fails or breaks) also calls
 * `onRefused` with the status and the milliseconds until the answer or the failure; a 2xx stream
 * the server ends does not.
 */
export function openEventStream(input: {
  url: string;
  headers: Record<string, string>;
  onReconnect(): void;
  onRefused?(status: number | "network", ms: number): void;
  reconnectDelayMs?: number;
}): { close(): void } {
  const delayMs = input.reconnectDelayMs ?? RECONNECT_DELAY_MS;
  let closed = false;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = async () => {
    controller = new AbortController();
    const started = performance.now();
    let connectMs: number | undefined;
    let refused: number | "network" | undefined;
    try {
      const response = await fetch(input.url, {
        headers: { ...input.headers, accept: "text/event-stream" },
        signal: controller.signal,
      });
      connectMs = performance.now() - started;
      if (!response.ok) refused = response.status;
      if (response.body) {
        for await (const _chunk of response.body) {
          if (closed) break;
        }
      }
    } catch {
      refused ??= "network";
    }
    if (closed) return;
    if (refused !== undefined) {
      const status = refused;
      const ms = Math.round(connectMs ?? performance.now() - started);
      safely(() => input.onRefused?.(status, ms));
    }
    safely(() => input.onReconnect());
    timer = setTimeout(() => void connect(), delayMs);
  };

  void connect();
  return {
    close() {
      closed = true;
      clearTimeout(timer);
      controller?.abort();
    },
  };
}
