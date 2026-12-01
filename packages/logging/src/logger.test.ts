import { expect, test } from "vitest";
import { collectLines, MAX_COLLECTED_LOG_BYTES } from "./logger";
import { createTestLogger } from "./testing";

test("JSON lines with service, level as a label, and scrubbed content", () => {
  const { logger, entries } = createTestLogger();
  logger.info({ to: "a@b.test", nested: { list: ["c@d.test"] } }, "Mail to e@f.test");
  const [entry] = entries();
  expect(entry).toMatchObject({ level: "info", service: "test", msg: "Mail to [email]" });
  expect(JSON.stringify(entry)).not.toMatch(/@(b|d|f)\.test/);
});
test("err goes through serializeError", () => {
  const { logger, entries } = createTestLogger();
  logger.error({ err: Object.assign(new Error("x"), { detail: "a@b.test" }) }, "failed");
  expect(entries()[0]!.err).toEqual(expect.objectContaining({ type: "Error", message: "x" }));
  expect(entries()[0]!.err).not.toHaveProperty("detail");
});
test("the request serializer leaves out address, port and headers", () => {
  const { logger, entries } = createTestLogger();
  logger.info(
    {
      req: {
        method: "GET",
        url: "/api/x?email=a@b.test",
        ip: "203.0.113.9",
        socket: { remotePort: 5 },
        headers: { cookie: "s=1" },
        host: "padvinder.test",
      },
    },
    "request completed",
  );
  const req = entries()[0]!.req as Record<string, unknown>;
  expect(req).toEqual({ method: "GET", url: "/api/x", host: "padvinder.test" });
});
test("a cyclic object is logged without throwing", () => {
  const { logger, entries } = createTestLogger();
  const cyclic: Record<string, unknown> = { to: "a@b.test" };
  cyclic.self = cyclic;
  expect(() => logger.info({ cyclic }, "cyclic")).not.toThrow();
  expect(JSON.stringify(entries()[0])).not.toContain("a@b.test");
});
test("respects the level", () => {
  const { logger, entries } = createTestLogger("warn");
  logger.info("quiet");
  logger.warn("loud");
  expect(entries().map((e) => e.msg)).toEqual(["loud"]);
});
test("an address in quotes or before a newline leaves a parseable line", () => {
  const { logger, entries, text } = createTestLogger();
  logger.info({ detail: 'rejected "a@b.test" now' }, "Mail to a@b.test\nsecond line");
  expect(text()).not.toContain("a@b.test");
  const [entry] = entries();
  expect(entry!.detail).toBe('rejected "[email]" now');
  expect(entry!.msg).toBe("Mail to [email]\nsecond line");
});

test("collectLines writes a line to the parent's output and keeps it, scrubbed and bound", () => {
  const parent = createTestLogger();
  const job = collectLines(parent.logger, { job: { id: "7" }, drainImportId: "abc" });
  job.warn({ to: "a@b.test", attempt: 2 }, "Overpass did not give streets");
  job.error({ err: new Error("boom") }, "failed");
  parent.logger.info("outside the job");

  const kept = job
    .lines()
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(kept).toHaveLength(2);
  expect(kept[0]).toMatchObject({
    level: "warn",
    service: "test",
    job: { id: "7" },
    drainImportId: "abc",
    attempt: 2,
  });
  expect(job.lines()).not.toContain("a@b.test");
  expect(kept[1].err).toMatchObject({ type: "Error", message: "boom" });
  // The parent's output has the same two lines, and its own.
  expect(parent.entries().map((entry) => entry.msg)).toEqual([
    "Overpass did not give streets",
    "failed",
    "outside the job",
  ]);
});

test("a quiet collector keeps lines without writing them to the parent", () => {
  const parent = createTestLogger();
  const job = collectLines(parent.logger, {}, { quiet: true });
  job.info("kept only");
  expect(job.lines()).toContain("kept only");
  expect(parent.entries()).toEqual([]);
});

test("collectLines keeps at most 1 MB, drops the oldest lines and says so first", () => {
  const parent = createTestLogger();
  const job = collectLines(parent.logger, {});
  const filler = "x".repeat(10_000);
  for (let i = 0; i < 150; i++) job.info({ i, filler }, "line");
  const kept = job.lines().trim().split("\n");
  expect(JSON.parse(kept[0]!)).toEqual({ msg: "earlier lines dropped" });
  expect(Buffer.byteLength(job.lines())).toBeLessThanOrEqual(MAX_COLLECTED_LOG_BYTES + 100);
  // The newest line survives, the oldest does not.
  expect(JSON.parse(kept.at(-1)!).i).toBe(149);
  expect(JSON.parse(kept[1]!).i).toBeGreaterThan(0);
});
