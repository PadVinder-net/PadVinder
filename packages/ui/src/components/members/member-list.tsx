import type { Member, WorkingGroupSummary } from "@padvinder/contracts";
import { useId, useState } from "react";
import { displayName } from "../../lib/display-name";
import {
  lacksSafetyClearance,
  SAFETY_CLEARANCE_FILTER_LABEL,
  safetyClearanceLine,
  showsSafetyClearance,
} from "../../lib/safety-clearance";
import { PasskeyHidden } from "../passkeys/passkey-hidden";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";

export type MemberListProps = {
  groups: { workingGroup: WorkingGroupSummary; members: Member[] }[];
  /** Without it the rows are plain text. */
  onOpen?(membershipId: string): void;
  /** Whether the rows of a group open; without it every row opens when `onOpen` is given. */
  canOpen?(workingGroupId: string): boolean;
  /** Groups whose list a passkey confirmation would load: their names show with a grey bar. */
  hiddenGroups?: WorkingGroupSummary[];
  /** Asks for the confirmation; the bars show only with it. */
  onReveal?(): void;
  /** Whether the rows of a group open although they are no `canOpen`: its list carries `passkeyReveals`. */
  revealable?(workingGroupId: string): boolean;
  /** Starts with the filter on "nog niet" (for stories and tests). */
  initialOnlyWithoutClearance?: boolean;
};

const rowClass = "flex min-h-14 w-full items-center gap-2 rounded-lg border bg-card px-4 py-3";

export function MemberList({
  groups,
  onOpen,
  canOpen = () => true,
  hiddenGroups = [],
  onReveal,
  revealable = () => false,
  initialOnlyWithoutClearance = false,
}: MemberListProps) {
  const filterId = useId();
  const [onlyWithout, setOnlyWithout] = useState(initialOnlyWithoutClearance);
  // Only coordinators and admins get the safety clearance, so only they get the filter. With it
  // on, the groups whose list has no clearances (where the user is a volunteer) are left out.
  const filterable = groups.some(({ members }) => showsSafetyClearance(members));
  const filtering = filterable && onlyWithout;
  const shownGroups = filtering
    ? groups
        .filter(({ members }) => showsSafetyClearance(members))
        .map((group) => ({ ...group, members: group.members.filter(lacksSafetyClearance) }))
    : groups;
  const shownHidden = onReveal && !filtering ? hiddenGroups : [];
  const showSubheadings = shownGroups.length + shownHidden.length > 1;
  return (
    <section className="flex flex-col gap-4 text-lg">
      <h2 className="text-2xl font-semibold">Leden</h2>
      {filterable ? (
        <div className="flex min-h-12 items-center gap-3">
          <Switch id={filterId} checked={onlyWithout} onCheckedChange={setOnlyWithout} />
          <Label htmlFor={filterId} className="text-lg">
            {SAFETY_CLEARANCE_FILTER_LABEL}
          </Label>
        </div>
      ) : null}
      {shownGroups.map(({ workingGroup, members }) => {
        const open =
          onOpen && (canOpen(workingGroup.id) || revealable(workingGroup.id)) ? onOpen : undefined;
        return (
          <div key={workingGroup.id} className="flex flex-col gap-2">
            {showSubheadings ? (
              <h3 className="text-xl font-semibold">{workingGroup.name}</h3>
            ) : null}
            {members.length === 0 ? (
              <p>
                {filtering
                  ? "Iedereen in deze werkgroep heeft de veiligheidstoets gedaan."
                  : "Deze werkgroep heeft nog geen leden."}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {members.map((member) => {
                  const nameLine = (
                    <>
                      <span className="font-medium">
                        {displayName(member.name, member.hasLoggedIn)}
                      </span>
                      {member.isCoordinator ? (
                        <span className="text-base text-muted-foreground">coördinator</span>
                      ) : null}
                    </>
                  );
                  const content =
                    member.safetyClearance === undefined ? (
                      nameLine
                    ) : (
                      <span className="flex flex-col">
                        <span className="flex items-center gap-2">{nameLine}</span>
                        <span className="text-base text-muted-foreground">
                          {safetyClearanceLine(member.safetyClearance)}
                        </span>
                      </span>
                    );
                  return (
                    <li key={member.membershipId}>
                      {open ? (
                        <button
                          type="button"
                          onClick={() => open(member.membershipId)}
                          className={`${rowClass} text-left`}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className={rowClass}>{content}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      {shownHidden.map((workingGroup) => (
        <div key={workingGroup.id} className="flex flex-col gap-2">
          <h3 className="text-xl font-semibold">{workingGroup.name}</h3>
          <PasskeyHidden onReveal={onReveal!} />
        </div>
      ))}
    </section>
  );
}
