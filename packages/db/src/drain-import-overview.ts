import { gzipSync } from "node:zlib";
import { and, eq, gt, gte, inArray, isNotNull, isNull, lte, notExists, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ALONG_TRANSECT_M, MOVE_THRESHOLD_M } from "@padvinder/contracts";
import type { Db, DbTransaction } from "./client";
import { drainsStamp, lockOrganizationDrains } from "./drains-lock";
import type { QueueMail } from "./mail-jobs";
import {
  drainImportRows,
  drainImports,
  drains,
  streetAddresses,
  streetSegments,
  transectDrains,
  transects,
} from "./schema";
import {
  always,
  boxNear,
  caseWhen,
  cast,
  coalesce,
  countWhere,
  distanceM,
  dutchOrder,
  fieldOf,
  isDistinctFrom,
  jsonbAgg,
  jsonbObject,
  nearestOrder,
  now,
  withinM,
} from "./sql";
import { STREET_MARGIN_M } from "./street-network/cells";

/** The nearest named segment names a drain on a nameless path within this distance, in meters. */
const NAMED_STREET_RADIUS_M = 50;
/** The house number comes from the nearest address on the street within this distance. */
const HOUSE_NUMBER_RADIUS_M = 100;
/** Degree prefilters for the two radii above, wide enough at the latitudes of the Netherlands. */
const NAMED_STREET_PREFILTER_DEGREES = 0.0008;
const HOUSE_NUMBER_PREFILTER_DEGREES = 0.0016;
/** The nearest segments taken by index order before the exact distance on `geography` decides. */
const NEAREST_CANDIDATES = 20;

/** Records that the street network holds every cell the import needs, while it is `preparing`. */
export async function markDrainImportStreetsReady(db: Db, drainImportId: string): Promise<void> {
  await db
    .update(drainImports)
    .set({ streetsReadyAt: now(), updatedAt: now() })
    .where(and(eq(drainImports.id, drainImportId), eq(drainImports.status, "preparing")));
}

/**
 * Fails a `preparing` import and queues the failed mail; any other import is `skipped`. The
 * `errorLog` (the JSON lines the job's logger wrote, already scrubbed) is stored gzipped in the
 * same update, so only a failed import holds one.
 */
export async function failDrainImport(
  db: Db,
  drainImportId: string,
  options: { queueMail: QueueMail; errorLog?: string },
): Promise<"failed" | "skipped"> {
  const errorLogGzip = options.errorLog ? gzipSync(options.errorLog) : null;
  return db.transaction(async (tx) => {
    const result = await tx
      .update(drainImports)
      .set({ status: "failed", failedAt: now(), updatedAt: now(), errorLogGzip })
      .where(and(eq(drainImports.id, drainImportId), eq(drainImports.status, "preparing")))
      .returning({ id: drainImports.id });
    if (result.length === 0) return "skipped";
    await options.queueMail(tx, { kind: "drain-import-failed", drainImportId });
    return "failed";
  });
}

/**
 * Compares the file's rows with the organization's stored drains, finds streets and house numbers
 * for what the import brings, lists the missing drains, counts, and marks the import `ready` with
 * the stamp of the drains and transects. Writes only the import and its rows. One transaction under the drains lock.
 */
export async function buildDrainImportOverview(
  db: Db,
  drainImportId: string,
  options: { queueMail: QueueMail },
): Promise<"ready" | "skipped"> {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ organizationId: drainImports.organizationId, status: drainImports.status })
      .from(drainImports)
      .where(eq(drainImports.id, drainImportId))
      .for("update");
    if (!found || found.status !== "preparing") return "skipped";
    const organizationId = found.organizationId;
    await lockOrganizationDrains(tx, organizationId);
    // Read before the comparison: a transect saved without a route (a rename) holds no drains
    // lock, so one that commits while the overview is built gives another stamp at apply.
    const stamp = await drainsStamp(tx, organizationId);

    await resetRows(tx, drainImportId);
    await compareWithStoredDrains(tx, drainImportId, organizationId);
    await findStreetsForNewAndMoved(tx, drainImportId);
    await copyStreetsOfOtherRows(tx, drainImportId);
    await findTransectsLeft(tx, drainImportId);
    await insertMissingRows(tx, drainImportId, organizationId);

    const rows = drainImportRows;
    const counts = tx
      .select({
        newCount: countWhere(eq(rows.change, "new")).as("new_count"),
        changedCount: countWhere(eq(rows.change, "changed")).as("changed_count"),
        unchangedCount: countWhere(eq(rows.change, "unchanged")).as("unchanged_count"),
        missingCount: countWhere(eq(rows.change, "missing")).as("missing_count"),
        farCount: countWhere(and(inArray(rows.change, ["new", "changed"]), rows.farFromStreet)!).as(
          "far_count",
        ),
      })
      .from(rows)
      .where(eq(rows.drainImportId, drainImportId))
      .as("c");
    await tx
      .update(drainImports)
      .set({
        newCount: fieldOf(counts.newCount),
        changedCount: fieldOf(counts.changedCount),
        unchangedCount: fieldOf(counts.unchangedCount),
        missingCount: fieldOf(counts.missingCount),
        farFromStreetCount: fieldOf(counts.farCount),
        overviewDrainsStamp: stamp,
        status: "ready",
        readyAt: now(),
        updatedAt: now(),
      })
      .from(counts)
      .where(eq(drainImports.id, drainImportId));
    await options.queueMail(tx, { kind: "drain-import-ready", drainImportId });
    return "ready";
  });
}

