import type { AppMap, AppMapTransect } from "@padvinder/contracts";
import { appMapFixture, appMapTransectsFixture, meFixture } from "@padvinder/contracts/fixtures";
import { expect, test } from "vitest";
import { tonightRoutes } from "./tonight-routes";

const [firstRoute, otherGroupRoute] = appMapTransectsFixture as [AppMapTransect, AppMapTransect];
const ownGroup = meFixture.memberships[0]!.workingGroup;
const noord: AppMapTransect = {
  ...firstRoute,
  workingGroup: { id: ownGroup.id, name: ownGroup.name },
};
const zuid: AppMapTransect = otherGroupRoute;

function mapOf(...transects: AppMapTransect[]): AppMap {
  return { organizations: [{ ...appMapFixture.organizations[0]!, transects }] };
}

const route = (name: string, status: AppMapTransect["checkStatus"]["status"]): AppMapTransect => ({
  ...noord,
  id: `id-${name}`,
  name,
  checkStatus: { status, decidingAttemptAt: null },
});

test("sorts by status, then by name", () => {
  const map = mapOf(
    route("Zeeweg", "recentlyChecked"),
    route("Beek", "canRecheck"),
    route("Dijk", "beingWalked"),
    route("Åkerweg", "due"),
    route("Esdoorn", "due"),
    route("Acacia", "due"),
  );
  expect(tonightRoutes(map, meFixture).map((r) => r.name)).toEqual([
    "Acacia",
    "Åkerweg",
    "Esdoorn",
    "Dijk",
    "Beek",
    "Zeeweg",
  ]);
});

test("only drain routes of the person's own working groups, also for an organization admin", () => {
  const admin = {
    ...meFixture,
    organizationAdminOf: [{ id: appMapFixture.organizations[0]!.id, name: "Org" }],
  };
  const regular: AppMapTransect = { ...noord, id: "regular", kind: "regular" };
  const result = tonightRoutes(mapOf(noord, zuid, regular), admin);
  expect(result.map((r) => r.id)).toEqual([noord.id]);
});

test("a person without memberships has no routes", () => {
  expect(tonightRoutes(mapOf(noord), { ...meFixture, memberships: [] })).toEqual([]);
});
