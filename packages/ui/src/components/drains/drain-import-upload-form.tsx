import {
  drainFileName,
  parseDrainFile,
  SUPPORTED_DRAIN_SRIDS,
  type DrainSrid,
} from "@padvinder/contracts";
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { drainCountText, sridLabel } from "../../lib/drains";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { DrainFileIssues } from "./drain-file-issues";

type Reading = { name: string; drains: number | null; srid: DrainSrid | null };

export type DrainImportUploadFormProps = {
  /** Shown as the Organisatie select when there is more than one. */
  organizations: { id: string; name: string }[];
  organizationId: string;
  onOrganizationChange(id: string): void;
  pending: boolean;
  /** A Dutch text for an error that is not about the file. */
  error: string | null;
  issues: { path: string; code?: string }[];
  onSubmit(input: { file: File; srid?: DrainSrid }): void;
  /** Called when another file is chosen, so the page can drop the answer about the last one. */
  onFileChange?(): void;
  /** For stories only: a file read on mount. */
  defaultFile?: File;
};

export function DrainImportUploadForm({
  organizations,
  organizationId,
  onOrganizationChange,
  pending,
  error,
  issues,
  onSubmit,
  onFileChange,
  defaultFile,
}: DrainImportUploadFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [chosen, setChosen] = useState<DrainSrid | null>(null);
  const [missingSystem, setMissingSystem] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  async function choose(next: File) {
    const ticket = ++latest.current;
    onFileChange?.();
    setFile(next);
    setChosen(null);
    setMissingSystem(false);
    setReading({ name: drainFileName(next.name), drains: null, srid: null });
    let result: ReturnType<typeof parseDrainFile> | null = null;
    try {
      result = parseDrainFile(await next.text());
    } catch {
      result = null;
    }
    if (ticket !== latest.current) return;
    setReading({
      name: drainFileName(next.name),
      drains: result?.ok ? result.features.length : null,
      srid: result?.ok ? result.srid : null,
    });
  }

  useEffect(() => {
    if (defaultFile) void choose(defaultFile);
    // Read once, on mount.
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) {
      input.current?.focus();
      return;
    }
    const srid = reading?.srid ?? chosen;
    if (srid === null) {
      setMissingSystem(true);
      return;
    }
    onSubmit(reading?.srid ? { file } : { file, srid });
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped) void choose(dropped);
  }

  return (
    <form onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-6">
      {organizations.length > 1 ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="drain-import-organization" className="text-base">
            Organisatie
          </Label>
          <Select value={organizationId} onValueChange={onOrganizationChange}>
            <SelectTrigger id="drain-import-organization" className="h-11">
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
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="drain-import-file" className="text-base">
          Bestand
        </Label>
        <label
          htmlFor="drain-import-file"
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
          className={cn(
            "flex min-h-28 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed p-6 text-center text-base has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
            dragging ? "border-primary bg-accent" : "border-input",
          )}
        >
          <input
            ref={input}
            id="drain-import-file"
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            className="sr-only"
            onChange={(event) => {
              const picked = event.target.files?.[0];
              // Emptied, so picking the same file again fires another change.
              event.target.value = "";
              if (picked) void choose(picked);
            }}
          />
          {reading ? (
            <span className="font-medium">
              {reading.drains === null
                ? reading.name
                : `${reading.name} · ${drainCountText(reading.drains)} gevonden`}
            </span>
          ) : (
            "Sleep het bestand hierheen of kies een bestand"
          )}
        </label>
      </div>

      {reading ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="drain-import-srid" className="text-base">
            Coördinatenstelsel
          </Label>
          {reading.srid !== null ? (
            <p id="drain-import-srid" className="text-base">
              {sridLabel(reading.srid)} uit het bestand
            </p>
          ) : (
            <Select
              value={chosen === null ? "" : String(chosen)}
              onValueChange={(value) => {
                setChosen(Number(value) as DrainSrid);
                setMissingSystem(false);
              }}
            >
              <SelectTrigger id="drain-import-srid" className="h-11">
                <SelectValue placeholder="Kies het coördinatenstelsel" />
              </SelectTrigger>
              <SelectContent>
                {SUPPORTED_DRAIN_SRIDS.map((srid) => (
                  <SelectItem key={srid} value={String(srid)}>
                    {sridLabel(srid)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {missingSystem ? (
            <p role="alert" className="text-base text-destructive">
              Kies het coördinatenstelsel van het bestand.
            </p>
          ) : null}
        </div>
      ) : null}

      {issues.length > 0 ? <DrainFileIssues issues={issues} /> : null}
      {error ? (
        <p role="alert" className="text-base text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={pending} className="self-start">
        Volgende
      </Button>
    </form>
  );
}
