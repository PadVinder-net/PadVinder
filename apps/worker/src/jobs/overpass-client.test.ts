import { readFileSync } from "node:fs";
import { createTestLogger } from "@padvinder/logging/testing";
import { expect, test } from "vitest";
import {
  createOverpassClient,
  DEFAULT_OVERPASS_ENDPOINTS,
  OVERPASS_USER_AGENT,
  OverpassUnavailableError,
} from "./overpass-client";

const fixture = readFileSync(
  new URL(
    "../../../../packages/db/src/street-network/fixtures/overpass-houten.json",
    import.meta.url,
  ),
  "utf8",
);
const BOX: [number, number, number, number] = [5.171, 52.03, 5.179, 52.035];
const [first, second] = DEFAULT_OVERPASS_ENDPOINTS as [string, string];

type Call = { url: string; init: RequestInit };
function setup(answers: (number | string | Error)[], endpoints: string[] = [first, second]) {
  const calls: Call[] = [];
  const pauses: number[] = [];
  const queue = [...answers];
  const fetchFake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = queue.shift();
    if (next instanceof Error) throw next;
    if (typeof next === "string") return new Response(next, { status: 200 });
    return new Response(next === 200 ? fixture : "busy", { status: next ?? 500 });
  }) as unknown as typeof fetch;
  const logger = createTestLogger();
  const client = createOverpassClient({
    endpoints,
    fetch: fetchFake,
    sleep: async (ms) => void pauses.push(ms),
  });
  return {
    client: { fetchBox: (box: typeof BOX) => client.fetchBox(box, logger.logger) },
    calls,
    pauses,
    logger,
  };
}

test("sends the query with PadVinder's User-Agent and nothing about a person", async () => {
  const { client, calls } = setup([200]);
  const { response, source } = await client.fetchBox(BOX);
  expect(source).toBe("overpass-api.de");
  expect(response.ways.length).toBeGreaterThan(0);
  const init = calls[0]!.init;
  expect(init.method).toBe("POST");
  expect(init.headers).toEqual({
    "content-type": "application/x-www-form-urlencoded",
    "user-agent": OVERPASS_USER_AGENT,
  });
  expect(init.body).toMatch(/^data=%5Bout%3Ajson%5D/);
});

test("on 429 and 504 waits 30 seconds and tries again", async () => {
  const { client, calls, pauses } = setup([429, 504, 200]);
  await client.fetchBox(BOX);
  expect(calls).toHaveLength(3);
  expect(pauses).toEqual([30_000, 30_000]);
});

test("after five failed attempts goes to the second instance", async () => {
  const { client, calls, pauses } = setup([504, 504, 504, 504, 504, 200]);
  const { source } = await client.fetchBox(BOX);
  expect(source).toBe("overpass.private.coffee");
  expect(calls).toHaveLength(6);
  expect(calls[5]!.url).toBe(second);
  expect(pauses).toHaveLength(4);
});

test("a 400 goes to the second instance at once", async () => {
  const { client, calls, pauses } = setup([400, 200]);
  const { source } = await client.fetchBox(BOX);
  expect(source).toBe("overpass.private.coffee");
  expect(calls).toHaveLength(2);
  expect(pauses).toEqual([]);
});

test("both instances failing throws OverpassUnavailableError without the box in its message", async () => {
  const { client, calls, logger } = setup(Array(10).fill(504));
  const error = await client.fetchBox(BOX).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(OverpassUnavailableError);
  expect((error as Error).message).not.toMatch(/5\.17|52\.03/);
  expect(calls).toHaveLength(10);
  expect(logger.text()).not.toMatch(/5\.171|52\.03/);
});

test("treats a runtime-error remark as a failed attempt", async () => {
  const remark = JSON.stringify({ elements: [], remark: "runtime error: Query timed out" });
  const { client, calls, pauses } = setup([remark, 200]);
  await client.fetchBox(BOX);
  expect(calls).toHaveLength(2);
  expect(pauses).toEqual([30_000]);
});

test("a network error and a body that is not JSON are failed attempts", async () => {
  const { client, calls } = setup([new Error("connect ECONNREFUSED"), "<html>", 200]);
  await client.fetchBox(BOX);
  expect(calls).toHaveLength(3);
});

test("with no endpoints fails at once", async () => {
  const { client, calls } = setup([], []);
  await expect(client.fetchBox(BOX)).rejects.toBeInstanceOf(OverpassUnavailableError);
  expect(calls).toHaveLength(0);
});

test("an answer that is not used is cancelled before the next try", async () => {
  const cancelled: boolean[] = [];
  const answers = [503, 200];
  const fetchFake = (async () => {
    const status = answers.shift()!;
    const response = new Response(status === 200 ? fixture : "busy", { status });
    const cancel = response.body!.cancel.bind(response.body);
    response.body!.cancel = async (reason?: unknown) => {
      cancelled.push(true);
      return cancel(reason);
    };
    return response;
  }) as unknown as typeof fetch;
  const client = createOverpassClient({
    endpoints: [first],
    fetch: fetchFake,
    sleep: async () => {},
  });
  await client.fetchBox(BOX, createTestLogger().logger);
  expect(cancelled).toEqual([true]);
});
