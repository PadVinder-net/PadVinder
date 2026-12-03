/**
 * Whether the error is a PostgreSQL unique_violation (23505), also when Drizzle wrapped it in a
 * cause. With `constraintName`, only a violation of that index or constraint counts.
 */
export function isUniqueViolation(error: unknown, constraintName?: string): boolean {
  for (let e = error, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) {
    const { code, constraint } = e as { code?: unknown; constraint?: unknown };
    if (code === "23505" && (constraintName === undefined || constraint === constraintName)) {
      return true;
    }
  }
  return false;
}
