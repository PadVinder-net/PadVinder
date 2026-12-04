import general from "../assets/species/general.svg";

/** Pictures by official species ID. Empty until real pictures exist; the general one stands in. */
export const SPECIES_PICTURES: Partial<Record<string, string>> = {};

export function speciesPicture(speciesId: string | null): string {
  return (speciesId === null ? undefined : SPECIES_PICTURES[speciesId]) ?? general;
}
