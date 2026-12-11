import { randomUUID } from "node:crypto";
import {
  createOrganization,
  createWorkingGroup,
  users,
  workingGroupMemberships,
} from "@padvinder/db";
import { createTestDatabase, type TestDatabase } from "@padvinder/db/testing";
import { createTestLogger } from "@padvinder/logging/testing";
import { closeMonitoring, flushMonitoring, startServerMonitoring } from "@padvinder/monitoring";
import { createTestTransport } from "@padvinder/monitoring/testing";
import { createQueueMail, ensureMailQueue } from "@padvinder/queues";
import nodemailer from "nodemailer";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { WorkerEnv } from "./env";
import type { BackupSettings } from "./backup/settings";
import { startWorker } from "./start-worker";

const mailSettings = {
  PUBLIC_ORIGIN: "http://localhost:4101",
  SMTP_HOST: "smtp.example.test",
  SMTP_PORT: 54325,
  MAIL_FROM: "PadVinder <noreply@padvinder.test>",
};

let t: TestDatabase | undefined;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.drop();
});

test("logs and rejects when the database is unreachable", async () => {
  const { logger, entries } = createTestLogger();
  await expect(
    startWorker(
      {
        DATABASE_URL: "postgres://padvinder:padvinder@127.0.0.1:1/none",
        LOG_LEVEL: "info",
        GIT_COMMIT: "dev",
        PADVINDER_ENVIRONMENT: "development",
        OVERPASS_ENDPOINTS: [],
        ...mailSettings,
      },
      logger,
    ),
  ).rejects.toThrow();
  expect(entries()).toContainEqual(
    expect.objectContaining({
      level: "error",
      msg: expect.stringMatching(/start/i),
      err: expect.objectContaining({ type: expect.any(String) }),
    }),
  );
});

test("with MAIL_SUBJECT_PREFIX the worker's mails start with it", async () => {
  // The SMTP mailer made from the worker's settings, without a mail server behind it.
  const sendMail = vi.fn<(message: { to: string; subject: string }) => Promise<void>>();
  sendMail.mockResolvedValue(undefined);
  const close = vi.fn();
  const createTransport = vi
    .spyOn(nodemailer, "createTransport")
    .mockReturnValue({ sendMail, close } as never);

  const system = { kind: "system" } as const;
  const organizationId = (
    await createOrganization(
      t!.db,
      { name: "Prefix Org", adminEmail: "prefix-admin@example.test" },
      system,
    )
  ).id;
  const workingGroupId = (
    await createWorkingGroup(
      t!.db,
      {
        organizationId,
        name: "Noord",
        city: "Voorbeeldstad",
        coordinatorEmail: "prefix-coordinator@example.test",
      },
      system,
    )
  ).id;
  const email = `${randomUUID()}@example.test`;
  const [user] = await t!.db
    .insert(users)
    .values({ name: "Noor", email, emailVerified: true })
    .returning({ id: users.id });
  const [membership] = await t!.db
    .insert(workingGroupMemberships)
    .values({ userId: user!.id, workingGroupId })
    .returning({ id: workingGroupMemberships.id });

  const env: WorkerEnv = {
    DATABASE_URL: t!.url,
    LOG_LEVEL: "info",
    GIT_COMMIT: "dev",
    PADVINDER_ENVIRONMENT: "development",
    OVERPASS_ENDPOINTS: [],
    ...mailSettings,
    MAIL_SUBJECT_PREFIX: "[STAGING]",
  };
  const worker = await startWorker(env, createTestLogger().logger);
  const sender = new PgBoss(t!.url);
  try {
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ host: "smtp.example.test", port: 54325 }),
    );
    await sender.start();
    await ensureMailQueue(sender);
    const queueMail = createQueueMail(sender);
    await t!.db.transaction(async (tx) => {
      await queueMail(tx, {
        kind: "added-to-working-group",
        membershipId: membership!.id,
        byUserId: user!.id,
      });
    });
    await expect.poll(() => sendMail.mock.calls.length, { timeout: 10_000 }).toBe(1);
    const [message] = sendMail.mock.calls[0]!;
    expect(message.to).toBe(email);
    expect(message.subject).toBe("[STAGING] Je bent toegevoegd aan werkgroep Noord");
  } finally {
    await sender.stop({ graceful: true, timeout: 5_000 });
    await worker.stop();
    createTransport.mockRestore();
  }
  // Stopping the worker closes the mailer.
  expect(close).toHaveBeenCalled();
}, 30_000);

