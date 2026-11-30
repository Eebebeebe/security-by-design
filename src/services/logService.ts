import { open } from 'node:fs/promises';

/**
 * Log-Ansicht für das Admin-Panel.
 *
 * Quelle ist dieselbe JSON-Logdatei, die die App zusätzlich zu STDOUT schreibt (`LOG_FILE`, in
 * Compose `/var/log/pizza/app.log`). STDOUT – also `docker logs -f` – bleibt unverändert und
 * enthält weiterhin ALLE Einträge; hier wird nur gelesen und nach Kategorien sortiert.
 *
 * Sicherheit:
 *  - Der Pfad kommt ausschließlich aus der validierten Konfiguration, nie aus dem Request.
 *  - Gelesen wird nur das Ende der Datei (`maxBytes`), damit eine große Datei weder Speicher
 *    noch Antwortzeit sprengt.
 *  - Geheimnisse sind bereits beim Schreiben geschwärzt (pino `redact`, siehe logger.ts).
 */

export const LOG_CATEGORIES = ['status', 'security', 'error', 'request'] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];

/** Felder, die jede Zeile trägt und die in der Ansicht nichts aussagen. */
const OMITTED_FIELDS = new Set(['service', 'instance', 'levelValue', 'pid', 'hostname']);

/** Status-/Betriebsereignisse: Heartbeats, Lebenszyklus, Migrationen. */
const STATUS_EVENTS = new Set([
  'health.heartbeat',
  'app.started',
  'app.stopping',
  'app.stopped',
  'db.migration.applied',
]);

/** HTTP-Status, die eine abgewiesene Anmeldung/Berechtigung oder eine Drosselung bedeuten. */
const SECURITY_STATUS = new Set([401, 403, 429]);

export interface LogViewEntry {
  time: string | null;
  level: string | null;
  event: string | null;
  msg: string | null;
  requestId: string | null;
  /** Alle übrigen Felder des Eintrags (bereits geschwärzt). */
  details: Record<string, unknown>;
}

export interface LogOverview {
  available: boolean;
  /** Grund, wenn `available` false ist (ohne Pfad, der bleibt serverseitig). */
  reason?: string;
  /** true, wenn nur das Dateiende gelesen wurde. */
  truncated: boolean;
  lines: { parsed: number; unparsed: number };
  /** Anzahl Einträge je Kategorie im gelesenen Bereich (vor `limit`). */
  counts: Record<LogCategory, number>;
  /** Neueste zuerst, je Kategorie höchstens `limit` Einträge. */
  categories: Record<LogCategory, LogViewEntry[]>;
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function statusOf(entry: Record<string, unknown>): number | undefined {
  const s = entry.status;
  return typeof s === 'number' ? s : undefined;
}

function isErrorLevel(entry: Record<string, unknown>): boolean {
  const value = entry.levelValue;
  return (
    (typeof value === 'number' && value >= 50) || entry.level === 'error' || entry.level === 'fatal'
  );
}

/**
 * Ordnet einen Log-Eintrag genau einer Kategorie zu (Reihenfolge der Prüfungen ist Absicht):
 *  1. security – Anmeldungen, Abmeldungen, Admin-Anlage, Audit-Einträge sowie abgewiesene
 *     Anfragen mit 401/403/429 (fehlende Session, fremder Origin, Rate-Limit)
 *  2. status   – Heartbeats (auch "unhealthy"), Start/Stopp, Migrationen, Health-Probes
 *  3. error    – alles ab Level error (Abstürze, unerwartete Fehler, DB-Pool, 5xx)
 *  4. request  – übrige Anfragen und Fachereignisse (z.B. order.created, Validierungsfehler)
 */
export function categorizeLogEntry(entry: Record<string, unknown>): LogCategory {
  const event = str(entry.event) ?? '';
  const status = statusOf(entry);

  if (event.startsWith('admin.') || event === 'audit') return 'security';
  if (
    (event === 'http.request' || event === 'app.error.handled') &&
    status !== undefined &&
    SECURITY_STATUS.has(status)
  ) {
    return 'security';
  }
  if (STATUS_EVENTS.has(event) || (event === 'http.request' && entry.probe === true)) {
    return 'status';
  }
  if (isErrorLevel(entry)) return 'error';
  return 'request';
}

function toViewEntry(entry: Record<string, unknown>): LogViewEntry {
  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) {
    if (OMITTED_FIELDS.has(key)) continue;
    if (['time', 'level', 'event', 'msg', 'requestId'].includes(key)) continue;
    details[key] = value;
  }
  return {
    time: str(entry.time),
    level: str(entry.level),
    event: str(entry.event),
    msg: str(entry.msg),
    requestId: str(entry.requestId),
    details,
  };
}

function emptyCategories<T>(make: () => T): Record<LogCategory, T> {
  return { status: make(), security: make(), error: make(), request: make() };
}

/** Wertet bereits gelesene Zeilen aus (ohne Dateisystem, testbar). */
export function summarizeLogLines(
  lines: readonly string[],
  limit: number,
  truncated = false,
): LogOverview {
  const categories = emptyCategories<LogViewEntry[]>(() => []);
  const counts = emptyCategories(() => 0);
  let parsed = 0;
  let unparsed = 0;

  // Von hinten nach vorn: neueste Einträge zuerst, ältere fallen bei `limit` weg.
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = (lines[i] ?? '').trim();
    if (line === '') continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      unparsed++;
      continue;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      unparsed++;
      continue;
    }
    parsed++;
    const entry = value as Record<string, unknown>;
    const category = categorizeLogEntry(entry);
    counts[category]++;
    if (categories[category].length < limit) categories[category].push(toViewEntry(entry));
  }

  return { available: true, truncated, lines: { parsed, unparsed }, counts, categories };
}

/** Standard: die letzten 2 MiB der Datei (bei ~300 Byte/Zeile gut 6000 Einträge). */
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

export class LogService {
  constructor(
    private readonly file: string | undefined,
    private readonly maxBytes = DEFAULT_MAX_BYTES,
  ) {}

  async overview(limit: number): Promise<LogOverview> {
    if (!this.file) return this.unavailable('LOG_FILE ist nicht gesetzt – nur STDOUT aktiv.');

    let handle;
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Pfad aus der validierten Konfiguration (LOG_FILE), nie aus dem Request
      handle = await open(this.file, 'r');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return this.unavailable('Die Logdatei existiert noch nicht.');
      }
      throw err;
    }

    try {
      const { size } = await handle.stat();
      const start = Math.max(0, size - this.maxBytes);
      const buffer = Buffer.alloc(size - start);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
      const lines = buffer.subarray(0, bytesRead).toString('utf8').split('\n');
      // Mitten in der Datei begonnen: erste (angeschnittene) Zeile verwerfen.
      if (start > 0) lines.shift();
      return summarizeLogLines(lines, limit, start > 0);
    } finally {
      await handle.close();
    }
  }

  private unavailable(reason: string): LogOverview {
    return {
      available: false,
      reason,
      truncated: false,
      lines: { parsed: 0, unparsed: 0 },
      counts: emptyCategories(() => 0),
      categories: emptyCategories<LogViewEntry[]>(() => []),
    };
  }
}
