import { Button } from "../ui/button";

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
        <Button type="button" onClick={action.onClick} className="h-11 shrink-0 text-base">
          {action.label}
        </Button>
      )}
    </div>
  );
}
