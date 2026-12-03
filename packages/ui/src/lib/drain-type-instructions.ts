export type DrainTypeInstructionContent = { steps: string[]; video?: string };

const provisionalSteps = [
  "Zet de puthaak in een opening van het rooster.",
  "Til het rooster op en leg het naast de put.",
  "Leg het rooster daarna terug en druk het goed aan.",
];

/** Keyed by the exact drain type text. Videos are MP4 files under `apps/mobile/public/drain-types/`. */
export const DRAIN_TYPE_INSTRUCTIONS: Record<string, DrainTypeInstructionContent> = {
  "kolk rond": { steps: provisionalSteps },
  "kolk 300x500": { steps: provisionalSteps },
};
