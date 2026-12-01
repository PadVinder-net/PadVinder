import type { MeResponse } from "@padvinder/contracts";
import {
  coordinatorMeFixture,
  platformAdminMeFixture,
  twoOrganizationsMeFixture,
} from "@padvinder/contracts/fixtures";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { expect, test } from "vitest";
import {
  drainOrganizationsFor,
  OrganizationChooser,
  useChosenOrganization,
} from "./organization-chooser";

const voorbeeldstad = {
  id: "0192f3c0-0000-7000-8000-0000000000a1",
  name: "Paddentrek Voorbeeldstad",
};
const overstad = { id: "0192f3c0-0000-7000-8000-0000000000a2", name: "Waterdieren Overstad" };

test("a coordinator of two organizations chooses; a coordinator of one sees no chooser", () => {
  const two: MeResponse = {
    ...twoOrganizationsMeFixture,
    organizationAdminOf: [],
    memberships: twoOrganizationsMeFixture.memberships.map((membership) => ({
      ...membership,
      isCoordinator: true,
    })),
  };
  expect(drainOrganizationsFor(two, undefined)).toEqual([voorbeeldstad, overstad].map(copy));
  expect(drainOrganizationsFor(coordinatorMeFixture, undefined)).toEqual([voorbeeldstad]);

  const { rerender } = render(
    <OrganizationChooser
      organizations={[voorbeeldstad, overstad]}
      value={voorbeeldstad.id}
      onChange={() => {}}
    />,
  );
  expect(screen.getByRole("combobox", { name: "Organisatie" })).toBeInTheDocument();
  rerender(
    <OrganizationChooser
      organizations={[voorbeeldstad]}
      value={voorbeeldstad.id}
      onChange={() => {}}
    />,
  );
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

function copy(organization: { id: string; name: string }) {
  return { ...organization };
}

test("a platform admin gets every organization; others the union of admin and coordinator, once, by name", () => {
  expect(drainOrganizationsFor(platformAdminMeFixture, [overstad, voorbeeldstad])).toEqual([
    voorbeeldstad,
    overstad,
  ]);
  // Admin of Overstad and coordinator there too: once. A volunteer's group does not count.
  expect(drainOrganizationsFor(twoOrganizationsMeFixture, undefined)).toEqual([overstad]);
});

function Probe({ organizations }: { organizations: { id: string; name: string }[] }) {
  const { organizationId } = useChosenOrganization(organizations);
  const location = useLocation();
  return (
    <>
      <p data-testid="chosen">{organizationId}</p>
      <p data-testid="search">{location.search}</p>
    </>
  );
}

test("an organization in the address that is not in the list falls back to the first", () => {
  const router = createMemoryRouter(
    [{ path: "/drains", element: <Probe organizations={[voorbeeldstad, overstad]} /> }],
    { initialEntries: ["/drains?organization=0192f3c0-0000-7000-8000-0000000000ff&search=x"] },
  );
  render(<RouterProvider router={router} />);
  expect(screen.getByTestId("chosen")).toHaveTextContent(voorbeeldstad.id);
  expect(screen.getByTestId("search")).toHaveTextContent(
    `?organization=${voorbeeldstad.id}&search=x`,
  );
  expect(router.state.historyAction).toBe("REPLACE");
});

test("an organization in the address that is in the list is kept", () => {
  const router = createMemoryRouter(
    [{ path: "/drains", element: <Probe organizations={[voorbeeldstad, overstad]} /> }],
    { initialEntries: [`/drains?organization=${overstad.id}`] },
  );
  render(<RouterProvider router={router} />);
  expect(screen.getByTestId("chosen")).toHaveTextContent(overstad.id);
  expect(router.state.location.search).toBe(`?organization=${overstad.id}`);
});
