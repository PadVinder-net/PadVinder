import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { client } from "./generated/client.gen";
import { apiErrorCode, useDownloadDrains, useDrains } from "./index";
import { createTestQueryClient } from "./testing";

const organizationId = "0192f3c0-0000-7000-8000-000000000001";

beforeEach(() => client.setConfig({ baseUrl: "http://localhost" }));
afterEach(() => {
  client.setConfig({ baseUrl: "", fetch: globalThis.fetch });
  vi.restoreAllMocks();
});

function drain(municipalId: string) {
  return {
    id: `0192f3c0-0000-7000-8000-${municipalId.padStart(12, "0")}`,
    organizationId,
    municipalId,
    type: null,
    street: null,
    houseNumber: null,
    location: { longitude: 5.1, latitude: 52.0 },
    distanceToStreetM: null,
    farFromStreet: false,
    transects: [],
  };
}

function mockDrains(answer: (url: URL) => Response) {
  const urls: URL[] = [];
  client.setConfig({
    fetch: async (input: Request | string | URL, init?: RequestInit) => {
      const url = new URL(new Request(input, init).url);
      urls.push(url);
      return answer(url);
    },
  });
  return { urls };
}

function setup<T, P>(hook: (props: P) => T, initialProps: P) {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(hook, { wrapper, initialProps });
}

const pages = (url: URL) =>
  url.searchParams.get("cursor") === "c1"
    ? Response.json({
        drains: [drain("3")],
        nextCursor: null,
        matchingCount: 99,
        organizationCount: 99,
      })
    : Response.json({
        drains: [drain("1"), drain("2")],
        nextCursor: "c1",
        matchingCount: 3,
        organizationCount: 10,
      });

test("useDrains pages with the cursor and keeps the counts of the first page", async () => {
  const { urls } = mockDrains(pages);
  const { result } = setup(() => useDrains(organizationId, { filter: "all" }), undefined);
  await waitFor(() => expect(result.current.isPending).toBe(false));
  expect(result.current.hasMore).toBe(true);
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.drains).toHaveLength(3));
  expect(urls.at(-1)?.searchParams.get("cursor")).toBe("c1");
  expect(result.current.hasMore).toBe(false);
  expect(result.current.matchingCount).toBe(3);
  expect(result.current.organizationCount).toBe(10);
});

test("a changed search starts at the first page", async () => {
  const { urls } = mockDrains(pages);
  const { result, rerender } = setup(
    ({ search }: { search: string }) => useDrains(organizationId, { search, filter: "all" }),
    { search: "" },
  );
  await waitFor(() => expect(result.current.isPending).toBe(false));
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.drains).toHaveLength(3));
  rerender({ search: "P-1" });
  await waitFor(() => expect(urls.at(-1)?.searchParams.get("search")).toBe("P-1"));
  expect(urls.at(-1)?.searchParams.get("cursor")).toBeNull();
  await waitFor(() => expect(result.current.drains).toHaveLength(2));
});

test("useDownloadDrains throws the error body of a 403 passkey_required", async () => {
  const body = { statusCode: 403, error: "Forbidden", message: "x", code: "passkey_required" };
  mockDrains(() => Response.json(body, { status: 403 }));
  const { result } = setup(() => useDownloadDrains(), undefined);
  await act(async () => {
    await result.current.mutateAsync(organizationId).catch(() => {});
  });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(apiErrorCode(result.current.error)).toBe("passkey_required");
});

test("useDownloadDrains saves the CSV under the name the server gave", async () => {
  const { urls } = mockDrains(
    () =>
      new Response("id\n1\n", {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": 'attachment; filename="putten-voorbeeldstad-2026-12-01.csv"',
        },
      }),
  );
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  const clicked: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this.download);
  });
  const { result } = setup(() => useDownloadDrains(), undefined);
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    await act(async () => {
      await result.current.mutateAsync(organizationId);
    });
    expect(urls[0]?.pathname).toBe(`/api/organizations/${organizationId}/drains/download`);
    expect(clicked).toEqual(["putten-voorbeeldstad-2026-12-01.csv"]);
    // Not right after the click: Safari can cancel the download.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x");
  } finally {
    vi.useRealTimers();
  }
});
