import { expect, test } from "vitest";
import {
  drainFileName,
  MAX_DRAIN_TYPE_LENGTH,
  MAX_FILE_NAME_LENGTH,
  MAX_MUNICIPAL_ID_LENGTH,
  parseDrainFile,
  sridFromCrsName,
} from "./drain-file";

const feature = (id: unknown, coordinates: unknown = [155000.12, 463000.34], type?: unknown) => ({
  type: "Feature",
  properties: { id, ...(type === undefined ? {} : { type }) },
  geometry: { type: "Point", coordinates },
});
const file = (features: unknown[], crs?: string) =>
  JSON.stringify({
    type: "FeatureCollection",
    ...(crs ? { crs: { type: "name", properties: { name: crs } } } : {}),
    features,
  });

test("reads the features, the ID as text and the type", () => {
  expect(
    parseDrainFile(
      file(
        [feature(123, [155000.12, 463000.34], "kolk rond"), feature(" P-2 ")],
        "urn:ogc:def:crs:EPSG::28992",
      ),
    ),
  ).toEqual({
    ok: true,
    srid: 28992,
    features: [
      { index: 0, municipalId: "123", type: "kolk rond", x: 155000.12, y: 463000.34 },
      { index: 1, municipalId: "P-2", type: null, x: 155000.12, y: 463000.34 },
    ],
  });
});

test("a file from QGIS on Windows reads the same", () => {
  const pretty = JSON.stringify(
    JSON.parse(file([feature("1", [5.1, 52.1, 3.2])], "urn:ogc:def:crs:OGC:1.3:CRS84")),
    null,
    2,
  );
  const text = "\uFEFF" + pretty.replaceAll("\n", "\r\n");
  expect(text).toContain("\r\n");
  expect(parseDrainFile(text)).toMatchObject({
    ok: true,
    srid: 4326,
    features: [{ x: 5.1, y: 52.1 }],
  });
});

test("without a crs member the coordinate system is null", () => {
  expect(parseDrainFile(file([feature("1")]))).toMatchObject({ ok: true, srid: null });
});

test("lists every bad row, in order, with its path and code", () => {
  const result = parseDrainFile(
    file([
      feature("1"),
      feature(""),
      feature("1"),
      { type: "Feature", properties: { id: "4" }, geometry: null },
    ]),
  );
  expect(result).toEqual({
    ok: false,
    issues: [
      { path: "features.1.properties.id", code: "missing_id", message: expect.any(String) },
      { path: "features.2.properties.id", code: "duplicate_id", message: expect.any(String) },
      { path: "features.3.geometry", code: "no_point", message: expect.any(String) },
    ],
  });
});

test.each(["not json", "{}", '{"type":"Feature"}'])("%s is not GeoJSON", (text) => {
  expect(parseDrainFile(text)).toEqual({
    ok: false,
    issues: [{ path: "file", code: "not_geojson", message: expect.any(String) }],
  });
});

test("an empty collection is refused", () => {
  expect(parseDrainFile(file([]))).toEqual({
    ok: false,
    issues: [{ path: "features", code: "empty", message: expect.any(String) }],
  });
});

test("an unsupported crs is refused", () => {
  expect(parseDrainFile(file([feature("1")], "urn:ogc:def:crs:EPSG::3857"))).toEqual({
    ok: false,
    issues: [{ path: "crs", code: "unsupported_crs", message: expect.any(String) }],
  });
});

test("stops listing at 200 issues", () => {
  const result = parseDrainFile(file(Array.from({ length: 300 }, () => feature(null))));
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.issues).toHaveLength(200);
});

test.each([
  ["urn:ogc:def:crs:EPSG::28992", 28992],
  ["urn:ogc:def:crs:EPSG:6.9:4258", 4258],
  ["EPSG:4326", 4326],
  ["urn:ogc:def:crs:OGC::CRS84", 4326],
  ["EPSG:3857", "unsupported"],
])("sridFromCrsName(%s) is %s", (name, expected) => {
  expect(sridFromCrsName(name)).toBe(expected);
});

test.each([
  ["C:\\fakepath\\putten.geojson", "putten.geojson"],
  ["a/b/c.json", "c.json"],
  ["twee\nregels.geojson", "twee regels.geojson"],
  ["", "putten.geojson"],
])("drainFileName(%j) is %j", (name, expected) => {
  expect(drainFileName(name)).toBe(expected);
});

test("drainFileName cuts a long name to 200 characters", () => {
  expect(drainFileName("a".repeat(500) + ".geojson")).toHaveLength(MAX_FILE_NAME_LENGTH);
});

test.each([
  ["a NUL", "P\u00001"],
  ["a newline", "P\n1"],
  ["more than 100 characters", "P".repeat(MAX_MUNICIPAL_ID_LENGTH + 1)],
])("an id with %s is refused as invalid_id", (_name, id) => {
  expect(parseDrainFile(file([feature(id)]))).toEqual({
    ok: false,
    issues: [{ path: "features.0.properties.id", code: "invalid_id", message: expect.any(String) }],
  });
});

test("an id of exactly 100 characters is accepted", () => {
  const id = "P".repeat(MAX_MUNICIPAL_ID_LENGTH);
  expect(parseDrainFile(file([feature(id)]))).toMatchObject({ ok: true });
});

test("the type loses control characters, extra spaces and everything after 200 characters", () => {
  const result = parseDrainFile(
    file([
      feature("1", undefined, "ko\u0000lk\t\n  rond"),
      feature("2", undefined, "x".repeat(MAX_DRAIN_TYPE_LENGTH + 50)),
      feature("3", undefined, "\u0001\u0002"),
    ]),
  );
  if (!result.ok) throw new Error("not ok");
  expect(result.features.map((f) => f.type)).toEqual([
    "ko lk rond",
    "x".repeat(MAX_DRAIN_TYPE_LENGTH),
    null,
  ]);
});
