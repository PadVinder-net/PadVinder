import { expect, test } from "vitest";
import { buildDrainImportFailedMail, buildDrainImportReadyMail } from "./drain-import-mails";

const base = {
  to: "a@example.test",
  recipientName: "Bram",
  fileName: "putten.geojson",
  overviewUrl: "https://padvinder.test/drains/imports/0193",
};

test("the ready mail says nothing was imported yet, with the link", () => {
  const mail = buildDrainImportReadyMail(base);
  expect(mail.kind).toBe("drain-import-ready");
  expect(mail.subject).toBe("Het overzicht van je import staat klaar");
  expect(mail.text).toBe(
    "Hallo Bram,\n\nHet overzicht van je import van putten.geojson staat klaar. Bekijk wat er verandert en bevestig de import:\nhttps://padvinder.test/drains/imports/0193\n\nEr is nog niets geïmporteerd. Dat gebeurt pas als je op Importeer drukt.",
  );
});

test("the failed mail asks to try again later, with the link", () => {
  const mail = buildDrainImportFailedMail(base);
  expect(mail.kind).toBe("drain-import-failed");
  expect(mail.subject).toBe("Je import van putten is niet gelukt");
  expect(mail.text).toBe(
    "Hallo Bram,\n\nHet ophalen van de straten bij je import van putten.geojson is niet gelukt. Probeer het later opnieuw:\nhttps://padvinder.test/drains/imports/0193",
  );
});

test("a file name is on one line and escaped in the HTML", () => {
  const mail = buildDrainImportReadyMail({ ...base, fileName: "a\nb <i>.geojson" });
  expect(mail.text).toContain("import van a b <i>.geojson staat klaar");
  expect(mail.html).toContain("a b &lt;i&gt;.geojson");
  expect(mail.html).not.toContain("<i>");
});
