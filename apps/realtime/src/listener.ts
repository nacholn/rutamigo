import { RA_EVENTS_CHANNEL } from '@rutamigo/config';
import { errorFields, type Logger } from './logger';

/** The part of pg.Client the listener uses (tests pass a fake). */
export interface ListenClient {
  connect(): Promise<unknown>;
  query(text: string): Promise<unknown>;
  end(): Promise<unknown>;
  on(event: 'notification', listener: (msg: { channel: string; payload?: string }) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
  on(event: 'end', listener: () => void): unknown;
  removeAllListeners(): unknown;
}

export interface EventListenerOptions {
  createClient: () => ListenClient;
  onPayload: (payload: string | undefined) => void;
  logger: Logger;
  channel?: string;
  /** Backoff: min(maxDelay, baseDelay · 2^attempt) with ±50 % jitter. */
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
}

/**
 * A dedicated pg connection doing `LISTEN ra_events` (LISTEN needs a session: it cannot use a
 * pooled client). On error or end it reconnects forever with randomized exponential backoff and
 * LISTENs again. Notifications sent while disconnected are lost: the web catches up on reconnect.
 */
export class PgEventListener {
  private client: ListenClient | null = null;
  private connected = false;
  private closed = false;
  private attempt = 0;
  private timer: NodeJS.Timeout | null = null;
  private readonly channel: string;
  private readonly baseDelay: number;
  private readonly maxDelay: number;
  private readonly random: () => number;

  constructor(private readonly opts: EventListenerOptions) {
    this.channel = opts.channel ?? RA_EVENTS_CHANNEL;
    this.baseDelay = opts.baseDelayMs ?? 500;
    this.maxDelay = opts.maxDelayMs ?? 30_000;
    this.random = opts.random ?? Math.random;
    if (!/^[a-z_][a-z0-9_]*$/.test(this.channel)) throw new Error('Invalid LISTEN channel');
  }

  get isConnected(): boolean {
    return this.connected;
  }

  /** Connects once (resolves either way); failures schedule a retry. */
  async start(): Promise<void> {
    this.closed = false;
    await this.connect();
  }

  nextDelay(): number {
    const exp = Math.min(this.maxDelay, this.baseDelay * 2 ** this.attempt);
    return Math.round(exp * (0.5 + this.random()));
  }

  private async connect(): Promise<void> {
    if (this.closed) return;
    const client = this.opts.createClient();
    this.client = client;
    let failed = false;
    const fail = (reason: string, error?: unknown) => {
      if (failed || this.client !== client) return;
      failed = true;
      this.connected = false;
      this.client = null;
      client.removeAllListeners();
      client.end().catch(() => {});
      if (this.closed) return;
      const delay = this.nextDelay();
      this.attempt += 1;
      this.opts.logger.warn('listen_disconnected', { reason, retryInMs: delay, ...(error ? errorFields(error) : {}) });
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.connect();
      }, delay);
    };

    client.on('error', (err) => fail('error', err));
    client.on('end', () => fail('end'));
    client.on('notification', (msg) => {
      if (msg.channel === this.channel) this.opts.onPayload(msg.payload);
    });

    try {
      await client.connect();
      await client.query(`LISTEN ${this.channel}`);
      if (this.client !== client) return;
      this.connected = true;
      this.attempt = 0;
      this.opts.logger.info('listen_connected', { channel: this.channel });
    } catch (error) {
      fail('connect_failed', error);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const client = this.client;
    this.client = null;
    this.connected = false;
    if (client) {
      client.removeAllListeners();
      await client.end().catch(() => {});
    }
  }
}
