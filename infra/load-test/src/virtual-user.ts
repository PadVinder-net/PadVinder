import {
  getAnimalSuggestions,
  getAppMap,
  getMe,
  getRound,
  getRunningRound,
  getVersion,
  listSpecies,
  recordDrainCheck,
  startRound,
  stopRound,
  type CreateDrainCheckRequestInput,
  type DrainCheckAnimalInput,
} from "@padvinder/api-client/generated";
import { createClient } from "@padvinder/api-client/generated/client";
import { v7 as uuidv7 } from "uuid";
import { openEventStream } from "./event-stream.ts";
import type { Sample } from "./stats.ts";

export type VirtualUser = {
  /** Version, me, running round, opens the event stream, map. */
  openApp(): Promise<void>;
  /** Starts a round, then reads it, the map and the species; returns the round's ID. */
  startRound(transectId: string): Promise<string>;
  /** Animal suggestions, then the check (twice with `resend`); returns the check's ID. */
  checkDrain(drainId: string, options: { resend: boolean }): Promise<string>;
  stopRound(): Promise<void>;
  closeApp(): void;
  /** Every check ID that was posted, whatever the answer. */
  sentCheckIds(): string[];
};

/** A hung request counts as a timeout, so the run never waits on it forever. */
export const REQUEST_TIMEOUT_MS = 30_000;
const ANIMALS_EVERY = 5;
// A made-up position in the same made-up area as the load test's drains, never a real one.
const CHECK_LOCATION = { longitude: 3.8, latitude: 52.6, accuracyM: 8 };

type Result = { response?: Response; error?: unknown };

function statusOf(result: Result): Sample["status"] {
  // A timeout while the body is read has a response already; it still counts as a timeout.
  const name = (result.error as { name?: unknown } | undefined)?.name;
  if (name === "TimeoutError") return "timeout";
  return result.response?.status ?? "network";
}

export function createVirtualUser(input: {
  baseUrl: string;
  origin: string;
  cookie: string;
  organizationId: string;
  record(sample: Sample): void;
  onReconnect?(): void;
  /** Defaults to `REQUEST_TIMEOUT_MS`; tests make it short. */
  requestTimeoutMs?: number;
}): VirtualUser {
  const headers = { cookie: input.cookie, origin: input.origin };
  const client = createClient({ baseUrl: input.baseUrl, headers });
  const sent = new Set<string>();
  let speciesIds: string[] = [];
  let roundId: string | null = null;
  let checks = 0;
  let stream: { close(): void } | undefined;

  /** Runs one request and records it under its route template (`endpoint`), never its URL. */
  const timed = async <R extends Result>(
    endpoint: string,
    call: (signal: AbortSignal) => Promise<R>,
    resend?: boolean,
  ): Promise<R> => {
    const started = performance.now();
    let result: R;
    try {
      result = await call(AbortSignal.timeout(input.requestTimeoutMs ?? REQUEST_TIMEOUT_MS));
    } catch (error) {
      result = { error } as R;
    }
    input.record({
      endpoint,
      status: statusOf(result),
      ms: Math.round(performance.now() - started),
      ...(resend && { resend }),
    });
    return result;
  };

  return {
    async openApp() {
      await timed("GET /api/version", (signal) => getVersion({ client, signal }));
      await timed("GET /api/me", (signal) => getMe({ client, signal }));
      await timed("GET /api/me/running-round", (signal) => getRunningRound({ client, signal }));
      stream?.close();
      stream = openEventStream({
        url: `${input.baseUrl}/api/events`,
        headers,
        onReconnect: () => input.onReconnect?.(),
        onRefused: (status, ms) => input.record({ endpoint: "GET /api/events", status, ms }),
      });
      await timed("GET /api/map", (signal) => getAppMap({ client, signal }));
    },

    async startRound(transectId) {
      const id = uuidv7();
      const started = await timed("POST /api/rounds", (signal) =>
        startRound({
          client,
          signal,
          body: { id, transectId, startedAt: new Date().toISOString() },
        }),
      );
      if (!started.response?.ok) {
        throw new Error(`POST /api/rounds answered ${statusOf(started)}`);
      }
      roundId = id;
      await timed("GET /api/rounds/{roundId}", (signal) =>
        getRound({ client, signal, path: { roundId: id } }),
      );
      await timed("GET /api/map", (signal) => getAppMap({ client, signal }));
      const species = await timed("GET /api/species", (signal) => listSpecies({ client, signal }));
      speciesIds = (species.data?.species ?? []).filter((one) => one.active).map((one) => one.id);
      return id;
    },

    async checkDrain(drainId, options) {
      await timed("GET /api/organizations/{organizationId}/animal-suggestions", (signal) =>
        getAnimalSuggestions({ client, signal, path: { organizationId: input.organizationId } }),
      );
      checks++;
      const speciesId = speciesIds[checks % speciesIds.length];
      const animals: DrainCheckAnimalInput[] =
        checks % ANIMALS_EVERY === 0
          ? [
              speciesId === undefined
                ? { kind: "unknown", condition: "alive", count: 1 }
                : { kind: "species", speciesId, condition: "alive", count: 1 + (checks % 3) },
            ]
          : [];
      const body: CreateDrainCheckRequestInput = {
        id: uuidv7(),
        drainId,
        roundId,
        observedAt: new Date().toISOString(),
        location: CHECK_LOCATION,
        outcome: animals.length > 0 ? "animals" : "empty",
        failureReason: null,
        failureText: null,
        note: null,
        animals,
      };
      sent.add(body.id);
      await timed("POST /api/drain-checks", (signal) => recordDrainCheck({ client, signal, body }));
      if (options.resend) {
        await timed(
          "POST /api/drain-checks",
          (signal) => recordDrainCheck({ client, signal, body }),
          true,
        );
      }
      return body.id;
    },

    async stopRound() {
      if (roundId === null) return;
      const id = roundId;
      await timed("POST /api/rounds/{roundId}/stop", (signal) =>
        stopRound({
          client,
          signal,
          path: { roundId: id },
          body: { endedAt: new Date().toISOString() },
        }),
      );
      roundId = null;
    },

    closeApp() {
      stream?.close();
      stream = undefined;
    },

    sentCheckIds: () => [...sent],
  };
}
