import { useId, useState } from "react";
import { FieldError, inputClass, labelClass } from "../login/form-parts";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

export const puttenrouteInfoText =
  "Een puttenroute is een traject om putten te controleren. Wie hem loopt, moet eerst de veiligheidstoets doen. Op een ander traject kunnen ook putten liggen, maar controleren is daar optioneel.";

export type TransectFieldsProps = {
  name: string;
  onNameChange(name: string): void;
  nameError?: string;
  workingGroups: { id: string; name: string }[];
  workingGroupId: string;
  onWorkingGroupChange(id: string): void;
  /** Starts with the ⓘ text open (for the story). */
  initialInfoOpen?: boolean;
};

export function TransectFields({
  name,
  onNameChange,
  nameError,
  workingGroups,
  workingGroupId,
  onWorkingGroupChange,
  initialInfoOpen = false,
}: TransectFieldsProps) {
  const id = useId();
  const [infoOpen, setInfoOpen] = useState(initialInfoOpen);
  return (
    <div className="flex flex-col gap-4 text-lg">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-name`} className={labelClass}>
          Naam
        </Label>
        <Input
          id={`${id}-name`}
          type="text"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? `${id}-name-error` : undefined}
          className={inputClass}
        />
        <FieldError id={`${id}-name-error`} message={nameError} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-group`} className={labelClass}>
          Werkgroep
        </Label>
        <Select
          value={workingGroupId}
          onValueChange={onWorkingGroupChange}
          disabled={workingGroups.length <= 1}
        >
          <SelectTrigger id={`${id}-group`} className={inputClass}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {workingGroups.map((group) => (
              <SelectItem key={group.id} value={group.id}>
                {group.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <Checkbox id={`${id}-kind`} checked disabled className="size-6" />
          <Label htmlFor={`${id}-kind`} className={labelClass}>
            Puttenroute
          </Label>
          <button
            type="button"
            aria-label="Wat is een puttenroute?"
            aria-expanded={infoOpen}
            aria-controls={`${id}-info`}
            onClick={() => setInfoOpen(!infoOpen)}
            className="inline-flex size-11 items-center justify-center rounded-md text-xl text-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span aria-hidden="true">ⓘ</span>
          </button>
        </div>
        {infoOpen ? (
          <p id={`${id}-info`} className="text-muted-foreground">
            {puttenrouteInfoText}
          </p>
        ) : null}
      </div>
    </div>
  );
}
