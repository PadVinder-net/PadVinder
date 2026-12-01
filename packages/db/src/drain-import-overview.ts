import { gzipSync } from "node:zlib";
import { sql } from "drizzle-orm";
import { ALONG_TRANSECT_M, MOVE_THRESHOLD_M } from "@padvinder/contracts";
import type { Db, DbTransaction } from "./client";
import { drainsStamp, lockOrganizationDrains } from "./drains-lock";
import type { QueueMail } from "./mail-jobs";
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
  await db.execute(sql`
    update drain_imports set streets_ready_at = now(), updated_at = now()
    where id = ${drainImportId} and status = 'preparing'
  `);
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
    const result = await tx.execute<{ id: string }>(sql`
      update drain_imports set status = 'failed', failed_at = now(), updated_at = now(),
        error_log_gzip = ${errorLogGzip}
      where id = ${drainImportId} and status = 'preparing'
      returning id
    `);
    if (result.rows.length === 0) return "skipped";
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
    const locked = await tx.execute<{ organization_id: string; status: string }>(sql`
      select organization_id, status from drain_imports where id = ${drainImportId} for update
    `);
    const found = locked.rows[0];
    if (!found || found.status !== "preparing") return "skipped";
    const organizationId = found.organization_id;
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

    await tx.execute(sql`
      update drain_imports di set
        new_count = c.new_count, changed_count = c.changed_count,
        unchanged_count = c.unchanged_count, missing_count = c.missing_count,
        far_from_street_count = c.far_count,
        overview_drains_stamp = ${stamp}, status = 'ready', ready_at = now(), updated_at = now()
      from (
        select
          count(*) filter (where change = 'new')::int as new_count,
          count(*) filter (where change = 'changed')::int as changed_count,
          count(*) filter (where change = 'unchanged')::int as unchanged_count,
          count(*) filter (where change = 'missing')::int as missing_count,
          count(*) filter (where change in ('new', 'changed') and far_from_street)::int as far_count
        from drain_import_rows where drain_import_id = ${drainImportId}
      ) c
      where di.id = ${drainImportId}
    `);
    await options.queueMail(tx, { kind: "drain-import-ready", drainImportId });
    return "ready";
  });
}

/** Removes the missing rows of an earlier run and clears every result of the file's rows. */
async function resetRows(tx: DbTransaction, drainImportId: string) {
  await tx.execute(sql`
    delete from drain_import_rows where drain_import_id = ${drainImportId} and change = 'missing'
  `);
  await tx.execute(sql`
    update drain_import_rows set
      drain_id = null, change = null, type_from = null, previous_location = null,
      street = null, house_number = null, distance_to_street_m = null,
      no_longer_along = '[]'::jsonb
    where drain_import_id = ${drainImportId}
  `);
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
  await tx.execute(sql`
    with compared as (
      select r.id as row_id, d.id as drain_id, d.location as drain_location, d.type as type_from,
        d.type is distinct from r.type as type_changed,
        case
          when d.original_x = r.original_x and d.original_y = r.original_y
            and d.original_srid = di.srid then null
          else st_distance(d.location::geography, r.location::geography)
        end as distance_m
      from drain_import_rows r
      join drain_imports di on di.id = r.drain_import_id
      join drains d on d.organization_id = ${organizationId} and d.municipal_id = r.municipal_id
      where r.drain_import_id = ${drainImportId}
    )
    update drain_import_rows r set
      drain_id = c.drain_id,
      type_from = c.type_from,
      previous_location =
        case when c.distance_m >= ${MOVE_THRESHOLD_M}::float8 then c.drain_location end,
      change = case
        when c.type_changed or c.distance_m >= ${MOVE_THRESHOLD_M}::float8 then 'changed'
        else 'unchanged'
      end
    from compared c where r.id = c.row_id
  `);
  await tx.execute(sql`
    update drain_import_rows set change = 'new'
    where drain_import_id = ${drainImportId} and change is null
  `);
}

