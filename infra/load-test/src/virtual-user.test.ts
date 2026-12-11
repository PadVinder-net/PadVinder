import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { signSessionCookie } from "@padvinder/api/auth/sign-session-cookie";
import { createTestApp, type TestApp } from "@padvinder/api/testing/login";
import { getRound } from "@padvinder/api-client/generated";
import { createClient } from "@padvinder/api-client/generated/client";
import { createLoadTestData, type LoadTestData } from "@padvinder/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openEventStream } from "./event-stream.ts";
import type { Sample } from "./stats.ts";
import { createVirtualUser } from "./virtual-user.ts";

const AUTH_SECRET = "load-test-secret-load-test-secret-1234";
const ORIGIN = "http://localhost:4101";

let ctx: TestApp;
let baseUrl = "";
let data: LoadTestData;
const cookies: string[] = [];
const samples: Sample[] = [];

beforeAll(async () => {
  ctx = await createTestApp({ AUTH_SECRET, PUBLIC_ORIGIN: ORIGIN });
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  data = await createLoadTestData(ctx.t.db, { users: 2, now: new Date() });
  for (const user of data.users) {
    const cookie = signSessionCookie({
      token: user.sessionToken,
      secret: AUTH_SECRET,
      secure: false,
    });
    cookies.push(`${cookie.name}=${cookie.value}`);
  }
});

afterAll(async () => {
  // Every request has ended by now; a keep-alive socket a reused stream leaves behind would
  // otherwise hold `close` for the server's keep-alive timeout.
  ctx?.app.server.closeAllConnections();
  await ctx?.close();
});

const until = async (condition: () => boolean) => {
  for (let i = 0; !condition() && i < 400; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition()).toBe(true);
};

test("a user opens the app, walks a round of 3 checks with one resend and stops; the round holds 3 checks", async () => {
  const user = createVirtualUser({
    baseUrl,
    origin: ORIGIN,
    cookie: cookies[0]!,
    organizationId: data.organizationId,
    record: (sample) => samples.push(sample),
  });
  const transect = data.transects[0]!;
  try {
    await user.openApp();
    const roundId = await user.startRound(transect.transectId);
    await user.checkDrain(transect.drainIds[0]!, { resend: false });
    await user.checkDrain(transect.drainIds[1]!, { resend: true });
    await user.checkDrain(transect.drainIds[2]!, { resend: false });
    await user.stopRound();

    const client = createClient({ baseUrl, headers: { cookie: cookies[0]!, origin: ORIGIN } });
    const { data: round } = await getRound({ client, path: { roundId } });
    expect(round!.round.endedAt).not.toBeNull();
    expect(round!.checks.map((check) => check.id).sort()).toEqual(user.sentCheckIds().sort());
    expect(user.sentCheckIds()).toHaveLength(3);
  } finally {
    user.closeApp();
  }

  expect(
    samples.filter((sample) => sample.status === "timeout" || sample.status === "network"),
  ).toEqual([]);
  expect(samples.every((sample) => typeof sample.status === "number" && sample.status < 400)).toBe(
    true,
  );
  const checkPosts = samples.filter((sample) => sample.endpoint === "POST /api/drain-checks");
  expect(checkPosts.map((sample) => [sample.status, sample.resend === true])).toEqual([
    [201, false],
    [201, false],
    [200, true],
    [201, false],
  ]);
  expect(new Set(samples.map((sample) => sample.endpoint))).toEqual(
    new Set([
      "GET /api/version",
      "GET /api/me",
      "GET /api/me/running-round",
      "GET /api/map",
      "POST /api/rounds",
      "GET /api/rounds/{roundId}",
      "GET /api/species",
      "GET /api/organizations/{organizationId}/animal-suggestions",
      "POST /api/drain-checks",
      "POST /api/rounds/{roundId}/stop",
    ]),
  );
});

test("every fifth check finds animals of a listed species", async () => {
  const user = createVirtualUser({
    baseUrl,
    origin: ORIGIN,
    cookie: cookies[1]!,
    organizationId: data.organizationId,
    record: () => {},
  });
  const transect = data.transects[1]!;
  const roundId = await user.startRound(transect.transectId);
  for (const drainId of transect.drainIds.slice(0, 5)) {
    await user.checkDrain(drainId, { resend: false });
  }
  await user.stopRound();

  const client = createClient({ baseUrl, headers: { cookie: cookies[1]!, origin: ORIGIN } });
  const { data: round } = await getRound({ client, path: { roundId } });
  const byId = new Map(round!.checks.map((check) => [check.id, check]));
  const outcomes = user.sentCheckIds().map((id) => byId.get(id)?.outcome);
  expect(outcomes).toEqual(["empty", "empty", "empty", "empty", "animals"]);
  const fifth = byId.get(user.sentCheckIds()[4]!)!;
  expect(fifth.animals).toEqual([expect.objectContaining({ kind: "species", condition: "alive" })]);
});

test("the event stream counts a reconnect when the server ends it", async () => {
  const streams: { req: IncomingMessage; res: ServerResponse }[] = [];
  const onRequest = (req: IncomingMessage, res: ServerResponse) => {
    if (req.url === "/api/events") streams.push({ req, res });
  };
  ctx.app.server.on("request", onRequest);
  let reconnects = 0;
  const stream = openEventStream({
    url: `${baseUrl}/api/events`,
    headers: { cookie: cookies[1]!, origin: ORIGIN },
    onReconnect: () => reconnects++,
    reconnectDelayMs: 50,
  });
  try {
    await until(() => streams.length === 1 && streams[0]!.res.headersSent);
    streams[0]!.res.end();
    await until(() => streams.length === 2 && streams[1]!.res.headersSent);
    expect(reconnects).toBe(1);

    const closed = new Promise((resolve) => streams[1]!.res.on("close", resolve));
    stream.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(streams).toHaveLength(2);
    expect(reconnects).toBe(1);
  } finally {
    stream.close();
    ctx.app.server.off("request", onRequest);
  }
});

test("no sample endpoint contains an ID", () => {
  expect(samples.length).toBeGreaterThan(0);
  const ids = [
    data.organizationId,
    ...data.transects.flatMap((transect) => [transect.transectId, ...transect.drainIds]),
    ...data.users.map((user) => user.userId),
  ];
  for (const sample of samples) {
    expect(sample.endpoint).toMatch(/^(GET|POST) \/api\/[a-z0-9/{}-]+$/i);
    expect(sample.endpoint).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    for (const id of ids) expect(sample.endpoint).not.toContain(id);
  }
});
