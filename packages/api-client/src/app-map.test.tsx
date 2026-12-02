import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import { refetchAppMap, useAppMap } from "./index";
import { createTestQueryClient } from "./testing";

beforeEach(() => client.setConfig({ baseUrl: "http://localhost" }));
afterEach(() => {
  client.setConfig({ baseUrl: "", fetch: globalThis.fetch });
  vi.restoreAllMocks();
});

function mockApi() {
  const urls: string[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      const url = new URL(new Request(input, init).url);
      urls.push(url.pathname);
      return Response.json(url.pathname === "/api/map" ? { organizations: [] } : { drains: [] });
    },
  });
  return urls;
}

test("useAppMap loads the map and refetches on mount", async () => {
  const urls = mockApi();
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const first = renderHook(() => useAppMap(), { wrapper });
  await waitFor(() => expect(first.result.current.data).toEqual({ organizations: [] }));
  first.unmount();
  const second = renderHook(() => useAppMap(), { wrapper });
  await waitFor(() => expect(urls.filter((u) => u === "/api/map")).toHaveLength(2));
  expect(second.result.current.data).toEqual({ organizations: [] });
});

test("refetchAppMap refetches the app map and leaves other queries alone", async () => {
  const urls = mockApi();
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const map = renderHook(() => useAppMap(), { wrapper });
  // A query that is not the app map.
  await queryClient.fetchQuery({
    queryKey: [{ _id: "listDrains", path: { organizationId: "x" } }],
    queryFn: async () =>
      (await client.getConfig().fetch!(new Request("http://localhost/api/other"))).json(),
  });
  await waitFor(() => expect(map.result.current.data).toBeDefined());
  const mapCalls = () => urls.filter((u) => u === "/api/map").length;
  const before = { map: mapCalls(), other: urls.filter((u) => u === "/api/other").length };
  await refetchAppMap(queryClient);
  await waitFor(() => expect(mapCalls()).toBe(before.map + 1));
  expect(urls.filter((u) => u === "/api/other")).toHaveLength(before.other);
});
