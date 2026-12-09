import { expect, test } from "vitest";
import { buildApp } from "../app";
import { createDb } from "@padvinder/db";
import { createMemoryMailer } from "@padvinder/mail";
import { createMemoryDrainImportQueue, createMemoryMailQueue } from "@padvinder/queues";
import { createNoopNotificationHub } from "../realtime/notification-hub";
import { testEnv } from "../test-env";

test("reports the minimum app version, commit and environment", async () => {
  // The version route never touches the database, so a never-connected pool is enough.
  const { db, pool } = createDb("postgres://padvinder:padvinder@127.0.0.1:1/none");
  const app = await buildApp({
    env: testEnv,
    db,
    notifications: createNoopNotificationHub(),
    mailer: createMemoryMailer(),
    queueMail: createMemoryMailQueue().queueMail,
    queueDrainImport: createMemoryDrainImportQueue().queueDrainImport,
  });
  expect((await app.inject("/api/version")).json()).toEqual({
    minimumAppVersion: "2027.0.0",
    commit: "test-commit",
    environment: "development",
  });
  await app.close();
  await pool.end();
});
