import { officialSpeciesIds } from "@padvinder/contracts";
import bruineKikker from "../assets/species/bruine-kikker.jpg";
import general from "../assets/species/general.svg";
import gewonePad from "../assets/species/gewone-pad.jpg";
import groeneKikker from "../assets/species/groene-kikker.jpg";
import kamsalamander from "../assets/species/kamsalamander.jpg";
import kleineWatersalamander from "../assets/species/kleine-watersalamander.jpg";

/** Pictures by official species ID; the general one stands in for unknown species and for species an admin added. */
export const SPECIES_PICTURES: Partial<Record<string, string>> = {
  [officialSpeciesIds.bruineKikker]: bruineKikker,
  [officialSpeciesIds.gewonePad]: gewonePad,
  [officialSpeciesIds.groeneKikker]: groeneKikker,
  [officialSpeciesIds.kamsalamander]: kamsalamander,
  [officialSpeciesIds.kleineWatersalamander]: kleineWatersalamander,
};

export function speciesPicture(speciesId: string | null): string {
  return (speciesId === null ? undefined : SPECIES_PICTURES[speciesId]) ?? general;
}
