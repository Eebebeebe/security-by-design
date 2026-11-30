/**
 * Gemeinsame Bewertung der /readyz-Antwort für alle Health-Check-Skripte.
 * Dieselben Meldungen erzeugen scripts/healthcheck.sh und scripts/healthcheck.ps1 (Test:
 * tests/unit/healthcheck.test.ts vergleicht sh und TS). Behebung je Meldung: README → Troubleshooting.
 *
 *   HEALTHY: Datenbank erreichbar, Schema aktuell            200 + status=healthy, database=up, migrations=ok
 *   UNHEALTHY: Anwendung unter <URL> nicht erreichbar (…)    keine Verbindung / Timeout
 *   UNHEALTHY: Datenbank nicht erreichbar                    checks.database=down
 *   UNHEALTHY: Datenbankschema veraltet (Migrationen fehlen) checks.migrations=pending
 *   UNHEALTHY: unerwartete Antwort von /readyz (HTTP <code>) alles andere (z.B. kein JSON, Proxy-Fehlerseite)
 *
 * `migrations=unknown` ist kein eigener Grund: Bei DB-Ausfall wird das Schema gar nicht geprüft.
 * Der Antwort-Body wird nie ausgegeben (bei fremden Antworten unbekannter Inhalt).
 */
export const HEALTHY_MESSAGE = 'HEALTHY: Datenbank erreichbar, Schema aktuell';

export function unreachableMessage(base: string): string {
  return `UNHEALTHY: Anwendung unter ${base} nicht erreichbar (Prozess/Container läuft nicht oder Port falsch)`;
}

export interface Verdict {
  healthy: boolean;
  message: string;
}

export function readyzVerdict(httpStatus: number, body: unknown): Verdict {
  const report = isRecord(body) ? body : {};
  const checks = isRecord(report.checks) ? report.checks : {};
  if (
    httpStatus === 200 &&
    report.status === 'healthy' &&
    checks.database === 'up' &&
    checks.migrations === 'ok'
  ) {
    return { healthy: true, message: HEALTHY_MESSAGE };
  }
  const reasons: string[] = [];
  if (checks.database === 'down') reasons.push('Datenbank nicht erreichbar');
  if (checks.migrations === 'pending')
    reasons.push('Datenbankschema veraltet (Migrationen fehlen)');
  if (reasons.length === 0) reasons.push(`unerwartete Antwort von /readyz (HTTP ${httpStatus})`);
  return { healthy: false, message: `UNHEALTHY: ${reasons.join('; ')}` };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
