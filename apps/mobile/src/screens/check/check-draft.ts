import {
  normalizeOtherAnimalName,
  type DrainCheckAnimal,
  type DrainCheckContent,
  type DrainCheckOutcome,
  type FailureReason,
  type Species,
} from "@padvinder/contracts";
import { speciesPicture, type AnimalTileModel, type KnownCheck } from "@padvinder/ui";

/** The step lives in the address, not here: the draft only has to survive the steps. */
export type CheckDraft = {
  tiles: AnimalTileModel[];
  reason: FailureReason | null;
  text: string;
  note: string;
};

export type CheckDraftAction =
  | { type: "count"; key: string; alive: number; dead: number }
  | { type: "addTile"; tile: AnimalTileModel }
  | { type: "reason"; reason: FailureReason; text: string }
  | { type: "note"; note: string }
  /** Choosing Leeg or Niet gelukt throws the counts away; Dieren keeps them. */
  | { type: "choose"; outcome: DrainCheckOutcome };

const UNKNOWN_KEY = "unknown";

export function tileKeyOf(
  animal: Pick<DrainCheckAnimal, "kind"> & { speciesId?: string; otherName?: string },
): string {
  return animal.kind === "species"
    ? `species:${animal.speciesId}`
    : animal.kind === "other"
      ? `other:${animal.otherName}`
      : UNKNOWN_KEY;
}

export function unknownTile(): AnimalTileModel {
  return {
    key: UNKNOWN_KEY,
    kind: "unknown",
    name: "Onbekend",
    picture: speciesPicture(null),
    alive: 0,
    dead: 0,
  };
}

export function otherTile(name: string): AnimalTileModel {
  const otherName = normalizeOtherAnimalName(name);
  return {
    key: `other:${otherName}`,
    kind: "other",
    otherName,
    name: otherName,
    picture: speciesPicture(null),
    alive: 0,
    dead: 0,
  };
}

export function speciesTile(speciesId: string, name: string): AnimalTileModel {
  return {
    key: `species:${speciesId}`,
    kind: "species",
    speciesId,
    name,
    picture: speciesPicture(speciesId),
    alive: 0,
    dead: 0,
  };
}

const byDutchName = (a: Species, b: Species) => a.dutchName.localeCompare(b.dutchName, "nl");

/** Every active species with a default tile, by Dutch name. */
export function speciesTiles(species: readonly Species[]): AnimalTileModel[] {
  return species
    .filter((entry) => entry.active && entry.defaultTile)
    .sort(byDutchName)
    .map((entry) => speciesTile(entry.id, entry.dutchName));
}

/**
 * The active species without a default tile and not yet on the screen, by Dutch name: the
 * "Ander dier" sheet offers them.
 */
export function speciesWithoutTile(
  species: readonly Species[],
  tiles: readonly AnimalTileModel[],
): Species[] {
  return species
    .filter(
      (entry) =>
        entry.active &&
        !entry.defaultTile &&
        !tiles.some((tile) => tile.key === tileKeyOf({ kind: "species", speciesId: entry.id })),
    )
    .sort(byDutchName);
}

export function newCheckDraft(species: readonly Species[]): CheckDraft {
  return { tiles: speciesTiles(species), reason: null, text: "", note: "" };
}

/** The draft of a check being changed: its animals counted, its reason and note filled in. */
export function fromCheck(check: KnownCheck, species: readonly Species[]): CheckDraft {
  const draft = newCheckDraft(species);
  const tiles = [...draft.tiles];
  for (const animal of check.animals) {
    const key = tileKeyOf(animal);
    let index = tiles.findIndex((tile) => tile.key === key);
    if (index === -1) {
      const known =
        animal.kind === "species" ? species.find((entry) => entry.id === animal.speciesId) : null;
      tiles.push(
        animal.kind === "unknown"
          ? unknownTile()
          : animal.kind === "other"
            ? otherTile(animal.otherName)
            : speciesTile(animal.speciesId, known?.dutchName ?? "Onbekend"),
      );
      index = tiles.length - 1;
    }
    const tile = tiles[index]!;
    tiles[index] = {
      ...tile,
      [animal.condition === "alive" ? "alive" : "dead"]: animal.count,
    };
  }
  return {
    tiles,
    reason: check.failureReason,
    text: check.failureText ?? "",
    note: check.note ?? "",
  };
}

export function checkDraft(state: CheckDraft, action: CheckDraftAction): CheckDraft {
  switch (action.type) {
    case "count":
      return {
        ...state,
        tiles: state.tiles.map((tile) =>
          tile.key === action.key ? { ...tile, alive: action.alive, dead: action.dead } : tile,
        ),
      };
    case "addTile":
      return state.tiles.some((tile) => tile.key === action.tile.key)
        ? state
        : { ...state, tiles: [...state.tiles, action.tile] };
    case "reason":
      return { ...state, reason: action.reason, text: action.text };
    case "note":
      return { ...state, note: action.note };
    case "choose":
      return action.outcome === "animals"
        ? state
        : { ...state, tiles: state.tiles.map((tile) => ({ ...tile, alive: 0, dead: 0 })) };
  }
}

export function countedAnimals(state: CheckDraft): number {
  return state.tiles.reduce((sum, tile) => sum + tile.alive + tile.dead, 0);
}

/** Whether the draft can be saved as this outcome: an animal counted, a reason (and its text) chosen. */
export function isComplete(state: CheckDraft, outcome: DrainCheckOutcome): boolean {
  if (outcome === "animals") return countedAnimals(state) > 0;
  if (outcome === "failed") {
    return state.reason !== null && (state.reason !== "other" || state.text.trim() !== "");
  }
  return true;
}

function animalsOf(tiles: readonly AnimalTileModel[]): DrainCheckAnimal[] {
  const animals: DrainCheckAnimal[] = [];
  for (const tile of tiles) {
    for (const condition of ["alive", "dead"] as const) {
      const count = tile[condition];
      if (count < 1) continue;
      animals.push(
        tile.kind === "species"
          ? { kind: "species", speciesId: tile.speciesId!, condition, count }
          : tile.kind === "other"
            ? { kind: "other", otherName: tile.otherName!, condition, count }
            : { kind: "unknown", condition, count },
      );
    }
  }
  return animals;
}

/** The content of the check for `outcome`: only what belongs to that outcome. */
export function toContent(state: CheckDraft, outcome: DrainCheckOutcome): DrainCheckContent {
  const note = state.note.trim();
  return {
    outcome,
    animals: outcome === "animals" ? animalsOf(state.tiles) : [],
    failureReason: outcome === "failed" ? state.reason : null,
    failureText: outcome === "failed" && state.reason === "other" ? state.text.trim() : null,
    note: note === "" ? null : note,
  };
}
