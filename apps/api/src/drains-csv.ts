import type { DrainDownloadRow } from "@padvinder/db";

const HEADER = [
  "Putnummer",
  "Type",
  "Straat",
  "Huisnummer",
  "Lengtegraad",
  "Breedtegraad",
  "Originele X",
  "Originele Y",
  "Origineel stelsel",
  "Trajecten",
];

/** A text field: formula starts get a leading apostrophe, separators and quotes are quoted. */
function text(value: string | null): string {
  if (!value) return "";
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const decimalComma = (value: number) => String(value).replace(".", ",");

/** The drains as a CSV for Dutch Excel: byte order mark, `;` between fields, CRLF after every line. */
export function drainsCsv(rows: readonly DrainDownloadRow[]): string {
  const lines = rows.map((row) =>
    [
      text(row.municipalId),
      text(row.type),
      text(row.street),
      text(row.houseNumber),
      row.longitude.toFixed(7).replace(".", ","),
      row.latitude.toFixed(7).replace(".", ","),
      decimalComma(row.originalX),
      decimalComma(row.originalY),
      `EPSG:${row.originalSrid}`,
      text(row.transectNames.join(", ")),
    ].join(";"),
  );
  return "\uFEFF" + [HEADER.join(";"), ...lines].map((line) => `${line}\r\n`).join("");
}
