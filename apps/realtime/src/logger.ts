/**
 * JSON-lines logger: one object per line on stdout (stderr for errors), easy to grep and to
 * ship. Never log tokens or message contents.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

/** Errors become `{ err: { name, message } }` (no stacks, no internals). */
export function errorFields(error: unknown): LogFields {
  if (error instanceof Error) return { err: { name: error.name, message: error.message } };
  return { err: String(error) };
}

const isLogLevel = (value: string | undefined): value is LogLevel =>
  value !== undefined && Object.prototype.hasOwnProperty.call(ORDER, value);

export type LogWriter = (line: string, level: LogLevel) => void;

const defaultWriter: LogWriter = (line, level) =>
  (level === 'error' ? process.stderr : process.stdout).write(`${line}\n`);

export function createLogger(level?: LogLevel, write: LogWriter = defaultWriter): Logger {
  const envLevel = process.env.LOG_LEVEL;
  const min = level ?? (isLogLevel(envLevel) ? envLevel : 'info');
  const log = (lvl: LogLevel, msg: string, fields?: LogFields) => {
    if (ORDER[lvl] < ORDER[min]) return;
    const entry = { time: new Date().toISOString(), level: lvl, service: 'realtime', msg, ...fields };
    write(JSON.stringify(entry), lvl);
  };
  return {
    debug: (msg, fields) => log('debug', msg, fields),
    info: (msg, fields) => log('info', msg, fields),
    warn: (msg, fields) => log('warn', msg, fields),
    error: (msg, fields) => log('error', msg, fields),
  };
}

/** Discards everything (tests). */
export const silentLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };
