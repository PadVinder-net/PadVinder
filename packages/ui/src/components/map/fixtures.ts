import { MAP_COLORS } from "./map-colors";
import type { MapDrain, MapImportChange, MapLegendItem, MapTransect } from "./map-types";

// Made-up drains, transects and import changes for stories and tests. The streets are those of
// the fixture tile (OpenStreetMap data, around Houten station); no drain here is a real one.

const NOORD_COLOR = "#1e88e5";
const STATION_COLOR = "#8e24aa";

/** Along Odijkseweg and Smidsgilde. */
export const mapFixtureTransects: readonly MapTransect[] = [
  {
    id: "transect-noord",
    color: NOORD_COLOR,
    line: [
      [5.17388, 52.03091],
      [5.17444, 52.0312],
      [5.17527, 52.0316],
      [5.17555, 52.03173],
      [5.17642, 52.03212],
      [5.17666, 52.03221],
      [5.17717, 52.03231],
      [5.17804, 52.03235],
    ],
  },
  {
    id: "transect-station",
    color: STATION_COLOR,
    line: [
      [5.17284, 52.03248],
      [5.17293, 52.03258],
      [5.17363, 52.03299],
      [5.17374, 52.03312],
      [5.17415, 52.03366],
      [5.17423, 52.0337],
    ],
  },
];

/** The drains of transect-noord, in walking order along its line. */
const noordDrains = [
  { id: "drain-noord-1", position: { longitude: 5.174208, latitude: 52.031139 } },
  { id: "drain-noord-2", position: { longitude: 5.17526, latitude: 52.031538 } },
  { id: "drain-noord-3", position: { longitude: 5.176097, latitude: 52.032109 } },
  { id: "drain-noord-4", position: { longitude: 5.177312, latitude: 52.032271 } },
];
const stationDrains = [
  { id: "drain-station-1", position: { longitude: 5.172934, latitude: 52.032632 } },
  { id: "drain-station-2", position: { longitude: 5.173549, latitude: 52.032893 } },
  { id: "drain-station-3", position: { longitude: 5.173776, latitude: 52.033252 } },
  { id: "drain-station-4", position: { longitude: 5.174142, latitude: 52.033565 } },
];
/** Two on Odijkseweg, between the drains of transect-noord; one in a field. */
const looseDrains = [
  { id: "drain-loose-1", position: { longitude: 5.174758, latitude: 52.031296 } },
  { id: "drain-loose-2", position: { longitude: 5.176671, latitude: 52.032259 } },
  { id: "drain-loose-3", position: { longitude: 5.17307, latitude: 52.03301 } },
];
const FAR_FROM_STREET = new Set(["drain-noord-3", "drain-loose-3"]);

export const mapFixtureDrains: readonly MapDrain[] = [
  ...noordDrains.map((drain) => ({ ...drain, color: NOORD_COLOR })),
  ...stationDrains.map((drain) => ({ ...drain, color: STATION_COLOR })),
  ...looseDrains.map((drain) => ({ ...drain, color: null })),
].map((drain) => ({
  ...drain,
  variant: "plain" as const,
  ...(FAR_FROM_STREET.has(drain.id) ? { farFromStreet: true } : {}),
}));

/** Editing transect-noord: its drains in walking order, the two along it, the rest as context. */
export const mapFixtureEditorDrains: readonly MapDrain[] = [
  ...noordDrains.map((drain, index) => ({
    ...drain,
    variant: "numbered" as const,
    color: NOORD_COLOR,
    number: index + 1,
  })),
  ...looseDrains.slice(0, 2).map((drain) => ({ ...drain, variant: "along" as const })),
  ...[...stationDrains, ...looseDrains.slice(2)].map((drain) => ({
    ...drain,
    variant: "muted" as const,
  })),
];

export const mapFixtureEditorTransects: readonly MapTransect[] = mapFixtureTransects.map(
  (transect) => (transect.id === "transect-station" ? { ...transect, muted: true } : transect),
);

/** Along Klompenmakersgilde, Timmermansgilde and Leidekkersgilde. */
export const mapFixtureImportChanges: readonly MapImportChange[] = [
  { id: "import-new-1", change: "new", position: { longitude: 5.175482, latitude: 52.031479 } },
  { id: "import-new-2", change: "new", position: { longitude: 5.17566, latitude: 52.031141 } },
  { id: "import-new-3", change: "new", position: { longitude: 5.176183, latitude: 52.031075 } },
  {
    id: "import-changed-1",
    change: "changed",
    position: { longitude: 5.174138, latitude: 52.031892 },
    previousPosition: { longitude: 5.17392, latitude: 52.03179 },
  },
  {
    id: "import-changed-2",
    change: "changed",
    position: { longitude: 5.173527, latitude: 52.0317 },
  },
  {
    id: "import-unchanged-1",
    change: "unchanged",
    position: { longitude: 5.176875, latitude: 52.030966 },
  },
  {
    id: "import-unchanged-2",
    change: "unchanged",
    position: { longitude: 5.177276, latitude: 52.03124 },
  },
  {
    id: "import-unchanged-3",
    change: "unchanged",
    position: { longitude: 5.17475, latitude: 52.03204 },
  },
  {
    id: "import-missing-1",
    change: "missing",
    position: { longitude: 5.176506, latitude: 52.030848 },
  },
  {
    id: "import-missing-2",
    change: "missing",
    position: { longitude: 5.176344, latitude: 52.030566 },
  },
];

export const mapFixtureLegend: readonly MapLegendItem[] = [
  { label: "Rondje Noord · 1,1 km", symbol: { kind: "line", color: NOORD_COLOR } },
  { label: "Stationsroute · 650 m", symbol: { kind: "line", color: STATION_COLOR } },
  { label: "niet in een traject", symbol: { kind: "drain", color: null } },
  { label: "ver van een straat", symbol: { kind: "drain", color: null, farFromStreet: true } },
];

export const mapFixtureImportLegend: readonly MapLegendItem[] = [
  { label: "nieuw", symbol: { kind: "drain", color: MAP_COLORS.importNew } },
  { label: "gewijzigd", symbol: { kind: "drain", color: MAP_COLORS.importChanged } },
  { label: "ongewijzigd", symbol: { kind: "drain", color: MAP_COLORS.importUnchanged } },
  { label: "oude plek", symbol: { kind: "dashedRing", color: MAP_COLORS.importChanged } },
  {
    label: "niet meer in het bestand",
    symbol: { kind: "dashedRing", color: MAP_COLORS.importMissing },
  },
];

/** Walking transect-noord: the first drain done, the second is next. */
export const mapFixtureRoundDrains: readonly MapDrain[] = noordDrains.map((drain, index) => ({
  ...drain,
  variant: "numbered" as const,
  color: NOORD_COLOR,
  number: index + 1,
  ...(index === 1 ? { next: true } : {}),
}));
