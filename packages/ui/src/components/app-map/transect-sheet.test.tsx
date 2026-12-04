import { appMapTransectsFixture } from "@padvinder/contracts/fixtures";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { TransectSheet } from "./transect-sheet";

const [rondjeNoord] = appMapTransectsFixture;

test("a route sheet says puttenroute, the drain count and the length", () => {
  render(<TransectSheet transect={{ ...rondjeNoord!, drainCount: 1 }} onClose={() => {}} />);
  expect(screen.getByRole("heading", { name: /^Rondje Noord/ })).toBeVisible();
  expect(screen.getByText("Puttenroute · Noord")).toBeVisible();
  expect(screen.getByText("1 put · 820 m")).toBeVisible();
  expect(screen.queryByText("Paddentrek Voorbeeldstad")).toBeNull();
});

test("a route of another kind shows only its working group", () => {
  render(
    <TransectSheet
      transect={{ ...rondjeNoord!, kind: "regular" }}
      organizationName="Paddentrek Voorbeeldstad"
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Noord")).toBeVisible();
  expect(screen.queryByText(/Puttenroute/)).toBeNull();
  expect(screen.getByText("Paddentrek Voorbeeldstad")).toBeVisible();
});

const now = new Date("2027-03-12T20:30:00+01:00");

test("a drain route shows its chip, last check and Start ronde; a regular one has no button", async () => {
  const start = vi.fn();
  const { rerender } = render(
    <TransectSheet transect={rondjeNoord!} now={now} onStartRound={start} onClose={() => {}} />,
  );
  expect(screen.getByText("Aan de beurt")).toBeVisible();
  expect(screen.getByText("Nog niet gecontroleerd")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Start ronde" }));
  expect(start).toHaveBeenCalled();
  rerender(
    <TransectSheet
      transect={{ ...rondjeNoord!, kind: "regular" }}
      now={now}
      onStartRound={start}
      onClose={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: "Start ronde" })).toBeNull();
});

test("each running round shows who walks it since when", () => {
  render(
    <TransectSheet
      transect={{
        ...rondjeNoord!,
        checkStatus: { status: "beingWalked", decidingAttemptAt: null },
        runningRounds: [
          {
            id: "01a3f1c0-5a10-7f30-8a30-0a1b2c3d4e30",
            startedAt: "2027-03-12T20:10:00+01:00",
            isOwn: false,
            person: { kind: "memberOf", workingGroupName: "Noord" },
          },
        ],
      }}
      now={now}
      onClose={() => {}}
    />,
  );
  expect(screen.getByText("Wordt nu gelopen")).toBeVisible();
  expect(screen.getByText("Een lid van Noord, sinds 20:10")).toBeVisible();
});
