import pino from "pino";
import { withoutDatabaseValues } from "./database-error";
import { scrub } from "./scrub";
import { serializeError } from "./serialize-error";

export type Logger = pino.Logger;
export type LogLevel = "debug" | "info" | "warn" | "error";
export const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

export type LoggerOptions = {
  service: "api" | "worker";
  level: LogLevel;
  destination?: { write(line: string): void };
};

type RequestLike = { method?: unknown; url?: unknown; host?: unknown; hostname?: unknown };

/** Leaves out the address, port and headers of a request, and the query and fragment of its URL. */
function serializeRequest(req: RequestLike) {
  const url = typeof req.url === "string" ? req.url.split(/[?#]/)[0] : req.url;
  return { method: req.method, url, host: req.host ?? req.hostname };
}

/**
 * The arguments of a log call with a database error in `err` (or as the first argument) replaced
 * by its copy without values (`withoutDatabaseValues`). Before pino serializes the line, so
 * Sentry's pino integration, which captures the `err` of the call itself, gets the copy too.
 */
function withoutDatabaseErrorValues(args: unknown[]): unknown[] {
  const [first, ...rest] = args;
  if (first instanceof Error) {
    const safe = withoutDatabaseValues(first);
    return safe === first ? args : [safe, ...rest];
  }
  if (typeof first !== "object" || first === null || !("err" in first)) return args;
  const safe = withoutDatabaseValues(first.err);
  return safe === first.err ? args : [{ ...first, err: safe }, ...rest];
}

type Destination = { write(line: string): void };

/** What a logger was made from, so `collectLines` can make a second one that writes the same way. */
const settingsOf = new WeakMap<
  Logger,
  { service: string; level: LogLevel; destination: Destination }
>();

export function createLoggerFor(options: {
  service: string;
  level: LogLevel;
  destination?: Destination;
}): Logger {
  const destination = options.destination ?? pino.destination({ dest: 1, sync: true });
  const logger = pino(
    {
      level: options.level,
      base: { service: options.service },
      formatters: { level: (label) => ({ level: label }) },
      hooks: {
        logMethod(args, method) {
          method.apply(this, withoutDatabaseErrorValues(args) as Parameters<typeof method>);
        },
        streamWrite: scrub,
      },
      serializers: {
        err: serializeError,
        req: serializeRequest,
        res: (res: { statusCode?: unknown }) => ({ statusCode: res.statusCode }),
      },
    },
    destination,
  );
  settingsOf.set(logger, { service: options.service, level: options.level, destination });
  return logger;
}

/** The kept log is cut to this many bytes, from the front, before it is compressed. */
export const MAX_COLLECTED_LOG_BYTES = 1024 * 1024;
const LINES_DROPPED = '{"msg":"earlier lines dropped"}\n';

export type CollectingLogger = Logger & {
  /** The JSON lines written so far, at most `MAX_COLLECTED_LOG_BYTES`, oldest dropped first. */
  lines(): string;
};

/**
 * A child-like logger of a logger made by `createLogger`: the same service, level, serializers
 * and `scrub`, with `bindings` on every line, which writes each finished line to the parent's
 * output and also keeps it for `lines()`. With `quiet` it only keeps them. Make one per job and
 * pass it down; do not make children of it. The 1 MB cap (`MAX_COLLECTED_LOG_BYTES`) is
 * approximate: oldest lines go first, one oversized line is kept whole, and the header line
 * "earlier lines dropped" comes on top of the cap.
 */
export function collectLines(
  parent: Logger,
  bindings: Record<string, unknown>,
  options: { quiet?: boolean } = {},
): CollectingLogger {
  const settings = settingsOf.get(parent);
  if (!settings) throw new Error("collectLines needs a logger made by createLogger");
  const kept: string[] = [];
  let bytes = 0;
  let dropped = false;
  const logger = createLoggerFor({
    ...settings,
    destination: {
      write(line) {
        if (!options.quiet) settings.destination.write(line);
        kept.push(line);
        bytes += Buffer.byteLength(line);
        while (bytes > MAX_COLLECTED_LOG_BYTES && kept.length > 1) {
          bytes -= Buffer.byteLength(kept.shift()!);
          dropped = true;
        }
      },
    },
  }).child(bindings);
  return Object.assign(logger, {
    lines: () => (dropped ? LINES_DROPPED : "") + kept.join(""),
  });
}

export function createLogger(options: LoggerOptions): Logger {
  return createLoggerFor(options);
}
