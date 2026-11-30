import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { analyze, toMarkdown } from '../../src/tools/logAnalysis.js';

const t0 = Date.parse('2026-01-01T10:00:00.000Z');
const at = (sec: number) => new Date(t0 + sec * 1000).toISOString();
const beat = (sec: number, status: 'healthy' | 'unhealthy', instance?: string) =>
  JSON.stringify({
    time: at(sec),
    level: status === 'healthy' ? 'info' : 'error',
    levelValue: status === 'healthy' ? 30 : 50,
    event: 'health.heartbeat',
    status,
    intervalMs: 10_000,
    instance,
  });
const lifecycle = (sec: number, event: string, instance?: string) =>
  JSON.stringify({ time: at(sec), level: 'info', levelValue: 30, event, instance });
const beats = (from: number, to: number, instance?: string) => {
  const out: string[] = [];
  for (let s = from; s <= to; s += 10) out.push(beat(s, 'healthy', instance));
  return out;
};
const req = (sec: number, status: number) =>
  JSON.stringify({
    time: at(sec),
    level: status >= 500 ? 'error' : 'info',
    levelValue: status >= 500 ? 50 : 30,
    event: 'http.request',
    status,
  });

describe('Log-Auswertung', () => {
  it('100 % Verfügbarkeit bei durchgehend gesunden Heartbeats', () => {
    const lines = [0, 10, 20, 30].map((s) => beat(s, 'healthy'));
    const r = analyze(lines);
    expect(r.availability.availabilityPct).toBe(100);
    expect(r.availability.downtimeSec).toBe(0);
  });

  it('zählt unhealthy-Heartbeats als Ausfall', () => {
    const lines = [
      beat(0, 'healthy'),
      beat(10, 'unhealthy'),
      beat(20, 'unhealthy'),
      beat(30, 'healthy'),
    ];
    const r = analyze(lines, { until: new Date(at(40)) });
    // 4 Intervalle à 10 s, davon 2 ungesund
    expect(r.availability.availabilityPct).toBe(50);
    expect(r.availability.unhealthyHeartbeats).toBe(2);
  });

  it('erkennt Lücken (Prozess weg) als Ausfall', () => {
    // Heartbeat bei 0 und erst wieder bei 60 s -> 50 s Lücke
    const lines = [beat(0, 'healthy'), beat(60, 'healthy')];
    const r = analyze(lines);
    expect(r.availability.gaps).toBe(1);
    expect(r.availability.downtimeSec).toBe(50);
    // letzter Heartbeat zählt nur bis zum Auswertungsende (hier: letzter Eintrag)
    expect(r.availability.uptimeSec).toBe(10);
  });

  it('zählt Stille nach dem letzten Heartbeat bis --until als Ausfall (abgestürzte App)', () => {
    // 0..90 s gesund, dann nichts mehr; ausgewertet bis 300 s
    const r = analyze(beats(0, 90), { until: new Date(at(300)) });
    expect(r.availability.uptimeSec).toBe(100); // letzter Beat deckt noch 1 Intervall
    expect(r.availability.downtimeSec).toBe(200);
    expect(r.availability.availabilityPct).toBe(33.33);
    expect(r.availability.gaps).toBe(1);
    expect(r.window.to).toBe(at(300));
    expect(r.window.durationSec).toBe(300);
  });

  it('kurze Stille bis --until (<= 2 Intervalle) gilt noch als abgedeckt', () => {
    const r = analyze(beats(0, 30), { until: new Date(at(45)) });
    expect(r.availability.availabilityPct).toBe(100);
    expect(r.availability.uptimeSec).toBe(45);
  });

  it('beendet die Abdeckung bei app.crash / app.stopping', () => {
    for (const event of ['app.crash', 'app.stopping']) {
      const r = analyze([...beats(0, 20), lifecycle(25, event)], { until: new Date(at(30)) });
      expect(r.availability.uptimeSec).toBe(25);
      expect(r.availability.downtimeSec).toBe(5);
      expect(r.availability.gaps).toBe(1);
    }
  });

  it('Uptime liegt nie außerhalb des Zeitfensters', () => {
    const r = analyze(beats(0, 30));
    expect(r.availability.uptimeSec).toBe(30);
    expect(r.availability.uptimeSec).toBeLessThanOrEqual(r.window.durationSec);
    expect(r.availability.availabilityPct).toBe(100);
  });

  it('ignoriert Einträge nach --until', () => {
    const r = analyze([...beats(0, 20), req(25, 500)], { until: new Date(at(20)) });
    expect(r.requests.total).toBe(0);
    expect(r.availability.uptimeSec).toBe(20);
  });

  it('erkennt Neustart mit neuer Instanz als Lücke + Neustart', () => {
    const lines = [
      lifecycle(0, 'app.started', 'a'),
      ...beats(0, 20, 'a'),
      // Prozess a wird hart beendet (kein Log), b startet bei 60 s
      lifecycle(60, 'app.started', 'b'),
      ...beats(60, 80, 'b'),
    ];
    const r = analyze(lines, { until: new Date(at(80)) });
    expect(r.availability.restarts).toBe(1);
    expect(r.availability.instances).toBe(2);
    expect(r.availability.gaps).toBe(1);
    expect(r.availability.uptimeSec).toBe(50); // 0..30 und 60..80
    expect(r.availability.availabilityPct).toBe(62.5);
  });

  it('Neustart derselben Instanz (Logs ohne instance): app.started beendet die alte Abdeckung', () => {
    const lines = [...beats(0, 10), lifecycle(15, 'app.started'), ...beats(16, 26)];
    const r = analyze(lines);
    expect(r.availability.gaps).toBe(1);
    expect(r.availability.downtimeSec).toBe(1);
  });

  it('Heartbeats mehrerer Instanzen verdecken keine Ausfälle', () => {
    // a ist bis 20 s gesund und dann weg; b meldet durchgehend unhealthy
    const lines = [
      ...beats(0, 20, 'a'),
      ...[0, 10, 20, 30, 40, 50].map((s) => beat(s, 'unhealthy', 'b')),
    ];
    const r = analyze(lines, { until: new Date(at(60)) });
    expect(r.availability.instances).toBe(2);
    expect(r.availability.uptimeSec).toBe(30);
    expect(r.availability.availabilityPct).toBe(50);
  });

  it('eine gesunde Instanz reicht für Verfügbarkeit', () => {
    const lines = [...beats(0, 60, 'a'), beat(0, 'unhealthy', 'b'), beat(10, 'unhealthy', 'b')];
    const r = analyze(lines, { until: new Date(at(60)) });
    expect(r.availability.availabilityPct).toBe(100);
  });

  it('ohne Heartbeats: Verfügbarkeit n/a', () => {
    const r = analyze([req(1, 200)]);
    expect(r.availability.availabilityPct).toBeNull();
    expect(toMarkdown(r)).toContain('n/a');
  });

  it('berechnet 5xx-Quote und Error-Events, ignoriert Fremdzeilen', () => {
    const lines = [
      req(1, 200),
      req(2, 200),
      req(3, 404),
      req(4, 500),
      'kein json',
      '',
      beat(5, 'healthy'),
    ];
    const r = analyze(lines);
    expect(r.requests.total).toBe(4);
    expect(r.requests.status5xx).toBe(1);
    expect(r.requests.errorRatePct).toBe(25);
    expect(r.errors.count).toBe(1);
    expect(r.errors.top[0]).toEqual({ key: 'http.request', count: 1 });
    expect(r.lines.unparsed).toBe(1);
  });

  it('Health-Probes zählen nicht als Requests/5xx/Error-Events, werden aber separat ausgewiesen', () => {
    const probe = (sec: number, status: number, extra: object) =>
      JSON.stringify({
        time: at(sec),
        level: 'warn',
        levelValue: 40,
        event: 'http.request',
        status,
        ...extra,
      });
    const lines = [
      req(1, 200),
      req(2, 500),
      probe(3, 503, { path: '/readyz', probe: true }),
      probe(4, 200, { path: '/healthz', probe: true, level: 'debug', levelValue: 20 }),
      // älteres Log ohne probe-Feld, 503 noch auf level error
      probe(5, 503, { path: '/readyz', level: 'error', levelValue: 50 }),
    ];
    const r = analyze(lines);
    expect(r.requests).toMatchObject({ total: 2, status5xx: 1, errorRatePct: 50 });
    expect(r.probes).toEqual({ total: 3, failed: 2 });
    expect(r.errors.count).toBe(1);
  });

  it('Error-Events pro Stunde = Anzahl / Dauer des Zeitraums', () => {
    // 3 Fehler in 30 Minuten -> 6 pro Stunde
    const r = analyze([req(0, 500), req(900, 500), req(1800, 500)]);
    expect(r.window.durationSec).toBe(1800);
    expect(r.errors.perHour).toBe(6);
    expect(toMarkdown(r)).toContain('3 (6 pro Stunde)');
    expect(analyze([]).errors.perHour).toBeNull();
  });

  it('filtert mit --since', () => {
    const lines = [req(1, 500), req(100, 200)];
    const r = analyze(lines, { since: new Date(at(50)) });
    expect(r.requests.total).toBe(1);
    expect(r.requests.status5xx).toBe(0);
  });

  it('erzeugt lesbares Markdown', () => {
    const md = toMarkdown(analyze([beat(0, 'healthy'), req(1, 500)]));
    expect(md).toContain('# Log-Auswertung');
    expect(md).toContain('Verfügbarkeit');
  });
});

