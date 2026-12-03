import type {
  CreateDrainCheckRequest,
  StartRoundRequest,
  StopRoundRequest,
  UpdateDrainCheckRequest,
} from "@padvinder/contracts";
import { newId } from "../new-id";
import type { FieldQueueItem, FieldWriteKind } from "./queue-item";

type Subject = FieldQueueItem["subject"];

function fieldWrite(
  accountId: string,
  kind: FieldWriteKind,
  request: FieldQueueItem["request"],
  subject: Subject,
): FieldQueueItem {
  return {
    id: newId(),
    format: 1,
    accountId,
    kind,
    request,
    subject,
    queuedAt: new Date().toISOString(),
    state: "waiting",
    attempts: 0,
    refusal: null,
  };
}

export function startRoundItem(
  accountId: string,
  body: StartRoundRequest,
  subject: Subject,
): FieldQueueItem {
  return fieldWrite(
    accountId,
    "round.start",
    { method: "POST", path: "/api/rounds", body },
    subject,
  );
}

export function stopRoundItem(
  accountId: string,
  roundId: string,
  body: StopRoundRequest,
  subject: Subject,
): FieldQueueItem {
  return fieldWrite(
    accountId,
    "round.stop",
    { method: "POST", path: stopRoundPath(roundId), body },
    subject,
  );
}

export function createCheckItem(
  accountId: string,
  body: CreateDrainCheckRequest,
  subject: Subject,
): FieldQueueItem {
  return fieldWrite(
    accountId,
    "drainCheck.create",
    { method: "POST", path: "/api/drain-checks", body },
    subject,
  );
}

export function changeCheckItem(
  accountId: string,
  checkId: string,
  body: UpdateDrainCheckRequest,
  subject: Subject,
): FieldQueueItem {
  return fieldWrite(
    accountId,
    "drainCheck.change",
    { method: "PATCH", path: `/api/drain-checks/${checkId}`, body },
    subject,
  );
}

export function removeCheckItem(
  accountId: string,
  checkId: string,
  subject: Subject,
): FieldQueueItem {
  return fieldWrite(
    accountId,
    "drainCheck.remove",
    { method: "DELETE", path: `/api/drain-checks/${checkId}`, body: null },
    subject,
  );
}

export function stopRoundPath(roundId: string): string {
  return `/api/rounds/${roundId}/stop`;
}
