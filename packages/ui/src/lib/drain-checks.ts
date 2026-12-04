import {
  amsterdamDaysBetween,
  DELETED_ACCOUNT_NAME,
  FORMER_MEMBER_NAME,
  type CheckPerson,
  type DrainCheck,
  type DrainCheckOutcome,
  type DrainCheckStatus,
  type DrainStatus,
  type FailureReason,
  type RouteStatus,
} from "@padvinder/contracts";

const statusLabels: Record<DrainStatus | RouteStatus, string> = {
  recentlyChecked: "Net gecontroleerd",
  canRecheck: "Kan weer",
  due: "Aan de beurt",
  beingWalked: "Wordt nu gelopen",
};

export function drainStatusLabel(status: DrainStatus): string {
  return statusLabels[status];
}

export function routeStatusLabel(status: RouteStatus): string {
  return statusLabels[status];
}

const failureReasonLabels: Record<FailureReason, string> = {
  car_on_drain: "Auto op de put",
  grate_stuck: "Rooster zit vast",
  traffic: "Te druk verkeer",
  water_or_leaves: "Vol water of blad",
  other: "Anders",
};

export function failureReasonLabel(reason: FailureReason): string {
  return failureReasonLabels[reason];
}

/** How long ago a moment was, in whole Amsterdam days. */
export function ageText(at: string, now: Date): string {
  const days = amsterdamDaysBetween(new Date(at), now);
  if (days <= 0) return "vandaag";
  if (days === 1) return "gisteren";
  return `${days} dagen geleden`;
}

export function lastCheckText(at: string | null, now: Date): string {
  return at === null ? "Nog niet gecontroleerd" : `Laatste controle ${ageText(at, now)}`;
}

/** The newest attempt when it failed and came after the last successful check, else null. */
export function lastAttemptText(status: DrainCheckStatus, now: Date): string | null {
  const attempt = status.lastAttempt;
  if (attempt === null || attempt.outcome !== "failed" || attempt.failureReason === null) {
    return null;
  }
  if (
    status.lastCheckedAt !== null &&
    new Date(attempt.observedAt).getTime() <= new Date(status.lastCheckedAt).getTime()
  ) {
    return null;
  }
  const reason = failureReasonLabel(attempt.failureReason).toLowerCase();
  return `Laatste poging: niet gelukt (${reason}), ${ageText(attempt.observedAt, now)}`;
}

const outcomeLabels: Record<DrainCheckOutcome, string> = {
  animals: "Dieren",
  empty: "Leeg",
  failed: "Niet gelukt",
};

export function drainCheckOutcomeLabel(outcome: DrainCheckOutcome): string {
  return outcomeLabels[outcome];
}

export function checkResultText(
  check: Pick<DrainCheck, "outcome" | "failureReason" | "animals">,
): string {
  if (check.outcome === "failed") {
    const reason = check.failureReason ? failureReasonLabel(check.failureReason) : "";
    return `Niet gelukt: ${reason.toLowerCase()}`;
  }
  if (check.outcome === "empty") return "Leeg";
  let alive = 0;
  let dead = 0;
  for (const animal of check.animals) {
    if (animal.condition === "alive") alive += animal.count;
    else dead += animal.count;
  }
  return [alive > 0 ? `${alive} levend` : null, dead > 0 ? `${dead} dood` : null]
    .filter((part) => part !== null)
    .join(", ");
}

export function checkPersonText(person: CheckPerson): string {
  switch (person.kind) {
    case "named":
      return person.name;
    case "memberOf":
      return `Een lid van ${person.workingGroupName}`;
    case "organizationAdmin":
      return "Een beheerder";
    case "formerMember":
      return FORMER_MEMBER_NAME;
    case "deletedAccount":
      return DELETED_ACCOUNT_NAME;
  }
}
