import type {
  ManagedWorkingGroup,
  MeResponse,
  StreetNetwork,
  Transect,
} from "@padvinder/contracts";
import { coordinatorMeFixture, managedWorkingGroupsFixture } from "@padvinder/contracts/fixtures";
import {
  transectDrainsNotAlongMessage,
  transectNameMissingMessage,
  transectTooFewPointsMessage,
} from "@padvinder/ui";
import type { MapPosition } from "@padvinder/ui/map";
import { act, renderHook } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import {
  DRAINS,
  lineDrains,
  organizationId,
  POINTS,
  streetNetworkFixture,
  transectDrain,
  transectFixture,
} from "../testing/transect-fixtures";
import { transectGroupChoices, useTransectDraft } from "./use-transect-draft";

vi.mock("@padvinder/ui/map", async () => {
  const actual = await vi.importActual<typeof import("@padvinder/ui/map")>("@padvinder/ui/map");
  const { useFakeRouteEditor } = await import("../testing/fake-route-editor");
  return { ...actual, useRouteEditor: useFakeRouteEditor };
});

const network = streetNetworkFixture as StreetNetwork;

function renderDraft(transect?: Transect, withNetwork = true) {
  return renderHook(() =>
    useTransectDraft({
      transect,
      organizationId,
      drains: lineDrains,
      network: withNetwork ? network : undefined,
      defaultWorkingGroupId: "g",
    }),
  );
}

type Draft = ReturnType<typeof renderDraft>["result"];
const click = (result: Draft, point: MapPosition) =>
  act(() => result.current.editor.addPoint(point, 1));
const onIds = (result: Draft) => result.current.lists.onTransect.map((drain) => drain.id);
const alongIds = (result: Draft) => result.current.lists.alongNotOn.map((drain) => drain.id);

test("the line passing a drain adds it; undo takes it off again", () => {
  const { result } = renderDraft();
  click(result, POINTS.A);
  click(result, POINTS.B);
  expect(onIds(result)).toEqual([DRAINS.d1.id]);
  click(result, POINTS.C);
  expect(onIds(result)).toEqual([DRAINS.d1.id, DRAINS.d2.id]);
  expect(result.current.dirty).toBe(true);

  act(() => result.current.editor.undo());
  expect(onIds(result)).toEqual([DRAINS.d1.id]);
  act(() => result.current.editor.undo());
  expect(onIds(result)).toEqual([]);
  expect(alongIds(result)).toEqual([]);
});

test("a drain taken off with ✕ moves to the along list and stays off", () => {
  const { result } = renderDraft();
  click(result, POINTS.A);
  click(result, POINTS.B);
  act(() => result.current.remove(DRAINS.d1.id));
  expect(onIds(result)).toEqual([]);
  expect(alongIds(result)).toEqual([DRAINS.d1.id]);

  // A further leg leaves it off; d2, which the new leg passes, joins.
  click(result, POINTS.C);
  expect(onIds(result)).toEqual([DRAINS.d2.id]);
  expect(alongIds(result)).toEqual([DRAINS.d1.id]);
  // Undoing that leg does not bring it back either.
  act(() => result.current.editor.undo());
  expect(onIds(result)).toEqual([]);

  act(() => result.current.add(DRAINS.d1.id));
  expect(onIds(result)).toEqual([DRAINS.d1.id]);
  expect(alongIds(result)).toEqual([]);
});

test("check refuses an empty name, fewer than two points, and a marked drain, in that order", () => {
  const { result } = renderDraft();
  expect(result.current.check()).toBe(transectNameMissingMessage);
  act(() => result.current.setName("  "));
  expect(result.current.check()).toBe(transectNameMissingMessage);
  act(() => result.current.setName("Rondje"));
  expect(result.current.check()).toBe(transectTooFewPointsMessage);
  click(result, POINTS.A);
  expect(result.current.check()).toBe(transectTooFewPointsMessage);
  click(result, POINTS.B);
  expect(result.current.check()).toBeNull();

  // d3 is on the saved transect but no longer along its line (an import moved it).
  const marked = renderDraft(
    transectFixture({ drains: [transectDrain(DRAINS.d1, 1), transectDrain(DRAINS.d3, 2, false)] }),
  ).result;
  expect(marked.current.check()).toBe(transectDrainsNotAlongMessage);
  act(() => marked.current.remove(DRAINS.d3.id));
  expect(marked.current.check()).toBeNull();
});

test("a saved transect starts unchanged, also while the street network has not loaded", () => {
  for (const withNetwork of [true, false]) {
    const { result } = renderDraft(transectFixture(), withNetwork);
    expect(result.current.name).toBe("Rondje Noord");
    expect(onIds(result)).toEqual([DRAINS.d1.id]);
    expect(result.current.dirty).toBe(false);
    expect(result.current.routeChanged).toBe(false);
    act(() => result.current.setActive(false));
    expect(result.current.dirty).toBe(true);
    expect(result.current.routeChanged).toBe(false);
  }
});

test("transectGroupChoices: an admin gets every active group of the organization, a coordinator only theirs plus the current one", () => {
  const other: ManagedWorkingGroup = {
    ...managedWorkingGroupsFixture[0]!,
    id: "0192f3c0-0000-7000-8000-0000000000b9",
    name: "Achterland",
  };
  const inactive: ManagedWorkingGroup = { ...other, id: "inactive", name: "Oud", active: false };
  const managed = [...managedWorkingGroupsFixture, other, inactive];
  const admin: MeResponse = {
    ...coordinatorMeFixture,
    memberships: [],
    organizationAdminOf: [{ id: organizationId, name: "Paddentrek Voorbeeldstad" }],
  };
  expect(transectGroupChoices(admin, managed, organizationId).map((g) => g.name)).toEqual([
    "Achterland",
    "Noord",
    "Zuid-Oost",
  ]);
  expect(
    transectGroupChoices(admin, managed, organizationId, "inactive").map((g) => g.name),
  ).toEqual(["Achterland", "Noord", "Oud", "Zuid-Oost"]);

  expect(transectGroupChoices(coordinatorMeFixture, managed, organizationId)).toEqual([
    { id: coordinatorMeFixture.memberships[0]!.workingGroup.id, name: "Noord" },
  ]);
  expect(
    transectGroupChoices(coordinatorMeFixture, managed, organizationId, other.id).map(
      (g) => g.name,
    ),
  ).toEqual(["Achterland", "Noord"]);
  // A volunteer coordinates nothing.
  const volunteer: MeResponse = {
    ...coordinatorMeFixture,
    memberships: [{ ...coordinatorMeFixture.memberships[0]!, isCoordinator: false }],
  };
  expect(transectGroupChoices(volunteer, managed, organizationId)).toEqual([]);
});
