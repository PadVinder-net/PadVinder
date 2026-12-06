import { RoundDrainList, RoundHeader, scrollShadowClass, useScrollShadow } from "@padvinder/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useSafetyGate } from "../../safety/safety-gate";
import { useRoundContext } from "./round-layout";
import { RoundMap } from "./round-map";

/**
 * The round: the title bar with Stop ronde, the map in the upper 40 % of the screen and the list
 * in walking order under it. The next drain is highlighted on both; nothing else is selected. A tap
 * on a drain, on the map or in the list, makes its marker and its row grow briefly and back. The
 * map shows only the route's drains.
 */
export function RoundScreen() {
  const { roundId, detail, view, position } = useRoundContext();
  const navigate = useNavigate();
  const { requireClearance } = useSafetyGate();
  // A new object on each tap, so the same drain pulses again.
  const [pulse, setPulse] = useState<{ drainId: string } | null>(null);
  const tap = (drainId: string) => setPulse({ drainId });
  // The list casts shadows at its top (under the map) and its bottom while there is more to see.
  const { scroller, content, top, bottom } = useScrollShadow();
  const now = new Date();

  const check = (drainId: string) =>
    requireClearance(() => void navigate(`/round/${roundId}/check/${drainId}`));
  const edit = (checkId: string) => void navigate(`/round/${roundId}/checks/${checkId}/edit`);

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
          pulse={pulse}
          onTapDrain={tap}
        />
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={top} aria-hidden="true" className={scrollShadowClass.top} />
        <div ref={bottom} aria-hidden="true" className={scrollShadowClass.bottom} />
        <div ref={scroller} className="h-full overflow-x-hidden overflow-y-auto">
          <div ref={content}>
            <RoundDrainList
              rows={view.rows}
              nextDrainId={view.nextDrainId}
              color={detail.transect.color}
              pulse={pulse}
              onTap={tap}
              now={now}
              onCheck={check}
              onEdit={edit}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