/** Removes the missing rows of an earlier run and clears every result of the file's rows. */
async function resetRows(tx: DbTransaction, drainImportId: string) {
  await tx
    .delete(drainImportRows)
    .where(
      and(eq(drainImportRows.drainImportId, drainImportId), eq(drainImportRows.change, "missing")),
    );
  await tx
    .update(drainImportRows)
    .set({
      drainId: null,
      change: null,
      typeFrom: null,
      previousLocation: null,
      street: null,
      houseNumber: null,
      distanceToStreetM: null,
      noLongerAlong: [],
    })
    .where(eq(drainImportRows.drainImportId, drainImportId));
}

/**
 * Matches rows to drains by `municipal_id`. Identical original coordinates in the same system are
 * not a move, without measuring; otherwise the distance on `geography` decides.
 */
async function compareWithStoredDrains(
  tx: DbTransaction,
  drainImportId: string,
  organizationId: string,
) {
  const compared = tx.$with("compared").as(
    tx
      .select({
        rowId: drainImportRows.id.as("row_id"),
        drainId: drains.id.as("drain_id"),
        drainLocation: drains.location.as("drain_location"),
        typeFrom: drains.type.as("type_from"),
        typeChanged: isDistinctFrom(drains.type, drainImportRows.type).as("type_changed"),
        distanceM: caseWhen<number | null>(
          and(
            eq(drains.originalX, drainImportRows.originalX),
            eq(drains.originalY, drainImportRows.originalY),
            eq(drains.originalSrid, drainImports.srid),
          )!,
          cast(null, "float8"),
          distanceM(drains.location, drainImportRows.location),
        ).as("distance_m"),
      })
      .from(drainImportRows)
      .innerJoin(drainImports, eq(drainImports.id, drainImportRows.drainImportId))
      .innerJoin(
        drains,
        and(
          eq(drains.organizationId, organizationId),
          eq(drains.municipalId, drainImportRows.municipalId),
        ),
      )
      .where(eq(drainImportRows.drainImportId, drainImportId)),
  );
  const moved = gte(compared.distanceM, cast(MOVE_THRESHOLD_M, "float8"));
  await tx
    .with(compared)
    .update(drainImportRows)
    .set({
      drainId: compared.drainId,
      typeFrom: compared.typeFrom,
      previousLocation: caseWhen(moved, compared.drainLocation),
      change: caseWhen(
        or(compared.typeChanged, moved)!,
        cast("changed", "text"),
        cast("unchanged", "text"),
      ),
    })
    .from(compared)
    .where(eq(drainImportRows.id, compared.rowId));
  await tx
    .update(drainImportRows)
    .set({ change: "new" })
    .where(and(eq(drainImportRows.drainImportId, drainImportId), isNull(drainImportRows.change)));
}

