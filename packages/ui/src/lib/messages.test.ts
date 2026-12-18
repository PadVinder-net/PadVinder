import { drainFileIssueCodes, loginErrors, passkeyErrors } from "@padvinder/contracts";
import { describe, expect, test } from "vitest";
import type { AccountDeletionBlocker } from "@padvinder/contracts";
import {
  accountDeletionBlockedMessage,
  accountDeletionBlockedForOtherMessage,
  addMemberOutcomeMessage,
  apiErrorMessage,
  lastLoggedInPlatformAdminMessage,
  noAccountMessage,
  connectionMessage,
  drainFileIssueMessage,
  fieldWriteRefusalMessage,
  loginErrorMessage,
  organizationNameTakenMessage,
  passkeyErrorMessage,
  personOutsideOrganizationMessage,
  speciesNameTakenMessage,
  workingGroupNameTakenMessage,
  transectTooLongMessage,
  transectTooManyBendsMessage,
  transectTooManyDrainsMessage,
  transectTooManyPointsMessage,
} from "./messages";

test("every login error has its own Dutch text", () => {
  const texts = loginErrors.map(loginErrorMessage);
  for (const text of texts) expect(text).toMatch(/^[A-Z].{10,}\.$/);
  expect(new Set(texts).size).toBe(loginErrors.length);
  expect(loginErrorMessage("wrong_code")).toBe("Deze code klopt niet. Kijk nog eens in je mail.");
  expect(loginErrorMessage("failed")).toBe(connectionMessage);
});

test("the daily limit does not promise a quarter of an hour", () => {
  expect(loginErrorMessage("too_many_codes_today")).not.toMatch(/kwartier/);
  expect(loginErrorMessage("too_busy")).not.toMatch(/nieuwe code/);
});

test.each([
  [
    "too_many_requests",
    "Je hebt vandaag te vaak een aanmelding gestuurd. Probeer het morgen opnieuw.",
  ],
  ["already_decided", "Deze aanmelding is al behandeld."],
  [
    "last_platform_admin",
    "Je bent de enige hoofdbeheerder. Maak eerst iemand anders hoofdbeheerder.",
  ],
  ["not_allowed", "Dit mag je niet doen."],
  ["not_found", "Dit bestaat niet meer."],
  ["membership_changed", "Deze persoon heeft intussen een andere rol. Kijk opnieuw."],
  [
    "last_organization_admin",
    "Een organisatie heeft altijd een beheerder. Maak eerst iemand anders beheerder.",
  ],
  [
    "last_coordinator",
    "Een werkgroep heeft altijd een coördinator. Maak eerst iemand anders coördinator.",
  ],
  ["no_coordinator", "Deze werkgroep heeft geen coördinator. Maak eerst iemand coördinator."],
  ["too_many_addresses", "Voeg hoogstens tweehonderd adressen per keer toe."],
  ["too_many_additions", "Je hebt vandaag te veel mensen toegevoegd. Probeer het morgen opnieuw."],
  ["report_not_sent", "Je melding is niet verstuurd. Probeer het zo nog eens."],
  [
    "too_many_reports",
    "Je hebt in het afgelopen uur veel meldingen gestuurd. Probeer het later nog eens.",
  ],
  ["internal_error", connectionMessage],
  ["something_new", connectionMessage],
  ["toString", connectionMessage],
  [null, connectionMessage],
])("apiErrorMessage(%s)", (code, text) => {
  expect(apiErrorMessage(code)).toBe(text);
});

test("name_taken has a general text, and each species field its own", () => {
  expect(apiErrorMessage("name_taken")).toBe("Deze naam bestaat al.");
  expect(speciesNameTakenMessage("dutchName")).toBe(
    "Er is al een soort met deze Nederlandse naam.",
  );
  expect(speciesNameTakenMessage("scientificName")).toBe(
    "Er is al een soort met deze wetenschappelijke naam.",
  );
  expect(speciesNameTakenMessage("somethingElse")).toBe("Deze naam bestaat al.");
  expect(speciesNameTakenMessage("toString")).toBe("Deze naam bestaat al.");
});

