import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { meFixture, requestsForReviewFixture } from "@padvinder/contracts/fixtures";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useAccessLiveUpdates } from "./access-live-updates";
import {
  getAppMapQueryKey,
  getMeQueryKey,
  getMembershipRequestQueryKey,
  getDrainQueryKey,
  getRoundQueryKey,
  getRunningRoundQueryKey,
  getOrganizationQueryKey,
  listDrainChecksInfiniteQueryKey,
  listDrainsQueryKey,
  getStreetNetworkQueryKey,
  listTransectsQueryKey,
  listManagedWorkingGroupsQueryKey,
  listOrganizationsQueryKey,
  listMembershipRequestsQueryKey,
  listReviewableMembershipRequestsQueryKey,
} from "./generated/@tanstack/react-query.gen";
import { FakeEventSource } from "./testing";

const latestSource = () => FakeEventSource.instances.at(-1)!;
const emit = (type: string, data: unknown) => latestSource().emit(type, JSON.stringify(data));

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const northId = requestsForReviewFixture[0]!.workingGroup.id;
const organizationId = requestsForReviewFixture[0]!.workingGroup.organization.id;
const southEastId = requestsForReviewFixture[2]!.workingGroup.id;
const northListKey = listMembershipRequestsQueryKey({ path: { workingGroupId: northId } });
const southEastListKey = listMembershipRequestsQueryKey({ path: { workingGroupId: southEastId } });
const reviewableKey = listReviewableMembershipRequestsQueryKey();
const managedKey = listManagedWorkingGroupsQueryKey();
const organizationsKey = listOrganizationsQueryKey();
const organizationKey = getOrganizationQueryKey({ path: { organizationId } });
const requestKey = getMembershipRequestQueryKey({ path: { id: requestsForReviewFixture[0]!.id } });

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(getMeQueryKey(), meFixture);
  queryClient.setQueryData(northListKey, { membershipRequests: [] });
  queryClient.setQueryData(southEastListKey, { membershipRequests: [] });
  queryClient.setQueryData(requestKey, requestsForReviewFixture[0]);
  queryClient.setQueryData(reviewableKey, { membershipRequests: [] });
  queryClient.setQueryData(managedKey, { workingGroups: [] });
  queryClient.setQueryData(organizationsKey, { organizations: [] });
  queryClient.setQueryData(organizationKey, null);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(() => useAccessLiveUpdates(), { wrapper }) };
}

const isInvalidated = (queryClient: QueryClient, queryKey: readonly unknown[]) =>
  queryClient.getQueryState(queryKey)?.isInvalidated;

test("access-changed refetches me", () => {
  const { queryClient } = setup();
  emit("access-changed", { type: "access-changed", userId: meFixture.user.id });
  expect(isInvalidated(queryClient, getMeQueryKey())).toBe(true);
});

test("membership-requests-changed refetches the requests of that working group", () => {
  const { queryClient } = setup();
  emit("membership-requests-changed", {
    type: "membership-requests-changed",
    workingGroupId: northId,
    organizationId,
  });
  expect(isInvalidated(queryClient, northListKey)).toBe(true);
  expect(isInvalidated(queryClient, requestKey)).toBe(true);
  expect(isInvalidated(queryClient, southEastListKey)).toBe(false);
  expect(isInvalidated(queryClient, getMeQueryKey())).toBe(false);
});

test("membership-requests-changed refetches the reviewer's list, whatever the working group", () => {
  const { queryClient } = setup();
  emit("membership-requests-changed", {
    type: "membership-requests-changed",
    workingGroupId: northId,
    organizationId,
  });
  expect(isInvalidated(queryClient, reviewableKey)).toBe(true);
  queryClient.setQueryData(reviewableKey, { membershipRequests: [] });
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, reviewableKey)).toBe(true);
});

test("a reopened stream refetches me and the request lists", () => {
  const { queryClient } = setup();
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, getMeQueryKey())).toBe(true);
  expect(isInvalidated(queryClient, northListKey)).toBe(true);
  expect(isInvalidated(queryClient, southEastListKey)).toBe(true);
  expect(isInvalidated(queryClient, requestKey)).toBe(true);
});

test("access-changed refetches the administration lists", () => {
  const { queryClient } = setup();
  emit("access-changed", { type: "access-changed", userId: meFixture.user.id });
  expect(isInvalidated(queryClient, managedKey)).toBe(true);
  expect(isInvalidated(queryClient, organizationsKey)).toBe(true);
  expect(isInvalidated(queryClient, organizationKey)).toBe(true);
});

