import { compose } from "./appointment-mails";
import { singleLine } from "./greeting";
import type { Mail } from "./mailer";

type DrainImportMailInput = {
  to: string;
  recipientName: string;
  fileName: string;
  overviewUrl: string;
};

/** To whoever uploaded a drain file, when its overview is ready: nothing is imported yet. */
export function buildDrainImportReadyMail(input: DrainImportMailInput): Mail {
  return compose({
    kind: "drain-import-ready",
    to: input.to,
    recipientName: input.recipientName,
    subject: "Het overzicht van je import staat klaar",
    blocks: [
      {
        lead: `Het overzicht van je import van ${singleLine(input.fileName)} staat klaar. Bekijk wat er verandert en bevestig de import:`,
        url: input.overviewUrl,
      },
      "Er is nog niets geïmporteerd. Dat gebeurt pas als je op Importeer drukt.",
    ],
  });
}

/** To whoever uploaded a drain file, when fetching the streets failed. */
export function buildDrainImportFailedMail(input: DrainImportMailInput): Mail {
  return compose({
    kind: "drain-import-failed",
    to: input.to,
    recipientName: input.recipientName,
    subject: "Je import van putten is niet gelukt",
    blocks: [
      {
        lead: `Het ophalen van de straten bij je import van ${singleLine(input.fileName)} is niet gelukt. Probeer het later opnieuw:`,
        url: input.overviewUrl,
      },
    ],
  });
}
