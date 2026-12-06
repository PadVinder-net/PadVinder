import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, expect, test } from "vitest";
import { forgetMapSelection, useMapSelection } from "./use-map-selection";

const drainId = "01a3f1c0-5a10-7b01-9c01-0a1b2c3d4f01";
const transectId = "01a3f1c0-5a10-7a01-8b01-0a1b2c3d4e01";

beforeEach(() => forgetMapSelection());

function setup(path: string) {
  let selection!: ReturnType<typeof useMapSelection>;
  function Probe() {
    selection = useMapSelection();
    return null;
  }
  const router = createMemoryRouter(
    [
      { path: "/map", element: <Probe /> },
      { path: "/", element: null },
    ],
    {
      initialEntries: ["/", path],
      initialIndex: 1,
    },
  );
  render(<RouterProvider router={router} />);
  return { router, current: () => selection };
}

test("open pushes the first sheet and replaces the next; close goes back or replaces", async () => {
  const { router, current } = setup("/map");
  expect(current().selected).toBeNull();

  await act(async () => current().open({ kind: "drain", id: drainId }));
  expect(router.state.historyAction).toBe("PUSH");
  expect(router.state.location.search).toBe(`?drain=${drainId}`);
  expect(current().selected).toEqual({ kind: "drain", id: drainId });

  // Moving to another sheet replaces the entry, so back still closes the sheet.
  await act(async () => current().open({ kind: "transect", id: transectId }));
  expect(router.state.historyAction).toBe("REPLACE");
  expect(router.state.location.search).toBe(`?transect=${transectId}`);
  expect(current().selected).toEqual({ kind: "transect", id: transectId });

  // The entry was pushed by a tap: closing goes back to the map without a sheet.
  await act(async () => current().close());
  expect(router.state.historyAction).toBe("POP");
  expect(router.state.location.pathname).toBe("/map");
  expect(router.state.location.search).toBe("");
  expect(current().selected).toBeNull();
});

test("a shared link's sheet closes by replacing, so back does not leave the app", async () => {
  const { router, current } = setup(`/map?drain=${drainId}`);
  expect(current().selected).toEqual({ kind: "drain", id: drainId });

  // A sheet is open already: moving to a route replaces, and stays a shared link's entry.
  await act(async () => current().open({ kind: "transect", id: transectId }));
  expect(router.state.historyAction).toBe("REPLACE");

  await act(async () => current().close());
  expect(router.state.historyAction).toBe("REPLACE");
  expect(router.state.location.pathname).toBe("/map");
  expect(router.state.location.search).toBe("");
});

test("close with replace never goes back, also for a pushed sheet", async () => {
  const { router, current } = setup("/map");
  await act(async () => current().open({ kind: "drain", id: drainId }));
  await act(async () => current().close({ replace: true }));
  expect(router.state.historyAction).toBe("REPLACE");
  expect(router.state.location.pathname).toBe("/map");
  expect(router.state.location.search).toBe("");
});

test("switching tabs and back keeps the open sheet, in place", async () => {
  const { router, current } = setup("/map");
  await act(async () => current().open({ kind: "drain", id: drainId }));

  await act(async () => router.navigate("/"));
  await act(async () => router.navigate("/map"));
  expect(router.state.historyAction).toBe("REPLACE");
  expect(router.state.location.search).toBe(`?drain=${drainId}`);
  expect(current().selected).toEqual({ kind: "drain", id: drainId });

  // Restored in place: closing removes the parameter instead of going back to the other tab.
  await act(async () => current().close());
  expect(router.state.location.pathname).toBe("/map");
  expect(router.state.location.search).toBe("");
});

test("a sheet closed before leaving stays closed when coming back", async () => {
  const { router, current } = setup("/map");
  await act(async () => current().open({ kind: "transect", id: transectId }));
  await act(async () => current().close());

  await act(async () => router.navigate("/"));
  await act(async () => router.navigate("/map"));
  expect(router.state.location.search).toBe("");
  expect(current().selected).toBeNull();
});

test("a link with a selection wins over the remembered one", async () => {
  const { router, current } = setup(`/map?drain=${drainId}`);
  await act(async () => router.navigate("/"));
  await act(async () => router.navigate(`/map?transect=${transectId}`));
  expect(current().selected).toEqual({ kind: "transect", id: transectId });
});

test("nothing is restored after forgetting, as on logging out", async () => {
  const { router, current } = setup(`/map?drain=${drainId}`);
  await act(async () => router.navigate("/"));
  forgetMapSelection();
  await act(async () => router.navigate("/map"));
  expect(current().selected).toBeNull();
});
