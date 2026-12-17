import {
  ConnectionBar,
  drainCheckOutcomeLabel,
  fieldWriteRefusalMessage,
  formatTime,
  RefusedItemsSheet,
  Toaster,
  type RefusedItem,
} from "@padvinder/ui";
import { useEffect, useRef, useState } from "react";
import { Outlet } from "react-router";
import { useFieldQueue } from "../lib/field-queue/field-queue-provider";
import type { FieldQueueItem } from "../lib/field-queue/queue-item";
import { useMaintenance, useMaintenanceRecheck } from "../hooks/use-maintenance";

function isCheck(item: FieldQueueItem): boolean {
  return item.kind.startsWith("drainCheck.");
}

/** The time of the action in the item's body, else when it was queued. */
function actionTime(item: FieldQueueItem): string {
  const body = (item.request.body ?? {}) as {
    observedAt?: string;
    startedAt?: string;
    endedAt?: string;
  };
  return body.observedAt ?? body.startedAt ?? body.endedAt ?? item.queuedAt;
}

export function refusedItem(item: FieldQueueItem): RefusedItem {
  const check = isCheck(item);
  return {
    id: item.id,
    kind: check ? "check" : "round",
    label: check
      ? `Put ${item.subject.municipalId ?? ""}`
      : `Ronde op ${item.subject.transectName ?? ""}`,
    time: formatTime(actionTime(item)),
    ...(check && item.subject.outcome
      ? { outcome: drainCheckOutcomeLabel(item.subject.outcome) }
      : {}),
    reason: fieldWriteRefusalMessage(item.refusal?.code ?? null),
  };
}

/**
 * Publishes the connection bar's height as `--connection-bar-height` on the root element (0px
 * without a bar), so a screen sized to the viewport, such as the map, leaves room for it.
 */
function useConnectionBarHeight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const style = document.documentElement.style;
    const publish = () =>
      style.setProperty("--connection-bar-height", `${element.getBoundingClientRect().height}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      style.removeProperty("--connection-bar-height");
    };
  }, []);
  return ref;
}

/**
 * Around every screen, tabbed or full screen: the connection bar, the refused items, the toasts.
 */
export function RootLayout() {
  const { waiting, refused, online, remove, replay } = useFieldQueue();
  const [showRefused, setShowRefused] = useState(false);
  const barRef = useConnectionBarHeight();
  const maintenance = useMaintenance();
  useMaintenanceRecheck(maintenance);
  // Closed once nothing is refused, so a later refusal does not open the sheet by itself.
  if (showRefused && refused.length === 0) setShowRefused(false);
  return (
    <>
      {/* Sticky here, as the bar's own sticky only holds inside its parent. */}
      <div ref={barRef} className="sticky top-0 z-20">
        <ConnectionBar
          online={online}
          maintenance={maintenance}
          waitingCount={waiting.length}
          waitingCheckCount={waiting.filter(isCheck).length}
          refusedCheckCount={refused.filter(isCheck).length}
          refusedRoundCount={refused.filter((item) => !isCheck(item)).length}
          replaying={replay !== null}
          replayCheckCount={replay?.checksLeft ?? 0}
          onOpenRefused={() => setShowRefused(true)}
        />
      </div>
      {showRefused ? (
        <RefusedItemsSheet
          items={refused.map(refusedItem)}
          onRemove={(id) => void remove(id).catch(() => {})}
          onClose={() => setShowRefused(false)}
        />
      ) : null}
      <Outlet />
      <Toaster placement="app" />
    </>
  );
}
