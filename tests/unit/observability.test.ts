/** Logging & Health als Einheiten: Schwärzung, Log-Format, Request-Log ohne Query, Health-Zustände. */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEALTH_CACHE_MS, healthRouter, HealthService } from '../../src/health.js';
import { createLogger } from '../../src/logger.js';
import { requestLogger } from '../../src/middleware/requestLogger.js';
import { fakePool, pgError } from './fakeDb.js';

function captureLogger(level = 'trace') {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _enc, cb) {
      for (const line of chunk.toString().split('\n').filter(Boolean))
        lines.push(JSON.parse(line) as Record<string, unknown>);
      cb();
    },
  });
  return { log: createLogger({ level, destination }), lines };
}

describe('Logger', () => {
  it('schreibt JSON mit Zeitstempel, Level als Text und Zahl, Service-Name', () => {
    const { log, lines } = captureLogger();
    log.warn({ event: 'x.y' }, 'msg');
    expect(lines[0]).toMatchObject({
      level: 'warn',
      levelValue: 40,
      service: 'pizza-shop',
      event: 'x.y',
      msg: 'msg',
    });
    expect(Date.parse(String(lines[0]?.time))).not.toBeNaN();
  });

  it('schwärzt Passwörter, Tokens, Telefonnummern und Cookies', () => {
    const { log, lines } = captureLogger();
    log.info({
      password: 'p1',
      token: 't1',
      trackingToken: 't2',
      phone: '+49 1',
      customer: { phone: '+49 2', password: 'p2' },
      req: {
        headers: { cookie: 'pizza_admin=abc', authorization: 'Bearer x', 'x-order-token': 'y' },
      },
    });
    const text = JSON.stringify(lines[0]);
    for (const secret of [
      'p1',
      'p2',
      't1',
      't2',
      '+49 1',
      '+49 2',
      'pizza_admin=abc',
      'Bearer x',
      '"y"',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('[REDACTED]');
  });

  it('Steuerzeichen in Werten werden als JSON escaped (keine gefälschten Logzeilen)', () => {
    const { log, lines } = captureLogger();
    log.info({ username: 'evil\n{"level":"fatal","event":"fake"}' });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.username).toContain('\n');
  });

  it('loggt von Fehlern nur erlaubte Felder (kein pg-Client, secretKey, detail)', () => {
    const { log, lines } = captureLogger();
    const pgError = Object.assign(
      new Error('terminating connection due to administrator command'),
      {
        code: '57P01',
        severity: 'FATAL',
        routine: 'ProcessInterrupts',
        detail: 'Key (name)=(geheim) already exists.',
        client: {
          connectionParameters: { user: 'pizza', password: 'pw-123', host: 'db', port: 5432 },
          processID: 42,
          secretKey: 2884032,
        },
        cause: Object.assign(new Error('socket closed'), { code: 'ECONNRESET', config: { x: 1 } }),
      },
    );
    log.error({ event: 'db.pool.error', err: pgError });
    const err = lines[0]?.err as Record<string, unknown>;
    expect(err).toMatchObject({
      type: 'Error',
      message: 'terminating connection due to administrator command',
      code: '57P01',
      severity: 'FATAL',
      routine: 'ProcessInterrupts',
      cause: { message: 'socket closed', code: 'ECONNRESET' },
    });
    expect(typeof err.stack).toBe('string');
    const text = JSON.stringify(lines[0]);
    for (const leak of [
      'secretKey',
      '2884032',
      'processID',
      'pw-123',
      'geheim',
      'client',
      'config',
    ])
      expect(text).not.toContain(leak);
  });

  it('serialisiert auch Nicht-Error-Ursachen (unhandledRejection) ohne Properties', () => {
    const { log, lines } = captureLogger();
    log.fatal({ event: 'app.crash', err: 'kaputt' });
    log.fatal({ event: 'app.crash', err: { secretKey: 1 } });
    expect(lines[0]?.err).toEqual({ type: 'string', message: 'kaputt' });
    expect(JSON.stringify(lines[1])).not.toContain('secretKey');
  });

  it('kennzeichnet den Prozesslauf mit instance', () => {
    const a = captureLogger();
    const b = captureLogger();
    a.log.info('x');
    b.log.info('y');
    expect(a.lines[0]?.instance).toMatch(/^[0-9a-f]{8}$/);
    expect(a.lines[0]?.instance).not.toBe(b.lines[0]?.instance);
  });

  it('respektiert das Log-Level', () => {
    const { log, lines } = captureLogger('warn');
    log.info('nicht sichtbar');
    log.error('sichtbar');
    expect(lines.map((l) => l.msg)).toEqual(['sichtbar']);
  });

  it('LOG_FILE wird angehängt (O_APPEND) -> logrotate copytruncate hinterlässt keine Lücke', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pizza-log-'));
    const file = join(dir, 'app.log');
    /* eslint-disable security/detect-non-literal-fs-filename -- eigenes Temp-Verzeichnis (mkdtemp) */
    const read = (path: string) => readFileSync(path, 'utf8');
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const log = createLogger({ level: 'info', file });
      log.info({ event: 'vor.rotation' }, 'x'.repeat(500));
      // so arbeitet logrotate copytruncate: Datei kopieren, dann auf 0 kürzen (Prozess läuft weiter)
      copyFileSync(file, `${file}.1`);
      truncateSync(file, 0);
      log.info({ event: 'nach.rotation' });
      const content = read(file);
      // ohne O_APPEND schriebe der Prozess an der alten Position weiter -> Datei mit NUL-Bytes
      expect(content.includes('\0')).toBe(false);
      const events = content
        .trim()
        .split('\n')
        .map((l) => (JSON.parse(l) as { event?: string }).event);
      expect(events).toEqual(['nach.rotation']);
      expect(read(`${file}.1`)).toContain('vor.rotation');
    } finally {
      stdout.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
    /* eslint-enable security/detect-non-literal-fs-filename */
  });
});

