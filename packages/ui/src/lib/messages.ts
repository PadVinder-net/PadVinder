import {
  MAX_TRANSECT_DRAINS,
  MAX_TRANSECT_LENGTH_M,
  MAX_TRANSECT_WAYPOINTS,
  type AccountDeletionBlocker,
  type AddMemberOutcome,
  type DrainFileIssueCode,
  type LoginError,
  type PasskeyError,
} from "@padvinder/contracts";

// Dutch texts that more than one screen shows. Written once, here.

export const connectionMessage =
  "Het lukt nu niet. Controleer je verbinding en probeer het opnieuw.";

export const logOutFailedMessage =
  "Uitloggen lukt nu niet. Controleer je verbinding en probeer het opnieuw.";

export const maintenanceMessage = "Momenteel verrichten we onderhoud. De app is zo weer terug.";

const loginErrorMessages: Record<LoginError, string> = {
  invalid_email: "Vul een geldig e-mailadres in.",
  wrong_code: "Deze code klopt niet. Kijk nog eens in je mail.",
  code_expired: "Deze code is verlopen. Vraag een nieuwe code aan.",
  too_many_attempts: "Te veel pogingen. Vraag een nieuwe code aan.",
  too_many_codes: "Je hebt te vaak een code aangevraagd. Probeer het over een kwartier opnieuw.",
  too_many_codes_today: "Je hebt te vaak een code aangevraagd. Probeer het morgen opnieuw.",
  too_busy: "Het is nu erg druk. Probeer het over een paar minuten opnieuw.",
  maintenance: maintenanceMessage,
  failed: connectionMessage,
};

/** What a failed login step says to the user. */
export function loginErrorMessage(error: LoginError): string {
  return loginErrorMessages[error];
}

const passkeyErrorMessages: Record<PasskeyError, string> = {
  cancelled: "Dat lukte niet. Probeer het nog eens.",
  failed: "Dat lukte niet. Probeer het nog eens.",
  other_account: "Deze toegangssleutel hoort bij een ander account.",
  session_too_old:
    "Log eerst opnieuw in met een code uit je mail. Daarna maak je een toegangssleutel.",
  unsupported:
    "Deze browser kan geen toegangssleutel gebruiken. Gebruik een recente versie van Chrome, Safari, Edge of Firefox.",
  already_registered: "Deze toegangssleutel staat al op je account.",
  unknown_passkey: "Deze toegangssleutel werkt niet meer. Probeer het nog eens.",
  not_allowed: "Alleen beheerders maken een toegangssleutel.",
  confirmation_required: "Bevestig eerst met je toegangssleutel.",
  too_many_passkeys: "Je hebt al tien toegangssleutels. Verwijder er eerst een.",
  too_busy: loginErrorMessages.too_busy,
};

/** What a failed passkey step says to the user. */
export function passkeyErrorMessage(error: PasskeyError): string {
  return passkeyErrorMessages[error];
}

const apiErrorMessages: Record<string, string> = {
  maintenance: maintenanceMessage,
  too_many_requests: "Je hebt vandaag te vaak een aanmelding gestuurd. Probeer het morgen opnieuw.",
  already_decided: "Deze aanmelding is al behandeld.",
  last_platform_admin: "Je bent de enige hoofdbeheerder. Maak eerst iemand anders hoofdbeheerder.",
  own_account: "Dit is je eigen account. Dat verwijder je in de app, onder Meer > Profiel.",
  not_allowed: "Dit mag je niet doen.",
  not_found: "Dit bestaat niet meer.",
  passkey_required: "Bevestig eerst met je toegangssleutel.",
  too_many_passkeys: "Je hebt al tien toegangssleutels. Verwijder er eerst een.",
  membership_changed: "Deze persoon heeft intussen een andere rol. Kijk opnieuw.",
  name_taken: "Deze naam bestaat al.",
  last_organization_admin:
    "Een organisatie heeft altijd een beheerder. Maak eerst iemand anders beheerder.",
  last_coordinator:
    "Een werkgroep heeft altijd een coördinator. Maak eerst iemand anders coördinator.",
  no_coordinator: "Deze werkgroep heeft geen coördinator. Maak eerst iemand coördinator.",
  too_many_addresses: "Voeg hoogstens tweehonderd adressen per keer toe.",
  too_many_additions: "Je hebt vandaag te veel mensen toegevoegd. Probeer het morgen opnieuw.",
  report_not_sent: "Je melding is niet verstuurd. Probeer het zo nog eens.",
  too_many_reports:
    "Je hebt in het afgelopen uur veel meldingen gestuurd. Probeer het later nog eens.",
  import_outdated:
    "Er is intussen een andere import doorgevoerd. Het overzicht wordt opnieuw gemaakt.",
  import_not_ready: "Het overzicht is nog niet klaar.",
  import_closed: "Deze import is al afgerond.",
  invalid_drain_file: "Dit bestand is niet geïmporteerd. Pas het aan en probeer het opnieuw.",
  coordinate_system_required: "Kies het coördinatenstelsel van het bestand.",
  transect_changed:
    "Iemand anders heeft dit traject intussen gewijzigd. Laad het opnieuw en maak je wijziging nog een keer.",
  drain_not_along_line:
    "Er staat een put op het traject die niet langs de lijn ligt. Haal hem eraf of trek de lijn erlangs.",
};

