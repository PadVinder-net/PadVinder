export type ConnectionBarCounts = {
  online: boolean;
  /** True while the maintenance site answers instead of the API. */
  maintenance: boolean;
  /** Every waiting item, rounds included. */
  waitingCount: number;
  waitingCheckCount: number;
  refusedCheckCount: number;
  refusedRoundCount: number;
  /** True while the app sends its kept copies again after a restore. */
  replaying: boolean;
  /** The checks among those copies still to send. */
  replayCheckCount: number;
};

export type ConnectionBarProps = ConnectionBarCounts & { onOpenRefused(): void };

export type ConnectionBarText = {
  kind: "offline" | "maintenance" | "sending" | "refused";
  title: string;
  subtitle: string | null;
};

function checksText(count: number, one: string, many: string): string {
  return count === 1 ? `1 controle ${one}` : `${count} controles ${many}`;
}

/** What the bar says, or null when it is hidden. Something refused wins over the rest. */
export function connectionBarText(counts: ConnectionBarCounts): ConnectionBarText | null {
  if (counts.refusedCheckCount > 0) {
    return {
      kind: "refused",
      title: checksText(counts.refusedCheckCount, "is niet bewaard", "zijn niet bewaard"),
      subtitle: null,
    };
  }
  if (counts.refusedRoundCount > 0) {
    return { kind: "refused", title: "Je ronde is niet bewaard", subtitle: null };
  }
  if (counts.online && !counts.maintenance && counts.waitingCount === 0 && !counts.replaying) {
    return null;
  }
  // While a replay runs the queue waits for its lock, so the replay's count is what moves.
  const subtitle = counts.replaying
    ? counts.replayCheckCount > 0
      ? checksText(counts.replayCheckCount, "opnieuw versturen", "opnieuw versturen")
      : null
    : counts.waitingCheckCount > 0
      ? checksText(counts.waitingCheckCount, "nog te versturen", "nog te versturen")
      : null;
  if (!counts.online) return { kind: "offline", title: "Offline", subtitle };
  if (counts.maintenance) return { kind: "maintenance", title: "Onderhoud", subtitle };
  return { kind: "sending", title: "Versturen…", subtitle };
}

function WrenchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-6 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6.001 6.001 0 0 1 7.057-8.259c.438.12.54.662.219.984z" />
    </svg>
  );
}

function WifiOffIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-6 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 20h.01" />
      <path d="M8.5 16.43a5 5 0 0 1 7 0" />
      <path d="M5 12.86a10 10 0 0 1 5.17-2.69" />
      <path d="M19 12.86a10 10 0 0 0-2.01-1.52" />
      <path d="M2 8.82a15 15 0 0 1 4.18-2.65" />
      <path d="M22 8.82a15 15 0 0 0-11.29-3.76" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

/** The state of the field queue, sticky at the top of every screen. */
export function ConnectionBar({ onOpenRefused, ...counts }: ConnectionBarProps) {
  const text = connectionBarText(counts);
  if (text === null) return null;
  return (
    <div role="status" className="sticky top-0 z-20">
      {text.kind === "refused" ? (
        <button
          type="button"
          onClick={onOpenRefused}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 bg-destructive px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 text-left text-base font-semibold text-white focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {text.title}
          <span aria-hidden="true" className="text-xl leading-none">
            ›
          </span>
        </button>
      ) : (
        <div
          className={
            text.kind === "offline" || text.kind === "maintenance"
              ? "flex items-center gap-3 bg-foreground px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 text-background"
              : "flex items-center gap-3 bg-muted px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 text-foreground"
          }
        >
          {text.kind === "offline" ? <WifiOffIcon /> : null}
          {text.kind === "maintenance" ? <WrenchIcon /> : null}
          <div className="flex flex-col">
            <span className="text-base font-semibold">{text.title}</span>
            {text.subtitle === null ? null : <span className="text-sm">{text.subtitle}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
