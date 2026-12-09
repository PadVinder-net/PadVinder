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
      className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-muted [--tile-inset:0.5rem] [--tile-radius:1rem]"
    >
      <img src={picture} alt="" className="absolute inset-0 size-full object-cover object-top" />
      {/* As high as its content, so a one-line name shows more of the picture. The gradient and
          the blur fade out over the top padding, to nothing at the top. */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col justify-end gap-2 bg-linear-to-t from-black/40 to-transparent p-[var(--tile-inset)] pt-8 backdrop-blur-md [mask-image:linear-gradient(to_bottom,transparent,black_2rem)]">
        <p className="text-center text-base leading-tight font-semibold text-white text-shadow-sm text-shadow-black/20">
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
