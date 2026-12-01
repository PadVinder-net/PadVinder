import { sql } from "drizzle-orm";
import { customType } from "drizzle-orm/pg-core";
import type { LineString } from "geojson";

const EWKB_SRID_FLAG = 0x20000000;
const EWKB_Z_FLAG = 0x80000000;
const EWKB_M_FLAG = 0x40000000;
const WKB_LINESTRING = 2;

/**
 * Reads the hex EWKB that PostGIS gives for a `geometry(LineString, 4326)` column, in either byte
 * order, with or without the SRID flag. Anything else (another type, a Z or M value) is refused,
 * with the type number in the message.
 */
export function parseEwkbLineString(hex: string): LineString {
  const bytes = Buffer.from(hex, "hex");
  const littleEndian = bytes.readUInt8(0) === 1;
  const u32 = (at: number) => (littleEndian ? bytes.readUInt32LE(at) : bytes.readUInt32BE(at));
  const f64 = (at: number) => (littleEndian ? bytes.readDoubleLE(at) : bytes.readDoubleBE(at));
  const typeWord = u32(1);
  const type = typeWord & 0xff;
  if (type !== WKB_LINESTRING || (typeWord & (EWKB_Z_FLAG | EWKB_M_FLAG)) !== 0) {
    throw new Error(`Expected a LineString (type 2), got WKB type ${typeWord & ~EWKB_SRID_FLAG}`);
  }
  let offset = 5;
  if ((typeWord & EWKB_SRID_FLAG) !== 0) offset += 4;
  const count = u32(offset);
  offset += 4;
  const coordinates: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    coordinates.push([f64(offset), f64(offset + 8)]);
    offset += 16;
  }
  return { type: "LineString", coordinates };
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