describe('requestLogger', () => {
  function app() {
    const cap = captureLogger();
    const a = express();
    a.use(requestLogger(cap.log));
    a.get('/api/orders/:id', (_req, res) => {
      res.json({ ok: true });
    });
    a.get('/boom', (_req, res) => {
      res.status(503).end();
    });
    a.get('/healthz', (_req, res) => {
      res.end();
    });
    a.get('/readyz', (_req, res) => {
      res.status(503).end();
    });
    return { a, lines: cap.lines };
  }
  const httpEvents = (lines: Record<string, unknown>[]) =>
    lines.filter((l) => l.event === 'http.request');

  it('loggt Pfad und Route, aber nie den Query-String', async () => {
    const { a, lines } = app();
    await request(a).get('/api/orders/123?token=geheim&x=1');
    const entry = httpEvents(lines)[0];
    expect(entry).toMatchObject({
      method: 'GET',
      path: '/api/orders/123',
      route: '/api/orders/:id',
      status: 200,
    });
    expect(JSON.stringify(lines)).not.toContain('geheim');
    expect(typeof entry?.durationMs).toBe('number');
  });

  it('Log-Level folgt dem Status: 5xx error, 4xx warn, Health-Probes nur debug', async () => {
    const { a, lines } = app();
    await request(a).get('/boom');
    await request(a).get('/gibt-es-nicht');
    await request(a).get('/healthz');
    expect(httpEvents(lines).map((l) => [l.status, l.level])).toEqual([
      [503, 'error'],
      [404, 'warn'],
      [200, 'debug'],
    ]);
  });

  it('markiert Health-Probes mit probe:true; 503 der Probe nur warn (Ausfall meldet der Heartbeat)', async () => {
    const { a, lines } = app();
    await request(a).get('/readyz');
    await request(a).get('/READYZ/'); // Express routet das ebenfalls auf /readyz
    await request(a).get('/healthz');
    await request(a).get('/api/orders/1');
    expect(httpEvents(lines).map((l) => [l.path, l.status, l.level, l.probe])).toEqual([
      ['/readyz', 503, 'warn', true],
      ['/READYZ/', 503, 'warn', true],
      ['/healthz', 200, 'debug', true],
      ['/api/orders/1', 200, 'info', undefined],
    ]);
  });

  it('requestId im Log entspricht dem Response-Header', async () => {
    const { a, lines } = app();
    const res = await request(a).get('/healthz');
    expect(httpEvents(lines)[0]?.requestId).toBe(res.headers['x-request-id']);
  });
});

