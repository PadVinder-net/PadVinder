import { appMapFixture, appMapTwoOrganizationsFixture } from "@padvinder/contracts/fixtures";
import type { AppMap } from "@padvinder/contracts";
import { expect, test } from "vitest";
import {
  emptyStateOf,
  findDrain,
  findTransect,
  mapDrainsOf,
  mapTransectsOf,
  startBounds,
} from "./map-data";

const org = appMapFixture.organizations[0]!;
const drains = org.drains;

test("a drain on a shown route takes the color of the first shown route by name; others are white", () => {
  const mapped = mapDrainsOf(appMapFixture);
  expect(mapped).toHaveLength(6);
  expect(mapped[0]).toEqual({
    id: drains[0]!.id,
    position: { longitude: 5.1705, latitude: 52.0305 },
    variant: "plain",
    color: "#1e88e5",
  });
  expect(mapped[1]!.color).toBe("#1e88e5");
  expect(mapped[3]!.color).toBe("#8e24aa");
  expect(mapped[5]!.color).toBeNull();
  expect(mapped.some((d) => "farFromStreet" in d)).toBe(false);
});

test("a drain on another group's route only is white", () => {
  const only = {
    ...drains[1]!,
    transects: drains[1]!.transects.filter((t) => !t.shown),
  };
  const map: AppMap = { organizations: [{ ...org, drains: [only] }] };
  expect(mapDrainsOf(map)[0]!.color).toBeNull();
});

test("the first shown route by name wins over an earlier hidden one", () => {
  const [a, b] = [drains[1]!.transects[1]!, drains[1]!.transects[0]!];
  const map: AppMap = {
    organizations: [{ ...org, drains: [{ ...drains[1]!, transects: [a, b] }] }],
  };
  expect(mapDrainsOf(map)[0]!.color).toBe("#1e88e5");
});

test("the empty state is noDrains without drains, noRoutes without routes, else none", () => {
  expect(emptyStateOf({ organizations: [] })).toBe("noDrains");
  expect(emptyStateOf({ organizations: [{ ...org, drains: [], transects: [] }] })).toBe("noDrains");
  expect(emptyStateOf({ organizations: [{ ...org, transects: [] }] })).toBe("noRoutes");
  expect(emptyStateOf(appMapFixture)).toBeNull();
});

test("the map starts at the routes, or at the drains without routes", () => {
  const routes = startBounds(appMapFixture);
  expect(routes).toEqual([5.1695, 52.03, 5.181, 52.0346]);
  const withoutRoutes = startBounds({ organizations: [{ ...org, transects: [] }] });
  expect(withoutRoutes).toEqual([5.1705, 52.0305, 5.1802, 52.0342]);
});

test("both organizations' drains and routes are drawn", () => {
  expect(mapDrainsOf(appMapTwoOrganizationsFixture)).toHaveLength(7);
  expect(mapTransectsOf(appMapTwoOrganizationsFixture)).toHaveLength(2);
  const t = mapTransectsOf(appMapFixture)[0]!;
  expect(t.line).toEqual(org.transects[0]!.line.coordinates);
  expect(t.color).toBe("#1e88e5");
});

test("findDrain and findTransect return the item with its organization, or null", () => {
  const two = appMapTwoOrganizationsFixture;
  const fd = two.organizations[1]!.drains[0]!;
  expect(findDrain(two, fd.id)?.organization.name).toBe("Paddenwerkgroep Fictiefdorp");
  expect(findDrain(two, drains[0]!.id)?.drain.municipalId).toBe("VBS-001");
  expect(findDrain(two, "nope")).toBeNull();
  expect(findTransect(two, org.transects[1]!.id)?.transect.name).toBe("Stationsroute");
  expect(findTransect(two, "nope")).toBeNull();
});
