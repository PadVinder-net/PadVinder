import type { Member } from "@padvinder/contracts";
import { useId, useState } from "react";
import { displayName } from "../../lib/display-name";
import {
  lacksSafetyClearance,
  SAFETY_CLEARANCE_FILTER_LABEL,
  safetyClearanceDone,
  safetyClearanceSeason,
  showsSafetyClearance,
} from "../../lib/safety-clearance";
import { mailHref, telHref } from "../contact-rows";
import { PasskeyHidden } from "../passkeys/passkey-hidden";
import { RowMenu, type RowMenuItem } from "../row-menu";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

export type MembersTableProps = {
  members: Member[];
  canSetCoordinator: boolean;
  canRemove(member: Member): boolean;
  onSetCoordinator(member: Member, isCoordinator: boolean): void;
  onRemove(member: Member): void;
  /** Asks for a passkey confirmation; the contact cells then show a grey bar when hidden. */
  onReveal?(): void;
  /** Starts with the filter on "nog niet" (for stories and tests). */
  initialOnlyWithoutClearance?: boolean;
};

const linkClass = "underline underline-offset-4 break-all";

export function MembersTable({
  members,
  canSetCoordinator,
  canRemove,
  onSetCoordinator,
  onRemove,
  onReveal,
  initialOnlyWithoutClearance = false,
}: MembersTableProps) {
  const filterId = useId();
  const [onlyWithout, setOnlyWithout] = useState(initialOnlyWithoutClearance);
  if (members.length === 0) {
    return <p className="text-lg">Deze werkgroep heeft nog geen leden.</p>;
  }
  // The column shows where the API sent the field, or left it out for a confirmation.
  const withClearance = showsSafetyClearance(members);
  const clearanceColumn = withClearance || Boolean(onReveal);
  const shown = withClearance && onlyWithout ? members.filter(lacksSafetyClearance) : members;
  return (
    <div className="flex flex-col gap-4">
      {withClearance ? (
        <div className="flex items-center gap-2">
          <Switch id={filterId} checked={onlyWithout} onCheckedChange={setOnlyWithout} />
          <Label htmlFor={filterId} className="text-lg">
            {SAFETY_CLEARANCE_FILTER_LABEL}
          </Label>
        </div>
      ) : null}
      {shown.length === 0 ? (
        <p className="text-lg">Iedereen in deze werkgroep heeft de veiligheidstoets gedaan.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Naam</TableHead>
              <TableHead>E-mailadres</TableHead>
              <TableHead>Telefoonnummer</TableHead>
              {clearanceColumn ? <TableHead>Veiligheidstoets</TableHead> : null}
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((member) => {
              const name = displayName(member.name, member.hasLoggedIn);
              const items: RowMenuItem[] = [];
              if (canSetCoordinator) {
                items.push({
                  label: member.isCoordinator ? "Niet langer coördinator" : "Maak coördinator",
                  onSelect: () => onSetCoordinator(member, !member.isCoordinator),
                });
              }
              if (canRemove(member)) {
                items.push({
                  label: "Verwijder uit werkgroep",
                  onSelect: () => onRemove(member),
                  destructive: true,
                });
              }
              return (
                <TableRow key={member.membershipId}>
                  <TableCell>
                    <span className={member.isCoordinator ? "font-bold" : undefined}>{name}</span>
                    {member.isCoordinator ? (
                      <span className="block text-sm text-muted-foreground">Coördinator</span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {member.email !== undefined ? (
                      <a href={mailHref(member.email)} className={linkClass}>
                        {member.email}
                      </a>
                    ) : onReveal ? (
                      <PasskeyHidden onReveal={onReveal} />
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {member.email === undefined && onReveal ? (
                      <PasskeyHidden onReveal={onReveal} width="short" />
                    ) : member.phone ? (
                      telHref(member.phone) ? (
                        <a href={telHref(member.phone)} className={linkClass}>
                          {member.phone}
                        </a>
                      ) : (
                        member.phone
                      )
                    ) : null}
                  </TableCell>
                  {clearanceColumn ? (
                    <TableCell>
                      {member.safetyClearance ? (
                        <>
                          {safetyClearanceDone(member.safetyClearance)}
                          <span className="block text-sm text-muted-foreground">
                            {safetyClearanceSeason(member.safetyClearance)}
                          </span>
                        </>
                      ) : member.safetyClearance === null ? (
                        "Nog niet"
                      ) : onReveal ? (
                        <PasskeyHidden onReveal={onReveal} width="short" />
                      ) : null}
                    </TableCell>
                  ) : null}
                  <TableCell>
                    <div className="flex justify-end">
                      <RowMenu label={`Acties voor ${name}`} items={items} />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
