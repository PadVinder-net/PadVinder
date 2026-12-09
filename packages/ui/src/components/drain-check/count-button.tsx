import { cn } from "../../lib/utils";

export type CountButtonProps = {
  tone: "alive" | "dead";
  count: number;
  onChange(count: number): void;
};

const toneClasses = {
  alive: "bg-green-700 text-white",
  dead: "bg-neutral-600 text-white",
};
const toneLabels = { alive: "levend", dead: "dood" };

const shape =
  "min-h-12 w-full rounded-[calc(var(--tile-radius,1rem)-var(--tile-inset,0.5rem))] text-base font-semibold";

export function CountButton({ tone, count, onChange }: CountButtonProps) {
  const label = toneLabels[tone];
  if (count <= 0) {
    return (
      <button type="button" onClick={() => onChange(1)} className={cn(shape, toneClasses[tone])}>
        +1 {label}
      </button>
    );
  }
  return (
    <div className={cn(shape, "flex items-stretch", toneClasses[tone])}>
      <button
        type="button"
        aria-label={`Een ${label} minder`}
        onClick={() => onChange(count - 1)}
        className="min-w-14 text-2xl"
      >
        −
      </button>
      <div className="flex flex-1 flex-col items-center justify-center leading-tight">
        <span className="text-xl">{count}</span>
        <span className="text-xs font-normal">{label}</span>
      </div>
      <button
        type="button"
        aria-label={`Een ${label} erbij`}
        onClick={() => onChange(count + 1)}
        className="min-w-14 text-2xl"
      >
        +
      </button>
    </div>
  );
}