test("membership-requests-changed and a reopened stream refetch the administration lists", () => {
  const { queryClient } = setup();
  emit("membership-requests-changed", {
    type: "membership-requests-changed",
    workingGroupId: northId,
    organizationId,
  });
  expect(isInvalidated(queryClient, managedKey)).toBe(true);
  queryClient.setQueryData(managedKey, { workingGroups: [] });
  expect(isInvalidated(queryClient, managedKey)).toBe(false);
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, managedKey)).toBe(true);
  expect(isInvalidated(queryClient, organizationsKey)).toBe(true);
});

test("a stream the server refuses refetches me, and is opened again later", () => {
  vi.useFakeTimers();
  try {
    const { queryClient } = setup();
    latestSource().fail(true);
    expect(isInvalidated(queryClient, getMeQueryKey())).toBe(true);
    expect(isInvalidated(queryClient, northListKey)).toBe(false);
    vi.advanceTimersByTime(5_000);
    expect(FakeEventSource.instances).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

test("unmounting closes the stream", () => {
  const { unmount } = setup();
  unmount();
  expect(latestSource().closed).toBe(true);
});

test("a drains-changed event refetches that organization's drains only", () => {
  const { queryClient } = setup();
  const otherId = "0192f3c0-0000-7000-8000-0000000000bb";
  const mine = listDrainsQueryKey({ path: { organizationId } });
  const theirs = listDrainsQueryKey({ path: { organizationId: otherId } });
  const drainKey = getDrainQueryKey({ path: { drainId: "0192f3c0-0000-7000-8000-0000000000cc" } });
  queryClient.setQueryData(mine, { drains: [] });
  queryClient.setQueryData(theirs, { drains: [] });
  queryClient.setQueryData(drainKey, { organizationId: otherId });
  emit("drains-changed", { type: "drains-changed", organizationId });
  expect(isInvalidated(queryClient, mine)).toBe(true);
  expect(isInvalidated(queryClient, theirs)).toBe(false);
  expect(isInvalidated(queryClient, drainKey)).toBe(false);
  expect(isInvalidated(queryClient, getMeQueryKey())).toBe(false);
});

test("a reopened stream refetches the drains", () => {
  const { queryClient } = setup();
  const key = listDrainsQueryKey({ path: { organizationId } });
  queryClient.setQueryData(key, { drains: [] });
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, key)).toBe(true);
});

test("a transects-changed event refetches that organization's transects and drains only", () => {
  const { queryClient } = setup();
  const otherId = "0192f3c0-0000-7000-8000-0000000000bb";
  const mine = listTransectsQueryKey({ path: { organizationId } });
  const theirs = listTransectsQueryKey({ path: { organizationId: otherId } });
  const drains = listDrainsQueryKey({ path: { organizationId } });
  const theirDrains = listDrainsQueryKey({ path: { organizationId: otherId } });
  for (const key of [mine, theirs, drains, theirDrains]) queryClient.setQueryData(key, {});
  emit("transects-changed", { type: "transects-changed", organizationId });
  expect(isInvalidated(queryClient, mine)).toBe(true);
  expect(isInvalidated(queryClient, drains)).toBe(true);
  expect(isInvalidated(queryClient, theirs)).toBe(false);
  expect(isInvalidated(queryClient, theirDrains)).toBe(false);
  expect(isInvalidated(queryClient, getMeQueryKey())).toBe(false);
});

test("a drains-changed event refetches the transects and the street network of that organization", () => {
  const { queryClient } = setup();
  const otherId = "0192f3c0-0000-7000-8000-0000000000bb";
  const transects = listTransectsQueryKey({ path: { organizationId } });
  const theirTransects = listTransectsQueryKey({ path: { organizationId: otherId } });
  const streets = getStreetNetworkQueryKey({ query: { organizationId } });
  const theirStreets = getStreetNetworkQueryKey({ query: { organizationId: otherId } });
  for (const key of [transects, theirTransects, streets, theirStreets]) {
    queryClient.setQueryData(key, {});
  }
  emit("drains-changed", { type: "drains-changed", organizationId });
  expect(isInvalidated(queryClient, transects)).toBe(true);
  expect(isInvalidated(queryClient, streets)).toBe(true);
  expect(isInvalidated(queryClient, theirTransects)).toBe(false);
  expect(isInvalidated(queryClient, theirStreets)).toBe(false);
});

test("a reopened stream refetches the transects", () => {
  const { queryClient } = setup();
  const key = listTransectsQueryKey({ path: { organizationId } });
  queryClient.setQueryData(key, {});
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, key)).toBe(true);
});

