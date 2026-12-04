import { and, eq, gt, inArray, notInArray } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { ALONG_TRANSECT_M, MAX_TRANSECT_LENGTH_M, type LineString } from "@padvinder/contracts";
import type { Db, DbTransaction } from "./client";
import { drains, streetSegments } from "./schema";
import {
  always,
  boxNear,
  distanceM,
  endsDistanceM,
  geomFromGeoJson,
  lengthM as lengthMOf,
  lineEdges,
  lineInterpolatePoint,
  lineLocatePoint,
  nearestOrder,
  selectValue,
  withinM,
} from "./sql";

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
  const rows = await tx
    .select({
      id: drains.id,
      along: withinM(drains.location, geomFromGeoJson(input.line), ALONG_TRANSECT_M),
    })
    .from(drains)
    .where(
      and(inArray(drains.id, [...input.drainIds]), eq(drains.organizationId, input.organizationId)),
    );
  const alongById = new Map(rows.map((row) => [row.id, row.along]));
  const unknown: number[] = [];
  const notAlong: number[] = [];
  input.drainIds.forEach((id, index) => {
    const along = alongById.get(id);
    if (along === undefined) unknown.push(index);
    else if (!along) notAlong.push(index);
  });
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
  const rows = await tx
    .select({ id: drains.id })
    .from(drains)
    .where(inArray(drains.id, [...input.drainIds]))
    .orderBy(lineLocatePoint(geomFromGeoJson(input.line), drains.location), drains.id);
  return rows.map((row) => row.id);
}

/**
 * The organization's drains within `ALONG_TRANSECT_M` of the line, except `exceptIds`, in walking
 * order.
 */
export async function drainsAlongLine(
  db: Db | DbTransaction,
  input: { organizationId: string; line: LineString; exceptIds: readonly string[] },
): Promise<string[]> {
  const line = geomFromGeoJson(input.line);
  const rows = await db
    .select({ id: drains.id })
    .from(drains)
    .where(
      and(
        eq(drains.organizationId, input.organizationId),
        boxNear(drains.location, line, ALONG_PREFILTER_DEGREES),
        withinM(drains.location, line, ALONG_TRANSECT_M),
        notInArray(drains.id, [...input.exceptIds]),
      ),
    )
    .orderBy(lineLocatePoint(line, drains.location), drains.id);
  return rows.map((row) => row.id);
}

/** The line's length in meters on `geography`, or why it cannot be a transect. */
export async function lineCheck(
  tx: DbTransaction,
  line: LineString,
): Promise<{ lengthM: number } | { problem: "empty" | "too_long" }> {
  const lengthM = Number(await selectValue(tx, lengthMOf(geomFromGeoJson(line))));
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
  const qb = new QueryBuilder();
  const edges = lineEdges(geomFromGeoJson(line));
  const measured = qb
    .select({
      n: edges.n,
      edge: edges.edge,
      lengthM: lengthMOf(edges.edge).as("length_m"),
      midpoint: lineInterpolatePoint(edges.edge, 0.5).as("midpoint"),
    })
    .from(edges)
    .as("measured");
  const candidate = qb
    .select({
      name: streetSegments.name,
      highway: streetSegments.highway,
      geom: streetSegments.geom,
      osmWayId: streetSegments.osmWayId,
      segmentIndex: streetSegments.segmentIndex,
    })
    .from(streetSegments)
    .orderBy(nearestOrder(streetSegments.geom, measured.midpoint))
    .limit(8)
    .as("candidate");
  const street = qb
    .select({ name: candidate.name, highway: candidate.highway })
    .from(candidate)
    .where(withinM(candidate.geom, measured.midpoint, STREET_MATCH_M))
    .orderBy(
      endsDistanceM(candidate.geom, measured.edge),
      distanceM(candidate.geom, measured.midpoint),
      candidate.osmWayId,
      candidate.segmentIndex,
    )
    .limit(1)
    .as("street");
  const rows = await tx
    .select({ lengthM: measured.lengthM, name: street.name, highway: street.highway })
    .from(measured)
    .leftJoinLateral(street, always())
    .where(gt(measured.lengthM, 0))
    .orderBy(measured.n);
  const runs: StreetRun[] = [];
  let atM = 0;
  for (const row of rows) {
    const fromM = atM;
    atM += Number(row.lengthM);
    const last = runs.at(-1);
    if (last && last.name === row.name && last.highway === row.highway) {
      last.toM = atM;
    } else {
      runs.push({ name: row.name, highway: row.highway, fromM, toM: atM });
    }
  }
  return runs;
}