test.each<[AccountDeletionBlocker, string]>([
  [
    {
      role: "coordinator",
      workingGroupName: "Noord",
      organizationName: "Paddentrek Voorbeeldstad",
      contactEmail: "contact-voorbeeldstad@example.test",
    },
    "Je bent de enige coördinator van Noord. Vraag contact-voorbeeldstad@example.test om eerst iemand anders coördinator te maken.",
  ],
  [
    {
      role: "coordinator",
      workingGroupName: "Dorp",
      organizationName: "Paddenwerkgroep Fictiefdorp",
      contactEmail: null,
    },
    "Je bent de enige coördinator van Dorp. Vraag de beheerder van Paddenwerkgroep Fictiefdorp om eerst iemand anders coördinator te maken.",
  ],
  [
    {
      role: "organizationAdmin",
      workingGroupName: null,
      organizationName: "Paddentrek Voorbeeldstad",
      contactEmail: "contact-voorbeeldstad@example.test",
    },
    "Je bent de enige beheerder van Paddentrek Voorbeeldstad. Vraag contact-voorbeeldstad@example.test om eerst iemand anders beheerder te maken.",
  ],
  [
    {
      role: "organizationAdmin",
      workingGroupName: null,
      organizationName: "Paddenwerkgroep Fictiefdorp",
      contactEmail: null,
    },
    "Je bent de enige beheerder van Paddenwerkgroep Fictiefdorp. Vraag een hoofdbeheerder om eerst iemand anders beheerder te maken.",
  ],
])("accountDeletionBlockedMessage(%j) gives %j", (blocker, text) => {
  expect(accountDeletionBlockedMessage(blocker)).toBe(text);
});

test("the administration texts", () => {
  expect(personOutsideOrganizationMessage("Paddentrek Voorbeeldstad")).toBe(
    "Deze persoon heeft al een account buiten Paddentrek Voorbeeldstad. Kies iemand anders of word eerst zelf coördinator.",
  );
  expect(organizationNameTakenMessage).toBe("Er is al een organisatie met deze naam.");
  expect(workingGroupNameTakenMessage).toBe("Er is al een werkgroep met deze naam.");
});

test.each([
  [{ email: "a@example.test", outcome: "added" }, "a@example.test is toegevoegd."],
  [{ email: "a@example.test", outcome: "approved" }, "a@example.test is toegelaten."],
  [
    { email: "a@example.test", outcome: "invited" },
    "a@example.test heeft al een account en krijgt een mail.",
  ],
  [{ email: "a@example.test", outcome: "already_member" }, "a@example.test is al lid."],
  [{ email: "jan@", outcome: "invalid" }, "'jan@' is geen geldig e-mailadres."],
] as const)("%j gives %j", (result, text) => {
  expect(addMemberOutcomeMessage(result)).toBe(text);
});

test.each<[AccountDeletionBlocker, string]>([
  [
    {
      role: "coordinator",
      workingGroupName: "Noord",
      organizationName: "Paddentrek Voorbeeldstad",
      contactEmail: null,
    },
    "Sanne Bakker is de enige coördinator van Noord. Maak eerst iemand anders coördinator.",
  ],
  [
    {
      role: "organizationAdmin",
      workingGroupName: null,
      organizationName: "Paddentrek Voorbeeldstad",
      contactEmail: null,
    },
    "Sanne Bakker is de enige beheerder van Paddentrek Voorbeeldstad. Maak eerst iemand anders beheerder.",
  ],
])("accountDeletionBlockedForOtherMessage(Sanne Bakker, %j) gives %j", (blocker, text) => {
  expect(accountDeletionBlockedForOtherMessage("Sanne Bakker", blocker)).toBe(text);
});

test("the platform admin texts", () => {
  expect(apiErrorMessage("own_account")).toBe(
    "Dit is je eigen account. Dat verwijder je in de app, onder Meer > Profiel.",
  );
  expect(lastLoggedInPlatformAdminMessage).toBe(
    "Er moet een hoofdbeheerder blijven die al eens is ingelogd.",
  );
  expect(noAccountMessage).toBe("Geen account met dit adres.");
});

test.each([
  ["passkey_required", "Bevestig eerst met je toegangssleutel."],
  ["too_many_passkeys", "Je hebt al tien toegangssleutels. Verwijder er eerst een."],
])("the API error %s has its Dutch text", (code, text) => {
  expect(apiErrorMessage(code)).toBe(text);
});

