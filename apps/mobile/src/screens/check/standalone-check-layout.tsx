import { useAppMap } from "@padvinder/api-client";
import type { AppMap } from "@padvinder/contracts";
import { Button } from "@padvinder/ui";
import { useEffect, useMemo, useRef } from "react";
import { Outlet, useParams } from "react-router";
import { locationAllowed } from "../../hooks/location-allowed";
import { usePosition } from "../../hooks/use-position";
import type { CheckContext } from "../round/round-context";

const frame = "flex min-h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col";

function findDrain(map: AppMap, id: string) {
  for (const organization of map.organizations) {
    const drain = organization.drains.find((candidate) => candidate.id === id);
    if (drain) return { drain, organizationId: organization.id };
  }
  return null;
}

/** The organization of the drain or of the check being changed; else the first one. */
function organizationOf(map: AppMap, drainId?: string, checkId?: string): string {
  for (const organization of map.organizations) {
    const holds = organization.drains.some(
      (drain) =>
        drain.id === drainId || drain.ownChecks.some((candidate) => candidate.id === checkId),
    );
    if (holds) return organization.id;
  }
  return map.organizations[0]?.id ?? "";
}

/**
 * Around the check screen when it is opened outside a round, from a drain's sheet: the drains
 * come from the map, there is no round, and the position watch starts only when location was
 * allowed before, so no prompt opens without a tap.
 */
export function StandaloneCheckLayout() {
  const query = useAppMap();
  const params = useParams();
  const position = usePosition();
  const { start, latest, waitForFix } = position;
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (locationAllowed()) start();
  }, [start]);

  const map = query.data;
  const context = useMemo<CheckContext | null>(
    () =>
      map
        ? {
            roundId: null,
            home: "/",
            organizationId: organizationOf(map, params.drainId, params.checkId),
            position: { latest, waitForFix },
            drain: (id) => findDrain(map, id)?.drain ?? null,
            instructionsSeen: seen.current,
            markInstructionSeen: (type) => void seen.current.add(type),
          }
        : null,
    [map, params.drainId, params.checkId, latest, waitForFix],
  );

  if (context === null) {
    return query.isError ? (
      <div className={`${frame} items-start gap-4 p-4 text-lg`}>
        <p role="alert">De put kan nu niet laden. Probeer het later opnieuw.</p>
        <Button size="lg" className="h-14 text-lg" onClick={() => void query.refetch()}>
          Probeer opnieuw
        </Button>
      </div>
    ) : (
      <div role="status" aria-label="Laden" className={`${frame} items-center justify-center`}>
        <span
          aria-hidden="true"
          className="size-8 animate-spin rounded-full border-4 border-gray-300 border-t-primary"
        />
      </div>
    );
  }
  return (
    <div className={`${frame} bg-background`}>
      <Outlet context={context} />
    </div>
  );
}
