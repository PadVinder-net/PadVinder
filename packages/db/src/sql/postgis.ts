import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { Geometry } from "geojson";

// PostGIS, which Drizzle has no API for. Geometry is WGS84 (EPSG:4326); distances and lengths are
// meters on `geography`.

/** A GeoJSON geometry as a `geometry` in EPSG:4326. */
export function geomFromGeoJson(value: Geometry): SQL {
  return sql`st_setsrid(st_geomfromgeojson(${JSON.stringify(value)}), 4326)`;
}

/** The distance between two geometries in meters, on `geography`. */
export function distanceM(a: SQLWrapper, b: SQLWrapper): SQL<number> {
  return sql<number>`st_distance(${a}::geography, ${b}::geography)`.mapWith(Number);
}

/** Whether two geometries lie within `meters` of each other, on `geography`. */
export function withinM(a: SQLWrapper, b: SQLWrapper, meters: number): SQL<boolean> {
  return sql<boolean>`st_dwithin(${a}::geography, ${b}::geography, ${meters}::float8)`;
}

/**
 * `a && st_expand(b, degrees)`: a bounding-box prefilter that the spatial index serves, before an
 * exact `withinM`.
 */
export function boxNear(a: SQLWrapper, b: SQLWrapper, degrees: number): SQL<boolean> {
  return sql<boolean>`${a} && st_expand(${b}, ${degrees}::float8)`;
}

/** The length of a line in meters, on `geography`. */
export function lengthM(line: SQLWrapper): SQL<number> {
  return sql<number>`st_length(${line}::geography)`.mapWith(Number);
}

/** Where `point` lies along `line`, as a fraction from 0 to 1 (`st_linelocatepoint`). */
export function lineLocatePoint(line: SQLWrapper, point: SQLWrapper): SQL<number> {
  return sql<number>`st_linelocatepoint(${line}, ${point})`.mapWith(Number);
}

/** `a <-> b`: the index-assisted distance in degrees, for `orderBy` of nearest candidates only. */
export function nearestOrder(a: SQLWrapper, b: SQLWrapper): SQL<number> {
  return sql<number>`${a} <-> ${b}`;
}

/** A point's longitude (`st_x`) and latitude (`st_y`). */
export function longitudeOf(point: SQLWrapper): SQL<number> {
  return sql<number>`st_x(${point})`.mapWith(Number);
}
export function latitudeOf(point: SQLWrapper): SQL<number> {
  return sql<number>`st_y(${point})`.mapWith(Number);
}

/** The point at `fraction` (0 to 1) along a line (`st_lineinterpolatepoint`). */
export function lineInterpolatePoint(line: SQLWrapper, fraction: number): SQL {
  return sql`st_lineinterpolatepoint(${line}, ${fraction}::float8)`;
}

/** The sum of the distances in meters from `geom` to the start and to the end point of `line`. */
export function endsDistanceM(geom: SQLWrapper, line: SQLWrapper): SQL<number> {
  return sql<number>`st_distance(${geom}::geography, st_startpoint(${line})::geography)
    + st_distance(${geom}::geography, st_endpoint(${line})::geography)`.mapWith(Number);
}

/**
 * A line's edges (`st_dumpsegments`) as a subquery `edges(n, edge)`: `n` numbers them from 1 in the
 * line's order, `edge` is each two-point line.
 */
export function lineEdges(line: SQLWrapper) {
  return new QueryBuilder()
    .select({
      n: sql<number>`(dumped).path[1]`.mapWith(Number).as("n"),
      edge: sql`(dumped).geom`.as("edge"),
    })
    .from(sql`(select st_dumpsegments(${line}) as dumped) s`)
    .as("edges");
}

/** `st_extent(geom)`: the box around every geometry of the group, null for none. */
export function extent(geom: SQLWrapper): SQL {
  return sql`st_extent(${geom})`;
}

/**
 * The envelope (EPSG:4326) of a box widened by `marginLatitude` degrees: as is to the south and
 * north, divided by the cosine of the north edge's latitude to the west and east. Null for null.
 */
export function marginEnvelope(box: SQLWrapper, marginLatitude: number): SQL {
  const m = sql`${marginLatitude}::float8`;
  return sql`st_makeenvelope(
    st_xmin(${box}) - ${m} / cos(radians(st_ymax(${box}) + ${m})),
    st_ymin(${box}) - ${m},
    st_xmax(${box}) + ${m} / cos(radians(st_ymax(${box}) + ${m})),
    st_ymax(${box}) + ${m},
    4326
  )`;
}

/** `a && b`: whether the bounding boxes of two geometries meet (index-assisted). */
export function boxesMeet(a: SQLWrapper, b: SQLWrapper): SQL<boolean> {
  return sql<boolean>`${a} && ${b}`;
}

/** A geometry as a GeoJSON object (`st_asgeojson(geom)::jsonb`). */
export function asGeoJson<T extends Geometry = Geometry>(geom: SQLWrapper): SQL<T> {
  return sql<T>`st_asgeojson(${geom})::jsonb`;
}

/**
 * Points as rows, for `from`: `unnest(xs, ys) with ordinality as c(x, y, n)`, where `n` counts
 * from 1 in input order. `x`, `y` and `n` are the columns to select.
 */
export function unnestPoints(points: readonly { x: number; y: number }[]): {
  source: SQL;
  x: SQL<number>;
  y: SQL<number>;
  n: SQL<number>;
} {
  const xs = `{${points.map((p) => p.x).join(",")}}`;
  const ys = `{${points.map((p) => p.y).join(",")}}`;
  return {
    source: sql`unnest(${xs}::float8[], ${ys}::float8[]) with ordinality as c(x, y, n)`,
    x: sql<number>`c.x`,
    y: sql<number>`c.y`,
    n: sql<number>`c.n`,
  };
}

/** The point (`x`, `y`) in coordinate system `srid`, converted to WGS84 (EPSG:4326) by PostGIS. */
export function pointToWgs84(x: SQLWrapper, y: SQLWrapper, srid: number): SQL {
  return sql`st_transform(st_setsrid(st_makepoint(${x}, ${y}), ${srid}::int), 4326)`;
}
