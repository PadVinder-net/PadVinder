import { setTimeout as defaultSleep } from "node:timers/promises";
import {
  overpassQuery,
  OverpassResponseError,
  parseOverpassResponse,
  type Bounds,
  type OsmAddress,
  type OsmWay,
} from "@padvinder/db";
import type { Logger } from "@padvinder/logging";

export const OVERPASS_USER_AGENT = "PadVinder (https://github.com/PadVinder-net/PadVinder)";

export const DEFAULT_OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/** Every instance failed. The message never holds the box. */
export class OverpassUnavailableError extends Error {
  override name = "OverpassUnavailableError";
  constructor(message = "No Overpass instance answered") {
    super(message);
  }
}

export type OverpassClient = {
  fetchBox(
    bounds: Bounds,
    logger: Logger,
  ): Promise<{
    response: { ways: OsmWay[]; addresses: OsmAddress[] };
    source: string;
  }>;
};

export type OverpassClientOptions = {
  endpoints: readonly string[];
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<unknown>;
  retryPauseMs?: number;
  attemptsPerEndpoint?: number;
  timeoutMs?: number;
};

/**
 * Fetches one box at a time from the Overpass instances in order. A busy or failing instance
 * (429, 5xx, a network error, a timeout, an answer that is not a result) is tried again after a
 * pause, up to `attemptsPerEndpoint` times; another 4xx moves on to the next instance at once.
 * Only the box leaves the server, with our User-Agent. Logs hold the host, the attempt and the
 * status, never a box, through the job's logger that the caller passes.
 */
export function createOverpassClient(options: OverpassClientOptions): OverpassClient {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const retryPauseMs = options.retryPauseMs ?? 30_000;
  const attempts = options.attemptsPerEndpoint ?? 5;
  const timeoutMs = options.timeoutMs ?? 120_000;

  return {
    async fetchBox(bounds, logger) {
      const body = `data=${encodeURIComponent(overpassQuery(bounds))}`;
      for (const endpoint of options.endpoints) {
        const host = new URL(endpoint).host;
        for (let attempt = 1; attempt <= attempts; attempt++) {
          let status: number | string;
          let retry = true;
          let answer: Response | undefined;
          try {
            answer = await doFetch(endpoint, {
              method: "POST",
              headers: {
                "content-type": "application/x-www-form-urlencoded",
                "user-agent": OVERPASS_USER_AGENT,
              },
              body,
              signal: AbortSignal.timeout(timeoutMs),
            });
            status = answer.status;
            if (answer.status === 200) {
              try {
                return {
                  response: parseOverpassResponse(await answer.json()),
                  source: host,
                };
              } catch (error) {
                // Not JSON, or a runtime-error remark: the instance is busy, try again.
                status = error instanceof OverpassResponseError ? "bad response" : "not json";
              }
            } else if (answer.status >= 400 && answer.status < 500 && answer.status !== 429) {
              retry = false;
            }
          } catch (error) {
            status =
              error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network";
          }
          // Free the connection: an answer we do not read would hold it until garbage collection.
          await answer?.body?.cancel().catch(() => {});
          logger.warn({ host, attempt, status }, "Overpass did not give streets");
          if (!retry) break;
          if (attempt < attempts) await sleep(retryPauseMs);
        }
      }
      throw new OverpassUnavailableError();
    },
  };
}
