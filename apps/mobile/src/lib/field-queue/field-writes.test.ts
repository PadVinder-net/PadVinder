import { describe, expect, it } from "vitest";
import type { CreateDrainCheckRequest } from "@padvinder/contracts";
import {
  changeCheckItem,
  createCheckItem,
  removeCheckItem,
  startRoundItem,
  stopRoundItem,
} from "./field-writes";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ROUND = "0193a000-0000-7000-8000-000000000001";
const CHECK = "0193a000-0000-7000-8000-000000000002";
const DRAIN = "0193a000-0000-4000-8000-000000000003";

const check: CreateDrainCheckRequest = {
  id: CHECK,
  drainId: DRAIN,
  roundId: ROUND,
  observedAt: "2027-03-01T21:00:00+01:00",
  location: null,
  outcome: "empty",
  failureReason: null,
  failureText: null,
  note: null,
  animals: [],
};

describe("field writes", () => {
  it("makes a waiting item with a new id, the account and the subject", () => {
    const first = startRoundItem(
      "account-1",
      { id: ROUND, transectId: DRAIN, startedAt: "2027-03-01T20:00:00+01:00" },
      { roundId: ROUND, transectName: "Kanaal" },
    );
    const second = stopRoundItem(
      "account-1",
      ROUND,
      { endedAt: "2027-03-01T22:00:00+01:00" },
      { roundId: ROUND },
    );

    expect(first).toMatchObject({
      format: 1,
      accountId: "account-1",
      kind: "round.start",
      subject: { roundId: ROUND, transectName: "Kanaal" },
      state: "waiting",
      attempts: 0,
      refusal: null,
    });
    expect(first.id).toMatch(UUID_V7);
    expect(second.id).not.toBe(first.id);
    expect(Number.isNaN(Date.parse(first.queuedAt))).toBe(false);
  });

  it("builds the request of each field write", () => {
    const subject = { checkId: CHECK, municipalId: "P-12" };

    expect(
      startRoundItem(
        "a",
        { id: ROUND, transectId: DRAIN, startedAt: "2027-03-01T20:00:00+01:00" },
        {},
      ).request,
    ).toEqual({
      method: "POST",
      path: "/api/rounds",
      body: { id: ROUND, transectId: DRAIN, startedAt: "2027-03-01T20:00:00+01:00" },
    });
    expect(stopRoundItem("a", ROUND, { endedAt: "2027-03-01T22:00:00+01:00" }, {}).request).toEqual(
      {
        method: "POST",
        path: `/api/rounds/${ROUND}/stop`,
        body: { endedAt: "2027-03-01T22:00:00+01:00" },
      },
    );
    expect(createCheckItem("a", check, subject)).toMatchObject({
      kind: "drainCheck.create",
      request: { method: "POST", path: "/api/drain-checks", body: check },
    });
    expect(changeCheckItem("a", CHECK, { note: "Deksel zat vast" }, subject)).toMatchObject({
      kind: "drainCheck.change",
      request: {
        method: "PATCH",
        path: `/api/drain-checks/${CHECK}`,
        body: { note: "Deksel zat vast" },
      },
    });
    expect(removeCheckItem("a", CHECK, subject)).toMatchObject({
      kind: "drainCheck.remove",
      request: { method: "DELETE", path: `/api/drain-checks/${CHECK}`, body: null },
    });
  });
});