/** Street, house number and distance for the rows that bring a place: new and moved ones. */
async function findStreetsForNewAndMoved(tx: DbTransaction, drainImportId: string) {
  await tx.execute(sql`
    update drain_import_rows r set
      distance_to_street_m = s.distance_m,
      street = s.street,
      house_number = s.house_number
    from (
      select r2.id as row_id, nearest.distance_m,
        coalesce(nearest.name, named.name) as street, address.house_number
      from drain_import_rows r2
      left join lateral (
        select c.name, st_distance(c.geom::geography, r2.location::geography) as distance_m
        from (
          select name, geom from street_segments
          order by geom <-> r2.location limit ${NEAREST_CANDIDATES}
        ) c
        where st_distance(c.geom::geography, r2.location::geography) <= ${STREET_MARGIN_M}::float8
        order by distance_m limit 1
      ) nearest on true
      left join lateral (
        select n.name from street_segments n
        where nearest.name is null and n.name is not null
          and n.geom && st_expand(r2.location, ${NAMED_STREET_PREFILTER_DEGREES}::float8)
          and st_dwithin(n.geom::geography, r2.location::geography, ${NAMED_STREET_RADIUS_M}::float8)
        order by st_distance(n.geom::geography, r2.location::geography) limit 1
      ) named on true
      left join lateral (
        select a.house_number from street_addresses a
        where a.street = coalesce(nearest.name, named.name)
          and a.location && st_expand(r2.location, ${HOUSE_NUMBER_PREFILTER_DEGREES}::float8)
          and st_dwithin(a.location::geography, r2.location::geography, ${HOUSE_NUMBER_RADIUS_M}::float8)
        order by st_distance(a.location::geography, r2.location::geography) limit 1
      ) address on true
      where r2.drain_import_id = ${drainImportId}
        and (r2.change = 'new' or r2.moved_m is not null)
    ) s
    where r.id = s.row_id
  `);
}

/** Rows that bring no new place keep the street of their drain; the warning is about news only. */
async function copyStreetsOfOtherRows(tx: DbTransaction, drainImportId: string) {
  await tx.execute(sql`
    update drain_import_rows r set
      street = d.street, house_number = d.house_number,
      distance_to_street_m = d.distance_to_street_m
    from drains d
    where r.drain_id = d.id and r.drain_import_id = ${drainImportId}
      and r.change in ('changed', 'unchanged') and r.moved_m is null
  `);
}

/** For a moved drain, the transects (active or not) whose line is now beyond the along distance. */
async function findTransectsLeft(tx: DbTransaction, drainImportId: string) {
  await tx.execute(sql`
    update drain_import_rows r set no_longer_along = left_of.transects
    from (
      select r2.id as row_id,
        jsonb_agg(
          jsonb_build_object('transectId', t.id, 'name', t.name)
          order by t.name collate "nl-NL-x-icu", t.id
        ) as transects
      from drain_import_rows r2
      join transect_drains td on td.drain_id = r2.drain_id
      join transects t on t.id = td.transect_id
      where r2.drain_import_id = ${drainImportId} and r2.change = 'changed'
        and r2.moved_m is not null
        and st_distance(t.line::geography, r2.location::geography) > ${ALONG_TRANSECT_M}::float8
      group by r2.id
    ) left_of
    where r.id = left_of.row_id
  `);
}

/** One `missing` row for each stored drain the file does not have; the drain itself is kept. */
async function insertMissingRows(tx: DbTransaction, drainImportId: string, organizationId: string) {
  await tx.execute(sql`
    insert into drain_import_rows
      (drain_import_id, municipal_id, type, type_from, location, drain_id, change, street,
       house_number)
    select ${drainImportId}, d.municipal_id, d.type, d.type, d.location, d.id, 'missing',
      d.street, d.house_number
    from drains d
    where d.organization_id = ${organizationId}
      and not exists (
        select 1 from drain_import_rows r
        where r.drain_import_id = ${drainImportId} and r.municipal_id = d.municipal_id
      )
  `);
}
