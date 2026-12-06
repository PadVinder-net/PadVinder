import {
  routeStatusSchema,
  type AppMap,
  type AppMapTransect,
  type MeResponse,
} from "@padvinder/contracts";

const nl = new Intl.Collator("nl");

/**
 * The drain routes of the person's own working groups, also for an organization admin (the Kaart
 * tab shows every route): the ones to walk first, then by name.
 */
export function tonightRoutes(map: AppMap, me: MeResponse): AppMapTransect[] {
  const own = new Set(me.memberships.map((membership) => membership.workingGroup.id));
  const order = (route: AppMapTransect) =>
    routeStatusSchema.options.indexOf(route.checkStatus.status);
  return map.organizations
    .flatMap((organization) => organization.transects)
    .filter((route) => route.kind === "drain" && own.has(route.workingGroup.id))
    .sort((a, b) => order(a) - order(b) || nl.compare(a.name, b.name));
}
