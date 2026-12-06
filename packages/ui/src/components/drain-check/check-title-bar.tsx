export type CheckTitleBarProps = {
  left: { label: string; onClick(): void; disabled?: boolean };
  title: string;
  /** A smaller line under the title, such as the drain's address. */
  subtitle?: string | null;
  /** `pending`: a spinner replaces the label while the action runs; the button stays disabled. */
  right?: {
    label: string;
    onClick(): void;
    disabled?: boolean;
    pending?: boolean;
    destructive?: boolean;
  };
};

const sideButton = "min-h-11 min-w-11 px-2 text-base font-medium disabled:text-muted-foreground";

export function CheckTitleBar({ left, title, subtitle, right }: CheckTitleBarProps) {
  return (
    <header className="sticky top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center border-b bg-background px-2">
      <button
        type="button"
        onClick={left.onClick}
        disabled={left.disabled}
        className={`${sideButton} justify-self-start`}
      >
        {left.label}
      </button>
      <div className="min-w-0 py-1 text-center">
        <h1 className="truncate text-lg font-semibold">{title}</h1>
        {subtitle ? <p className="truncate text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {right ? (
        <button
          type="button"
          onClick={right.onClick}
          disabled={right.disabled || right.pending}
          aria-label={right.label}
          className={`${sideButton} justify-self-end ${right.destructive ? "text-destructive" : ""}`}
        >
          {right.pending ? (
            <span
              role="status"
              aria-label="Bezig met bewaren"
              className="inline-block size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground align-middle"
            />
          ) : (
            right.label
          )}
        </button>
      ) : (
        <span />
      )}
    </header>
  );
}
