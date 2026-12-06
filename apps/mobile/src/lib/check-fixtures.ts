import type { DrainCheck } from "@padvinder/contracts";

const OBSERVED = "2027-04-01T20:00:00.000Z";

export function serverCheck(over: Partial<DrainCheck> = {}): DrainCheck {
  return {
    id: "c1",
    drainId: "d1",
    roundId: "r1",
    observedAt: OBSERVED,
    receivedAt: OBSERVED,
    updatedAt: OBSERVED,
    changed: false,
    outcome: "animals",
    failureReason: null,
    failureText: null,
    note: "een notitie",
    animals: [{ kind: "unknown", condition: "alive", count: 2 }],
    location: null,
    mayChangeUntil: "2027-04-02T20:00:00.000Z",
    ...over,
  };
}
