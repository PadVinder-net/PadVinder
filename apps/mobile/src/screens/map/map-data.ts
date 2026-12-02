import type { AppMap, AppMapDrain, AppMapOrganization, AppMapTransect } from "@padvinder/contracts";
import { mapBounds, type MapBounds, type MapDrain, type MapTransect } from "@padvinder/ui/map";

/** Where the map opens when there is nothing to show: the Netherlands. */
const NETHERLANDS: MapBounds = [3.2, 50.7, 7.3, 53.6];

/** Every drain of every organization, white unless it is on a shown route (the first by name). */
export function mapDrainsOf(map: AppMap): MapDrain[] {
  return map.organizations.flatMap((organization) =>
    organization.drains.map((drain): MapDrain => ({
      id: drain.id,
      position: { longitude: drain.longitude, latitude: drain.latitude },
      variant: "plain",
      color: drain.transects.find((transect) => transect.shown)?.color ?? null,
    })),
  );
}

export function mapTransectsOf(map: AppMap): MapTransect[] {
  return map.organizations.flatMap((organization) =>
    organization.transects.map((transect) => ({
      id: transect.id,
      line: transect.line.coordinates,
      color: transect.color,
    })),
  );
}

export function findDrain(
  map: AppMap,
  id: string,
): { drain: AppMapDrain; organization: AppMapOrganization } | null {
  for (const organization of map.organizations) {
    const drain = organization.drains.find((candidate) => candidate.id === id);
    if (drain) return { drain, organization };
  }
  return null;
}

export function findTransect(
  map: AppMap,
  id: string,
): { transect: AppMapTransect; organization: AppMapOrganization } | null {
  for (const organization of map.organizations) {
    const transect = organization.transects.find((candidate) => candidate.id === id);
    if (transect) return { transect, organization };
  }
  return null;
}

export function emptyStateOf(map: AppMap): "noDrains" | "noRoutes" | null {
  if (!map.organizations.some((organization) => organization.drains.length > 0)) return "noDrains";
  if (!map.organizations.some((organization) => organization.transects.length > 0)) {
    return "noRoutes";
  }
  return null;
}

/** The routes when there are any, else the drains. */
export function startBounds(map: AppMap): MapBounds {
  const transects = mapTransectsOf(map);
  if (transects.length > 0) return mapBounds({ transects }) ?? NETHERLANDS;
  return mapBounds({ drains: mapDrainsOf(map) }) ?? NETHERLANDS;
}
