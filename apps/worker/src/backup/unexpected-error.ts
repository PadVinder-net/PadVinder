export type UnexpectedErrorKind = {
  errorName: string;
  errorCode?: string;
  errorSyscall?: string;
  /** The top stack frames as `file:line:column`, the file without its directory. */
  errorFrames: string[];
};

const FRAME_LIMIT = 3;

function matching(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function frameOf(line: string): string | undefined {
  const match = /\(?((?:node:)?[^\s()]+):(\d+):(\d+)\)?$/.exec(line.trim());
  if (!match) return undefined;
  const file = match[1]!.startsWith("node:") ? match[1]! : match[1]!.split(/[/\\]/).pop()!;
  return `${file}:${match[2]}:${match[3]}`;
}

/**
 * What can be logged of an error that is not a `BackupError`: its name, Node's error code and
 * system call, and where it was thrown. Never its message: a message can hold a setting or the
 * database URL (`docs/agents/backups.md`, "Never log"). Values that do not look like an identifier are dropped.
 */
export function unexpectedErrorKind(error: unknown): UnexpectedErrorKind {
  if (!(error instanceof Error)) return { errorName: "not an Error", errorFrames: [] };
  const fields = error as Error & { code?: unknown; syscall?: unknown };
  const errorCode = matching(fields.code, /^[A-Z][A-Z0-9_]{0,63}$/);
  const errorSyscall = matching(fields.syscall, /^[a-z][a-z0-9_]{0,31}$/);
  const errorFrames = (error.stack ?? "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .map(frameOf)
    .filter((frame) => frame !== undefined)
    .slice(0, FRAME_LIMIT);
  return {
    errorName: matching(error.name, /^[A-Za-z][A-Za-z0-9_]{0,63}$/) ?? "Error",
    ...(errorCode ? { errorCode } : {}),
    ...(errorSyscall ? { errorSyscall } : {}),
    errorFrames,
  };
}

/** One line for a terminal: `Error ENOSPC mkdtemp at main.js:812:15`. */
export function describeUnexpectedError(kind: UnexpectedErrorKind): string {
  const parts = [kind.errorName, kind.errorCode, kind.errorSyscall].filter(Boolean);
  const where = kind.errorFrames[0] ? ` at ${kind.errorFrames[0]}` : "";
  return `${parts.join(" ")}${where}`;
}
