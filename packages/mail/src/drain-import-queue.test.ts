import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { createMemoryDrainImportQueue } from "./drain-import-queue";

test("the memory queue validates and keeps the job", async () => {
  const queue = createMemoryDrainImportQueue();
  const job = { drainImportId: randomUUID() };
  await queue.queueDrainImport(undefined as never, job);
  expect(queue.jobs).toEqual([job]);
});

test("a job with more than the import ID is refused", async () => {
  const queue = createMemoryDrainImportQueue();
  await expect(
    queue.queueDrainImport(
      undefined as never,
      {
        drainImportId: randomUUID(),
        fileName: "putten.geojson",
      } as never,
    ),
  ).rejects.toThrow();
  expect(queue.jobs).toEqual([]);
});
