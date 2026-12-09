import type { Member } from "@padvinder/contracts";
import { formatDate } from "./format";

type Clearance = NonNullable<Member["safetyClearance"]>;

/** Whether the list carries the safety clearance at all: only for coordinators and admins. */
export function showsSafetyClearance(members: Member[]): boolean {
  return members.some((member) => member.safetyClearance !== undefined);
}

/** A member whose list carries the safety clearance and who has not passed the test this season. */
export function lacksSafetyClearance(member: Member): boolean {
  return member.safetyClearance === null;
}

/** "Gedaan op 5 januari 2027", the day in Amsterdam. */
export function safetyClearanceDone(clearance: Clearance): string {
  return `Gedaan op ${formatDate(clearance.passedAt)}`;
}

/** "Seizoen 2027". */
export function safetyClearanceSeason(clearance: Clearance): string {
  return `Seizoen ${clearance.season}`;
}

/** "Gedaan op 5 januari 2027 (seizoen 2027)". */
export function safetyClearanceSummary(clearance: Clearance): string {
  return `${safetyClearanceDone(clearance)} (seizoen ${clearance.season})`;
}

/** One line for a phone: "Veiligheidstoets gedaan op 5 januari 2027 (seizoen 2027)". */
export function safetyClearanceLine(clearance: Clearance | null): string {
  return clearance
    ? `Veiligheidstoets gedaan op ${formatDate(clearance.passedAt)} (seizoen ${clearance.season})`
    : "Veiligheidstoets nog niet gedaan";
}

export const SAFETY_CLEARANCE_FILTER_LABEL = "Alleen wie de veiligheidstoets nog niet deed";
