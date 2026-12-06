import { cn } from "@padvinder/ui";

/** The app's one loading spinner; `label` names what loads, for a screen reader. */
export function Spinner({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" aria-label={label} className={cn("flex justify-center", className)}>
      <span
        aria-hidden="true"
        className="size-8 animate-spin rounded-full border-4 border-gray-300 border-t-primary"
      />
    </div>
  );
}
