import type { AppMapTransect } from "@padvinder/contracts";
import { appMapRunningRound, appMapTransectsFixture } from "@padvinder/contracts/fixtures";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { NoticeBar } from "./notice-bar";
import { RoundDrainList } from "./round-drain-list";
import { RoundHeader } from "./round-header";
import {
  midRoundRows,
  midRoundSummary,
  roundDrains,
  roundNow,
  roundSpeciesNames,
} from "./round-fixtures";
import { RoundSummary } from "./round-summary";
import { TonightCard } from "./tonight-card";

const color = "#2563eb";
const summaryRows = midRoundRows.filter((row) => row.check !== null);

test("the header shows the name, the progress and Stop ronde", async () => {
  const stop = vi.fn();
  render(
    <RoundHeader
      name="Rondje Noord"
      startedAt="2027-03-12T20:00:00+01:00"
      checked={2}
      total={4}
      onStop={stop}
    />,
  );
  expect(screen.getByText("Gestart om 20:00 · 2 van 4 putten")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stop ronde" }));
  expect(stop).toHaveBeenCalled();
});

test("the list marks the next row, shows results and offers Controleer", async () => {
  const check = vi.fn();
  const edit = vi.fn();
  render(
    <RoundDrainList
      rows={midRoundRows}
      nextDrainId={roundDrains[2]!.id}
      color={color}
      now={roundNow}
      onCheck={check}
      onEdit={edit}
    />,
  );
  const items = screen.getAllByRole("listitem");
  expect(items[2]).toHaveAttribute("aria-current", "step");
  expect(items[1]).not.toHaveAttribute("aria-current");
  expect(screen.getByText("2 levend, 1 dood")).toBeVisible();
  // Only the reason: the row has no room for "Niet gelukt: ".
  expect(screen.getByText("Auto op de put")).toBeVisible();
  expect(within(items[2]!).getByText("Put VBS-003")).toBeVisible();
  await userEvent.click(within(items[2]!).getByRole("button", { name: "Controleer" }));
  expect(check).toHaveBeenCalledWith(roundDrains[2]!.id);
  await userEvent.click(within(items[0]!).getByRole("button", { name: /Wijzig je controle/ }));
  expect(edit).toHaveBeenCalledWith(midRoundRows[0]!.check!.id);
});

test("the list hides the pencil once the change window is over", () => {
  render(
    <RoundDrainList
      rows={midRoundRows}
      nextDrainId={null}
      color={color}
      now={new Date("2027-03-14T12:00:00+01:00")}
      onCheck={() => {}}
      onEdit={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: /Wijzig/ })).toBeNull();
});

test("a tap on a drain's name reports it and makes its row pulse", async () => {
  const tap = vi.fn();
  const animate = vi.spyOn(Element.prototype, "animate");
  const { rerender } = render(
    <RoundDrainList
      rows={midRoundRows}
      nextDrainId={null}
      color={color}
      now={roundNow}
      onTap={tap}
      onCheck={() => {}}
      onEdit={() => {}}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: /Put VBS-002/ }));
  expect(tap).toHaveBeenCalledWith(roundDrains[1]!.id);
  rerender(
    <RoundDrainList
      rows={midRoundRows}
      nextDrainId={null}
      color={color}
      pulse={{ drainId: roundDrains[1]!.id }}
      now={roundNow}
      onTap={tap}
      onCheck={() => {}}
      onEdit={() => {}}
    />,
  );
  expect(animate).toHaveBeenCalledTimes(1);
  expect(animate.mock.contexts[0]).toBe(screen.getAllByRole("listitem")[1]);
  animate.mockRestore();
});

