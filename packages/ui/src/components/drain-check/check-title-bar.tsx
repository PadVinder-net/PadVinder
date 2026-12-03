export type CheckTitleBarProps = {
  left: { label: string; onClick(): void };
  title: string;
  right?: { label: string; onClick(): void; disabled?: boolean };
};

const sideButton = "min-h-11 min-w-11 px-2 text-base font-medium disabled:text-muted-foreground";

export function CheckTitleBar({ left, title, right }: CheckTitleBarProps) {
  return (
    <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center border-b bg-background px-2">
      <button type="button" onClick={left.onClick} className={`${sideButton} justify-self-start`}>
        {left.label}
      </button>
      <h1 className="text-lg font-semibold">{title}</h1>
      {right ? (
        <button
          type="button"
          onClick={right.onClick}
          disabled={right.disabled}
          className={`${sideButton} justify-self-end`}
        >
          {right.label}
        </button>
      ) : (
        <span />
      )}
    </header>
  );
}
