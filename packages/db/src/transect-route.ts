import { sql, type SQL } from "drizzle-orm";
import { ALONG_TRANSECT_M, MAX_TRANSECT_LENGTH_M, type LineString } from "@padvinder/contracts";
import type { Db, DbTransaction } from "./client";

// The rules of a transect's route, in PostGIS: which drains lie along its line, their walking
// order, its length and the streets it follows. Distances and lengths are meters on `geography`.

/** A stretch of a transect's line on one street, or a straight leg (`highway` null). */
export type StreetRun = { name: string | null; highway: string | null; fromM: number; toM: number };

/**
 * A degree prefilter around the line for the 15 m rule, wide enough at the latitudes of the
 * Netherlands (0.0003 degrees of longitude is about 20 m there).
 */
const ALONG_PREFILTER_DEGREES = 0.0003;
/** An edge of the line follows a street when the street lies within this distance of its midpoint. */
const STREET_MATCH_M = 1;

function lineGeometry(line: LineString): SQL {
  return sql`st_setsrid(st_geomfromgeojson(${JSON.stringify(line)}), 4326)`;
}

/** A PostgreSQL array literal of IDs; the contract already made them UUIDs. */
function idArray(ids: readonly string[]): string {
  return `{${ids.join(",")}}`;
}

/**
 * Checks the drains a route names: the indexes into `drainIds` of IDs that are no drain of the
 * organization (`unknown`: another organization's and a missing one alike), and of the
 * organization's drains that are not within `ALONG_TRANSECT_M` of the line (`notAlong`).
 */
export async function checkRouteDrains(
  tx: DbTransaction,
  input: { organizationId: string; line: LineString; drainIds: readonly string[] },
): Promise<{ unknown: number[]; notAlong: number[] }> {
  if (input.drainIds.length === 0) return { unknown: [], notAlong: [] };
  const result = await tx.execute<{ n: string; known: boolean; along: boolean | null }>(sql`
    with l as (select ${lineGeometry(input.line)} as g)
    select i.n, d.id is not null as known,
      st_dwithin(d.location::geography, l.g::geography, ${ALONG_TRANSECT_M}::float8) as along
    from l, unnest(${idArray(input.drainIds)}::uuid[]) with ordinality as i(id, n)
    left join drains d on d.id = i.id and d.organization_id = ${input.organizationId}
    order by i.n
  `);
  const unknown: number[] = [];
  const notAlong: number[] = [];
  for (const row of result.rows) {
    const index = Number(row.n) - 1;
    if (!row.known) unknown.push(index);
    else if (!row.along) notAlong.push(index);
  }
  return { unknown, notAlong };
}

/**
 * The drains in walking order: by where they lie along the line (`ST_LineLocatePoint`), then by
 * ID, so drains on a street the line walks twice still get one stable position. It does not
 * scope by organization: run it after `checkRouteDrains`.
 */
export async function orderDrainsAlongLine(
  tx: DbTransaction,
  input: { line: LineString; drainIds: readonly string[] },
): Promise<string[]> {
  if (input.drainIds.length === 0) return [];
  const result = await tx.execute<{ id: string }>(sql`
    with l as (select ${lineGeometry(input.line)} as g)
    select d.id from l, drains d
    where d.id = any(${idArray(input.drainIds)}::uuid[])
    order by st_linelocatepoint(l.g, d.location), d.id
  `);
  return result.rows.map((row) => row.id);
}

/**
 * The organization's drains within `ALONG_TRANSECT_M` of the line, except `exceptIds`, in walking
 * order.
 */
export async function drainsAlongLine(
  db: Db | DbTransaction,
  input: { organizationId: string; line: LineString; exceptIds: readonly string[] },
): Promise<string[]> {
  const result = await db.execute<{ id: string }>(sql`
    with l as (select ${lineGeometry(input.line)} as g)
    select d.id from l, drains d
    where d.organization_id = ${input.organizationId}
      and d.location && st_expand(l.g, ${ALONG_PREFILTER_DEGREES}::float8)
      and st_dwithin(d.location::geography, l.g::geography, ${ALONG_TRANSECT_M}::float8)
      and d.id <> all(${idArray(input.exceptIds)}::uuid[])
    order by st_linelocatepoint(l.g, d.location), d.id
  `);
  return result.rows.map((row) => row.id);
}

/** The line's length in meters on `geography`, or why it cannot be a transect. */
export async function lineCheck(
  tx: DbTransaction,
  line: LineString,
): Promise<{ lengthM: number } | { problem: "empty" | "too_long" }> {
  const result = await tx.execute<{ length_m: number }>(sql`
    select st_length(${lineGeometry(line)}::geography) as length_m
  `);
  const lengthM = Number(result.rows[0]!.length_m);
  if (lengthM === 0) return { problem: "empty" };
  if (lengthM > MAX_TRANSECT_LENGTH_M) return { problem: "too_long" };
  return { lengthM };
}

/**
 * The streets the line follows, as runs from 0 to its length without gaps. Each edge of the line
 * takes, among the 8 nearest street segments (so the segment along the edge stays a candidate at a
 * junction where many segments meet the midpoint), one within `STREET_MATCH_M` of the edge's
 * midpoint, preferring the one that lies along the whole edge; an edge without one is a straight leg (or a part no stored street covers). Consecutive edges on
 * the same street form one run.
 */
export async function computeStreetRuns(tx: DbTransaction, line: LineString): Promise<StreetRun[]> {
  const result = await tx.execute<{
    length_m: number;
    name: string | null;
    highway: string | null;
  }>(sql`
    with edges as (
      select (dumped).path[1] as n, (dumped).geom as edge
      from (select st_dumpsegments(${lineGeometry(line)}) as dumped) s
    ),
    measured as (
      select n, edge, st_length(edge::geography) as length_m,
        st_lineinterpolatepoint(edge, 0.5) as midpoint
      from edges
    )
    select m.length_m, street.name, street.highway
    from measured m
    left join lateral (
      select candidate.name, candidate.highway
      from (
        select name, highway, geom, osm_way_id, segment_index from street_segments
        order by geom <-> m.midpoint limit 8
      ) candidate
      where st_dwithin(candidate.geom::geography, m.midpoint::geography, ${STREET_MATCH_M}::float8)
      order by
        st_distance(candidate.geom::geography, st_startpoint(m.edge)::geography)
          + st_distance(candidate.geom::geography, st_endpoint(m.edge)::geography),
        st_distance(candidate.geom::geography, m.midpoint::geography),
        candidate.osm_way_id, candidate.segment_index
      limit 1
    ) street on true
    where m.length_m > 0
    order by m.n
  `);
  const runs: StreetRun[] = [];
  let atM = 0;
  for (const row of result.rows) {
    const fromM = atM;
    atM += Number(row.length_m);
    const last = runs.at(-1);
    if (last && last.name === row.name && last.highway === row.highway) {
      last.toM = atM;
    } else {
      runs.push({ name: row.name, highway: row.highway, fromM, toM: atM });
    }
  }
  return runs;
}
