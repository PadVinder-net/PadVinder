import { SpeciesTile } from "./species-tile";

export type AnimalTileModel = {
  key: string;
  kind: "species" | "unknown" | "other";
  speciesId?: string;
  otherName?: string;
  name: string;
  picture: string;
  alive: number;
  dead: number;
};

export type AnimalGridProps = {
  tiles: AnimalTileModel[];
  onChange(key: string, counts: { alive: number; dead: number }): void;
  onOpenOther(): void;
};

export function AnimalGrid({ tiles, onChange, onOpenOther }: AnimalGridProps) {
  return (
    <div className="grid grid-cols-2 items-start gap-3 p-3">
      {tiles.map((tile) => (
        <SpeciesTile
          key={tile.key}
          name={tile.name}
          picture={tile.picture}
          alive={tile.alive}
          dead={tile.dead}
          onChange={(counts) => onChange(tile.key, counts)}
        />
      ))}
      <button
        type="button"
        onClick={onOpenOther}
        className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-border p-4 text-base font-medium"
      >
        <span aria-hidden className="text-5xl leading-none font-light text-border">
          +
        </span>
        Ander dier…
      </button>
    </div>
  );
}
