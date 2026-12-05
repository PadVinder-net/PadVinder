import type {
  DrainCheck,
  CreateDrainCheckRequest,
  UpdateDrainCheckRequest,
} from "@padvinder/contracts";
import type { KnownCheck } from "@padvinder/ui";
import type { FieldQueueItem } from "./field-queue/queue-item";

const DAY_MS = 24 * 60 * 60 * 1000;

function fromServer(check: DrainCheck): KnownCheck {
  return {
    id: check.id,
    drainId: check.drainId,
    roundId: check.roundId,
    observedAt: check.observedAt,
    outcome: check.outcome,
    failureReason: check.failureReason,
    failureText: check.failureText,
    note: check.note,
    animals: check.animals,
    mayChangeUntil: check.mayChangeUntil,
    pending: false,
  };
}

function fromCreate(body: CreateDrainCheckRequest): KnownCheck {
  return {
    id: body.id,
    drainId: body.drainId,
    roundId: body.roundId,
    observedAt: body.observedAt,
    outcome: body.outcome,
    failureReason: body.failureReason,
    failureText: body.failureText,
    note: body.note,
    animals: body.animals,
    mayChangeUntil: new Date(Date.parse(body.observedAt) + DAY_MS).toISOString(),
    pending: true,
  };
}

function checkIdOf(item: FieldQueueItem): string {
  return item.subject.checkId ?? item.request.path.split("/").at(-1) ?? "";
}

/**
 * The server's checks with the waiting queue applied in queue order, which is what every screen
 * shows. Refused items are left out: the server did not take them.
 */
export function knownChecks(
  server: readonly DrainCheck[],
  items: readonly FieldQueueItem[],
  // Reserved for rules that depend on the clock; the 24 hours follow `observedAt`.
  _now: Date,
): KnownCheck[] {
  const checks = new Map<string, KnownCheck>(server.map((check) => [check.id, fromServer(check)]));
  for (const item of items) {
    if (item.state !== "waiting") continue;
    if (item.kind === "drainCheck.create") {
      const body = item.request.body as CreateDrainCheckRequest;
      if (!checks.has(body.id)) checks.set(body.id, fromCreate(body));
    } else if (item.kind === "drainCheck.change") {
      const id = checkIdOf(item);
      const current = checks.get(id);
      if (current === undefined) continue;
      const body = item.request.body as UpdateDrainCheckRequest;
      const merged = { ...current, pending: true };
      for (const field of ["outcome", "failureReason", "failureText", "note", "animals"] as const) {
        if (body[field] !== undefined) Object.assign(merged, { [field]: body[field] });
      }
      checks.set(id, merged);
    } else if (item.kind === "drainCheck.remove") {
      checks.delete(checkIdOf(item));
    }
  }
  return [...checks.values()];
}
