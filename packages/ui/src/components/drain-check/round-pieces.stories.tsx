import type { Meta, StoryObj } from "@storybook/react-vite";
import { appMapTransectsFixture } from "@padvinder/contracts/fixtures";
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
        now={roundNow}
        onCheck={noop}
        onEdit={noop}
      />
    </>
  ),
};

export const Summary: Story = {
  render: () => (
    <RoundSummary
      summary={midRoundSummary}
      checks={midRoundRows.flatMap((row) =>
        row.check ? [{ check: row.check, municipalId: row.drain.municipalId }] : [],
      )}
      speciesName={(id) => roundSpeciesNames[id] ?? "Onbekend"}
      now={roundNow}
      onBack={noop}
      onConfirm={noop}
      onEdit={noop}
    />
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
          runningRounds: [
            {
              id: "01a3f1c0-5a10-7f30-8a30-0a1b2c3d4e30",
              startedAt: "2027-03-12T20:10:00+01:00",
              isOwn: false,
              person: { kind: "named", name: "Sanne" },
            },
          ],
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
