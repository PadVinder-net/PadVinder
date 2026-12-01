import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import { getDrainImportQueryKey, listDrainsQueryKey } from "./generated/@tanstack/react-query.gen";
import { apiErrorIssues, useApplyDrainImport, useDrainImport, useUploadDrainImport } from "./index";
import { createTestQueryClient } from "./testing";

const organizationId = "0192f3c0-0000-7000-8000-000000000001";
const importId = "0192f3c0-0000-7000-8000-0000000000aa";

beforeEach(() => client.setConfig({ baseUrl: "http://localhost" }));
afterEach(() => {
  vi.useRealTimers();
  client.setConfig({ baseUrl: "", fetch: globalThis.fetch });
});

const drainImport = (status: string) => ({
  id: importId,
  organizationId,
  fileName: "putten.geojson",
  rowCount: 2,
  srid: 28992,
  sridSource: "form",
  status,
  stage: status === "preparing" ? "fetching_streets" : null,
  createdAt: "2026-12-01T10:00:00+01:00",
  readyAt: null,
  appliedAt: status === "applied" ? "2026-12-01T10:05:00+01:00" : null,
  counts: null,
});

function mockApi(answer: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      return answer(request);
    },
  });
  return { requests };
}

function setup<T>(hook: () => T) {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(hook, { wrapper }) };
}

test("useUploadDrainImport sends srid before the file and returns the import", async () => {
  // Read the form from `init`: jsdom's File does not survive a round trip through a Request.
  const sent: { url: string; init?: RequestInit }[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      sent.push({ url: String(input), init });
      return Response.json(drainImport("preparing"), { status: 201 });
    },
  });
  const { result } = setup(() => useUploadDrainImport());
  const file = new File(["{}"], "putten.geojson", { type: "application/geo+json" });
  let created: unknown;
  await act(async () => {
    created = await result.current.mutateAsync({ organizationId, file, srid: 28992 });
  });
  expect(created).toMatchObject({ id: importId, status: "preparing" });
  expect(sent[0]?.init?.method).toBe("POST");
  expect(sent[0]?.init?.credentials).toBe("include");
  expect(sent[0]?.url).toBe(`http://localhost/api/organizations/${organizationId}/drain-imports`);
  const form = sent[0]?.init?.body as FormData;
  expect([...form.keys()]).toEqual(["srid", "file"]);
  expect(form.get("srid")).toBe("28992");
  expect((form.get("file") as File).name).toBe("putten.geojson");
});

test("a refused upload throws the error body with its issues and codes", async () => {
  mockApi(() =>
    Response.json(
      {
        statusCode: 400,
        error: "Bad Request",
        message: "x",
        code: "invalid_drain_file",
        issues: [{ path: "features.0", message: "no id", code: "missing_id" }],
      },
      { status: 400 },
    ),
  );
  const { result } = setup(() => useUploadDrainImport());
  const file = new File(["{}"], "putten.geojson");
  await act(async () => {
    await result.current.mutateAsync({ organizationId, file }).catch(() => {});
  });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(apiErrorIssues(result.current.error)[0]?.code).toBe("missing_id");
});

test("useDrainImport polls while preparing and stops when ready", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let status = "preparing";
  const { requests } = mockApi(() => Response.json(drainImport(status)));
  const { result } = setup(() => useDrainImport(importId));
  await waitFor(() => expect(result.current.data?.status).toBe("preparing"));
  expect(requests).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1900);
  expect(requests).toHaveLength(1);
  status = "ready";
  await vi.advanceTimersByTimeAsync(200);
  await waitFor(() => expect(result.current.data?.status).toBe("ready"));
  expect(requests).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(requests).toHaveLength(2);
});

test("applying puts the applied import in the cache and refetches the drains", async () => {
  const { requests } = mockApi((request) =>
    new URL(request.url).pathname.endsWith("/apply")
      ? Response.json(drainImport("applied"))
      : Response.json({ drains: [], nextCursor: null, matchingCount: 0, organizationCount: 0 }),
  );
  const onApplied = vi.fn();
  const { result, queryClient } = setup(() => useApplyDrainImport({ onApplied }));
  const listKey = listDrainsQueryKey({ path: { organizationId } });
  queryClient.setQueryData(listKey, { drains: [] });
  // An observer keeps the list "active", so invalidation refetches it.
  queryClient
    .getQueryCache()
    .find({ queryKey: listKey })
    ?.setState({ data: { drains: [] } });
  await act(async () => {
    await result.current.mutateAsync(importId);
  });
  expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ status: "applied" }));
  expect(
    queryClient.getQueryData<{ status: string }>(
      getDrainImportQueryKey({ path: { drainImportId: importId } }),
    )?.status,
  ).toBe("applied");
  expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(requests.some((r) => new URL(r.url).pathname.endsWith("/apply"))).toBe(true);
});
