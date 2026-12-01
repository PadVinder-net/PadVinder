import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { parseDrainFile } from "@padvinder/contracts";
import type { Db } from "./client";
import { buildDrainImportOverview, markDrainImportStreetsReady } from "./drain-import-overview";
import { applyDrainImport, createDrainImport, transformToWgs84 } from "./drain-imports";
import { drains } from "./schema";
import { cellsAround, STREET_MARGIN_M } from "./street-network/cells";
import { parseOverpassResponse } from "./street-network/overpass";
import { storeStreetNetwork } from "./street-network/store";

// Read as files, never imported, so no bundle holds them.
const seedFile = () =>
  readFileSync(new URL("./seed-data/drains-voorbeeldstad.geojson", import.meta.url));
const streetFixture = () =>
  readFileSync(new URL("./street-network/fixtures/overpass-houten.json", import.meta.url), "utf8");

/** The made-up seed drains in WGS84, converted by PostGIS, in file order. */
export async function seedDrainPositions(
  db: Db,
): Promise<{ municipalId: string; longitude: number; latitude: number }[]> {
  const parsed = parseDrainFile(seedFile().toString("utf8"));
  if (!parsed.ok || parsed.srid === null) throw new Error("The seed drain file is not valid.");
  const positions = await transformToWgs84(db, parsed.features, parsed.srid);
  return parsed.features.map((feature, i) => ({
    municipalId: feature.municipalId,
    ...positions[i]!,
  }));
}

/**
 * Gives the organization made-up drains through the real import path, on the recorded street
 * network, so nothing calls Overpass. Does nothing when the organization has any drain.
 */
export async function seedDrains(
  db: Db,
  input: { organizationId: string; createdBy: string },
): Promise<void> {
  const [existing] = await db
    .select({ id: drains.id })
    .from(drains)
    .where(eq(drains.organizationId, input.organizationId))
    .limit(1);
  if (existing) return;

  const positions = await seedDrainPositions(db);
  await storeStreetNetwork(db, {
    response: parseOverpassResponse(JSON.parse(streetFixture())),
    cells: cellsAround(positions, STREET_MARGIN_M),
    source: "seed",
  });

  // The seed sends nothing: no mail and no job.
  const noQueue = async () => {};
  const created = await createDrainImport(
    db,
    {
      organizationId: input.organizationId,
      createdBy: input.createdBy,
      fileName: "putten-voorbeeldstad.geojson",
      file: seedFile(),
    },
    { queueDrainImport: noQueue },
  );
  if (created.outcome !== "created") throw new Error(`Seed drains not stored: ${created.outcome}`);
  const drainImportId = created.drainImport.id;
  await markDrainImportStreetsReady(db, drainImportId);
  await buildDrainImportOverview(db, drainImportId, { queueMail: noQueue });
  const applied = await applyDrainImport(
    db,
    { drainImportId },
    { kind: "system" },
    { queueDrainImport: noQueue },
  );
  if (applied.outcome !== "applied") throw new Error(`Seed drains not applied: ${applied.outcome}`);
}
