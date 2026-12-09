import type {
  AppMapDrain,
  CreateDrainCheckRequest,
  RoundDetail,
  RoundDrain,
} from "@padvinder/contracts";
import { getRunningRoundQueryKey } from "@padvinder/api-client";
import { appMapDrainsFixture, appMapFixture, meFixture } from "@padvinder/contracts/fixtures";
import type { QueryClient } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react";
import { expect } from "vitest";
import { createCheckItem } from "../lib/field-queue/field-writes";
import type { FieldQueueItem } from "../lib/field-queue/queue-item";

export const ROUND_ID = "01a3f1c0-5a10-7e01-8a01-0a1b2c3d4e50";
export const ACCOUNT_ID = meFixture.user.id;
const organization = appMapFixture.organizations[0]!;
const transect = organization.transects[0]!;

/** Drains 1 to 3 of the map fixture are Rondje Noord, in that walking order. */
export const routeDrains: AppMapDrain[] = appMapDrainsFixture.slice(0, 3);

function roundDrain(drain: AppMapDrain, position: number | null): RoundDrain {
  return {
    id: drain.id,
    municipalId: drain.municipalId,
    type: drain.type,
    street: drain.street,
    houseNumber: drain.houseNumber,
    longitude: drain.longitude,
    latitude: drain.latitude,
    position,
  };
}

/** A running round on Rondje Noord, started an hour ago, without checks. */
export function roundDetail(over: Partial<RoundDetail["round"]> = {}): RoundDetail {
  const startedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  return {
    round: {
      id: ROUND_ID,
      organizationId: organization.id,
      transectId: transect.id,
      startedAt,
      endedAt: null,
      endedBy: null,
      lastActivityAt: startedAt,
      ...over,
    },
    transect: {
      id: transect.id,
      name: transect.name,
      kind: transect.kind,
      color: transect.color,
      lengthM: transect.lengthM,
      line: transect.line,
    },
    drains: routeDrains.map((drain, index) => roundDrain(drain, index + 1)),
    checks: [],
    extraDrains: [],
  };
}

/** A queued check of `drain` in the round, made a minute ago. */
export function queuedCheck(
  drain: AppMapDrain,
  over: Partial<CreateDrainCheckRequest> = {},
): FieldQueueItem {
  const body: CreateDrainCheckRequest = {
    id: `01a3f1c0-5a10-7f99-8a99-${drain.id.slice(-12)}`,
    drainId: drain.id,
    roundId: ROUND_ID,
    observedAt: new Date(Date.now() - 60 * 1000).toISOString(),
    location: null,
    outcome: "empty",
    failureReason: null,
    failureText: null,
    note: null,
    animals: [],
    ...over,
  };
  return createCheckItem(ACCOUNT_ID, body, {
    checkId: body.id,
    drainId: drain.id,
    municipalId: drain.municipalId,
    roundId: body.roundId ?? undefined,
    outcome: body.outcome,
  });
}

/** Waits until the running round's question has an answer newer than `after` and nothing is on
 *  its way, so whatever that answer opens has opened. */
export async function waitForRunningRoundAnswer(client: QueryClient, after = 0) {
  await waitFor(() => {
    const state = client.getQueryState(getRunningRoundQueryKey());
    expect(state?.fetchStatus).toBe("idle");
    expect(state?.dataUpdatedAt ?? 0).toBeGreaterThan(after);
  });
}
