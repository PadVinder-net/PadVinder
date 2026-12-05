import type { MeResponse } from "@padvinder/contracts";
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@padvinder/ui";
import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router";

export type DrainOrganization = { id: string; name: string };

/**
 * The organizations whose drains someone reads: all for a platform admin (`all`, from
 * `useOrganizations`), else the organizations they administer and those of the working groups
 * they coordinate. Unique, sorted by name.
 */
export function drainOrganizationsFor(
  me: MeResponse,
  all: readonly DrainOrganization[] | undefined,
): DrainOrganization[] {
  const source: DrainOrganization[] = me.user.isPlatformAdmin
    ? [...(all ?? [])]
    : [
        ...me.organizationAdminOf,
        ...me.memberships
          .filter((membership) => membership.isCoordinator)
          .map((membership) => membership.workingGroup.organization),
      ];
  const unique = new Map<string, DrainOrganization>();
  for (const organization of source) {
    if (!unique.has(organization.id))
      unique.set(organization.id, { id: organization.id, name: organization.name });
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, "nl"));
}

/** A select labelled Organisatie; with one organization there is nothing to choose, so nothing shows. */
export function OrganizationChooser({
  organizations,
  value,
  onChange,
}: {
  organizations: readonly DrainOrganization[];
  value: string;
  onChange(id: string): void;
}) {
  if (organizations.length < 2) return null;
  return (
    <div className="flex w-80 flex-col gap-2">
      <Label htmlFor="drains-organization" className="text-base">
        Organisatie
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="drains-organization" className="h-11">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {organizations.map((organization) => (
            <SelectItem key={organization.id} value={organization.id}>
              {organization.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * The organization of `?organization=`, the first of `organizations` when the address has none or
 * names one that is not in the list (the address is then replaced; not with a selected `?drain=`,
 * whose page sets it from the drain). `choose` goes to the list of that organization, without a
 * search, a filter or a selected drain.
 */
export function useChosenOrganization(
  organizations: readonly DrainOrganization[],
  listPath = "/drains",
) {
  const [params, setParams] = useSearchParams();
  const drainId = params.get("drain") ?? undefined;
  const navigate = useNavigate();
  const requested = params.get("organization");
  const first = organizations[0]?.id;
  const valid = organizations.some((organization) => organization.id === requested);
  const organizationId = valid ? requested! : (first ?? null);

  useEffect(() => {
    if (drainId !== undefined || valid || first === undefined) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("organization", first);
        return next;
      },
      { replace: true },
    );
  }, [drainId, valid, first, setParams]);

  const choose = (id: string) =>
    void navigate({ pathname: listPath, search: `?${new URLSearchParams({ organization: id })}` });
  return { organizationId, choose };
}
