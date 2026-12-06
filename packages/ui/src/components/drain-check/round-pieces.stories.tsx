import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { appMapRunningRound, appMapTransectsFixture } from "@padvinder/contracts/fixtures";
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

const meta = {
  title: "DrainCheck/Round",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="max-w-[390px] bg-background">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

const noop = () => {};
const color = "#2563eb";
const summaryRows = midRoundRows.filter((row) => row.check !== null);
const [rondjeNoord] = appMapTransectsFixture;

export const ListMidRound: Story = {
  render: () => (
    <>
      <RoundHeader
        name="Rondje Noord"
        startedAt="2027-03-12T20:00:00+01:00"
        checked={2}
        total={4}
        onStop={noop}
      />
      <RoundDrainList
        rows={midRoundRows}
        nextDrainId={roundDrains[2]!.id}
        color={color}
        now={roundNow}
        onCheck={noop}
        onEdit={noop}
      />
    </>
  ),
};

/** The summary fills the height it is given; Terug and Bevestig stay at the bottom. */
const summaryFrame = (children: ReactNode) => (
  <div className="flex h-[760px] flex-col">{children}</div>
);

export const Summary: Story = {
  render: () =>
    summaryFrame(
      <RoundSummary
        summary={midRoundSummary}
        rows={summaryRows}
        color={color}
        speciesName={(id) => roundSpeciesNames[id] ?? "Onbekend"}
        now={roundNow}
        onBack={noop}
        onConfirm={noop}
        onEdit={noop}
      />,
    ),
};

export const SummaryAllCheckedListOpen: Story = {
  render: () =>
    summaryFrame(
      <RoundSummary
        summary={{ ...midRoundSummary, failed: 0, notChecked: 0 }}
        rows={summaryRows}
        color={color}
        allChecked
        listOpen
        speciesName={(id) => roundSpeciesNames[id] ?? "Onbekend"}
        now={roundNow}
        onBack={noop}
        onConfirm={noop}
        onEdit={noop}
      />,
    ),
};

export const TonightCardsPerStatus: Story = {
  render: () => (
    <div className="flex flex-col gap-3 p-3">
      <TonightCard transect={rondjeNoord!} now={roundNow} onOpen={noop} />
      <TonightCard
        transect={{
          ...rondjeNoord!,
          checkStatus: { status: "canRecheck", decidingAttemptAt: "2027-03-10T19:00:00+01:00" },
        }}
        now={roundNow}
        onOpen={noop}
      />
      <TonightCard
        transect={{
          ...rondjeNoord!,
          drainCount: 1,
          checkStatus: {
            status: "recentlyChecked",
            decidingAttemptAt: "2027-03-12T19:00:00+01:00",
          },
        }}
        now={roundNow}
        onOpen={noop}
      />
      <TonightCard
        transect={{
          ...rondjeNoord!,
          checkStatus: { status: "beingWalked", decidingAttemptAt: null },
          runningRounds: [appMapRunningRound],
        }}
        now={roundNow}
        onOpen={noop}
      />
    </div>
  ),
};

export const NoticeBars: Story = {
  render: () => (
    <div className="flex flex-col gap-3 p-3">
      <NoticeBar
        title="Doe eerst de veiligheidstoets"
        text="Daarna mag je putten controleren."
        action={{ label: "Start", onClick: noop }}
      />
      <NoticeBar
        title="Je loopt Rondje Noord"
        text="sinds 20:00 · 2 van 4"
        action={{ label: "Ga verder", onClick: noop }}
      />
      <NoticeBar title="Je werkgroepen hebben nog geen puttenroutes." />
    </div>
  ),
};
