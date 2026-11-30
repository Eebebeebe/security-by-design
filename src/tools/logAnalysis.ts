/**
 * Reine Auswertelogik für die JSON-Logs der Anwendung (testbar ohne Dateisystem).
 *
 * Verfügbarkeit: Die App schreibt alle `intervalMs` ein "health.heartbeat"-Event mit status
 * healthy/unhealthy. Jeder Heartbeat "deckt" die Zeit bis zum nächsten Heartbeat derselben
 * Instanz ab, höchstens aber:
 *  - 1 Intervall, wenn bis zum nächsten Heartbeat mehr als 2 Intervalle fehlen (Prozess weg/hängt),
 *  - bis zu einem Lebenszyklus-Ende derselben Instanz (app.crash/app.stopping/app.stopped/app.started),
 *  - bis zum Auswertungsende `until` (CLI-Default: jetzt) – Stille nach dem letzten Heartbeat
 *    zählt also nach denselben Regeln als Ausfall.
 * Zeitfenster = erster Heartbeat bis `until`. Verfügbar ist ein Zeitpunkt, wenn mindestens eine
 * Instanz (Feld `instance`) gesund gemeldet hat; nicht abgedeckte Zeit zählt als Ausfall (Lücke).
 *
 * Requests/5xx-Quote ohne Health-Probes (`probe: true` bzw. Pfad /healthz, /readyz): Während eines
 * Ausfalls antwortet jede Probe mit 503 – das ist Messung, kein zusätzlicher Fehler. Probes werden
 * separat gezählt und nicht als Error-Event gewertet.
 * Error-Events pro Stunde = Anzahl / Dauer des Zeitraums (unabhängig von Traffic und Log-Level).
 */
import { isProbePath } from '../middleware/requestLogger.js';

export interface LogEntry {
  time?: string;
  level?: string;
  levelValue?: number;
  event?: string;
  msg?: string;
  status?: number | string;
  intervalMs?: number;
  instance?: string;
  path?: string;
  probe?: boolean;
}

export interface AnalysisOptions {
  since?: Date | undefined;
  /** Auswertungsende; Einträge danach werden ignoriert. Default: Zeit des letzten Eintrags. */
  until?: Date | undefined;
  defaultIntervalMs?: number;
}

export interface AnalysisReport {
  window: { from: string | null; to: string | null; durationSec: number };
  lines: { total: number; parsed: number; unparsed: number };
  availability: {
    heartbeats: number;
    healthyHeartbeats: number;
    unhealthyHeartbeats: number;
    gaps: number;
    instances: number;
    uptimeSec: number;
    downtimeSec: number;
    availabilityPct: number | null;
    restarts: number;
  };
  requests: {
    total: number;
    status2xx: number;
    status4xx: number;
    status5xx: number;
    errorRatePct: number | null;
  };
  probes: { total: number; failed: number };
  errors: { count: number; perHour: number | null; top: { key: string; count: number }[] };
}

function isError(e: LogEntry): boolean {
  return (e.levelValue ?? 0) >= 50 || e.level === 'error' || e.level === 'fatal';
}

function isProbe(e: LogEntry): boolean {
  return e.event === 'http.request' && (e.probe === true || isProbePath(e.path ?? ''));
}

const pct = (part: number, total: number): number | null =>
  total === 0 ? null : Math.round((part / total) * 10_000) / 100;

/** Ereignisse, nach denen ein Prozesslauf keine Heartbeats mehr schreibt. */
const LIFECYCLE_END = new Set(['app.crash', 'app.stopping', 'app.stopped', 'app.started']);

type Entry = LogEntry & { t: number };
interface Segment {
  start: number;
  end: number;
  healthy: boolean;
}