test.each([
  ["drains-changed", { type: "drains-changed", organizationId }],
  ["transects-changed", { type: "transects-changed", organizationId }],
  ["access-changed", { type: "access-changed", userId: meFixture.user.id }],
])("%s refetches the app map", (type, event) => {
  const { queryClient } = setup();
  queryClient.setQueryData(getAppMapQueryKey(), { organizations: [] });
  emit(type, event);
  expect(isInvalidated(queryClient, getAppMapQueryKey())).toBe(true);
});

test("a reopened stream refetches the app map", () => {
  const { queryClient } = setup();
  queryClient.setQueryData(getAppMapQueryKey(), { organizations: [] });
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, getAppMapQueryKey())).toBe(true);
});

test.each([
  ["rounds-changed", { type: "rounds-changed", organizationId, transectId: northId }],
  ["drain-checks-changed", { type: "drain-checks-changed", organizationId, drainId: northId }],
])(
  "%s refetches the app map, the rounds, and that organization's drains and transects",
  (type, event) => {
    const { queryClient } = setup();
    const otherId = "0192f3c0-0000-7000-8000-0000000000bb";
    const running = getRunningRoundQueryKey();
    const round = getRoundQueryKey({ path: { roundId: "0192f3c0-0000-7000-8000-0000000000dd" } });
    const drains = listDrainsQueryKey({ path: { organizationId } });
    const transects = listTransectsQueryKey({ path: { organizationId } });
    const theirDrains = listDrainsQueryKey({ path: { organizationId: otherId } });
    const theirTransects = listTransectsQueryKey({ path: { organizationId: otherId } });
    queryClient.setQueryData(getAppMapQueryKey(), { organizations: [] });
    for (const key of [running, round, drains, transects, theirDrains, theirTransects]) {
      queryClient.setQueryData(key, {});
    }
    emit(type, event);
    expect(isInvalidated(queryClient, getAppMapQueryKey())).toBe(true);
    expect(isInvalidated(queryClient, running)).toBe(true);
    expect(isInvalidated(queryClient, round)).toBe(true);
    expect(isInvalidated(queryClient, drains)).toBe(true);
    expect(isInvalidated(queryClient, transects)).toBe(true);
    expect(isInvalidated(queryClient, theirDrains)).toBe(false);
    expect(isInvalidated(queryClient, theirTransects)).toBe(false);
    expect(isInvalidated(queryClient, getMeQueryKey())).toBe(false);
  },
);

test("a reopened stream refetches the rounds", () => {
  const { queryClient } = setup();
  const running = getRunningRoundQueryKey();
  queryClient.setQueryData(running, { round: null });
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, running)).toBe(true);
});

test("drain-checks-changed refetches the drain's checks", () => {
  const { queryClient } = setup();
  const drainId = "0192f3c0-0000-7000-8000-0000000000cc";
  const mine = listDrainChecksInfiniteQueryKey({ path: { drainId }, query: { season: 2027 } });
  const other = listDrainChecksInfiniteQueryKey({
    path: { drainId: "0192f3c0-0000-7000-8000-0000000000ee" },
    query: { season: 2027 },
  });
  const page = { pages: [{ season: 2027, checks: [], nextCursor: null }], pageParams: [] };
  queryClient.setQueryData(mine, page);
  queryClient.setQueryData(other, page);
  emit("drain-checks-changed", { type: "drain-checks-changed", organizationId, drainId });
  expect(isInvalidated(queryClient, mine)).toBe(true);
  expect(isInvalidated(queryClient, other)).toBe(false);
});

test("a reopened stream refetches every drain's checks", () => {
  const { queryClient } = setup();
  const key = listDrainChecksInfiniteQueryKey({
    path: { drainId: "0192f3c0-0000-7000-8000-0000000000cc" },
    query: { season: 2026 },
  });
  queryClient.setQueryData(key, {
    pages: [{ season: 2026, checks: [], nextCursor: null }],
    pageParams: [],
  });
  latestSource().onopen?.();
  expect(isInvalidated(queryClient, key)).toBe(true);
});
