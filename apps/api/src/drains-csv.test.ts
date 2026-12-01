import type { DrainDownloadRow } from "@padvinder/db";
import { expect, test } from "vitest";
import { drainsCsv } from "./drains-csv";

const row: DrainDownloadRow = {
  municipalId: "VBS-001",
  type: "kolk rond",
  street: "Esdoornlaan",
  houseNumber: "14",
  longitude: 5.1741234,
  latitude: 52.0320001,
  originalX: 136912.34,
  originalY: 453711.08,
  originalSrid: 28992,
  transectNames: [],
};

test("the header and one row, for Dutch Excel", () => {
  expect(drainsCsv([row])).toBe(
    "\uFEFFPutnummer;Type;Straat;Huisnummer;Lengtegraad;Breedtegraad;Originele X;Originele Y;Origineel stelsel;Trajecten\r\n" +
      "VBS-001;kolk rond;Esdoornlaan;14;5,1741234;52,0320001;136912,34;453711,08;EPSG:28992;\r\n",
  );
});

test("a value that starts like a formula is never one", () => {
  expect(drainsCsv([{ ...row, type: "=HYPERLINK(1)" }])).toContain(";'=HYPERLINK(1);");
  for (const start of ["+1", "-1", "@x", "\tx"]) {
    expect(drainsCsv([{ ...row, street: start }])).toContain(`;'${start};`);
  }
  expect(drainsCsv([{ ...row, street: "\rx" }])).toContain(`;"'\rx";`);
});

test("a value with a separator, a quote or a line break is quoted", () => {
  expect(drainsCsv([{ ...row, type: 'a;b "c"' }])).toContain(';"a;b ""c""";');
  expect(drainsCsv([{ ...row, type: "a\nb" }])).toContain(';"a\nb";');
});

test("empty values stay empty and transects are joined", () => {
  const csv = drainsCsv([
    { ...row, type: null, street: null, houseNumber: null, transectNames: ["A", "B"] },
  ]);
  expect(csv).toContain("VBS-001;;;;5,1741234;52,0320001;136912,34;453711,08;EPSG:28992;A, B\r\n");
});