/**
 * The Dutch text for an error `code` of our API (`apiErrorCode` in `@padvinder/api-client`), or
 * the connection message for `null` and any code without its own text. Never shows the English
 * `message`.
 */
export function apiErrorMessage(code: string | null): string {
  return (
    (code !== null && Object.hasOwn(apiErrorMessages, code) && apiErrorMessages[code]) ||
    connectionMessage
  );
}

const fieldWriteRefusalMessages: Record<string, string> = {
  safety_test_required: "Je veiligheidstoets is niet meer geldig.",
  check_locked: "Deze controle kan niet meer worden gewijzigd.",
  not_found: "Deze put of ronde bestaat niet meer.",
};

/** Why the server refused a queued round or drain check, by the `code` of its answer. */
export function fieldWriteRefusalMessage(code: string | null): string {
  return (
    (code !== null &&
      Object.hasOwn(fieldWriteRefusalMessages, code) &&
      fieldWriteRefusalMessages[code]) ||
    "PadVinder kon dit niet bewaren."
  );
}

const speciesNameTakenMessages: Record<string, string> = {
  dutchName: "Er is al een soort met deze Nederlandse naam.",
  scientificName: "Er is al een soort met deze wetenschappelijke naam.",
};

/** The text for a `name_taken` error about one species field (`issues[0].path`); the general text for any other field. */
export function speciesNameTakenMessage(field: string): string {
  return Object.hasOwn(speciesNameTakenMessages, field)
    ? speciesNameTakenMessages[field]!
    : apiErrorMessage("name_taken");
}

/** The text for `person_outside_organization`: the address belongs to someone with a profile in another organization. */
export function personOutsideOrganizationMessage(organizationName: string): string {
  return `Deze persoon heeft al een account buiten ${organizationName}. Kies iemand anders of word eerst zelf coördinator.`;
}

export const organizationNameTakenMessage = "Er is al een organisatie met deze naam.";
export const workingGroupNameTakenMessage = "Er is al een werkgroep met deze naam.";

/**
 * Why the user cannot delete their account, for one blocker (`accountDeletionBlockers` in
 * `@padvinder/api-client`), and whom to ask: the organization's contact address, otherwise the
 * organization's admin (for a coordinator) or a platform admin (for the only admin).
 */
export function accountDeletionBlockedMessage(blocker: AccountDeletionBlocker): string {
  if (blocker.role === "coordinator") {
    const ask = blocker.contactEmail ?? `de beheerder van ${blocker.organizationName}`;
    return `Je bent de enige coördinator van ${blocker.workingGroupName ?? "je werkgroep"}. Vraag ${ask} om eerst iemand anders coördinator te maken.`;
  }
  const ask = blocker.contactEmail ?? "een hoofdbeheerder";
  return `Je bent de enige beheerder van ${blocker.organizationName}. Vraag ${ask} om eerst iemand anders beheerder te maken.`;
}

/** The same refusal for someone else's account, named by `name`: what to do first. */
export function accountDeletionBlockedForOtherMessage(
  name: string,
  blocker: AccountDeletionBlocker,
): string {
  if (blocker.role === "coordinator") {
    return `${name} is de enige coördinator van ${blocker.workingGroupName ?? "een werkgroep"}. Maak eerst iemand anders coördinator.`;
  }
  return `${name} is de enige beheerder van ${blocker.organizationName}. Maak eerst iemand anders beheerder.`;
}

