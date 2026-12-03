import { expect, test } from "vitest";
import { drainStatusFor, routeStatusFor } from "./check-status";

const now = new Date("2027-03-10T19:00:00Z"); // 20:00 CET, 10 March
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60_000);

test("drainStatusFor: today and yesterday recent, 2–6 days can recheck, 7 and never due", () => {
  expect(drainStatusFor(daysAgo(0), now)).toBe("recentlyChecked");
  expect(drainStatusFor(daysAgo(1), now)).toBe("recentlyChecked");
  expect(drainStatusFor(daysAgo(2), now)).toBe("canRecheck");
  expect(drainStatusFor(daysAgo(6), now)).toBe("canRecheck");
  expect(drainStatusFor(daysAgo(7), now)).toBe("due");
  expect(drainStatusFor(null, now)).toBe("due");
});

test("drainStatusFor uses Amsterdam day boundaries", () => {
  const late = new Date("2027-03-10T22:59:00Z"); // 23:59 on 10 March
  const justAfter = new Date("2027-03-10T23:00:00Z"); // 00:00 on 11 March
  expect(drainStatusFor(late, late)).toBe("recentlyChecked");
  // one minute apart, yet one calendar day: still recent
  expect(drainStatusFor(late, justAfter)).toBe("recentlyChecked");
  // 23:59 on 8 March to 00:00 on 11 March is 3 days
  expect(drainStatusFor(new Date("2027-03-08T22:59:00Z"), justAfter)).toBe("canRecheck");
  // 1 day and 1 minute later is already 2 days when it crosses midnight twice
  expect(drainStatusFor(new Date("2027-03-09T22:59:00Z"), justAfter)).toBe("canRecheck");
});

test("routeStatusFor: a stuck drain's failed attempt last night counts, so the route is recent", () => {
  const last = daysAgo(0);
  expect(
    routeStatusFor({ drainLastAttemptAt: [last, daysAgo(1)], hasRunningRound: false, now }),
  ).toEqual({ status: "recentlyChecked", decidingAttemptAt: daysAgo(1) });
});

test("routeStatusFor: the oldest of the newest attempts decides", () => {
  expect(
    routeStatusFor({ drainLastAttemptAt: [daysAgo(0), daysAgo(3)], hasRunningRound: false, now }),
  ).toEqual({ status: "canRecheck", decidingAttemptAt: daysAgo(3) });
  expect(
    routeStatusFor({ drainLastAttemptAt: [daysAgo(1), daysAgo(9)], hasRunningRound: false, now }),
  ).toEqual({ status: "due", decidingAttemptAt: daysAgo(9) });
});

test("routeStatusFor: a never-attempted drain makes the route due; a running round wins", () => {
  expect(
    routeStatusFor({ drainLastAttemptAt: [daysAgo(0), null], hasRunningRound: false, now }),
  ).toEqual({ status: "due", decidingAttemptAt: null });
  expect(routeStatusFor({ drainLastAttemptAt: [], hasRunningRound: false, now })).toEqual({
    status: "due",
    decidingAttemptAt: null,
  });
  expect(
    routeStatusFor({ drainLastAttemptAt: [daysAgo(0), null], hasRunningRound: true, now }).status,
  ).toBe("beingWalked");
});
