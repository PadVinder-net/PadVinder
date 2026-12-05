export type CheckTitleBarProps = {
  left: { label: string; onClick(): void; disabled?: boolean };
  title: string;
  /** `pending`: a spinner replaces the label while the action runs; the button stays disabled. */
  right?: { label: string; onClick(): void; disabled?: boolean; pending?: boolean };
};

const sideButton = "min-h-11 min-w-11 px-2 text-base font-medium disabled:text-muted-foreground";

export function CheckTitleBar({ left, title, right }: CheckTitleBarProps) {
  return (
    <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center border-b bg-background px-2">
      <button
        type="button"
        onClick={left.onClick}
        disabled={left.disabled}
        className={`${sideButton} justify-self-start`}
      >
        {left.label}
      </button>
      <h1 className="text-lg font-semibold">{title}</h1>
      {right ? (
        <button
          type="button"
          onClick={right.onClick}
          disabled={right.disabled || right.pending}
          aria-label={right.label}
          className={`${sideButton} justify-self-end`}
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
