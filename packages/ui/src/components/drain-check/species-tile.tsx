import { CountButton } from "./count-button";

export type SpeciesTileProps = {
  name: string;
  picture: string;
  alive: number;
  dead: number;
  onChange(counts: { alive: number; dead: number }): void;
};

export function SpeciesTile({ name, picture, alive, dead, onChange }: SpeciesTileProps) {
  return (
    <div
      role="group"
      aria-label={name}
      className="relative aspect-[1/2] overflow-hidden rounded-2xl bg-muted [--tile-inset:0.5rem] [--tile-radius:1rem]"
    >
      <img src={picture} alt="" className="absolute inset-0 size-full object-cover object-top" />
      <div className="absolute inset-x-0 bottom-0 flex min-h-1/2 flex-col justify-end gap-2 bg-gradient-to-t from-black/90 to-black/60 p-[var(--tile-inset)] backdrop-blur-md">
        <p className="flex min-h-12 items-center justify-center text-center text-base leading-tight font-semibold text-white">
          {name}
        </p>
        <CountButton
          tone="alive"
          count={alive}
          onChange={(next) => onChange({ alive: next, dead })}
        />
        <CountButton
          tone="dead"
          count={dead}
          onChange={(next) => onChange({ alive, dead: next })}
        />
      </div>
    </div>
  );
}
