export type NoticeBarProps = {
  title: string;
  text?: string;
  action?: { label: string; onClick(): void };
};

export function NoticeBar({ title, text, action }: NoticeBarProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted px-3 py-3">
      <div className="min-w-0">
        <p className="text-base font-semibold">{title}</p>
        {text !== undefined && <p className="text-sm text-gray-600">{text}</p>}
      </div>
      {action !== undefined && (
        <button
          type="button"
          onClick={action.onClick}
          className="min-h-11 shrink-0 rounded-md bg-foreground px-4 text-base font-medium text-background focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
