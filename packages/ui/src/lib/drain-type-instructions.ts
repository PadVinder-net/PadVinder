export type DrainTypeInstructionContent = {
  steps: string[];
  /**
   * The file name of an MP4 in `apps/mobile/public/drain-types/` (the folder is made with the
   * first video). The app turns it into a URL under its base path (`drainTypeVideoUrl`).
   */
  video?: string;
};

const provisionalSteps = [
  "Zet de puthaak in een opening van het rooster.",
  "Til het rooster op en leg het naast de put.",
  "Leg het rooster daarna terug en druk het goed aan.",
];

/** Keyed by the exact drain type text. */
export const DRAIN_TYPE_INSTRUCTIONS: Record<string, DrainTypeInstructionContent> = {
  "kolk rond": { steps: provisionalSteps },
  "kolk 300x500": { steps: provisionalSteps },
};
