import {
  MAX_TRANSECT_DRAINS,
  type ManagedWorkingGroup,
  type MeResponse,
  type StreetNetwork,
  type Transect,
} from "@padvinder/contracts";
import {
  followLine,
  lineLengthM,
  transectDrainLists,
  transectDrainsNotAlongMessage,
  transectNameMissingMessage,
  transectTooFewPointsMessage,
  transectTooManyDrainsMessage,
  type LineDrain,
} from "@padvinder/ui";
import { useRouteEditor, type RouteEditor } from "@padvinder/ui/map";
import { useMemo, useState } from "react";

/** One GeoJSON position, as the route editor holds them. */
type Position = RouteEditor["line"][number];

export type WorkingGroupChoice = { id: string; name: string };

/**
 * The working groups a transect of the organization can belong to: every active group of the
 * organization for a platform admin or an admin of it, else the active groups there that the person
 * coordinates; plus the transect's current group when it is not among them. By name.
 */
export function transectGroupChoices(
  me: MeResponse,
  managed: readonly ManagedWorkingGroup[],
  organizationId: string,
  currentId?: string,
): WorkingGroupChoice[] {
  const isAdmin =
    me.user.isPlatformAdmin ||
    me.organizationAdminOf.some((organization) => organization.id === organizationId);
  const groups: WorkingGroupChoice[] = isAdmin
    ? managed
        .filter((group) => group.active && group.organization.id === organizationId)
        .map((group) => ({ id: group.id, name: group.name }))
    : me.memberships
        .filter(
          (membership) =>
            membership.isCoordinator && membership.workingGroup.organization.id === organizationId,
        )
        .map((membership) => ({
          id: membership.workingGroup.id,
          name: membership.workingGroup.name,
        }));
  const unique = new Map(groups.map((group) => [group.id, group]));
  if (currentId !== undefined && !unique.has(currentId)) {
    // A transect's group that is switched off: managed lists it for an admin.
    const current =
      managed.find((group) => group.id === currentId) ??
      me.memberships.find((membership) => membership.workingGroup.id === currentId)?.workingGroup;
    if (current) unique.set(current.id, { id: current.id, name: current.name });
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, "nl"));
}

export type TransectDraftInput = {
  transect?: Transect;
  organizationId: string;
  /** Every drain of the organization. */
  drains: readonly LineDrain[];
  network: StreetNetwork | undefined;
  /** The group of a new transect until someone chooses one. */
  defaultWorkingGroupId?: string;
};

export type TransectDraft = ReturnType<typeof useTransectDraft>;

const sameCoordinates = (a: readonly Position[], b: readonly Position[]) =>
  a.length === b.length && a.every((p, i) => p[0] === b[i]![0] && p[1] === b[i]![1]);

const sameIds = (a: readonly string[], b: readonly string[]) => {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((id) => set.has(id));
};

/** The drain IDs of a saved transect, in walking order. */
function savedDrainIds(transect: Transect | undefined): string[] {
  if (!transect) return [];
  return transect.drains
    .filter((drain) => drain.position !== null)
    .sort((a, b) => a.position! - b.position!)
    .map((drain) => drain.id);
}

/**
 * What the editor holds before it is saved: name, group, active, the drawn route and the drains on
 * the transect. Read from the transect once, when it mounts (remount it with a `key` to start
 * again); a later refetch of the transect changes nothing here.
 */
export function useTransectDraft({
  transect,
  drains,
  network,
  defaultWorkingGroupId,
}: TransectDraftInput) {
  const [start] = useState(() => ({
    name: transect?.name ?? "",
    workingGroupId: transect?.workingGroup.id,
    active: transect?.active ?? true,
    waypoints: (transect?.waypoints.coordinates ?? []) as Position[],
    line: (transect?.line.coordinates ?? []) as Position[],
    drainIds: savedDrainIds(transect),
  }));
  const [name, setName] = useState(start.name);
  const [chosenGroupId, setWorkingGroupId] = useState(start.workingGroupId);
  const [active, setActive] = useState(start.active);
  const editor: RouteEditor = useRouteEditor({
    network,
    saved: transect ? { waypoints: start.waypoints, line: start.line } : undefined,
  });

  // Until the street network is there the editor cannot change anything, so the saved route is
  // the route: a network that is slow or fails never counts as a changed route.
  const loading = editor.status === "loading";
  const waypoints = loading ? start.waypoints : editor.waypoints;
  const line = loading ? start.line : editor.line;

  // The drains follow the line: on every change of the line the drains it now passes are added
  // and those it left are taken off; a drain taken off by hand stays off (`followLine`).
  const [follow, setFollow] = useState({ line: start.line, onTransect: start.drainIds });
  let current = follow;
  if (follow.line !== line) {
    current = { line, onTransect: followLine(follow.onTransect, drains, follow.line, line) };
    setFollow(current);
  }
  const onTransect = current.onTransect;

  const remove = (id: string) =>
    setFollow((previous) => ({
      ...previous,
      onTransect: previous.onTransect.filter((other) => other !== id),
    }));
  const add = (id: string) =>
    setFollow((previous) =>
      previous.onTransect.includes(id)
        ? previous
        : { ...previous, onTransect: [...previous.onTransect, id] },
    );

  const lists = useMemo(
    () => transectDrainLists(onTransect, drains, line),
    [onTransect, drains, line],
  );
  const drainIds = lists.onTransect.map((drain) => drain.id);
  const workingGroupId = chosenGroupId ?? defaultWorkingGroupId ?? "";
  const routeChanged =
    !sameCoordinates(line, start.line) ||
    !sameCoordinates(waypoints, start.waypoints) ||
    !sameIds(drainIds, start.drainIds);
  const dirty =
    name !== start.name ||
    workingGroupId !== (start.workingGroupId ?? defaultWorkingGroupId ?? "") ||
    active !== start.active ||
    routeChanged;

  /** The first save check that fails, or null. */
  function check(): string | null {
    if (name.trim() === "") return transectNameMissingMessage;
    if (waypoints.length < 2 || line.length < 2) return transectTooFewPointsMessage;
    if (lists.onTransect.some((drain) => !drain.alongLine)) return transectDrainsNotAlongMessage;
    if (lists.onTransect.length > MAX_TRANSECT_DRAINS) return transectTooManyDrainsMessage;
    return null;
  }

  return {
    name,
    setName,
    workingGroupId,
    setWorkingGroupId,
    active,
    setActive,
    editor,
    waypoints,
    line,
    onTransect,
    remove,
    add,
    lists,
    drainIds,
    lengthM: lineLengthM(line),
    routeChanged,
    dirty,
    check,
  };
}
