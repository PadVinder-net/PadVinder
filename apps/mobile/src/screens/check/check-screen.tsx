import {
  apiErrorCode,
  useAnimalSuggestions,
  useDrainCheck,
  useSpecies,
} from "@padvinder/api-client";
import {
  NOTE_MAX_LENGTH,
  type AppMapDrain,
  type DrainCheckOutcome,
  type RoundDrain,
  type Species,
} from "@padvinder/contracts";
import {
  AnimalGrid,
  ageText,
  Button,
  CheckChoice,
  CheckTitleBar,
  ConfirmDialog,
  DRAIN_TYPE_INSTRUCTIONS,
  DrainTypeInstruction,
  FailureReasons,
  Label,
  mayChangeCheck,
  OtherAnimalSheet,
  scrollShadowClass,
  useScrollShadow,
  type KnownCheck,
  type OtherAnimalEntry,
} from "@padvinder/ui";
import { useReducer, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useFieldQueue } from "../../lib/field-queue/field-queue-provider";
import { knownChecks } from "../../lib/known-checks";
import { useCheckContext, type CheckContext } from "../round/round-context";
import {
  checkDraft,
  fromCheck,
  isComplete,
  newCheckDraft,
  otherTile,
  speciesTile,
  speciesWithoutTile,
  toContent,
  unknownTile,
} from "./check-draft";
import { drainTypeVideoUrl } from "./drain-type-video";
import { nextStepState, stepDepthOf, useLeave, useSaveCheck } from "./use-save-check";
import { Spinner } from "../../components/spinner";

type Drain = RoundDrain | AppMapDrain;
type Step = "instruction" | "choose" | "animals" | "failed";

const frame = "flex min-h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col bg-background";
/** Dieren and Niet gelukt: the title bar stays, and the area under it scrolls with its shadows. */
const fixedFrame = "flex h-[calc(100dvh-var(--connection-bar-height,0px))] flex-col bg-background";

function Notice({ children, onBack }: { children: string; onBack?: () => void }) {
  return (
    <div className={`${frame} items-start gap-4 p-4 text-lg`}>
      <p role="status">{children}</p>
      {onBack ? (
        <Button size="lg" className="h-14 text-lg" onClick={onBack}>
          Terug
        </Button>
      ) : null}
    </div>
  );
}

function Loading() {
  return <Spinner label="Laden" className={`${frame} items-center`} />;
}

/**
 * The check screen: a new check of the drain in the address, or the change of a check (`edit`).
 * It takes the round (or its absence), the position watch and the drains from the layout around
 * it. The step is in the address; the draft lives here and survives the steps.
 */
export function CheckScreen() {
  const { drainId, checkId } = useParams();
  const context = useCheckContext();
  const { leave } = useLeave(context.home);
  const species = useSpecies();
  const known = checkId === undefined ? null : context.check(checkId);
  // Only a check the layout does not know is asked of the server, which waits for a connection.
  const serverCheck = useDrainCheck(known === null ? checkId : undefined);
  const { items } = useFieldQueue();
  const now = new Date();

  const back = leave;
  let check: KnownCheck | null = null;
  if (checkId !== undefined) {
    check =
      known ??
      knownChecks(serverCheck.data ? [serverCheck.data] : [], items, now).find(
        (candidate) => candidate.id === checkId,
      ) ??
      null;
    // A queued create is not on the server yet: wait for the answer only when nothing is queued.
    if (check === null && serverCheck.isPending) return <Loading />;
    if (check === null) {
      return serverCheck.isError && apiErrorCode(serverCheck.error) !== "not_found" ? (
        <Notice onBack={back}>De controle kan nu niet laden. Probeer het later opnieuw.</Notice>
      ) : (
        <Notice onBack={back}>Deze controle is niet gevonden.</Notice>
      );
    }
  }
  const drain = context.drain(check?.drainId ?? drainId ?? "");
  if (drain === null) return <Notice onBack={back}>Deze put is niet gevonden.</Notice>;
  if (species.isError) {
    return (
      <Notice onBack={back}>De dieren kunnen nu niet laden. Probeer het later opnieuw.</Notice>
    );
  }
  if (!species.data) return <Loading />;
  if (check !== null && !mayChangeCheck(check, now)) {
    return <Notice onBack={back}>Je kunt deze controle niet meer wijzigen.</Notice>;
  }
  // Keyed, so another check or drain starts from its own draft.
  return (
    <CheckFlow
      key={check?.id ?? drain.id}
      context={context}
      drain={drain}
      check={check}
      species={species.data.species}
      now={now}
    />
  );
}