// CLI als Prozess: Exit-Codes für Alerting (2) und ungültige Optionen (64, fail closed)
describe('analyze-logs CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'analyze-logs-'));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const file = join(dir, 'app.log');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- eigenes Temp-Verzeichnis (mkdtemp)
  writeFileSync(file, beats(0, 90).join('\n') + '\n');

  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'src/tools/analyze-logs.ts', ...args, file], {
      encoding: 'utf8',
    });

  it.each([
    ['--min-availability', 'abc'],
    ['--min-availability', ''],
    ['--min-availability', '101'],
    ['--format', 'xml'],
    ['--until', 'gestern'],
    ['--min-availability', '-1'],
    ['--min-availability=-1'],
    ['--unbekannt'],
  ])('%s %j -> Exit 64', (...args) => {
    const p = run(...args);
    expect(p.status).toBe(64);
    expect(p.stdout).toBe('');
  });

  it('Default --until=now: lange zurückliegender letzter Heartbeat -> ALERT, Exit 2', () => {
    const p = run('--min-availability', '99');
    expect(p.status).toBe(2);
    expect(p.stderr).toContain('ALERT');
  });

  it('--until last: archiviertes Log ohne Stille am Ende -> Exit 0', () => {
    const p = run('--until', 'last', '--min-availability', '99', '--format', 'json');
    expect(p.status).toBe(0);
    const report = JSON.parse(p.stdout) as { availability: { availabilityPct: number } };
    expect(report.availability.availabilityPct).toBe(100);
  });
});
