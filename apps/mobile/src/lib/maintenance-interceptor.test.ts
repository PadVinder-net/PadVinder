import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { reportServerAnswer, useMaintenance } from "../hooks/use-maintenance";
import { registerMaintenanceInterceptor } from "./maintenance-interceptor";

afterEach(() => reportServerAnswer(200, null));

const maintenanceBody = {
  statusCode: 503,
  error: "Service Unavailable",
  message: "PadVinder is in maintenance.",
  code: "maintenance",
};

function interceptor() {
  let registered: ((response: Response) => Response | Promise<Response>) | undefined;
  registerMaintenanceInterceptor({
    interceptors: {
      response: {
        use(fn) {
          registered = fn;
        },
      },
    },
  });
  return registered!;
}

test("a 503 with the maintenance JSON sets it, and the body stays readable", async () => {
  const intercept = interceptor();
  const { result } = renderHook(() => useMaintenance());
  const response = await act(() => intercept(Response.json(maintenanceBody, { status: 503 })));
  expect(result.current).toBe(true);
  expect(await response.json()).toEqual(maintenanceBody);
});

test("a 503 with an HTML body is not maintenance and does not throw", async () => {
  const intercept = interceptor();
  const { result } = renderHook(() => useMaintenance());
  const response = await act(() =>
    intercept(
      new Response("<html>Proxy error</html>", {
        status: 503,
        headers: { "content-type": "text/html" },
      }),
    ),
  );
  expect(result.current).toBe(false);
  expect(await response.text()).toBe("<html>Proxy error</html>");
});

test("a 200 clears it", async () => {
  const intercept = interceptor();
  const { result } = renderHook(() => useMaintenance());
  act(() => reportServerAnswer(503, "maintenance"));
  await act(() => intercept(Response.json({ ok: true })));
  expect(result.current).toBe(false);
});