function lastCheckLine(drain: Drain, now: Date): string {
  if (!("checkStatus" in drain)) return "";
  const at = drain.checkStatus.lastCheckedAt;
  return at === null ? "Nog niet gecontroleerd" : `Laatste controle: ${ageText(at, now)}`;
}

function CheckFlow({
  context,
  drain,
  check,
  species,
  now,
}: {
  context: CheckContext;
  drain: Drain;
  check: KnownCheck | null;
  species: Species[];
  now: Date;
}) {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const depth = stepDepthOf(location.state);
  const [draft, dispatch] = useReducer(checkDraft, undefined, () =>
    check ? fromCheck(check, species) : newCheckDraft(species),
  );
  const [otherOpen, setOtherOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const saver = useSaveCheck(context);
  const suggestions = useAnimalSuggestions(context.organizationId).data?.suggestions ?? [];
  const edit = check !== null;
  const busy = saver.pending !== null;

  const content = drain.type ? DRAIN_TYPE_INSTRUCTIONS[drain.type] : undefined;
  const instruction =
    content?.video === undefined
      ? content
      : { ...content, video: drainTypeVideoUrl(content.video) };
  const instructionDue =
    !edit &&
    context.roundId !== null &&
    instruction !== undefined &&
    drain.type !== null &&
    !context.instructionsSeen.has(drain.type);
  const param = params.get("step");
  const step: Step =
    param === "animals" || param === "failed" ? param : instructionDue ? "instruction" : "choose";
  const shadows = useScrollShadow(step === "animals" || step === "failed");

  const goTo = (next: "animals" | "failed") =>
    navigate({ search: `?step=${next}` }, { state: nextStepState(location.state, location) });
  const goBack = () =>
    depth > 0 ? navigate(-1) : navigate({ search: "" }, { replace: true, state: location.state });
  const instructionDone = () => {
    if (drain.type !== null) context.markInstructionSeen(drain.type);
    navigate({ search: "" }, { replace: true, state: location.state });
  };

  const submit = (outcome: DrainCheckOutcome) => {
    const content = toContent(draft, outcome);
    return check ? saver.change(check, drain, content) : saver.save(drain, content);
  };
  const choose = (outcome: DrainCheckOutcome) => {
    dispatch({ type: "choose", outcome });
    if (outcome === "empty") {
      void submit("empty");
    } else if (outcome === "failed") goTo("failed");
    else goTo("animals");
  };

  const otherEntries: OtherAnimalEntry[] = [
    { kind: "unknown", label: "Onbekend" },
    ...speciesWithoutTile(species, draft.tiles).map((entry): OtherAnimalEntry => ({
      kind: "species",
      speciesId: entry.id,
      label: entry.dutchName,
    })),
    ...suggestions.flatMap((entry): OtherAnimalEntry[] =>
      entry.kind === "other"
        ? [{ kind: "other", otherName: entry.otherName, label: entry.otherName }]
        : [],
    ),
  ];

  const title = `Put ${drain.municipalId}`;
  const street = [drain.street, drain.houseNumber].filter(Boolean).join(" ") || null;

  if (step === "instruction" && instruction && drain.type) {
    return (
      <div className={frame}>
        <CheckTitleBar
          left={{ label: "Annuleer", onClick: saver.leave, disabled: busy }}
          title={title}
          subtitle={street}
        />
        <DrainTypeInstruction
          type={drain.type}
          instruction={instruction}
          onNext={instructionDone}
        />
      </div>
    );
  }

  if (step === "choose") {
    return (
      <div className={frame}>
        <CheckTitleBar
          left={{ label: "Annuleer", onClick: saver.leave, disabled: busy }}
          title={title}
          subtitle={street}
          {...(check
            ? {
                right: {
                  label: "Verwijder",
                  onClick: () => setConfirmRemove(true),
                  disabled: busy,
                  destructive: true,
                },
              }
            : {})}
        />
        <CheckChoice
          lastCheck={lastCheckLine(drain, now)}
          {...(check ? { current: check.outcome } : {})}
          busy={busy}
          pending={saver.pending === "remove" ? null : saver.pending}
          onAnimals={() => choose("animals")}
          onEmpty={() => choose("empty")}
          onFailed={() => choose("failed")}
        />
        <ConfirmDialog
          open={confirmRemove}
          title="Verwijder controle"
          text="Weet je zeker dat je deze controle verwijdert?"
          confirmLabel="Verwijder controle"
          destructive
          pending={saver.pending === "remove"}
          onConfirm={() => check && void saver.remove(check, drain)}
          onCancel={() => setConfirmRemove(false)}
        />
      </div>
    );
  }

  const outcome = step === "animals" ? "animals" : "failed";
  return (
    <div className={fixedFrame}>
      <CheckTitleBar
        left={{ label: "Terug", onClick: goBack, disabled: busy }}
        title={title}
        subtitle={street}
        right={{
          label: "Bewaar",
          onClick: () => {
            // Nothing counted: ask whether the drain was empty instead of refusing the tap.
            if (outcome === "animals" && !isComplete(draft, outcome)) setConfirmEmpty(true);
            else void submit(outcome);
          },
          disabled: busy || (outcome === "failed" && !isComplete(draft, outcome)),
          pending: busy,
        }}
      />
      <div className="relative min-h-0 flex-1">
        <div ref={shadows.top} aria-hidden="true" className={scrollShadowClass.top} />
        <div ref={shadows.bottom} aria-hidden="true" className={scrollShadowClass.bottom} />
        <div ref={shadows.scroller} className="h-full overflow-y-auto">
          <div ref={shadows.content}>
            {outcome === "animals" ? (
              <AnimalGrid
                tiles={draft.tiles}
                onChange={(key, counts) => dispatch({ type: "count", key, ...counts })}
                onOpenOther={() => setOtherOpen(true)}
              />
            ) : (
              <FailureReasons
                reason={draft.reason}
                text={draft.text}
                onChange={({ reason, text }) => dispatch({ type: "reason", reason, text })}
              />
            )}
            <div className="flex flex-col gap-2 p-4">
              <Label htmlFor="check-note" className="text-base">
                Opmerking (optioneel)
              </Label>
              <textarea
                id="check-note"
                maxLength={NOTE_MAX_LENGTH}
                rows={3}
                value={draft.note}
                onChange={(event) => dispatch({ type: "note", note: event.target.value })}
                className="w-full rounded-lg border bg-background p-3 text-base"
              />
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmEmpty}
        title="Geen dieren geteld"
        text="Je hebt geen dieren geteld. Was de put leeg?"
        confirmLabel="Put was leeg"
        cancelLabel="Terug"
        pending={saver.pending === "empty"}
        onConfirm={() => choose("empty")}
        onCancel={() => setConfirmEmpty(false)}
      />
      {otherOpen ? (
        <OtherAnimalSheet
          entries={otherEntries}
          speciesNames={species.filter((one) => one.active).map((one) => one.dutchName)}
          onClose={() => setOtherOpen(false)}
          onPick={(entry) => {
            dispatch({
              type: "addTile",
              tile:
                entry.kind === "unknown"
                  ? unknownTile()
                  : entry.kind === "species"
                    ? speciesTile(entry.speciesId ?? "", entry.label)
                    : otherTile(entry.otherName ?? ""),
            });
            setOtherOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