describe('HealthService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const health = (respond: Parameters<typeof fakePool>[0], expected = 2) =>
    new HealthService(fakePool(respond).pool, expected);

  it('healthy, wenn DB antwortet und alle Migrationen angewendet sind', async () => {
    const r = await health((sql) =>
      sql.includes('schema_migrations') ? { rows: [{ n: 2 }] } : undefined,
    ).check();
    expect(r).toMatchObject({ status: 'healthy', checks: { database: 'up', migrations: 'ok' } });
  });

  it('unhealthy (pending), wenn Migrationen fehlen', async () => {
    const r = await health((sql) =>
      sql.includes('schema_migrations') ? { rows: [{ n: 1 }] } : undefined,
    ).check();
    expect(r).toMatchObject({
      status: 'unhealthy',
      checks: { database: 'up', migrations: 'pending' },
    });
  });

  it('unhealthy (pending), wenn die Migrationstabelle fehlt, DB aber erreichbar ist', async () => {
    const r = await health((sql) =>
      sql.includes('schema_migrations') ? new Error('relation does not exist') : undefined,
    ).check();
    expect(r.checks).toEqual({ database: 'up', migrations: 'pending' });
  });

  it('unhealthy (down), wenn die DB einen Fehler liefert', async () => {
    const r = await health(() => new Error('ECONNREFUSED')).check();
    expect(r).toMatchObject({
      status: 'unhealthy',
      checks: { database: 'down', migrations: 'unknown' },
    });
  });

  it('hängende DB wird nach 2 s als down gemeldet (Timeout)', async () => {
    vi.useFakeTimers();
    const pending = health(() => new Promise(() => undefined)).check();
    await vi.advanceTimersByTimeAsync(2_001);
    expect(await pending).toMatchObject({ checks: { database: 'down' }, reason: 'TIMEOUT' });
  });

  it.each([
    ['DB nicht erreichbar', () => pgError('ECONNREFUSED'), 'ECONNREFUSED'],
    ['Passwort falsch (SQLSTATE)', () => pgError('28P01'), '28P01'],
    ['Fehler ohne Code', () => new Error('password authentication failed for user "x"'), 'UNKNOWN'],
    ['Code mit unerwartetem Format', () => pgError('irgendwas <script>'), 'UNKNOWN'],
  ])('Fehlergrund als kurzer Code: %s -> %s', async (_name, err, reason) => {
    const r = await health(err).check();
    expect(r.reason).toBe(reason);
    expect(JSON.stringify(r)).not.toContain('password');
  });

  it('Fehlergrund bei Schema-Problemen: fehlende Tabelle (SQLSTATE) bzw. MIGRATIONS_PENDING', async () => {
    const missing = await health((sql) =>
      sql.includes('schema_migrations') ? pgError('42P01') : undefined,
    ).check();
    const behind = await health((sql) =>
      sql.includes('schema_migrations') ? { rows: [{ n: 1 }] } : undefined,
    ).check();
    expect([missing.reason, behind.reason]).toEqual(['42P01', 'MIGRATIONS_PENDING']);
    const ok = await health((sql) =>
      sql.includes('schema_migrations') ? { rows: [{ n: 2 }] } : undefined,
    ).check();
    expect(ok).not.toHaveProperty('reason');
  });

  it('parallele Checks teilen sich EINEN DB-Check, Ergebnis wird 1 s wiederverwendet', async () => {
    vi.useFakeTimers();
    const fake = fakePool((sql) =>
      sql.includes('schema_migrations') ? { rows: [{ n: 2 }] } : undefined,
    );
    const h = new HealthService(fake.pool, 2);
    const results = await Promise.all(Array.from({ length: 20 }, () => h.check()));
    expect(new Set(results).size).toBe(1);
    expect(fake.calls).toHaveLength(2); // SELECT 1 + schema_migrations
    await vi.advanceTimersByTimeAsync(HEALTH_CACHE_MS - 1);
    await h.check();
    expect(fake.calls).toHaveLength(2); // noch im Cache
    await vi.advanceTimersByTimeAsync(1);
    await h.check();
    expect(fake.calls).toHaveLength(4); // Cache abgelaufen -> neuer Check
  });

  it('auch ein hängender Check wird geteilt (keine Query-Lawine während eines Timeouts)', async () => {
    vi.useFakeTimers();
    const fake = fakePool(() => new Promise(() => undefined));
    const h = new HealthService(fake.pool, 2);
    const pending = Promise.all(Array.from({ length: 10 }, () => h.check()));
    await vi.advanceTimersByTimeAsync(2_001);
    expect((await pending).every((r) => r.reason === 'TIMEOUT')).toBe(true);
    expect(fake.calls).toHaveLength(1);
  });

  it('/readyz: parallele Probes -> ein DB-Check; Fehlergrund nicht in der öffentlichen Antwort', async () => {
    const fake = fakePool(() => pgError('ECONNREFUSED'));
    const a = express();
    a.use(healthRouter(new HealthService(fake.pool, 2)));
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => request(a).get('/readyz')),
    );
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(503));
    expect(fake.calls).toHaveLength(1);
    expect(responses[0]?.body).toEqual({
      status: 'unhealthy',
      checks: { database: 'down', migrations: 'unknown' },
      uptimeSec: expect.any(Number),
    });
  });

  it('Heartbeat schreibt healthy als info und unhealthy als error', async () => {
    const ok = captureLogger();
    const stopOk = health((sql) =>
      sql.includes('schema_migrations') ? { rows: [{ n: 2 }] } : undefined,
    ).startHeartbeat(ok.log, 60_000);
    const bad = captureLogger();
    const stopBad = health(() => pgError('ECONNREFUSED')).startHeartbeat(bad.log, 60_000);
    await vi.waitFor(() => {
      expect(ok.lines.length + bad.lines.length).toBe(2);
    });
    stopOk();
    stopBad();
    expect(ok.lines[0]).toMatchObject({
      event: 'health.heartbeat',
      status: 'healthy',
      level: 'info',
      intervalMs: 60_000,
    });
    expect(bad.lines[0]).toMatchObject({
      event: 'health.heartbeat',
      status: 'unhealthy',
      level: 'error',
      reason: 'ECONNREFUSED',
    });
    expect(ok.lines[0]).not.toHaveProperty('reason');
  });
});
