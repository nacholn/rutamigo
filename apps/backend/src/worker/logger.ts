/**
 * Tiny structured logger for the worker: one JSON object per line.
 *
 * Why not console.log: the project bans it in production paths, and the worker has no HTTP
 * surface, so its container output (`docker logs rutamigo-worker`) is the only place to see what
 * it did. JSON lines keep that output greppable and machine-readable (`| jq`). Info and warnings
 * go to stdout with process.stdout.write; errors go to stderr through console.error, the norm for
 * failures elsewhere in the backend.
 */

export type LogLevel = 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;

export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

export interface LogSinks {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

const defaultSinks: LogSinks = {
  stdout: (line) => {
    process.stdout.write(`${line}\n`);
  },
  stderr: (line) => console.error(line),
};

/** Errors become `{ name, message, stack }` (JSON.stringify drops them otherwise). */
export function serializeError(error: unknown): LogFields {
  if (error instanceof Error) return { name: error.name, message: error.message, stack: error.stack };
  return { message: String(error) };
}

function toLine(level: LogLevel, msg: string, fields: LogFields): string {
  const entry: LogFields = { ts: new Date().toISOString(), level, msg };
  for (const [key, value] of Object.entries(fields)) {
    entry[key] = value instanceof Error ? serializeError(value) : value;
  }
  try {
    return JSON.stringify(entry);
  } catch {
    // Circular or BigInt fields: keep the message rather than lose the line.
    return JSON.stringify({ ts: entry.ts, level, msg, unserializable: true });
  }
}

export function createLogger(base: LogFields = {}, sinks: LogSinks = defaultSinks): Logger {
  const write = (level: LogLevel, msg: string, fields: LogFields = {}) => {
    const line = toLine(level, msg, { ...base, ...fields });
    if (level === 'error') sinks.stderr(line);
    else sinks.stdout(line);
  };
  return {
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
    child: (fields) => createLogger({ ...base, ...fields }, sinks),
  };
}
