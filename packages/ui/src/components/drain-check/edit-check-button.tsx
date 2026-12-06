import type { KnownCheck } from "../../lib/known-check";

/** Whether the person may still change the check: before `mayChangeUntil`. */
export function mayChangeCheck(check: Pick<KnownCheck, "mayChangeUntil">, now: Date): boolean {
  return new Date(check.mayChangeUntil) > now;
}

export type EditCheckButtonProps = { municipalId: string; onClick(): void };

/** The pencil beside a check the person may still change. */
export function EditCheckButton({ municipalId, onClick }: EditCheckButtonProps) {
  return (
    <button
      type="button"
      aria-label={`Wijzig je controle van put ${municipalId}`}
      onClick={onClick}
      className="min-h-11 min-w-11 cursor-pointer rounded-md text-xl focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span aria-hidden="true">✎</span>
    </button>
  );
}
