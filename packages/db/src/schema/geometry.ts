import { sql } from "drizzle-orm";
import { customType } from "drizzle-orm/pg-core";
import type { LineString, MultiPoint } from "geojson";

const EWKB_SRID_FLAG = 0x20000000;
const EWKB_Z_FLAG = 0x80000000;
const EWKB_M_FLAG = 0x40000000;
const WKB_POINT = 1;
const WKB_LINESTRING = 2;
const WKB_MULTIPOINT = 4;

type EwkbReader = {
  u32: (at: number) => number;
  f64: (at: number) => number;
  /** The type number (flags cleared), and the offset after the header and an SRID if present. */
  header: (at: number, expected: number, name: string) => number;
};

function ewkbReader(bytes: Buffer, start: number): EwkbReader {
  const littleEndian = bytes.readUInt8(start) === 1;
  const u32 = (at: number) => (littleEndian ? bytes.readUInt32LE(at) : bytes.readUInt32BE(at));
  const f64 = (at: number) => (littleEndian ? bytes.readDoubleLE(at) : bytes.readDoubleBE(at));
  return {
    u32,
    f64,
    header(at, expected, name) {
      const typeWord = u32(at + 1);
      const type = typeWord & 0xff;
      if (type !== expected || (typeWord & (EWKB_Z_FLAG | EWKB_M_FLAG)) !== 0) {
        throw new Error(
          `Expected a ${name} (type ${expected}), got WKB type ${typeWord & ~EWKB_SRID_FLAG}`,
        );
      }
      return at + 5 + ((typeWord & EWKB_SRID_FLAG) !== 0 ? 4 : 0);
    },
  };
}

/**
 * Reads the hex EWKB that PostGIS gives for a `geometry(LineString, 4326)` column, in either byte
 * order, with or without the SRID flag. Anything else (another type, a Z or M value) is refused,
 * with the type number in the message.
 */
export function parseEwkbLineString(hex: string): LineString {
  const bytes = Buffer.from(hex, "hex");
  const reader = ewkbReader(bytes, 0);
  let offset = reader.header(0, WKB_LINESTRING, "LineString");
  const count = reader.u32(offset);
  offset += 4;
  const coordinates: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    coordinates.push([reader.f64(offset), reader.f64(offset + 8)]);
    offset += 16;
  }
  return { type: "LineString", coordinates };
}

/**
 * Reads the hex EWKB of a `geometry(MultiPoint, 4326)`: a count, then that many Point records,
 * each with its own byte order and type header. Anything else is refused, with the type number.
 */
export function parseEwkbMultiPoint(hex: string): MultiPoint {
  const bytes = Buffer.from(hex, "hex");
  const reader = ewkbReader(bytes, 0);
  let offset = reader.header(0, WKB_MULTIPOINT, "MultiPoint");
  const count = reader.u32(offset);
  offset += 4;
  const coordinates: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const point = ewkbReader(bytes, offset);
    offset = point.header(offset, WKB_POINT, "Point");
    coordinates.push([point.f64(offset), point.f64(offset + 8)]);
    offset += 16;
  }
  return { type: "MultiPoint", coordinates };
}

/**
 * A `geometry(LineString, 4326)` column that holds and returns GeoJSON. Longitude comes first, as
 * in GeoJSON. Written through `ST_GeomFromGeoJSON`; read from PostGIS's hex EWKB.
 */
export const geoJsonLineString = (name: string) =>
  customType<{ data: LineString; driverData: string }>({
    dataType: () => "geometry(LineString, 4326)",
    toDriver: (value) =>
      sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(value)}), 4326)` as unknown as string,
    fromDriver: (hex) => parseEwkbLineString(hex),
  })(name);

/** A `geometry(MultiPoint, 4326)` column that holds and returns GeoJSON, like `geoJsonLineString`. */
export const geoJsonMultiPoint = (name: string) =>
  customType<{ data: MultiPoint; driverData: string }>({
    dataType: () => "geometry(MultiPoint, 4326)",
    toDriver: (value) =>
      sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(value)}), 4326)` as unknown as string,
    fromDriver: (hex) => parseEwkbMultiPoint(hex),
  })(name);