test("the summary counts outcomes in drains and lists animals per species with a total", async () => {
  const confirm = vi.fn();
  render(
    <RoundSummary
      summary={midRoundSummary}
      rows={summaryRows}
      color={color}
      speciesName={(id) => roundSpeciesNames[id]!}
      now={roundNow}
      onBack={() => {}}
      onConfirm={confirm}
      onEdit={() => {}}
    />,
  );
  expect(screen.getByText("Je stopt je ronde.", { exact: false })).toBeVisible();
  expect(screen.getByText("Nog niet gecontroleerd: 2")).toBeVisible();
  const species = screen.getByRole("region", { name: "Dieren per soort" });
  expect(within(species).getByText("Gewone pad")).toBeVisible();
  expect(within(species).getByText("2 levend, 1 dood")).toBeVisible();
  expect(within(species).getByText("muis")).toBeVisible();
  expect(within(species).getByText("1 dood")).toBeVisible();
  expect(within(species).getByText("in 1 put, 2 levend, 2 dood")).toBeVisible();
  expect(screen.getByText("Leeg").nextSibling).toHaveTextContent("1 put");
  expect(screen.getByText("Niet gelukt").nextSibling).toHaveTextContent("1 put");
  expect(screen.getByRole("button", { name: "Terug" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Bevestig" }));
  expect(confirm).toHaveBeenCalled();
});

test("the summary leaves out an outcome without drains, and says when all were checked", () => {
  render(
    <RoundSummary
      summary={{ ...midRoundSummary, failed: 0, notChecked: 0 }}
      rows={[]}
      color={color}
      allChecked
      speciesName={() => ""}
      onBack={() => {}}
      onConfirm={() => {}}
      onEdit={() => {}}
    />,
  );
  expect(screen.getByText("Je hebt alle putten gecontroleerd.", { exact: false })).toBeVisible();
  expect(screen.queryByText("Niet gelukt")).toBeNull();
  expect(screen.getByText("Leeg")).toBeVisible();
  expect(screen.queryByText(/Nog niet gecontroleerd/)).toBeNull();
});

test("the summary's checks are folded until the toggle opens them", async () => {
  const toggle = vi.fn();
  const props = {
    summary: midRoundSummary,
    rows: summaryRows,
    color,
    speciesName: () => "",
    now: roundNow,
    onBack: () => {},
    onConfirm: () => {},
    onEdit: () => {},
    onToggleList: toggle,
  };
  const { rerender } = render(<RoundSummary {...props} />);
  const fold = screen.getByRole("button", { name: "Bekijk alle controles (3)" });
  expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Put VBS-001")).toBeNull();
  await userEvent.click(fold);
  expect(toggle).toHaveBeenCalled();

  rerender(<RoundSummary {...props} listOpen />);
  expect(fold).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("Put VBS-001")).toBeVisible();
  expect(screen.getByText("Auto op de put")).toBeVisible();
  // The summary's rows offer no Controleer.
  expect(screen.queryByRole("button", { name: "Controleer" })).toBeNull();
});

const [rondjeNoord] = appMapTransectsFixture;

test("the card shows name, status, length and drains, and the age of the last check", () => {
  const transect: AppMapTransect = {
    ...rondjeNoord!,
    checkStatus: { status: "canRecheck", decidingAttemptAt: "2027-03-10T19:00:00+01:00" },
  };
  render(<TonightCard transect={transect} now={roundNow} onOpen={() => {}} />);
  expect(screen.getByText("Rondje Noord")).toBeVisible();
  expect(screen.getByText("Kan weer")).toBeVisible();
  expect(screen.getByText("820 m • 3 putten")).toBeVisible();
  expect(screen.getByText("Laatste controle 2 dagen geleden")).toBeVisible();
});

test("the card says Nog niet gecontroleerd, or who walks it since when", () => {
  const { rerender } = render(
    <TonightCard transect={rondjeNoord!} now={roundNow} onOpen={() => {}} />,
  );
  expect(screen.getByText("Nog niet gecontroleerd")).toBeVisible();
  rerender(
    <TonightCard
      transect={{
        ...rondjeNoord!,
        checkStatus: { status: "beingWalked", decidingAttemptAt: null },
        runningRounds: [appMapRunningRound],
      }}
      now={roundNow}
      onOpen={() => {}}
    />,
  );
  expect(screen.getByText("Wordt nu gelopen")).toBeVisible();
  expect(screen.getByText("Sanne, sinds 20:10")).toBeVisible();
  expect(screen.queryByText(/Laatste controle/)).toBeNull();
});

test("with several running rounds the card shows the earliest by moment, not by text", () => {
  render(
    <TonightCard
      transect={{
        ...rondjeNoord!,
        checkStatus: { status: "beingWalked", decidingAttemptAt: null },
        runningRounds: [
          // 20:30 in Amsterdam, written in UTC: earlier as text, later as a moment.
          { ...appMapRunningRound, startedAt: "2027-03-12T19:30:00Z" },
          {
            ...appMapRunningRound,
            person: { kind: "named", name: "Joris" },
            startedAt: "2027-03-12T20:05:00+01:00",
          },
        ],
      }}
      now={roundNow}
      onOpen={() => {}}
    />,
  );
  expect(screen.getByText("Joris, sinds 20:05")).toBeVisible();
});

test("the notice bar shows title, text and an action", async () => {
  const act = vi.fn();
  render(
    <NoticeBar
      title="Doe eerst de veiligheidstoets"
      text="Daarna mag je putten controleren."
      action={{ label: "Start", onClick: act }}
    />,
  );
  expect(screen.getByText("Daarna mag je putten controleren.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(act).toHaveBeenCalled();
});

test("the card shows only the earliest of several running rounds", () => {
  render(
    <TonightCard
      transect={{
        ...rondjeNoord!,
        checkStatus: { status: "beingWalked", decidingAttemptAt: null },
        runningRounds: [
          {
            ...appMapRunningRound,
            id: "01a3f1c0-5a10-7f30-8a30-0a1b2c3d4e31",
            startedAt: "2027-03-12T20:20:00+01:00",
            person: { kind: "named", name: "Daan" },
          },
          appMapRunningRound,
        ],
      }}
      now={roundNow}
      onOpen={() => {}}
    />,
  );
  expect(screen.getByText("Sanne, sinds 20:10")).toBeVisible();
  expect(screen.queryByText(/Daan/)).toBeNull();
});

test("the summary skips an animal total of zero", () => {
  render(
    <RoundSummary
      summary={{
        ...midRoundSummary,
        animalTotals: [{ key: "other:geen", kind: "other", otherName: "geen", alive: 0, dead: 0 }],
      }}
      rows={[]}
      color={color}
      speciesName={() => ""}
      onBack={() => {}}
      onConfirm={() => {}}
      onEdit={() => {}}
    />,
  );
  expect(screen.queryByText("geen")).toBeNull();
});
