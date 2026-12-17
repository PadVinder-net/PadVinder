import { client } from "@padvinder/api-client";
import { mockFetch } from "@padvinder/api-client/testing";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { registerMaintenanceInterceptor } from "../lib/maintenance-interceptor";
import {
  MAINTENANCE_RECHECK_MS,
  reportServerAnswer,
  useMaintenance,
  useMaintenanceRecheck,
} from "./use-maintenance";

afterEach(() => reportServerAnswer(200, null));

test("a maintenance answer sets it", () => {
  const { result } = renderHook(() => useMaintenance());
  expect(result.current).toBe(false);
  act(() => reportServerAnswer(503, "maintenance"));
  expect(result.current).toBe(true);
});

test("any other answer clears it", () => {
  const { result } = renderHook(() => useMaintenance());
  act(() => reportServerAnswer(503, "maintenance"));
  act(() => reportServerAnswer(409, "conflict"));
  expect(result.current).toBe(false);
});

test("plain 503 is not maintenance", () => {
  const { result } = renderHook(() => useMaintenance());
  act(() => reportServerAnswer(503, null));
  expect(result.current).toBe(false);
});

function renderWithRecheck() {
  return renderHook(() => {
    const maintenance = useMaintenance();
    useMaintenanceRecheck(maintenance);
    return maintenance;
  });
}

test("in maintenance it asks the server again after 30 seconds, and a 200 clears it", async () => {
  vi.useFakeTimers();
  const interceptors = client.interceptors.response;
  const before = new Set(interceptors.fns);
  registerMaintenanceInterceptor(client);
  try {
    const { calls } = mockFetch({ "/api/version": { minimumAppVersion: "2027.0.0" } });
    const { result } = renderWithRecheck();
    act(() => reportServerAnswer(503, "maintenance"));
    await act(() => vi.advanceTimersByTimeAsync(MAINTENANCE_RECHECK_MS - 1));
    expect(calls).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await vi.waitFor(() => expect(result.current).toBe(false));
    expect(calls).toEqual(["/api/version"]);
  } finally {
    for (const fn of interceptors.fns) if (fn && !before.has(fn)) interceptors.eject(fn);
    vi.useRealTimers();
  }
});

test("without maintenance it asks nothing", async () => {
  vi.useFakeTimers();
  try {
    const { calls } = mockFetch({});
    renderWithRecheck();
    await act(() => vi.advanceTimersByTimeAsync(MAINTENANCE_RECHECK_MS * 3));
    expect(calls).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
