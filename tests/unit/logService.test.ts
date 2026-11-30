/** Log-Ansicht im Admin-Panel: Einordnung in Kategorien und Lesen des Dateiendes. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  categorizeLogEntry,
  LogService,
  summarizeLogLines,
} from '../../src/services/logService.js';

const line = (entry: Record<string, unknown>) =>
  JSON.stringify({ service: 'pizza-shop', instance: 'abc12345', levelValue: 30, ...entry });

describe('categorizeLogEntry', () => {
  it.each([
    [{ event: 'health.heartbeat', level: 'info', status: 'healthy' }, 'status'],
    [{ event: 'health.heartbeat', level: 'error', levelValue: 50, status: 'unhealthy' }, 'status'],
    [{ event: 'app.started', level: 'info' }, 'status'],
    [{ event: 'app.stopping', level: 'info' }, 'status'],
    [{ event: 'db.migration.applied', level: 'info' }, 'status'],
    [{ event: 'http.request', level: 'warn', status: 503, probe: true }, 'status'],
    [{ event: 'admin.login.failed', level: 'warn' }, 'security'],
    [{ event: 'admin.login.succeeded', level: 'info' }, 'security'],
    [{ event: 'admin.login.rate_limited', level: 'warn' }, 'security'],
    [{ event: 'admin.logout', level: 'info' }, 'security'],
    [{ event: 'audit', level: 'info', action: 'stock.change' }, 'security'],
    [{ event: 'http.request', level: 'warn', status: 401 }, 'security'],
    [{ event: 'http.request', level: 'warn', status: 403 }, 'security'],
    [{ event: 'app.error.handled', level: 'warn', status: 429 }, 'security'],
    [{ event: 'app.crash', level: 'fatal', levelValue: 60 }, 'error'],
    [{ event: 'app.error.unhandled', level: 'error', levelValue: 50 }, 'error'],
    [{ event: 'db.pool.error', level: 'error', levelValue: 50 }, 'error'],
    [{ event: 'http.request', level: 'error', levelValue: 50, status: 500 }, 'error'],
    [{ event: 'http.request', level: 'info', status: 200 }, 'request'],
    [{ event: 'app.error.handled', level: 'warn', status: 400 }, 'request'],
    [{ event: 'order.created', level: 'info' }, 'request'],
    [{ msg: 'ohne event', level: 'info' }, 'request'],
  ])('%j -> %s', (entry, expected) => {
    expect(categorizeLogEntry(entry)).toBe(expected);
  });
});

describe('summarizeLogLines', () => {
  it('sortiert neueste zuerst, begrenzt je Kategorie und zählt trotzdem alle', () => {
    const lines = [1, 2, 3].map((n) =>
      line({ event: 'health.heartbeat', level: 'info', time: `2026-11-30T10:00:0${String(n)}Z` }),
    );
    const result = summarizeLogLines(lines, 2);
    expect(result.counts.status).toBe(3);
    expect(result.categories.status.map((e) => e.time)).toEqual([
      '2026-11-30T10:00:03Z',
      '2026-11-30T10:00:02Z',
    ]);
  });

  it('entfernt Routinefelder und behält die übrigen als details', () => {
    const result = summarizeLogLines(
      [
        line({
          event: 'admin.login.failed',
          level: 'warn',
          msg: 'admin login failed',
          requestId: 'r-1',
          username: 'eve',
          pid: 1,
          hostname: 'h',
        }),
      ],
      10,
    );
    expect(result.categories.security[0]).toEqual({
      time: null,
      level: 'warn',
      event: 'admin.login.failed',
      msg: 'admin login failed',
      requestId: 'r-1',
      details: { username: 'eve' },
    });
  });

  it('zählt kaputte Zeilen und JSON ohne Objekt als unparsed, leere Zeilen gar nicht', () => {
    const result = summarizeLogLines(
      ['kein json', '', '42', '[1]', line({ event: 'order.created' })],
      10,
    );
    expect(result.lines).toEqual({ parsed: 1, unparsed: 3 });
    expect(result.counts.request).toBe(1);
  });
});

describe('LogService', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pizza-logs-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('ohne LOG_FILE: nicht verfügbar, kein Dateizugriff', async () => {
    const result = await new LogService(undefined).overview(10);
    expect(result.available).toBe(false);
    expect(result.reason).toMatch(/LOG_FILE/);
  });

  it('fehlende Datei: nicht verfügbar statt Fehler, Pfad nicht in der Antwort', async () => {
    const file = join(dir, 'fehlt.log');
    const result = await new LogService(file).overview(10);
    expect(result.available).toBe(false);
    expect(JSON.stringify(result)).not.toContain(dir);
  });

  it('liest die Datei und verteilt die Einträge auf die Kategorien', async () => {
    const file = join(dir, 'app.log');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Testdatei im eigenen Temp-Verzeichnis
    await writeFile(
      file,
      [
        line({ event: 'app.started', level: 'info' }),
        line({ event: 'admin.login.failed', level: 'warn' }),
        line({ event: 'app.error.unhandled', level: 'error', levelValue: 50 }),
        line({ event: 'http.request', level: 'info', status: 200 }),
        '',
      ].join('\n'),
    );
    const result = await new LogService(file).overview(10);
    expect(result.available).toBe(true);
    expect(result.truncated).toBe(false);
    expect(result.counts).toEqual({ status: 1, security: 1, error: 1, request: 1 });
  });

  it('große Datei: liest nur das Ende und verwirft die angeschnittene erste Zeile', async () => {
    const file = join(dir, 'app.log');
    const lines = Array.from({ length: 50 }, (_, n) =>
      line({ event: 'health.heartbeat', level: 'info', n }),
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Testdatei im eigenen Temp-Verzeichnis
    await writeFile(file, `${lines.join('\n')}\n`);
    const maxBytes = 1000;
    const result = await new LogService(file, maxBytes).overview(500);
    expect(result.truncated).toBe(true);
    expect(result.lines.unparsed).toBe(0);
    expect(result.counts.status).toBeGreaterThan(0);
    expect(result.counts.status).toBeLessThan(50);
    expect(result.categories.status[0]?.details.n).toBe(49);
  });
});
