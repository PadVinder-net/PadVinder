import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import {
  getTransectQueryKey,
  listDrainsQueryKey,
  listTransectsQueryKey,
} from "./generated/@tanstack/react-query.gen";
import { usePasskeyConfirmation } from "./passkey-confirmation";
import { createQueryClient } from "./query-client";
import {
  useStreetNetwork,
  useTransect,
  useTransectMap,
  useTransects,
  useUpdateTransect,
} from "./index";

vi.mock("./passkey-client", () => ({
  authenticateWithPasskey: vi.fn(async () => ({ ok: true })),
  createPasskey: vi.fn(async () => ({ ok: true })),
  passkeysSupported: vi.fn(() => true),
}));

const organizationId = "0192f3c0-0000-7000-8000-000000000001";
const transectId = "0192f3c0-0000-7000-8000-0000000000a1";

beforeEach(() => client.setConfig({ baseUrl: "http://localhost" }));
afterEach(() => {
  client.setConfig({ baseUrl: "", fetch: globalThis.fetch });
  vi.restoreAllMocks();
});

function summary(n: string) {
  return {
    id: `0192f3c0-0000-7000-8000-${n.padStart(12, "0")}`,
    name: `Traject ${n}`,
    kind: "drain",
    color: "#e6194b",
    active: true,
    workingGroup: { id: "g", name: "Noord" },
    drainCount: 2,
    lengthM: 400,
  };
}

function transect(name: string) {
  return {
    id: transectId,
    organizationId,
    workingGroup: { id: "g", name: "Noord" },
    kind: "drain",
    name,
    color: "#e6194b",
    active: true,
    lengthM: 400,
    line: { type: "LineString", coordinates: [] },
    waypoints: { type: "MultiPoint", coordinates: [] },
    drains: [],
    alongDrains: [],
    updatedAt: "2026-12-01T10:00:00.000000Z",
    mayEdit: true,
  };
}

function mock(answer: (request: Request, url: URL) => Response) {
  const requests: { method: string; url: URL }[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      requests.push({ method: request.method, url });
      return answer(request, url);
    },
  });
  return { requests };
}

function setup<T>(hook: () => T, queryClient: QueryClient = createQueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(hook, { wrapper }) };
}

test("useTransects pages with the cursor and sends search and group", async () => {
  const { requests } = mock((_request, url) =>
    url.searchParams.get("cursor") === "c1"
      ? Response.json({ transects: [summary("3")], nextCursor: null, matchingCount: 99 })
      : Response.json({
          transects: [summary("1"), summary("2")],
          nextCursor: "c1",
          matchingCount: 3,
        }),
  );
  const { result } = setup(() =>
    useTransects(organizationId, { search: "ron", workingGroupId: "g1" }),
  );
  await waitFor(() => expect(result.current.isPending).toBe(false));
  expect(requests[0]!.url.searchParams.get("search")).toBe("ron");
  expect(requests[0]!.url.searchParams.get("workingGroupId")).toBe("g1");
  expect(result.current.hasMore).toBe(true);
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.transects).toHaveLength(3));
  expect(requests.at(-1)!.url.searchParams.get("cursor")).toBe("c1");
  expect(result.current.hasMore).toBe(false);
  expect(result.current.matchingCount).toBe(3);
});

test("useTransectMap asks for active ones only when told", async () => {
  const { requests } = mock(() => Response.json({ transects: [] }));
  const { result } = setup(() => useTransectMap(organizationId, { status: "active" }));
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(requests[0]!.url.pathname).toBe(`/api/organizations/${organizationId}/transects/map`);
  expect(requests[0]!.url.searchParams.get("status")).toBe("active");
  const none = setup(() => useTransectMap(undefined, {}));
  expect(none.result.current.fetchStatus).toBe("idle");
});

test("saving puts the answer in the cache and refetches the lists and the drains", async () => {
  mock(() => Response.json(transect("Nieuw")));
  const saved = vi.fn();
  const { result, queryClient } = setup(() => useUpdateTransect({ onSaved: saved }));
  const lists = listTransectsQueryKey({ path: { organizationId } });
  const drains = listDrainsQueryKey({ path: { organizationId } });
  queryClient.setQueryData(lists, {});
  queryClient.setQueryData(drains, {});
  await act(async () => {
    await result.current.mutateAsync({
      transectId,
      body: { updatedAt: "2026-12-01T10:00:00.000000Z", name: "Nieuw" },
    });
  });
  expect(queryClient.getQueryData(getTransectQueryKey({ path: { transectId } }))).toMatchObject({
    name: "Nieuw",
  });
  expect(saved).toHaveBeenCalledOnce();
  expect(queryClient.getQueryState(lists)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(drains)?.isInvalidated).toBe(true);
});

test("an update that fails with passkey_required is sent again after the confirmation, once", async () => {
  let confirmed = false;
  let patches = 0;
  mock((request, url) => {
    if (url.pathname === "/api/me") return Response.json({ user: { hasPasskey: true } });
    if (request.method === "PATCH") {
      patches += 1;
      if (!confirmed) {
        return Response.json(
          { statusCode: 403, error: "Forbidden", message: "x", code: "passkey_required" },
          { status: 403 },
        );
      }
      return Response.json(transect("Nieuw"));
    }
    return Response.json({});
  });
  const { authenticateWithPasskey } = await import("./passkey-client");
  vi.mocked(authenticateWithPasskey).mockImplementation(async () => {
    confirmed = true;
    return { ok: true };
  });
  const saved = vi.fn();
  const { result } = setup(() => ({
    confirmation: usePasskeyConfirmation(),
    update: useUpdateTransect({ onSaved: saved }),
  }));
  act(() =>
    result.current.update.mutate({
      transectId,
      body: { updatedAt: "2026-12-01T10:00:00.000000Z", name: "Nieuw" },
    }),
  );
  await waitFor(() => expect(result.current.confirmation.open).toBe(true));
  await act(async () => result.current.confirmation.confirm());
  await waitFor(() => expect(result.current.update.isSuccess).toBe(true));
  expect(patches).toBe(2);
  expect(saved).toHaveBeenCalledOnce();
});

test.each([
  ["useTransect", () => useTransect(transectId)],
  ["useStreetNetwork", () => useStreetNetwork(organizationId)],
])(
  "%s does not retry a passkey_required answer",
  async (_name, hook: () => { isError: boolean }) => {
    const { requests } = mock(() =>
      Response.json(
        { statusCode: 403, error: "Forbidden", message: "x", code: "passkey_required" },
        { status: 403 },
      ),
    );
    const { result } = setup(hook);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(requests).toHaveLength(1);
  },
);
