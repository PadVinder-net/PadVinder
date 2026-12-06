import { createTestQueryClient } from "@padvinder/api-client/testing";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, type InitialEntry } from "react-router";
import { AuthGate } from "../auth/auth-gate";
import { appBasename, buildRoutes, routes } from "../router";

/**
 * Renders the whole app as `main.tsx` does, at `path` (with the /app/ basename): the gate around
 * the router. Test files mock `../hooks/use-service-worker` themselves (vi.mock is per file).
 */
export function renderApp(path: string, client = createTestQueryClient()) {
  const router = createMemoryRouter(routes, { basename: appBasename, initialEntries: [path] });
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <AuthGate>
        <RouterProvider router={router} />
      </AuthGate>
    </QueryClientProvider>,
  );
  return { client, router, unmount };
}

/** An error body of our API. */
/** An error answer of our API; `extra` adds keys, such as the `blockers` of a blocked deletion. */
export function errorResponse(status: number, code: string, extra: Record<string, unknown> = {}) {
  return Response.json(
    { statusCode: status, error: "Error", message: "x", code, ...extra },
    { status },
  );
}

export const notLoggedIn = () => errorResponse(401, "not_logged_in");

/**
 * Renders the route table without the gate, at the last of `entries` (paths without the
 * basename, or locations with their state), so a test controls the history behind the screen.
 */
export function renderRoutes(entries: InitialEntry[], client = createTestQueryClient()) {
  const router = createMemoryRouter(buildRoutes({ dev: false }), {
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}