/** Street, house number and distance for the rows that bring a place: new and moved ones. */
async function findStreetsForNewAndMoved(tx: DbTransaction, drainImportId: string) {
  const r2 = alias(drainImportRows, "r2");
  // The nearest candidates by index order, then the exact distance on `geography` decides.
  const candidates = tx
    .select({ name: streetSegments.name, geom: streetSegments.geom })
    .from(streetSegments)
    .orderBy(nearestOrder(streetSegments.geom, r2.location))
    .limit(NEAREST_CANDIDATES)
    .as("c");
  const nearest = tx
    .select({
      name: candidates.name,
      distanceM: distanceM(candidates.geom, r2.location).as("distance_m"),
    })
    .from(candidates)
    .where(lte(distanceM(candidates.geom, r2.location), cast(STREET_MARGIN_M, "float8")))
    .orderBy(distanceM(candidates.geom, r2.location))
    .limit(1)
    .as("nearest");
  const n = alias(streetSegments, "n");
  const named = tx
    .select({ name: n.name })
    .from(n)
    .where(
      and(
        isNull(nearest.name),
        isNotNull(n.name),
        boxNear(n.geom, r2.location, NAMED_STREET_PREFILTER_DEGREES),
        withinM(n.geom, r2.location, NAMED_STREET_RADIUS_M),
      ),
    )
    .orderBy(distanceM(n.geom, r2.location))
    .limit(1)
    .as("named");
  const a = alias(streetAddresses, "a");
  const address = tx
    .select({ houseNumber: a.houseNumber })
    .from(a)
    .where(
      and(
        eq(a.street, coalesce(nearest.name, named.name)),
        boxNear(a.location, r2.location, HOUSE_NUMBER_PREFILTER_DEGREES),
        withinM(a.location, r2.location, HOUSE_NUMBER_RADIUS_M),
      ),
    )
    .orderBy(distanceM(a.location, r2.location))
    .limit(1)
    .as("address");
  const found = tx
    .select({
      rowId: r2.id.as("row_id"),
      distanceM: nearest.distanceM,
      street: coalesce<string | null>(nearest.name, named.name).as("street"),
      houseNumber: address.houseNumber,
    })
    .from(r2)
    .leftJoinLateral(nearest, always())
    .leftJoinLateral(named, always())
    .leftJoinLateral(address, always())
    .where(and(eq(r2.drainImportId, drainImportId), or(eq(r2.change, "new"), isNotNull(r2.movedM))))
    .as("s");
  await tx
    .update(drainImportRows)
    .set({
      distanceToStreetM: fieldOf(found.distanceM),
      street: fieldOf(found.street),
      houseNumber: found.houseNumber,
    })
    .from(found)
    .where(eq(drainImportRows.id, found.rowId));
}

/** Rows that bring no new place keep the street of their drain; the warning is about news only. */
async function copyStreetsOfOtherRows(tx: DbTransaction, drainImportId: string) {
  await tx
    .update(drainImportRows)
    .set({
      street: drains.street,
      houseNumber: drains.houseNumber,
      distanceToStreetM: drains.distanceToStreetM,
    })
    .from(drains)
    .where(
      and(
        eq(drainImportRows.drainId, drains.id),
        eq(drainImportRows.drainImportId, drainImportId),
        inArray(drainImportRows.change, ["changed", "unchanged"]),
        isNull(drainImportRows.movedM),
      ),
    );
}

/** For a moved drain, the transects (active or not) whose line is now beyond the along distance. */
async function findTransectsLeft(tx: DbTransaction, drainImportId: string) {
  const r2 = alias(drainImportRows, "r2");
  const leftOf = tx
    .select({
      rowId: r2.id.as("row_id"),
      transects: jsonbAgg<{ transectId: string; name: string }>(
        jsonbObject({ transectId: transects.id, name: transects.name }),
        [dutchOrder(transects.name), transects.id],
      ).as("transects"),
    })
    .from(r2)
    .innerJoin(transectDrains, eq(transectDrains.drainId, r2.drainId))
    .innerJoin(transects, eq(transects.id, transectDrains.transectId))
    .where(
      and(
        eq(r2.drainImportId, drainImportId),
        eq(r2.change, "changed"),
        isNotNull(r2.movedM),
        gt(distanceM(transects.line, r2.location), cast(ALONG_TRANSECT_M, "float8")),
      ),
    )
    .groupBy(r2.id)
    .as("left_of");
  await tx
    .update(drainImportRows)
    .set({ noLongerAlong: fieldOf(leftOf.transects) })
    .from(leftOf)
    .where(eq(drainImportRows.id, leftOf.rowId));
}

/** One `missing` row for each stored drain the file does not have; the drain itself is kept. */
async function insertMissingRows(tx: DbTransaction, drainImportId: string, organizationId: string) {
  const r = alias(drainImportRows, "r");
  await tx.insert(drainImportRows).select(
    tx
      .select({
        drainImportId: cast<string>(drainImportId, "uuid").as("drain_import_id"),
        municipalId: drains.municipalId,
        type: drains.type,
        typeFrom: drains.type,
        location: drains.location,
        drainId: drains.id,
        change: cast<string>("missing", "text").as("change"),
        street: drains.street,
        houseNumber: drains.houseNumber,
      })
      .from(drains)
      .where(
        and(
          eq(drains.organizationId, organizationId),
          notExists(
            tx
              .select({ id: r.id })
              .from(r)
              .where(
                and(eq(r.drainImportId, drainImportId), eq(r.municipalId, drains.municipalId)),
              ),
          ),
        ),
      ),
  );
}
