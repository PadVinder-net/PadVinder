import { randomUUID } from "node:crypto";
import type { DrainCheckOutcome } from "@padvinder/contracts";
import type { CheckViewer } from "./check-people";
import type { Db } from "./client";
import { drainChecks, rounds } from "./schema";

/** Someone without checks, rounds or roles, for reads that do not look at people. */
export const nobodyViewer: CheckViewer = {
  userId: "00000000-0000-7000-8000-000000000000",
  memberships: [],
  adminOfOrganizationIds: [],
  isPlatformAdmin: false,
};

/**
 * Stores a drain check without a round, straight in the table, for tests that need checks at
 * chosen moments. A failed one has reason `car_on_drain`; `removed` marks it removed by its maker.
 */
export async function insertTestCheck(
  db: Db,
  input: {
    organizationId: string;
    drainId: string;
    userId: string;
    observedAt: Date;
    receivedAt?: Date;
    outcome: DrainCheckOutcome;
    removed?: boolean;
  },
): Promise<string> {
  const id = randomUUID();
  const receivedAt = input.receivedAt ?? input.observedAt;
  await db.insert(drainChecks).values({
    id,
    organizationId: input.organizationId,
    drainId: input.drainId,
    roundId: null,
    userId: input.userId,
    observedAt: input.observedAt,
    receivedAt,
    updatedAt: receivedAt,
    outcome: input.outcome,
    failureReason: input.outcome === "failed" ? "car_on_drain" : null,
    ...(input.removed ? { deletedAt: receivedAt, deletedBy: input.userId } : {}),
  });
  return id;
}

/** Stores a round straight in the table; without `endedAt` it is still running. */
export async function insertTestRound(
  db: Db,
  input: {
    organizationId: string;
    transectId: string;
    userId: string;
    startedAt: Date;
    endedAt?: Date;
  },
): Promise<string> {
  const id = randomUUID();
  await db.insert(rounds).values({
    id,
    organizationId: input.organizationId,
    transectId: input.transectId,
    userId: input.userId,
    startedAt: input.startedAt,
    lastActivityAt: input.startedAt,
    endedAt: input.endedAt ?? null,
    endedBy: input.endedAt ? "person" : null,
  });
  return id;
}