const backupSettings: BackupSettings = {
  endpoint: "https://s3.example.test",
  region: "test-region-1",
  bucket: "backup-bucket-test",
  accessKeyId: "key-id-test",
  secretAccessKey: "secret-test-value",
  ageRecipient: "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
};

async function startWith(
  backup: Parameters<typeof startWorker>[2],
): Promise<{ stop(): Promise<void>; entries: () => Array<Record<string, unknown>> }> {
  const { logger, entries } = createTestLogger();
  const worker = await startWorker(
    {
      DATABASE_URL: t!.url,
      LOG_LEVEL: "info",
      GIT_COMMIT: "dev",
      PADVINDER_ENVIRONMENT: "development",
      OVERPASS_ENDPOINTS: [],
      ...mailSettings,
    },
    logger,
    backup,
  );
  return { stop: worker.stop, entries };
}

async function backupSchedules(): Promise<number> {
  const boss = new PgBoss(t!.url);
  await boss.start();
  try {
    return (await boss.getSchedules()).filter((s) => s.name === "database-backup").length;
  } finally {
    await boss.stop({ graceful: true, timeout: 5_000 });
  }
}

test("with no backup settings the backup job is not registered", async () => {
  const worker = await startWith({ status: "off" });
  try {
    expect(await backupSchedules()).toBe(0);
  } finally {
    await worker.stop();
  }
}, 30_000);

test("with some settings it logs which are missing and starts", async () => {
  const worker = await startWith({
    status: "incomplete",
    problems: ["BACKUP_S3_BUCKET is missing"],
  });
  try {
    expect(worker.entries()).toContainEqual(
      expect.objectContaining({
        level: "error",
        msg: "Backups are off: settings missing or invalid",
        problems: ["BACKUP_S3_BUCKET is missing"],
      }),
    );
    expect(await backupSchedules()).toBe(0);
  } finally {
    await worker.stop();
  }
}, 30_000);

test("with all settings the backup job is registered and pg_dump is checked", async () => {
  const worker = await startWith({ status: "on", settings: backupSettings });
  try {
    expect(await backupSchedules()).toBe(1);
    await expect
      .poll(() => worker.entries().some((e) => String(e.msg).startsWith("pg_dump ")), {
        timeout: 15_000,
      })
      .toBe(true);
    expect(JSON.stringify(worker.entries())).not.toContain("secret-test-value");
  } finally {
    await worker.stop();
  }
}, 30_000);

test("a restart with backups off removes the leftover backup schedule", async () => {
  const first = await startWith({ status: "on", settings: backupSettings });
  await first.stop();
  expect(await backupSchedules()).toBe(1);
  const second = await startWith({ status: "off" });
  try {
    expect(await backupSchedules()).toBe(0);
  } finally {
    await second.stop();
  }
}, 60_000);

test("the worker sends db.pool gauges with service worker and no sse.connections", async () => {
  const sentry = createTestTransport();
  startServerMonitoring({
    service: "worker",
    settings: { dsn: undefined, browserDsn: undefined, environment: "development", release: "t" },
    transport: sentry.transport,
  });
  const errors = createTestLogger("error");
  const worker = await startWorker(
    {
      DATABASE_URL: t!.url,
      LOG_LEVEL: "info",
      GIT_COMMIT: "dev",
      PADVINDER_ENVIRONMENT: "development",
      OVERPASS_ENDPOINTS: [],
      ...mailSettings,
    },
    errors.logger,
    { status: "off" },
    { processMetricsIntervalMs: 50 },
  );
  try {
    await expect
      .poll(
        async () => {
          await flushMonitoring();
          return sentry.metrics().some((metric) => metric.name === "db.pool.total");
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    const names = sentry.metrics().map((metric) => metric.name);
    expect(names).toContain("process.memory.rss");
    expect(names).not.toContain("sse.connections");
    for (const metric of sentry.metrics()) {
      expect(metric.attributes?.service).toEqual({ value: "worker", type: "string" });
    }
  } finally {
    await worker.stop();
    await closeMonitoring();
  }
  // Several intervals after the pool has ended: no sample runs, so nothing fails.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(errors.text()).toBe("");
}, 30_000);
