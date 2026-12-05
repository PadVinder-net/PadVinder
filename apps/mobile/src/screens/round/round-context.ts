import type { AppMapDrain, RoundDrain } from "@padvinder/contracts";
import type { KnownCheck } from "@padvinder/ui";
import { useOutletContext } from "react-router";
import type { DevicePosition, PositionState } from "../../hooks/use-position";

/** What a layout gives the check screen through the outlet context. */
export type CheckContext = {
  /** The round the check belongs to; null for a check on its own. */
  roundId: string | null;
  organizationId: string;
  /** Where the screen goes when there is no history entry to go back to (a deep link, a reload). */
  home: string;
  position: {
    latest(): PositionState;
    waitForFix(ms: number): Promise<DevicePosition | null>;
  };
  drain(id: string): RoundDrain | AppMapDrain | null;
  /**
   * The person's check as the layout knows it, with the queue applied, so a change opens without
   * a connection; null when the layout does not know it and the screen asks the server.
   */
  check(id: string): KnownCheck | null;
  /** The drain types whose instruction was shown or skipped in this round. */
  instructionsSeen: Set<string>;
  markInstructionSeen(type: string): void;
};

export function useCheckContext(): CheckContext {
  return useOutletContext<CheckContext>();
}
