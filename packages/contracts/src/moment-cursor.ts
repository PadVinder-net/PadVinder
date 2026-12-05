import { z } from "zod";

const CURSOR_PATTERN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.\d{6}Z_(.+)$/;

/** Whether the date and time exist (no 30 February, no hour 24): they survive a round trip. */
function isRealMoment(toTheSecond: string): boolean {
  const date = new Date(`${toTheSecond}Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 19) === toTheSecond;
}

/**
 * Where the next page of a list sorted on (moment, ID) starts: `{moment}_{id}` of the last row of
 * a page, with the moment in UTC with six decimals (`2026-11-25T19:04:05.123456Z`). Plain text, so
 * it can be read and sent with `curl`. The server makes it (`utcMicrosText`) and reads it back as a
 * `timestamptz`, never as a JavaScript date, which would cut the microseconds.
 */
export const momentCursorSchema = z.string().refine(
  (cursor) => {
    const match = CURSOR_PATTERN.exec(cursor);
    return match !== null && isRealMoment(match[1]!) && z.uuid().safeParse(match[2]).success;
  },
  { message: "Not a cursor of a moment and an ID" },
);

/** The moment and the ID of a cursor that `momentCursorSchema` accepted. */
export function splitMomentCursor(cursor: string): { moment: string; id: string } {
  const at = cursor.indexOf("_");
  return { moment: cursor.slice(0, at), id: cursor.slice(at + 1) };
}
