import { Router } from 'express';
import type { Logger } from 'pino';
import type { Pool } from './db/pool.js';

export interface HealthReport {
  status: 'healthy' | 'unhealthy';
  checks: { database: 'up' | 'down'; migrations: 'ok' | 'pending' | 'unknown' };
  uptimeSec: number;
}

/**
 * Interne Sicht inkl. Fehlergrund. `reason` geht nur ins Log (Heartbeat), nie in die öffentliche
 * /readyz-Antwort – Werte: Fehlercode des Treibers/Systems (z.B. `ECONNREFUSED`, pg-SQLSTATE
 * `28P01` = Passwort falsch, `42P01` = Tabelle fehlt), `TIMEOUT`, `MIGRATIONS_PENDING`, `UNKNOWN`.
 */
export interface HealthResult extends HealthReport {
  reason?: string;
}

const startedAt = Date.now();
const CHECK_TIMEOUT_MS = 2_000;
/** Wie lange ein Ergebnis für /readyz und Heartbeat wiederverwendet wird. */
export const HEALTH_CACHE_MS = 1_000;

/**
 * Prüft, ob die Anwendung wirklich arbeitsfähig ist – nicht nur, ob der Prozess lebt:
 *  - Datenbank antwortet (mit Timeout, damit der Check selbst nicht hängt)
 *  - alle Migrationen sind angewendet (Schema passt zum Code)
 * /readyz ist öffentlich und ungedrosselt: Das Ergebnis wird `cacheMs` lang wiederverwendet, und
 * gleichzeitige Aufrufe teilen sich EINEN laufenden Check. So erzeugt eine Flut von Probes höchstens
 * einen DB-Check pro Sekunde und kann den Pool nicht blockieren.
 */
export class HealthService {
  private inFlight: Promise<HealthResult> | undefined;
  private last: { at: number; result: HealthResult } | undefined;

  constructor(
    private readonly pool: Pool,
    private readonly expectedMigrations: number,
    private readonly cacheMs = HEALTH_CACHE_MS,
  ) {}

  check(): Promise<HealthResult> {
    if (this.last && Date.now() - this.last.at < this.cacheMs) {
      return Promise.resolve(this.last.result);
    }
    this.inFlight ??= this.runChecks()
      .then((result) => {
        this.last = { at: Date.now(), result };
        return result;
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }

  private async runChecks(): Promise<HealthResult> {
    let database: 'up' | 'down';
    let migrations: HealthReport['checks']['migrations'] = 'unknown';
    let reason: string | undefined;
    try {
      await withTimeout(this.pool.query('SELECT 1'), CHECK_TIMEOUT_MS);
      database = 'up';
    } catch (err) {
      database = 'down';
      reason = reasonCode(err);
    }
    if (database === 'up') {
      try {
        const { rows } = await withTimeout(
          this.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations'),
          CHECK_TIMEOUT_MS,
        );
        migrations = (rows[0]?.n ?? 0) >= this.expectedMigrations ? 'ok' : 'pending';
        if (migrations === 'pending') reason = 'MIGRATIONS_PENDING';
      } catch (err) {
        migrations = 'pending'; // DB erreichbar, aber Schema-Tabelle fehlt
        reason = reasonCode(err);
      }
    }
    const status = database === 'up' && migrations === 'ok' ? 'healthy' : 'unhealthy';
    return {
      status,
      checks: { database, migrations },
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      ...(reason ? { reason } : {}),
    };
  }

  /**
   * Schreibt regelmäßig ein "health.heartbeat"-Event ins Log (unhealthy: mit `reason`).
   * Daraus berechnet src/tools/analyze-logs.ts Uptime/Verfügbarkeit – auch ohne externes Monitoring.
   */
  startHeartbeat(log: Logger, intervalMs: number): () => void {
    const beat = async () => {
      const report = await this.check();
      const entry = { event: 'health.heartbeat', ...report, intervalMs };
      if (report.status === 'healthy') log.info(entry, 'heartbeat');
      else log.error(entry, 'heartbeat: unhealthy');
    };
    void beat();
    const timer = setInterval(() => void beat(), intervalMs);
    timer.unref();
    return () => {
      clearInterval(timer);
    };
  }
}

class TimeoutError extends Error {}

/**
 * Nur ein kurzer Code, nie die Fehlermeldung (pg-Meldungen nennen z.B. Benutzer, Host, Datenbank).
 * Erlaubt sind Großbuchstaben/Ziffern/_ – Node-Codes (`ECONNREFUSED`) und pg-SQLSTATE (`57P01`).
 */
function reasonCode(err: unknown): string {
  if (err instanceof TimeoutError) return 'TIMEOUT';
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code) ? code : 'UNKNOWN';
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      reject(new TimeoutError(`timeout after ${ms}ms`));
    }, ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/** /healthz = Liveness (Prozess lebt), /readyz = Readiness (DB + Schema ok). */
export function healthRouter(health: HealthService): Router {
  const r = Router();
  r.get('/healthz', (_req, res) => {
    res.json({ status: 'alive' });
  });
  r.get('/readyz', async (_req, res) => {
    // `reason` bleibt intern (nur Heartbeat-Log), öffentlich nur Status + Checks.
    const { status, checks, uptimeSec } = await health.check();
    const report: HealthReport = { status, checks, uptimeSec };
    res.status(status === 'healthy' ? 200 : 503).json(report);
  });
  return r;
}
