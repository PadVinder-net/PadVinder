import { cn } from "../../lib/utils";

export type FilterBadgesProps<T extends string> = {
  items: { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
  /** The accessible name of the group. */
  label: string;
};

/** Pill buttons of which exactly one is chosen. A count goes in the item's `label`. */
export function FilterBadges<T extends string>({
  items,
  value,
  onChange,
  label,
}: FilterBadgesProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {items.map((item) => {
        const checked = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(item.value)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
              checked
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-accent",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