test.each([
  ["cancelled", "Dat lukte niet. Probeer het nog eens."],
  ["failed", "Dat lukte niet. Probeer het nog eens."],
  ["other_account", "Deze toegangssleutel hoort bij een ander account."],
  [
    "session_too_old",
    "Log eerst opnieuw in met een code uit je mail. Daarna maak je een toegangssleutel.",
  ],
  [
    "unsupported",
    "Deze browser kan geen toegangssleutel gebruiken. Gebruik een recente versie van Chrome, Safari, Edge of Firefox.",
  ],
  ["already_registered", "Deze toegangssleutel staat al op je account."],
  ["unknown_passkey", "Deze toegangssleutel werkt niet meer. Probeer het nog eens."],
  ["not_allowed", "Alleen beheerders maken een toegangssleutel."],
  ["confirmation_required", "Bevestig eerst met je toegangssleutel."],
  ["too_many_passkeys", "Je hebt al tien toegangssleutels. Verwijder er eerst een."],
  ["too_busy", "Het is nu erg druk. Probeer het over een paar minuten opnieuw."],
] as const)("passkeyErrorMessage(%s) is its text", (error, text) => {
  expect(passkeyErrorMessage(error)).toBe(text);
});

test("every passkey error has a text in the table above", () => {
  for (const error of passkeyErrors) expect(passkeyErrorMessage(error)).not.toBe("");
});

describe("drainFileIssueMessage", () => {
  test("numbers rows from 1", () =>
    expect(drainFileIssueMessage({ path: "features.12.properties.id", code: "missing_id" })).toBe(
      "Rij 13: geen putnummer (id).",
    ));
  test("has a text for every code, at row and file level", () => {
    for (const code of drainFileIssueCodes) {
      expect(drainFileIssueMessage({ path: "features.0", code })).not.toBe("");
      expect(drainFileIssueMessage({ path: "", code })).not.toBe("");
    }
  });
  test("an unknown code or none falls back", () => {
    expect(drainFileIssueMessage({ path: "features.2", code: "new_thing" })).toBe(
      "Rij 3: deze rij klopt niet.",
    );
    expect(drainFileIssueMessage({ path: "" })).toBe("Dit bestand klopt niet.");
  });
  test("the invalid_id ruling", () =>
    expect(drainFileIssueMessage({ path: "features.0.properties.id", code: "invalid_id" })).toBe(
      "Rij 1: dit putnummer is te lang of bevat een teken dat niet mag.",
    ));
  test("the API errors of the drain pages have texts", () => {
    expect(apiErrorMessage("import_not_ready")).toBe("Het overzicht is nog niet klaar.");
    expect(apiErrorMessage("import_closed")).toBe("Deze import is al afgerond.");
    expect(apiErrorMessage("import_outdated")).toContain("andere import");
    expect(apiErrorMessage("invalid_drain_file")).toContain("niet geïmporteerd");
    expect(apiErrorMessage("coordinate_system_required")).toBe(
      "Kies het coördinatenstelsel van het bestand.",
    );
  });
});

describe("transect texts", () => {
  test("API errors have their own text", () => {
    expect(apiErrorMessage("transect_changed")).toMatch(/^Iemand anders heeft dit traject/);
    expect(apiErrorMessage("drain_not_along_line")).toMatch(/^Er staat een put op het traject/);
  });
  test("limits come from the contract constants", () => {
    expect(transectTooManyPointsMessage).toBe("Een traject kan niet meer dan 50 punten hebben.");
    expect(transectTooLongMessage).toBe("Een traject kan niet langer zijn dan 5 km.");
    expect(transectTooManyBendsMessage).toBe(
      "De lijn heeft te veel bochten. Maak het traject korter.",
    );
    expect(transectTooManyDrainsMessage).toBe(
      "Een traject kan niet meer dan 200 putten hebben. Haal er putten af of maak het traject korter.",
    );
  });
});

test("a refused field write has a Dutch reason per code, and a general one for the rest", () => {
  expect(fieldWriteRefusalMessage("safety_test_required")).toBe(
    "Je veiligheidstoets is niet meer geldig.",
  );
  expect(fieldWriteRefusalMessage("check_locked")).toBe(
    "Deze controle kan niet meer worden gewijzigd.",
  );
  expect(fieldWriteRefusalMessage("not_found")).toBe("Deze put of ronde bestaat niet meer.");
  expect(fieldWriteRefusalMessage("invalid_request")).toBe("PadVinder kon dit niet bewaren.");
  expect(fieldWriteRefusalMessage(null)).toBe("PadVinder kon dit niet bewaren.");
  expect(fieldWriteRefusalMessage("toString")).toBe("PadVinder kon dit niet bewaren.");
});

test("the maintenance code has its Dutch text", () => {
  expect(apiErrorMessage("maintenance")).toBe(
    "Momenteel verrichten we onderhoud. De app is zo weer terug.",
  );
  expect(loginErrorMessage("maintenance")).toBe(apiErrorMessage("maintenance"));
});
