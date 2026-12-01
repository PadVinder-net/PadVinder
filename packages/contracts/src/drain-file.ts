/** The coordinate systems a drain file may use: RD New, WGS84 and ETRS89. */
export const SUPPORTED_DRAIN_SRIDS = [28992, 4326, 4258] as const;
export type DrainSrid = (typeof SUPPORTED_DRAIN_SRIDS)[number];

/** A converted point outside this box is not in the Netherlands: the file's coordinate system is wrong. */
export const NETHERLANDS_BOUNDS = { west: 3.2, south: 50.7, east: 7.3, north: 53.6 } as const;

export const MAX_DRAIN_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_DRAIN_FILE_ISSUES = 200;
export const MAX_FILE_NAME_LENGTH = 200;
export const MAX_MUNICIPAL_ID_LENGTH = 100;
export const MAX_DRAIN_TYPE_LENGTH = 200;

export const drainFileIssueCodes = [
  "not_geojson",
  "empty",
  "unsupported_crs",
  "crs_conflict",
  "missing_id",
  "duplicate_id",
  "invalid_id",
  "no_point",
  "outside_netherlands",
  "too_large",
] as const;
export type DrainFileIssueCode = (typeof drainFileIssueCodes)[number];

/** `message` is English, for developers; the apps choose their Dutch text from `code`. */
export type DrainFileIssue = { path: string; code: DrainFileIssueCode; message: string };

export type DrainFileFeature = {
  index: number;
  municipalId: string;
  type: string | null;
  x: number;
  y: number;
};

export type DrainFileResult =
  | { ok: true; srid: DrainSrid | null; features: DrainFileFeature[] }
  | { ok: false; issues: DrainFileIssue[] };

const isSupported = (n: number): n is DrainSrid =>
  (SUPPORTED_DRAIN_SRIDS as readonly number[]).includes(n);

/** The SRID a GeoJSON `crs` name stands for, or `"unsupported"`. */
export function sridFromCrsName(name: string): DrainSrid | "unsupported" {
  const trimmed = name.trim();
  if (/^urn:ogc:def:crs:OGC:(1\.3)?:CRS84$/i.test(trimmed)) return 4326;
  const match =
    /^urn:ogc:def:crs:EPSG:[^:]*:(\d+)$/i.exec(trimmed) ?? /^EPSG:(\d+)$/i.exec(trimmed);
  if (match) {
    const n = Number(match[1]);
    if (isSupported(n)) return n;
  }
  return "unsupported";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A string or a finite number as trimmed text; anything else, or empty, is null. */
function textOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return value.trim() === "" ? null : value.trim();
  return null;
}

const CONTROL_CHARACTERS = /\p{Cc}/u;

/** A type as one clean line: control characters become spaces, at most 200 characters. */
function typeOf(value: unknown): string | null {
  const text = textOf(value);
  if (text === null) return null;
  const cleaned = text
    .replace(/\p{Cc}/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, MAX_DRAIN_TYPE_LENGTH)
    .trim();
  return cleaned === "" ? null : cleaned;
}

/** Reads the text of a drain file (GeoJSON) without converting coordinates. */
export function parseDrainFile(text: string): DrainFileResult {
  const notGeojson = (message: string): DrainFileResult => ({
    ok: false,
    issues: [{ path: "file", code: "not_geojson", message }],
  });
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return notGeojson("The file is not JSON");
  }
  if (!isRecord(data) || data.type !== "FeatureCollection" || !Array.isArray(data.features)) {
    return notGeojson("The file is not a GeoJSON FeatureCollection");
  }
  if (data.features.length === 0) {
    return {
      ok: false,
      issues: [{ path: "features", code: "empty", message: "The file has no features" }],
    };
  }

  const issues: DrainFileIssue[] = [];
  const add = (issue: DrainFileIssue) => {
    if (issues.length < MAX_DRAIN_FILE_ISSUES) issues.push(issue);
  };

  let srid: DrainSrid | null = null;
  if (data.crs !== undefined && data.crs !== null) {
    const name =
      isRecord(data.crs) && isRecord(data.crs.properties) ? data.crs.properties.name : null;
    const found = typeof name === "string" ? sridFromCrsName(name) : "unsupported";
    if (found === "unsupported") {
      add({
        path: "crs",
        code: "unsupported_crs",
        message: "The coordinate system is not supported",
      });
    } else {
      srid = found;
    }
  }

  const features: DrainFileFeature[] = [];
  const seen = new Set<string>();
  data.features.forEach((raw: unknown, index: number) => {
    const feature = isRecord(raw) ? raw : {};
    const properties = isRecord(feature.properties) ? feature.properties : {};
    const idPath = `features.${index}.properties.id`;
    const municipalId = textOf(properties.id);
    let ok = true;
    if (municipalId === null) {
      add({ path: idPath, code: "missing_id", message: "The feature has no id" });
      ok = false;
    } else if (
      municipalId.length > MAX_MUNICIPAL_ID_LENGTH ||
      CONTROL_CHARACTERS.test(municipalId)
    ) {
      add({
        path: idPath,
        code: "invalid_id",
        message: `The id is longer than ${MAX_MUNICIPAL_ID_LENGTH} characters or has a control character`,
      });
      ok = false;
    } else if (seen.has(municipalId)) {
      add({ path: idPath, code: "duplicate_id", message: "The id was used by an earlier feature" });
      ok = false;
    } else {
      seen.add(municipalId);
    }
    const geometry = isRecord(feature.geometry) ? feature.geometry : null;
    const coordinates = geometry?.type === "Point" ? geometry.coordinates : null;
    const [x, y] = Array.isArray(coordinates) ? coordinates : [];
    if (
      !Array.isArray(coordinates) ||
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      add({
        path: `features.${index}.geometry`,
        code: "no_point",
        message: "The geometry is not a Point with two numbers",
      });
      ok = false;
    }
    if (ok && municipalId !== null) {
      features.push({
        index,
        municipalId,
        type: typeOf(properties.type),
        x: x as number,
        y: y as number,
      });
    }
  });

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, srid, features };
}

/** A file name for display and storage: no path, no control characters, at most 200 characters. */
export function drainFileName(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
  const cleaned = base
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, MAX_FILE_NAME_LENGTH)
    .trim();
  return cleaned === "" ? "putten.geojson" : cleaned;
}
