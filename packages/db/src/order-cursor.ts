const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Thrown when a cursor from a client does not decode; the route answers 400 `invalid_request`. */
export class InvalidCursorError extends Error {
  constructor() {
    super("Invalid cursor");
    this.name = "InvalidCursorError";
  }
}

/** The cursor of a list sorted by (`municipal_id` in natural order, `id`): base64url of a JSON pair. */
export function encodeOrderCursor(municipalId: string, id: string): string {
  return Buffer.from(JSON.stringify([municipalId, id])).toString("base64url");
}

export function decodeOrderCursor(cursor: string): { municipalId: string; id: string } | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [municipalId, id] = value;
    if (typeof municipalId !== "string" || typeof id !== "string" || !UUID.test(id)) return null;
    // PostgreSQL refuses NUL in text, so such a cursor can never have come from us.
    if (municipalId.includes("\0")) return null;
    return { municipalId, id };
  } catch {
    return null;
  }
}

/** Decodes a cursor a caller passed, or throws `InvalidCursorError`; undefined stays undefined. */
export function requireOrderCursor(cursor: string | undefined) {
  if (cursor === undefined) return undefined;
  const decoded = decodeOrderCursor(cursor);
  if (!decoded) throw new InvalidCursorError();
  return decoded;
}

/** Escapes `%`, `_` and `\` so a search term is matched literally by `ilike`. */
export function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}
