import type { Drain, DrainMapPoint } from "@padvinder/contracts";
import type { DrainRecord } from "@padvinder/db";

/** The transects a drain is on come with the transects plan; until then there are none. */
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
  transects: [],
});

export const toDrainMapPoint = (point: {
  id: string;
  municipalId: string;
  longitude: number;
  latitude: number;
  farFromStreet: boolean;
}): DrainMapPoint => ({
  id: point.id,
  municipalId: point.municipalId,
  longitude: point.longitude,
  latitude: point.latitude,
  farFromStreet: point.farFromStreet,
  transectColor: null,
});