/** Abdeckung je Heartbeat nach den Regeln oben (gruppiert nach Instanz). */
function coverage(entries: Entry[], end: number, defaultInterval: number): Segment[] {
  const byInstance = new Map<string, Entry[]>();
  for (const e of entries) {
    if (e.event !== 'health.heartbeat' && !LIFECYCLE_END.has(e.event ?? '')) continue;
    const key = e.instance ?? '';
    const list = byInstance.get(key) ?? [];
    list.push(e);
    byInstance.set(key, list);
  }
  const segments: Segment[] = [];
  for (const list of byInstance.values()) {
    list.forEach((b, i) => {
      if (b.event !== 'health.heartbeat') return;
      const interval = b.intervalMs ?? defaultInterval;
      // nächster Eintrag derselben Instanz: Heartbeat oder Lebenszyklus-Ende (sonst: until)
      const next = list[i + 1];
      let stop = Math.min(next ? next.t : end, end);
      if (stop - b.t > 2 * interval) stop = b.t + interval;
      if (stop > b.t) segments.push({ start: b.t, end: stop, healthy: b.status === 'healthy' });
    });
  }
  return segments;
}

/** Sweep über alle Abschnitte: gesunde Zeit (Vereinigung) und Zahl der nicht abgedeckten Lücken. */
function sweep(segments: Segment[], start: number, end: number): { up: number; gaps: number } {
  const points: { t: number; healthy: number; covered: number }[] = [];
  for (const s of segments) {
    points.push({ t: s.start, healthy: s.healthy ? 1 : 0, covered: 1 });
    points.push({ t: s.end, healthy: s.healthy ? -1 : 0, covered: -1 });
  }
  points.push({ t: end, healthy: 0, covered: 0 });
  points.sort((a, b) => a.t - b.t);
  let up = 0;
  let gaps = 0;
  let healthy = 0;
  let covered = 0;
  let prev = start;
  for (const p of points) {
    if (p.t > prev) {
      if (healthy > 0) up += p.t - prev;
      if (covered === 0) gaps++;
      prev = p.t;
    }
    healthy += p.healthy;
    covered += p.covered;
  }
  return { up, gaps };
}

export function analyze(rawLines: Iterable<string>, opts: AnalysisOptions = {}): AnalysisReport {
  const defaultInterval = opts.defaultIntervalMs ?? 30_000;
  const entries: Entry[] = [];
  let total = 0;
  let unparsed = 0;

  for (const line of rawLines) {
    if (!line.trim()) continue;
    total++;
    let obj: unknown;
    try {
      obj = JSON.parse(line);
    } catch {
      unparsed++;
      continue;
    }
    if (typeof obj !== 'object' || obj === null) {
      unparsed++;
      continue;
    }
    const e = obj as LogEntry;
    const t = e.time ? Date.parse(e.time) : NaN;
    if (Number.isNaN(t)) {
      unparsed++;
      continue;
    }
    if (opts.since && t < opts.since.getTime()) continue;
    if (opts.until && t > opts.until.getTime()) continue;
    entries.push({ ...e, t });
  }
  entries.sort((a, b) => a.t - b.t);

  // --- Verfügbarkeit aus Heartbeats ---
  const first = entries[0];
  const last = entries[entries.length - 1];
  const end = opts.until?.getTime() ?? last?.t ?? 0;
  const beats = entries.filter((e) => e.event === 'health.heartbeat');
  const healthy = beats.filter((b) => b.status === 'healthy').length;
  const windowStart = beats[0]?.t ?? end;
  const windowMs = Math.max(0, end - windowStart);
  const { up, gaps } = sweep(coverage(entries, end, defaultInterval), windowStart, end);
  const down = windowMs - up;

  // --- Requests & Fehler ---
  const probes = entries.filter(isProbe);
  const requests = entries.filter((e) => e.event === 'http.request' && !isProbe(e));
  const statusOf = (e: LogEntry) => Number(e.status);
  const s5 = requests.filter((r) => statusOf(r) >= 500).length;
  const s4 = requests.filter((r) => statusOf(r) >= 400 && statusOf(r) < 500).length;

  // ältere Logs: fehlgeschlagene Probes standen auf level error -> hier ebenfalls ausklammern
  const errors = entries.filter((e) => isError(e) && !isProbe(e));
  const counts = new Map<string, number>();
  for (const e of errors) {
    const key = e.event ?? e.msg ?? '(ohne event)';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([key, count]) => ({ key, count }));

  const durationMs = first ? end - first.t : 0;
  return {
    window: {
      from: first ? new Date(first.t).toISOString() : null,
      to: first ? new Date(end).toISOString() : null,
      durationSec: Math.round(durationMs / 1000),
    },
    lines: { total, parsed: total - unparsed, unparsed },
    availability: {
      heartbeats: beats.length,
      healthyHeartbeats: healthy,
      unhealthyHeartbeats: beats.length - healthy,
      gaps,
      instances: new Set(beats.map((b) => b.instance ?? '')).size,
      uptimeSec: Math.round(up / 1000),
      downtimeSec: Math.round(down / 1000),
      availabilityPct: pct(up, windowMs),
      restarts: Math.max(0, entries.filter((e) => e.event === 'app.started').length - 1),
    },
    requests: {
      total: requests.length,
      status2xx: requests.filter((r) => statusOf(r) >= 200 && statusOf(r) < 300).length,
      status4xx: s4,
      status5xx: s5,
      errorRatePct: pct(s5, requests.length),
    },
    probes: { total: probes.length, failed: probes.filter((p) => statusOf(p) >= 400).length },
    errors: {
      count: errors.length,
      perHour:
        durationMs > 0 ? Math.round((errors.length / durationMs) * 3_600_000 * 10) / 10 : null,
      top,
    },
  };
}