/** `last_platform_admin` on the page "Hoofdbeheerders". */
export const lastLoggedInPlatformAdminMessage =
  "Er moet een hoofdbeheerder blijven die al eens is ingelogd.";

/** A lookup by address found no account. */
export const noAccountMessage = "Geen account met dit adres.";

/** What adding one address did, in one sentence: `result.email` is the address as the server normalized it. */
export function addMemberOutcomeMessage(result: {
  email: string;
  outcome: AddMemberOutcome;
}): string {
  switch (result.outcome) {
    case "added":
      return `${result.email} is toegevoegd.`;
    case "approved":
      return `${result.email} is toegelaten.`;
    case "invited":
      return `${result.email} heeft al een account en krijgt een mail.`;
    case "already_member":
      return `${result.email} is al lid.`;
    case "invalid":
      return `'${result.email}' is geen geldig e-mailadres.`;
  }
}

type DrainFileIssueTexts = { row: ((n: number) => string) | null; file: string | null };

// Exhaustive over the codes: a new code is a type error until it has its texts.
const drainFileIssueTexts: Record<DrainFileIssueCode, DrainFileIssueTexts> = {
  not_geojson: { row: null, file: "Dit is geen GeoJSON-bestand met punten." },
  empty: { row: null, file: "Dit bestand bevat geen putten." },
  unsupported_crs: {
    row: null,
    file: "Dit coördinatenstelsel kennen we niet. Gebruik RD New, WGS84 of ETRS89.",
  },
  crs_conflict: { row: null, file: "Het bestand noemt een ander coördinatenstelsel dan je koos." },
  missing_id: { row: (n) => `Rij ${n}: geen putnummer (id).`, file: null },
  duplicate_id: { row: (n) => `Rij ${n}: dit putnummer staat er al eerder in.`, file: null },
  invalid_id: {
    row: (n) => `Rij ${n}: dit putnummer is te lang of bevat een teken dat niet mag.`,
    file: null,
  },
  no_point: { row: (n) => `Rij ${n}: geen punt.`, file: null },
  outside_netherlands: {
    row: (n) => `Rij ${n}: ligt niet in Nederland. Klopt het coördinatenstelsel?`,
    file: null,
  },
  too_large: { row: null, file: "Dit bestand is groter dan 10 MB." },
};

/**
 * The Dutch line for one issue of a refused drain file (`apiErrorIssues`). A path
 * `features.{i}.…` is a row, counted from 1; any other path is about the file. An unknown code,
 * or a code for the other level, gives the general line.
 */
export function drainFileIssueMessage(issue: { path: string; code?: string }): string {
  const match = /^features\.(\d+)(?:\.|$)/.exec(issue.path);
  const texts =
    issue.code !== undefined && Object.hasOwn(drainFileIssueTexts, issue.code)
      ? drainFileIssueTexts[issue.code as DrainFileIssueCode]
      : null;
  if (match) {
    const n = Number(match[1]) + 1;
    return texts?.row?.(n) ?? `Rij ${n}: deze rij klopt niet.`;
  }
  return texts?.file ?? "Dit bestand klopt niet.";
}

export const transectNameTakenMessage = "Er is al een traject met deze naam in deze werkgroep.";
export const transectNameMissingMessage = "Geef het traject een naam.";
export const transectTooFewPointsMessage = "Zet minstens twee punten op de kaart.";
export const transectDrainsNotAlongMessage =
  "Haal de putten die niet meer langs het traject liggen eraf, of trek de lijn erlangs.";
export const transectTooManyPointsMessage = `Een traject kan niet meer dan ${MAX_TRANSECT_WAYPOINTS} punten hebben.`;
export const transectTooLongMessage = `Een traject kan niet langer zijn dan ${MAX_TRANSECT_LENGTH_M / 1000} km.`;
export const transectTooManyBendsMessage =
  "De lijn heeft te veel bochten. Maak het traject korter.";
export const transectTooManyDrainsMessage = `Een traject kan niet meer dan ${MAX_TRANSECT_DRAINS} putten hebben. Haal er putten af of maak het traject korter.`;
