import type { Drain, DrainImport, DrainMapPoint } from "@padvinder/contracts";
import type { DrainImportRecord, DrainRecord } from "@padvinder/db";

/** The active transects a drain is on, by name, from the record. */
export const toDrain = (record: DrainRecord): Drain => ({
  id: record.id,
  organizationId: record.organizationId,
  municipalId: record.municipalId,
  type: record.type,
  street: record.street,
  houseNumber: record.houseNumber,
  location: record.location,
  distanceToStreetM: record.distanceToStreetM,
  farFromStreet: record.farFromStreet,
  transects: record.transects,
});

export const toDrainMapPoint = (point: {
  id: string;
  municipalId: string;
  street: string | null;
  houseNumber: string | null;
  longitude: number;
  latitude: number;
  farFromStreet: boolean;
  transectColor: string | null;
}): DrainMapPoint => ({
  id: point.id,
  municipalId: point.municipalId,
  street: point.street,
  houseNumber: point.houseNumber,
  longitude: point.longitude,
  latitude: point.latitude,
  farFromStreet: point.farFromStreet,
  transectColor: point.transectColor,
});

/** The import as the API shows it: no creator, no coordinates, no stored file. */
export const toDrainImport = (record: DrainImportRecord): DrainImport => {
  const counts =
    record.newCount === null ||
    record.changedCount === null ||
    record.unchangedCount === null ||
    record.missingCount === null
      ? null
      : {
          all: record.newCount + record.changedCount + record.unchangedCount + record.missingCount,
          new: record.newCount,
          changed: record.changedCount,
          unchanged: record.unchangedCount,
          missing: record.missingCount,
          farFromStreet: record.farFromStreetCount ?? 0,
        };
  return {
    id: record.id,
    organizationId: record.organizationId,
    fileName: record.fileName,
    rowCount: record.rowCount,
    srid: record.srid as DrainImport["srid"],
    sridSource: record.sridSource,
    status: record.status as DrainImport["status"],
    stage:
      record.status === "preparing"
        ? record.streetsReadyAt === null
          ? "fetching_streets"
          : "building_overview"
        : null,
    createdAt: record.createdAt.toISOString(),
    readyAt: record.readyAt?.toISOString() ?? null,
    appliedAt: record.appliedAt?.toISOString() ?? null,
    counts,
  };
};
