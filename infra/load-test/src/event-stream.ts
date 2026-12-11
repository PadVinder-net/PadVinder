/** The `retry` the API sends on `GET /api/events`, as a browser would honor it. */
export const RECONNECT_DELAY_MS = 5_000;

/**
 * Keeps `GET /api/events` open as the app does, with `fetch` and a streaming body: Node has no
 * `EventSource`. The events themselves are read and dropped. When the stream ends, fails or is
 * refused, it calls `onReconnect` and opens it again after `reconnectDelayMs`, until `close()`.
 */
export function openEventStream(input: {
  url: string;
  headers: Record<string, string>;
  onReconnect(): void;
  reconnectDelayMs?: number;
}): { close(): void } {
  const delayMs = input.reconnectDelayMs ?? RECONNECT_DELAY_MS;
  let closed = false;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = async () => {
    controller = new AbortController();
    try {
      const response = await fetch(input.url, {
        headers: { ...input.headers, accept: "text/event-stream" },
        signal: controller.signal,
      });
      if (response.body) {
        for await (const _chunk of response.body) {
          if (closed) break;
        }
      }
    } catch {
      // A refused or dropped connection is handled like an ended stream: the app reconnects too.
    }
    if (closed) return;
    input.onReconnect();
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
