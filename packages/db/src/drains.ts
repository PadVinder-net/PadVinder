import { DRAINS_PAGE_SIZE, type DrainListFilter } from "@padvinder/contracts";
import { and, count, eq, exists, ilike, not, or, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { Db } from "./client";
import { encodeOrderCursor, escapeLike, requireOrderCursor } from "./order-cursor";
import { drains, organizations, transectDrains, transects } from "./schema";
import {
  cast,
  coalesce,
  dutchOrder,
  emptyJsonbArray,
  jsonbAgg,
  jsonbObject,
  naturalOrder,
  rowAfter,
} from "./sql";

export type DrainRecord = {
  id: string;
  organizationId: string;
  municipalId: string;
  type: string | null;
  street: string | null;
  houseNumber: string | null;
  location: { longitude: number; latitude: number };
  distanceToStreetM: number | null;
  farFromStreet: boolean;
  createdAt: Date;
  transects: { id: string; name: string; color: string }[];
};

const qb = new QueryBuilder();

/** The active transects a drain is on, by name then ID, as JSON; for a `crossJoinLateral`. */
const activeTransectsOfDrain = qb
  .select({
    transects: coalesce<{ id: string; name: string; color: string }[]>(
      jsonbAgg(jsonbObject({ id: transects.id, name: transects.name, color: transects.color }), [
        dutchOrder(transects.name),
        transects.id,
      ]),
      emptyJsonbArray(),
    ).as("transects"),
  })
  .from(transectDrains)
  .innerJoin(transects, eq(transects.id, transectDrains.transectId))
  .where(and(eq(transectDrains.drainId, drains.id), transects.active))
  .as("active_transects");

const columns = {
  id: drains.id,
  organizationId: drains.organizationId,
  municipalId: drains.municipalId,
  type: drains.type,
  street: drains.street,
  houseNumber: drains.houseNumber,
  location: drains.location,
  distanceToStreetM: drains.distanceToStreetM,
  farFromStreet: drains.farFromStreet,
  createdAt: drains.createdAt,
  transects: activeTransectsOfDrain.transects,
};

function toRecord(
  row: Omit<DrainRecord, "location"> & { location: { x: number; y: number } },
): DrainRecord {
  const { location, ...rest } = row;
  return { ...rest, location: { longitude: location.x, latitude: location.y } };
}

function matching(input: {
  organizationId: string;
  search?: string;
  filter: DrainListFilter;
}): SQL {
  const conditions: (SQL | undefined)[] = [eq(drains.organizationId, input.organizationId)];
  const q = input.search?.trim();
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(or(ilike(drains.municipalId, pattern), ilike(drains.street, pattern)));
  }
  if (input.filter === "notInTransect") {
    conditions.push(
      not(
        exists(
          qb
            .select({ drainId: transectDrains.drainId })
            .from(transectDrains)
            .innerJoin(transects, eq(transects.id, transectDrains.transectId))
            .where(and(eq(transectDrains.drainId, drains.id), transects.active)),
        ),
      ),
    );
  }
  if (input.filter === "farFromStreet") conditions.push(eq(drains.farFromStreet, true));
  return and(...conditions) as SQL;
}

/** One page of an organization's drains in natural order of the municipal number. */
export async function listDrains(
  db: Db,
  input: {
    organizationId: string;
    search?: string;
    filter: DrainListFilter;
    cursor?: string;
    pageSize?: number;
  },
): Promise<{
  drains: DrainRecord[];
  nextCursor: string | null;
  matchingCount: number;
  organizationCount: number;
}> {
  const pageSize = input.pageSize ?? DRAINS_PAGE_SIZE;
  const after = requireOrderCursor(input.cursor);
  const where = matching(input);
  const page = after
    ? and(
        where,
        rowAfter(
          [naturalOrder(drains.municipalId), drains.id],
          [naturalOrder(cast(after.municipalId, "text")), cast(after.id, "uuid")],
        ),
      )
    : where;
  const [rows, [matchingRow], [organizationRow]] = await Promise.all([
    db
      .select(columns)
      .from(drains)
      .crossJoinLateral(activeTransectsOfDrain)
      .where(page)
      .orderBy(naturalOrder(drains.municipalId), drains.id)
      .limit(pageSize + 1),
    db.select({ n: count() }).from(drains).where(where),
    db.select({ n: count() }).from(drains).where(eq(drains.organizationId, input.organizationId)),
  ]);
  const shown = rows.slice(0, pageSize);
  const last = shown.at(-1);
  return {
    drains: shown.map(toRecord),
    nextCursor:
      rows.length > pageSize && last ? encodeOrderCursor(last.municipalId, last.id) : null,
    matchingCount: matchingRow?.n ?? 0,
    organizationCount: organizationRow?.n ?? 0,
  };
}

/** Every matching drain as a point for the map, in the same order as the list. */
export async function listDrainMapPoints(
  db: Db,
  input: { organizationId: string; search?: string; filter: DrainListFilter },
): Promise<
  {
    id: string;
    municipalId: string;
    street: string | null;
    houseNumber: string | null;
    longitude: number;
    latitude: number;
    farFromStreet: boolean;
    transectColor: string | null;
  }[]
> {
  const rows = await db
    .select({
      id: drains.id,
      municipalId: drains.municipalId,
      street: drains.street,
      houseNumber: drains.houseNumber,
      location: drains.location,
      farFromStreet: drains.farFromStreet,
      transects: activeTransectsOfDrain.transects,
    })
    .from(drains)
    .crossJoinLateral(activeTransectsOfDrain)
    .where(matching(input))
    .orderBy(naturalOrder(drains.municipalId), drains.id);
  return rows.map((r) => ({
    id: r.id,
    municipalId: r.municipalId,
    street: r.street,
    houseNumber: r.houseNumber,
    longitude: r.location.x,
    latitude: r.location.y,
    farFromStreet: r.farFromStreet,
    transectColor: r.transects[0]?.color ?? null,
  }));
}

export async function getDrain(db: Db, drainId: string): Promise<DrainRecord | null> {
  const [row] = await db
    .select(columns)
    .from(drains)
    .crossJoinLateral(activeTransectsOfDrain)
    .where(eq(drains.id, drainId));
  return row ? toRecord(row) : null;
}

export type DrainDownloadRow = {
  municipalId: string;
  type: string | null;
  street: string | null;
  houseNumber: string | null;
  longitude: number;
  latitude: number;
  originalX: number;
  originalY: number;
  originalSrid: number;
  transectNames: string[];
};

/** Every drain of an organization for the CSV download, in natural order. No names of people. */
export async function listDrainsForDownload(
  db: Db,
  organizationId: string,
): Promise<DrainDownloadRow[]> {
  const rows = await db
    .select({
      municipalId: drains.municipalId,
      type: drains.type,
      street: drains.street,
      houseNumber: drains.houseNumber,
      location: drains.location,
      originalX: drains.originalX,
      originalY: drains.originalY,
      originalSrid: drains.originalSrid,
      transects: activeTransectsOfDrain.transects,
    })
    .from(drains)
    .crossJoinLateral(activeTransectsOfDrain)
    .where(eq(drains.organizationId, organizationId))
    .orderBy(naturalOrder(drains.municipalId), drains.id);
  return rows.map(({ location, transects, ...rest }) => ({
    ...rest,
    longitude: location.x,
    latitude: location.y,
    transectNames: transects.map((x) => x.name),
  }));
}

/** The organization's name, or null when there is no such organization. */
export async function getOrganizationName(db: Db, organizationId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  return row?.name ?? null;
}
