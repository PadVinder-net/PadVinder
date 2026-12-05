import { DrainSheet, RoundDrainList, RoundHeader } from "@padvinder/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import { knownChecks } from "../../lib/known-checks";
import { useSafetyGate } from "../../safety/safety-gate";
import { useRoundContext } from "./round-layout";
import { RoundMap } from "./round-map";

/**
 * The round: the title bar with Stop ronde, the map in the upper 40 % of the screen and the list
 * in walking order under it. A drain tapped on the map opens its sheet, also a drain that is not
 * on the route; its check belongs to this round.
 */
export function RoundScreen() {
  const { roundId, detail, view, position, appDrain } = useRoundContext();
  const navigate = useNavigate();
  const { requireClearance } = useSafetyGate();
  const { items } = useFieldQueue();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const now = new Date();

  const check = (drainId: string) =>
    requireClearance(() => void navigate(`/round/${roundId}/check/${drainId}`));
  const edit = (checkId: string) => void navigate(`/round/${roundId}/checks/${checkId}/edit`);
  const selected = selectedId === null ? null : appDrain(selectedId);

  return (
    <div className="relative flex h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col">
      <RoundHeader
        name={detail.transect.name}
        startedAt={detail.round.startedAt}
        checked={view.checkedCount}
        total={view.total}
        onStop={() => void navigate(`/round/${roundId}/summary`)}
      />
      <div className="h-[calc((100dvh-var(--connection-bar-height,0px))*0.4)] shrink-0">
        <RoundMap
          detail={detail}
          nextDrainId={view.nextDrainId}
          position={position}
          selectedDrainId={selected === null ? null : selected.id}
          onSelectDrain={(drainId) => {
            // Without the app's map (it did not load) there is no sheet: straight to the check.
            if (appDrain(drainId) === null) check(drainId);
            else setSelectedId(drainId);
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <RoundDrainList
          rows={view.rows}
          nextDrainId={view.nextDrainId}
          now={now}
          onCheck={check}
          onEdit={edit}
        />
      </div>
      {selected !== null ? (
        <DrainSheet
          drain={selected}
          now={now}
          ownChecks={knownChecks(selected.ownChecks, items, now).filter(
            (known) => known.drainId === selected.id,
          )}
          onCheck={() => check(selected.id)}
          onEditCheck={edit}
          // The round shows only its own route; a route's sheet is for the Kaart tab.
          onOpenTransect={() => setSelectedId(null)}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </div>
  );
}
