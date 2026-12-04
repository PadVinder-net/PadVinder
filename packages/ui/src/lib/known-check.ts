import type { DrainCheck, DrainCheckAnimal, RoundDrain } from "@padvinder/contracts";

/** A check as a screen shows it: the server's own checks plus those still in the queue. */
export type KnownCheck = Pick<
  DrainCheck,
  | "id"
  | "drainId"
  | "roundId"
  | "observedAt"
  | "outcome"
  | "failureReason"
  | "failureText"
  | "note"
  | "animals"
  | "mayChangeUntil"
> & { pending: boolean };

export type RoundSummaryModel = {
  animals: number;
  empty: number;
  failed: number;
  /** Route drains without a check. */
  notChecked: number;
  animalTotals: {
    key: string;
    kind: DrainCheckAnimal["kind"];
    speciesId?: string;
    otherName?: string;
    alive: number;
    dead: number;
  }[];
};

export type RoundRow = { drain: RoundDrain; check: KnownCheck | null };
