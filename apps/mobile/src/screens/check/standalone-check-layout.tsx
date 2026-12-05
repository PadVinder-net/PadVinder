import { useAppMap } from "@padvinder/api-client";
import type { AppMap } from "@padvinder/contracts";
import { Button } from "@padvinder/ui";
import { useEffect, useMemo, useRef } from "react";
import { Outlet, useParams } from "react-router";
import { locationAllowed } from "../../hooks/location-allowed";
import { usePosition } from "../../hooks/use-position";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import { knownChecks } from "../../lib/known-checks";
import { findDrain } from "../map/map-data";
import type { CheckContext } from "../round/round-context";
import { Spinner } from "../../components/spinner";

const frame = "flex min-h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col";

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
  const { items } = useFieldQueue();
  const position = usePosition();
  const { start, latest, waitForFix } = position;
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (locationAllowed()) start();
  }, [start]);

  const map = query.data;
  const context = useMemo<CheckContext | null>(() => {
    if (!map) return null;
    const ownChecks = map.organizations.flatMap((organization) =>
      organization.drains.flatMap((drain) => drain.ownChecks),
    );
    const checks = knownChecks(ownChecks, items, new Date());
    return {
      roundId: null,
      home: "/",
      organizationId: organizationOf(map, params.drainId, params.checkId),
      position: { latest, waitForFix },
      drain: (id) => findDrain(map, id)?.drain ?? null,
      check: (id) => checks.find((check) => check.id === id) ?? null,
      instructionsSeen: seen.current,
      markInstructionSeen: (type) => void seen.current.add(type),
    };
  }, [map, items, params.drainId, params.checkId, latest, waitForFix]);

  if (context === null) {
    return query.isError ? (
      <div className={`${frame} items-start gap-4 p-4 text-lg`}>
        <p role="alert">De put kan nu niet laden. Probeer het later opnieuw.</p>
        <Button size="lg" className="h-14 text-lg" onClick={() => void query.refetch()}>
          Probeer opnieuw
        </Button>
      </div>
    ) : (
      <Spinner label="Laden" className={`${frame} items-center`} />
    );
  }
  return (
    <div className={`${frame} bg-background`}>
      <Outlet context={context} />
    </div>
  );
}