export function toMarkdown(r: AnalysisReport): string {
  const a = r.availability;
  const fmt = (v: number | null) => (v === null ? 'n/a' : `${v} %`);
  return [
    '# Log-Auswertung',
    '',
    `Zeitraum: ${r.window.from ?? '-'} bis ${r.window.to ?? '-'} (${r.window.durationSec} s)`,
    `Zeilen: ${r.lines.total} (davon nicht auswertbar: ${r.lines.unparsed})`,
    '',
    '## Verfügbarkeit',
    '',
    '| Kennzahl | Wert |',
    '|---|---|',
    `| Verfügbarkeit | **${fmt(a.availabilityPct)}** |`,
    `| Uptime / Downtime | ${a.uptimeSec} s / ${a.downtimeSec} s |`,
    `| Heartbeats (healthy / unhealthy) | ${a.heartbeats} (${a.healthyHeartbeats} / ${a.unhealthyHeartbeats}) |`,
    `| Heartbeat-Lücken (Prozess weg) | ${a.gaps} |`,
    `| Neustarts / Instanzen | ${a.restarts} / ${a.instances} |`,
    '',
    '## Requests & Fehler',
    '',
    '| Kennzahl | Wert |',
    '|---|---|',
    `| Requests gesamt | ${r.requests.total} |`,
    `| 2xx / 4xx / 5xx | ${r.requests.status2xx} / ${r.requests.status4xx} / ${r.requests.status5xx} |`,
    `| 5xx-Quote | **${fmt(r.requests.errorRatePct)}** |`,
    `| Health-Probes (fehlgeschlagen) | ${r.probes.total} (${r.probes.failed}) |`,
    `| Error-Events (level >= error) | ${r.errors.count} (${r.errors.perHour ?? 'n/a'} pro Stunde) |`,
    '',
    ...(r.errors.top.length
      ? ['Häufigste Error-Events:', '', ...r.errors.top.map((t) => `- \`${t.key}\`: ${t.count}`)]
      : ['Keine Error-Events.']),
    '',
    'Requests und 5xx-Quote ohne Health-Probes (/healthz, /readyz; erfolgreiche Probes nur bei',
    'LOG_LEVEL=debug im Log). Error-Events pro Stunde = Anzahl / Dauer des Zeitraums.',
    '',
  ].join('\n');
}
