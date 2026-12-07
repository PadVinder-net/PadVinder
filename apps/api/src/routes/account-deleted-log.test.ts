import { users, workingGroupMemberships } from "@padvinder/db";
import { createTestDatabase, type TestDatabase } from "@padvinder/db/testing";
import { createTestLogger } from "@padvinder/logging/testing";
import { createMemoryMailer } from "@padvinder/mail";
import { createMemoryDrainImportQueue, createMemoryMailQueue } from "@padvinder/queues";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildApp } from "../app";
import { createNoopNotificationHub } from "../realtime/notification-hub";
import { testEnv } from "../test-env";
import { createCast, type Cast } from "../testing/cast";
import { loginAs, type TestApp } from "../testing/login";

let t: TestDatabase | undefined;
let app: FastifyInstance | undefined;
let cast: Cast;
let ctx: TestApp;
const log = createTestLogger("info");
const lines = () => log.entries();
const deletedLines = () => lines().filter((line) => line.msg === "Account deleted");

beforeAll(async () => {
  t = await createTestDatabase();
  const mailer = createMemoryMailer();
  const mailQueue = createMemoryMailQueue();
  app = await buildApp({
    env: testEnv,
    db: t.db,
    notifications: createNoopNotificationHub(),
    mailer,
    queueMail: mailQueue.queueMail,
    queueDrainImport: createMemoryDrainImportQueue().queueDrainImport,
    logger: log.logger,
  });
  ctx = {
    app,
    mailer,
    mailQueue,
    drainImportQueue: createMemoryDrainImportQueue(),
    t,
    close: async () => {},
  };
  cast = await createCast(ctx);
});
afterAll(async () => {
  await app?.close();
  await t?.drop();
});

test("DELETE /api/me logs Account deleted with the user ID only", async () => {
  const email = "log-wissen-zelf@example.test";
  const user = await loginAs(ctx, email);
  const before = deletedLines().length;
  const res = await app!.inject({ method: "DELETE", url: "/api/me", headers: user.headers });
  expect(res.statusCode).toBe(204);
  expect(deletedLines()).toHaveLength(before + 1);
  expect(deletedLines().at(-1)).toMatchObject({ level: "info", userId: user.userId });
  expect(log.text()).not.toContain(email);
});

test("a platform admin's deletion logs Account deleted with the user ID only", async () => {
  const email = "log-wissen-admin@example.test";
  const target = await loginAs(ctx, email);
  const before = deletedLines().length;
  const res = await app!.inject({
    method: "DELETE",
    url: `/api/users/${target.userId}`,
    headers: cast.members.platformAdmin.headers,
  });
  expect(res.statusCode).toBe(204);
  expect(deletedLines()).toHaveLength(before + 1);
  expect(deletedLines().at(-1)).toMatchObject({ level: "info", userId: target.userId });
  expect(log.text()).not.toContain(email);
});

test("removing a never-used member logs Account deleted with the user ID only", async () => {
  const email = "log-ongebruikt@example.test";
  const [user] = await t!.db
    .insert(users)
    .values({ name: "Geheime Naam", email, emailVerified: false })
    .returning({ id: users.id });
  const [membership] = await t!.db
    .insert(workingGroupMemberships)
    .values({ userId: user!.id, workingGroupId: cast.workingGroup.workingGroupId })
    .returning({ id: workingGroupMemberships.id });
  const before = deletedLines().length;
  const res = await app!.inject({
    method: "DELETE",
    url: `/api/memberships/${membership!.id}`,
    headers: cast.members.coordinator.headers,
  });
  expect(res.statusCode).toBe(204);
  expect(deletedLines()).toHaveLength(before + 1);
  expect(deletedLines().at(-1)).toMatchObject({ level: "info", userId: user!.id });
  expect(log.text()).not.toContain(email);
  expect(log.text()).not.toContain("Geheime");
});

test("a refused deletion logs no Account deleted line", async () => {
  const before = deletedLines().length;
  const res = await app!.inject({
    method: "DELETE",
    url: `/api/users/${cast.members.platformAdmin.userId}`,
    headers: cast.members.platformAdmin.headers,
  });
  expect(res.statusCode).toBe(409);
  expect(deletedLines()).toHaveLength(before);
});
