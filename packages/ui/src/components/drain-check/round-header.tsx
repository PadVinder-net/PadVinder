import { formatTime } from "../../lib/format";

export type RoundHeaderProps = {
  name: string;
  startedAt: string;
  checked: number;
  total: number;
  onStop(): void;
};

export function RoundHeader({ name, startedAt, checked, total, onStop }: RoundHeaderProps) {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-background px-3 py-2">
      <div className="min-w-0">
        <h1 className="truncate text-lg font-semibold">{name}</h1>
        <p className="text-sm text-muted-foreground">
          {`Gestart om ${formatTime(startedAt)} · ${checked} van ${total} putten`}
        </p>
      </div>
      <button
        type="button"
        onClick={onStop}
        className="min-h-11 shrink-0 rounded-md px-3 text-base font-medium text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        Stop ronde
      </button>
    </header>
  );
}
