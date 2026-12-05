const DAY_MS = 24 * 60 * 60_000;

const amsterdamFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Amsterdam",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar date of a moment in Europe/Amsterdam, as `YYYY-MM-DD`. */
export function amsterdamDate(moment: Date): string {
  const parts = amsterdamFormat.formatToParts(moment);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function dateNumber(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!);
}

/** Whole calendar days between two moments, counted on their Amsterdam dates. */
export function amsterdamDaysBetween(earlier: Date, later: Date): number {
  return Math.round(
    (dateNumber(amsterdamDate(later)) - dateNumber(amsterdamDate(earlier))) / DAY_MS,
  );
}

/**
 * The first season PadVinder records: drain checks start in the 2027 season, the baseline of the
 * drain project, so no season before it holds checks and none is offered for choosing.
 */
export const FIRST_SEASON = 2027;

/**
 * The season a moment belongs to. A season runs from 1 November 00:00 to the next
 * 1 November 00:00 in Amsterdam and is named after the year it ends in.
 */
export function seasonOf(moment: Date): number {
  const [year, month] = amsterdamDate(moment).split("-").map(Number);
  return month! >= 11 ? year! + 1 : year!;
}

/** The moment at which the given Amsterdam date starts. */
function amsterdamMidnight(year: number, month: number, day: number): Date {
  const target = amsterdamDate(new Date(Date.UTC(year, month - 1, day, 12)));
  const utcMidnight = Date.UTC(year, month - 1, day);
  for (const offsetHours of [1, 2]) {
    const candidate = new Date(utcMidnight - offsetHours * 60 * 60_000);
    if (
      amsterdamDate(candidate) === target &&
      amsterdamDate(new Date(candidate.getTime() - 1)) !== target
    ) {
      return candidate;
    }
  }
  throw new Error(`No Amsterdam midnight found for ${target}`);
}

/** Start (inclusive) and end (exclusive) of a season, both Amsterdam midnight. */
export function seasonBounds(season: number): { start: Date; end: Date } {
  return {
    start: amsterdamMidnight(season - 1, 11, 1),
    end: amsterdamMidnight(season, 11, 1),
  };
}
