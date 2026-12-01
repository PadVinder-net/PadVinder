import {
  DRAIN_IMPORT_ROWS_PAGE_SIZE,
  type DrainImportChange,
  type DrainImportMapChange,
  type DrainImportRow,
  type DrainImportRowFilter,
} from "@padvinder/contracts";
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "./client";
import { encodeOrderCursor, requireOrderCursor } from "./order-cursor";
import { drainImportRows } from "./schema";

function rowFilter(drainImportId: string, filter: DrainImportRowFilter): SQL {
  const conditions: SQL[] = [eq(drainImportRows.drainImportId, drainImportId)];
  if (filter === "farFromStreet") conditions.push(eq(drainImportRows.farFromStreet, true));
  else if (filter !== "all") conditions.push(eq(drainImportRows.change, filter));
  return and(...conditions) as SQL;
}

/** One page of an import's rows in natural order of the municipal number. */
export async function listDrainImportRows(
  db: Db,
  input: {
    drainImportId: string;
    filter: DrainImportRowFilter;
    cursor?: string;
    pageSize?: number;
  },
): Promise<{ rows: DrainImportRow[]; nextCursor: string | null }> {
  const pageSize = input.pageSize ?? DRAIN_IMPORT_ROWS_PAGE_SIZE;
  const after = requireOrderCursor(input.cursor);
  const where = rowFilter(input.drainImportId, input.filter);
  const page = after
    ? and(
        where,
        sql`row(${drainImportRows.municipalId} collate natural_order, ${drainImportRows.id}) > row(${after.municipalId} collate natural_order, ${after.id}::uuid)`,
      )
    : where;
  const found = await db
    .select({
      id: drainImportRows.id,
      municipalId: drainImportRows.municipalId,
      change: drainImportRows.change,
      typeFrom: drainImportRows.typeFrom,
      typeTo: drainImportRows.type,
      typeChanged: drainImportRows.typeChanged,
      movedM: drainImportRows.movedM,
      street: drainImportRows.street,
      houseNumber: drainImportRows.houseNumber,
      farFromStreet: drainImportRows.farFromStreet,
    })
    .from(drainImportRows)
    .where(page)
    .orderBy(sql`${drainImportRows.municipalId} collate natural_order`, drainImportRows.id)
    .limit(pageSize + 1);
  const shown = found.slice(0, pageSize);
  const last = shown.at(-1);
  return {
    // `noLongerAlong` is a placeholder until the transects exist (Task 6 fills it).
    rows: shown.map((r) => ({ ...r, change: r.change as DrainImportChange, noLongerAlong: [] })),
    nextCursor:
      found.length > pageSize && last ? encodeOrderCursor(last.municipalId, last.id) : null,
  };
}

/** Every matching row as a change on the map; a move carries its old place as `previous`. */
export async function listDrainImportMap(
  db: Db,
  input: { drainImportId: string; filter: DrainImportRowFilter },
): Promise<DrainImportMapChange[]> {
  const found = await db
    .select({
      id: drainImportRows.id,
      municipalId: drainImportRows.municipalId,
      location: drainImportRows.location,
      change: drainImportRows.change,
      previous: drainImportRows.previousLocation,
    })
    .from(drainImportRows)
    .where(rowFilter(input.drainImportId, input.filter))
    .orderBy(sql`${drainImportRows.municipalId} collate natural_order`, drainImportRows.id);
  return found.map((r) => ({
    id: r.id,
    municipalId: r.municipalId,
    longitude: r.location.x,
    latitude: r.location.y,
    change: r.change as DrainImportChange,
    previous: r.previous ? { longitude: r.previous.x, latitude: r.previous.y } : null,
  }));
}
