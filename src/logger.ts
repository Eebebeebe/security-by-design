import { randomUUID } from 'node:crypto';
import { pino, type Logger } from 'pino';

/**
 * Strukturiertes JSON-Logging (eine Zeile = ein Event) nach STDOUT und optional in eine Datei.
 *
 * Konventionen (siehe docs/SCHUTZKONZEPT.md, Feld 4):
 *  - jedes fachlich relevante Log hat ein maschinenlesbares Feld `event`, z.B. "order.created"
 *  - Request-bezogene Logs tragen `requestId` (auch im Response-Header X-Request-Id)
 *  - Geheimnisse / personenbezogene Daten werden per `redact` entfernt
 *  - Fehler laufen durch `serializeError` (Allowlist statt aller Error-Properties)
 *  - `instance` kennzeichnet den Prozesslauf (neu bei jedem Start) -> Neustarts/mehrere Instanzen
 *    sind in der Log-Auswertung unterscheidbar
 */
export const REDACT_PATHS = [
  'password',
  '*.password',
  'token',
  '*.token',
  'trackingToken',
  '*.trackingToken',
  'phone',
  '*.phone',
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-order-token"]',
  'res.headers["set-cookie"]',
];

/**
 * Nur diese Error-Felder landen im Log. Alles andere (z.B. `client` eines pg-Fehlers mit
 * DB-User, Host und Cancel-`secretKey`, `detail` mit Zeilenwerten, `config`/`parameters`) fällt weg.
 */
const SAFE_ERROR_FIELDS = [
  'code',
  'errno',
  'syscall',
  'severity',
  'routine',
  'constraint',
] as const;

export function serializeError(err: unknown, depth = 0): Record<string, unknown> {
  if (!(err instanceof Error)) {
    // z.B. Promise.reject('text') oder ein beliebiges Objekt: nur als Text, keine Properties
    return { type: typeof err, message: String(err) };
  }
  const out: Record<string, unknown> = {
    type: err.constructor.name,
    message: err.message,
    stack: err.stack,
  };
  const fields = err as unknown as Record<string, unknown>;
  for (const key of SAFE_ERROR_FIELDS) {
    const value = fields[key];
    if (typeof value === 'string' || typeof value === 'number') out[key] = value;
  }
  if (err.cause !== undefined && depth < 3) out.cause = serializeError(err.cause, depth + 1);
  return out;
}

export interface LoggerOptions {
  level: string;
  file?: string | undefined;
  /** Nur für Tests: Logs in diesen Stream statt nach STDOUT schreiben. */
  destination?: pino.DestinationStream | undefined;
  /** Kennung des Prozesslaufs; Default: zufällig pro Start. */
  instance?: string | undefined;
}

export function createLogger(opts: LoggerOptions): Logger {
  const base = {
    level: opts.level,
    base: { service: 'pizza-shop', instance: opts.instance ?? randomUUID().slice(0, 8) },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    serializers: { err: (err: unknown) => serializeError(err) },
    formatters: {
      // "level": "info" statt Zahl -> für Menschen lesbar, für Tools trotzdem eindeutig.
      level: (label: string, number: number) => ({ level: label, levelValue: number }),
    },
  };
  if (opts.destination) {
    return pino(base, opts.destination);
  }
  if (!opts.file) {
    return pino(base);
  }
  const streams = pino.multistream([
    { stream: process.stdout, level: opts.level as pino.Level },
    {
      // sync: der letzte Eintrag (app.crash, app.stopped) steht garantiert in der Datei,
      // bevor process.exit() läuft – die Log-Auswertung liest genau diese Datei.
      // append (O_APPEND): nach logrotate `copytruncate` geht es am neuen Dateiende weiter (README → Logs).
      stream: pino.destination({ dest: opts.file, mkdir: true, sync: true, append: true }),
      level: opts.level as pino.Level,
    },
  ]);
  return pino(base, streams);
}

export type { Logger };
