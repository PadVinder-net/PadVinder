import { apiErrorCodes, MAX_CLOCK_AHEAD_MS } from "@padvinder/contracts";
import { apiError } from "./errors";

/** 400 at `field` when the phone's moment lies more than `MAX_CLOCK_AHEAD_MS` after `now`. */
export function assertNotAhead(moment: Date, now: Date, field: string): void {
  if (moment.getTime() - now.getTime() > MAX_CLOCK_AHEAD_MS) {
    throw apiError(400, apiErrorCodes.invalidRequest, `${field} is ahead of the server`, [
      { path: field, message: "Too far ahead of the server's clock" },
    ]);
  }
}
