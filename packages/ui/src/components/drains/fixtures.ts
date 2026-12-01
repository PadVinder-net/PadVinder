import type { DrainImportRow } from "@padvinder/contracts";
import { mapFixtureDrains } from "../map/fixtures";

// Made-up drains and import rows for stories and tests. The IDs and positions are those of
// `mapFixtureDrains`; the streets are those of the fixture tile.

export type DrainTableRow = {
  id: string;
  municipalId: string;
  street: string | null;
  houseNumber: string | null;
  transectNames: string[];
};

const streets: Record<string, Omit<DrainTableRow, "id">> = {
  "drain-noord-1": {
    municipalId: "VBS-001",
    street: "Esdoornlaan",
    houseNumber: "14",
    transectNames: ["Rondje Noord"],
  },
  "drain-noord-2": {
    municipalId: "VBS-002",
    street: "Esdoornlaan",
    houseNumber: null,
    transectNames: ["Rondje Noord"],
  },
  "drain-noord-3": {
    municipalId: "VBS-003",
    street: null,
    houseNumber: null,
    transectNames: ["Rondje Noord"],
  },
  "drain-noord-4": {
    municipalId: "VBS-004",
    street: "Beukenlaan",
    houseNumber: "3",
    transectNames: ["Rondje Noord"],
  },
  "drain-station-1": {
    municipalId: "VBS-005",
    street: "Stationsstraat",
    houseNumber: "8",
    transectNames: ["Stationsroute"],
  },
  "drain-station-2": {
    municipalId: "VBS-006",
    street: "Stationsstraat",
    houseNumber: null,
    transectNames: ["Stationsroute", "Rondje Noord"],
  },
  "drain-loose-1": {
    municipalId: "VBS-010",
    street: "Esdoornlaan",
    houseNumber: "20",
    transectNames: [],
  },
  "drain-loose-2": {
    municipalId: "VBS-011",
    street: "Beukenlaan",
    houseNumber: null,
    transectNames: [],
  },
};

/** The same drains as `mapFixtureDrains` (the same IDs), as table rows. */
export const drainTableFixture: DrainTableRow[] = mapFixtureDrains.flatMap((drain) => {
  const row = streets[drain.id];
  return row ? [{ id: drain.id, ...row }] : [];
});

const importRow = (row: Partial<DrainImportRow> & Pick<DrainImportRow, "id" | "change">) =>
  ({
    municipalId: row.id,
    typeFrom: null,
    typeTo: null,
    typeChanged: false,
    movedM: null,
    street: "Esdoornlaan",
    houseNumber: null,
    farFromStreet: false,
    noLongerAlong: [],
    ...row,
  }) satisfies DrainImportRow;

/** One row of every change kind. */
export const drainImportRowsFixture: DrainImportRow[] = [
  importRow({ id: "import-new-1", change: "new", houseNumber: "14" }),
  importRow({ id: "import-new-2", change: "new", street: null, farFromStreet: true }),
  importRow({
    id: "import-changed-1",
    change: "changed",
    typeChanged: true,
    typeFrom: "kolk 300x500",
    typeTo: "kolk rond",
    movedM: 4.2,
  }),
  importRow({ id: "import-changed-2", change: "changed", movedM: 12 }),
  importRow({ id: "import-unchanged-1", change: "unchanged" }),
  importRow({ id: "import-missing-1", change: "missing", street: "Beukenlaan" }),
];
