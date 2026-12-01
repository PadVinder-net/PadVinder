import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { buildDrainImportOverview } from "./drain-import-overview";
import { applyDrainImport, createDrainImport } from "./drain-imports";
import { drains } from "./schema";

/**
 * Stores drains for a test through the real import: a WGS84 file, its overview and an apply by the
 * system, with queues that do nothing. For tests only.
 */
export async function importTestDrains(
  db: Db,
  input: {
    organizationId: string;
    createdBy: string;
    drains: { municipalId: string; longitude: number; latitude: number; type?: string | null }[];
  },
): Promise<{ drainImportId: string; drainIds: string[] }> {
  const file = Buffer.from(
    JSON.stringify({
      type: "FeatureCollection",
      features: input.drains.map((d) => ({
        type: "Feature",
        properties: { id: d.municipalId, ...(d.type ? { type: d.type } : {}) },
        geometry: { type: "Point", coordinates: [d.longitude, d.latitude] },
      })),
    }),
  );
  const noQueue = async () => {};
  const created = await createDrainImport(
    db,
    {
      organizationId: input.organizationId,
      createdBy: input.createdBy,
      fileName: "test-putten.geojson",
      file,
      srid: 4326,
    },
    { queueDrainImport: noQueue },
  );
  if (created.outcome !== "created") throw new Error(`Test drains not stored: ${created.outcome}`);
  const drainImportId = created.drainImport.id;
  await buildDrainImportOverview(db, drainImportId, { queueMail: noQueue });
  const applied = await applyDrainImport(
    db,
    { drainImportId },
    { kind: "system" },
    {
      queueDrainImport: noQueue,
    },
  );
  if (applied.outcome !== "applied") throw new Error(`Test drains not applied: ${applied.outcome}`);
  const rows = await db
    .select({ id: drains.id })
    .from(drains)
    .where(eq(drains.createdByImportId, drainImportId));
  return { drainImportId, drainIds: rows.map((r) => r.id) };
}
