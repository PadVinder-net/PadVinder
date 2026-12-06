import { appMapDrainsFixture, appMapRondjeNoord } from "@padvinder/contracts/fixtures";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DrainSheet } from "./drain-sheet";

const [, drainOnTwoRoutes, , , , drainWithoutAnything] = appMapDrainsFixture;

test("a drain sheet shows the number, street, type and its routes; only shown routes are buttons", async () => {
  const open = vi.fn();
  render(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={drainOnTwoRoutes!}
      onOpenTransect={open}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole("heading", { name: /^Put VBS-002/ })).toBeVisible();
  expect(screen.getByText("Esdoornlaan, bij 14")).toBeVisible();
  expect(screen.getByText("Type: kolk 300x500")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Rondje Noord · Noord" }));
  expect(open).toHaveBeenCalledWith(appMapRondjeNoord.id);
  expect(screen.queryByRole("button", { name: /Berkenpad/ })).toBeNull();
  expect(screen.getByText("Berkenpad · Zuid")).toBeVisible();
});

test("a drain without street or type leaves both lines out", () => {
  render(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={drainWithoutAnything!}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole("heading", { name: /^Put VBS-006/ })).toBeVisible();
  expect(screen.queryByText(/Type:/)).toBeNull();
  expect(screen.queryByText("–")).toBeNull();
  expect(screen.queryByRole("button", { name: /·/ })).toBeNull();
});

test("the organization line shows only when given", () => {
  const { rerender } = render(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={drainOnTwoRoutes!}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.queryByText("Paddentrek Voorbeeldstad")).toBeNull();
  rerender(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={drainOnTwoRoutes!}
      organizationName="Paddentrek Voorbeeldstad"
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Paddentrek Voorbeeldstad")).toBeVisible();
});

test("the close button is labelled Sluit", async () => {
  const close = vi.fn();
  render(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={drainOnTwoRoutes!}
      onOpenTransect={() => {}}
      onClose={close}
    />,
  );
  expect(screen.getByRole("region", { name: /^Put VBS-002/ })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Sluit" }));
  expect(close).toHaveBeenCalledOnce();
});

const now = new Date("2027-03-12T20:30:00+01:00");
const ownCheck = {
  id: "c1",
  drainId: drainOnTwoRoutes!.id,
  roundId: null,
  observedAt: "2027-03-12T20:05:00+01:00",
  outcome: "empty" as const,
  failureReason: null,
  failureText: null,
  note: null,
  animals: [],
  mayChangeUntil: "2027-03-13T20:05:00+01:00",
  pending: false,
};

test("the sheet shows the chip, the last check and Controleer", async () => {
  const check = vi.fn();
  render(
    <DrainSheet
      drain={{
        ...drainOnTwoRoutes!,
        checkStatus: {
          ...drainOnTwoRoutes!.checkStatus,
          status: "canRecheck",
          lastCheckedAt: "2027-03-10T19:00:00+01:00",
        },
      }}
      now={now}
      onCheck={check}
      onEditCheck={() => {}}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Kan weer")).toBeVisible();
  expect(screen.getByText("Laatste controle: 2 dagen geleden")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Controleer" }));
  expect(check).toHaveBeenCalled();
});

test("a drain never checked says so", () => {
  render(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={drainOnTwoRoutes!}
      now={now}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Nog niet gecontroleerd")).toBeVisible();
});

test("an own check shows its pencil only before mayChangeUntil", async () => {
  const edit = vi.fn();
  const { rerender } = render(
    <DrainSheet
      onCheck={() => {}}
      drain={drainOnTwoRoutes!}
      now={now}
      ownChecks={[ownCheck]}
      onEditCheck={edit}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText(/Jouw controle van 20:05/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Wijzig je controle van put VBS-002" }));
  expect(edit).toHaveBeenCalledWith("c1");
  rerender(
    <DrainSheet
      onCheck={() => {}}
      drain={drainOnTwoRoutes!}
      now={new Date("2027-03-14T12:00:00+01:00")}
      ownChecks={[ownCheck]}
      onEditCheck={edit}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.queryByText(/Jouw controle van/)).toBeNull();
});

test("the failed attempt shows only when newer than the last check", () => {
  const attempt = {
    outcome: "failed" as const,
    failureReason: "car_on_drain" as const,
    observedAt: "2027-03-12T19:00:00+01:00",
  };
  const base = drainOnTwoRoutes!.checkStatus;
  const { rerender } = render(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={{
        ...drainOnTwoRoutes!,
        checkStatus: { ...base, lastCheckedAt: "2027-03-01T19:00:00+01:00", lastAttempt: attempt },
      }}
      now={now}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Laatste poging: niet gelukt (auto op de put), vandaag")).toBeVisible();
  rerender(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={{
        ...drainOnTwoRoutes!,
        checkStatus: { ...base, lastCheckedAt: "2027-03-12T19:30:00+01:00", lastAttempt: attempt },
      }}
      now={now}
      onOpenTransect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(screen.queryByText(/Laatste poging/)).toBeNull();
});

test("without onOpenTransect the routes are plain text, and the sheet can sit at the bottom", () => {
  render(
    <DrainSheet
      onCheck={() => {}}
      onEditCheck={() => {}}
      drain={drainOnTwoRoutes!}
      onClose={() => {}}
      placement="bottom"
    />,
  );
  expect(screen.getByText("Rondje Noord · Noord")).toBeVisible();
  expect(screen.queryByRole("button", { name: /·/ })).toBeNull();
  expect(screen.getByRole("region", { name: "Put VBS-002" })).toHaveAttribute(
    "data-placement",
    "bottom",
  );
});
