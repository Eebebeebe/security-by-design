/** Admin-Funktionen: Authentifizierung, Sortiment, Bestand, Bestellstatus. */
import type { Express } from 'express';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from '../../src/db/pool.js';
import { LOGIN_IP_FACTOR } from '../../src/routes/admin.js';
import {
  ADMIN_PASSWORD,
  appWithDb,
  resetDb,
  setupDb,
  validCustomer,
  type TestDb,
} from '../helpers.js';

let pool: Pool;
let app: Express;
let ids: TestDb['products'];

beforeAll(async () => {
  pool = await setupDb();
});
afterAll(async () => {
  await pool.end();
});
beforeEach(async () => {
  ids = await resetDb(pool);
  app = await appWithDb(pool);
});

async function login(): Promise<string> {
  const res = await request(app)
    .post('/api/admin/login')
    .send({ username: 'admin', password: ADMIN_PASSWORD });
  expect(res.status).toBe(200);
  const raw = res.headers['set-cookie'] as unknown as string[];
  const cookie = raw.find((c) => c.startsWith('pizza_admin='));
  if (!cookie) throw new Error('kein Session-Cookie');
  return cookie.split(';')[0] as string;
}

describe('Admin-Authentifizierung', () => {
  it('Session-Cookie ist HttpOnly, SameSite=Strict und auf /api/admin beschränkt', async () => {
    const res = await request(app)
      .post('/api/admin/login')
      .send({ username: 'admin', password: ADMIN_PASSWORD });
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0] ?? '';
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/admin/);
  });

  it('falsches Passwort und unbekannter Benutzer liefern dieselbe Antwort', async () => {
    const wrongPw = await request(app)
      .post('/api/admin/login')
      .send({ username: 'admin', password: 'falsch' });
    const unknown = await request(app)
      .post('/api/admin/login')
      .send({ username: 'nobody', password: 'falsch' });
    expect(wrongPw.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPw.body.error.message).toBe(unknown.body.error.message);
  });

  it('Session-Token wird nur gehasht gespeichert', async () => {
    const cookie = await login();
    const token = cookie.split('=')[1];
    const { rows } = await pool.query<{ token_hash: string }>(
      'SELECT token_hash FROM admin_sessions',
    );
    expect(rows[0]?.token_hash).not.toBe(token);
  });

  it('Logout invalidiert die Session serverseitig', async () => {
    const cookie = await login();
    expect((await request(app).get('/api/admin/me').set('Cookie', cookie)).status).toBe(200);
    await request(app)
      .post('/api/admin/logout')
      .set('Cookie', cookie)
      .set('Content-Type', 'application/json')
      .send('{}');
    expect((await request(app).get('/api/admin/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('abgelaufene Session wird abgelehnt', async () => {
    const cookie = await login();
    await pool.query("UPDATE admin_sessions SET expires_at = now() - interval '1 minute'");
    expect((await request(app).get('/api/admin/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('Rate-Limit bremst Brute-Force auf den Login', async () => {
    const limited = await appWithDb(pool, { LOGIN_RATE_LIMIT: '3' });
    const attempt = () =>
      request(limited).post('/api/admin/login').send({ username: 'admin', password: 'falsch' });
    for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    // gesperrt ist dieser Schlüssel auch für das richtige Passwort
    const correct = await request(limited)
      .post('/api/admin/login')
      .send({ username: 'admin', password: ADMIN_PASSWORD });
    expect(correct.status).toBe(429);
  });
});

describe('Login-Rate-Limit (IP + Benutzername, Proxy-Vertrauen)', () => {
  const login = (target: Express, body: object, forwardedFor?: string) => {
    const req = request(target).post('/api/admin/login');
    if (forwardedFor) req.set('X-Forwarded-For', forwardedFor);
    return req.send(body);
  };
  const wrong = (username = 'admin') => ({ username, password: 'falsch' });
  const right = { username: 'admin', password: ADMIN_PASSWORD };

  it('erfolgreiche Logins zählen nicht -> der Admin sperrt sich nicht selbst aus', async () => {
    const limited = await appWithDb(pool, { LOGIN_RATE_LIMIT: '2' });
    for (let i = 0; i < 5; i++) expect((await login(limited, right)).status).toBe(200);
    expect((await login(limited, wrong())).status).toBe(401);
  });

  it('Varianten des Benutzernamens (Groß/Klein, Leerzeichen) teilen sich einen Zähler', async () => {
    const limited = await appWithDb(pool, { LOGIN_RATE_LIMIT: '2' });
    expect((await login(limited, wrong('admin'))).status).toBe(401);
    expect((await login(limited, wrong(' ADMIN '))).status).toBe(401);
    expect((await login(limited, wrong('Admin'))).status).toBe(429);
  });

  it('Sperre gilt nur für die IP des Angreifers, nicht für den Admin an anderer IP', async () => {
    // Proxy auf loopback (Supertest) vertrauen -> X-Forwarded-For bestimmt die Client-IP
    const limited = await appWithDb(pool, { LOGIN_RATE_LIMIT: '2', TRUST_PROXY: 'loopback' });
    const attacker = '203.0.113.7';
    for (let i = 0; i < 2; i++) expect((await login(limited, wrong(), attacker)).status).toBe(401);
    expect((await login(limited, wrong(), attacker)).status).toBe(429);
    expect((await login(limited, right, '198.51.100.20')).status).toBe(200);
  });

  it('Durchprobieren vieler Benutzernamen von einer IP wird pro IP begrenzt', async () => {
    const limited = await appWithDb(pool, { LOGIN_RATE_LIMIT: '2' });
    const perIp = 2 * LOGIN_IP_FACTOR;
    for (let i = 0; i < perIp; i++) {
      expect((await login(limited, wrong(`user${String(i)}`))).status).toBe(401);
    }
    expect((await login(limited, wrong('noch-ein-name'))).status).toBe(429);
  });

  it('ohne TRUST_PROXY wird ein gefälschtes X-Forwarded-For ignoriert', async () => {
    // express-rate-limit warnt dabei vor möglicher Fehlkonfiguration (gewollt, hier nur abgefangen)
    const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const limited = await appWithDb(pool, { LOGIN_RATE_LIMIT: '2' });
      const spoofed = (i: number) => login(limited, wrong(), `203.0.113.${String(i)}`);
      expect((await spoofed(1)).status).toBe(401);
      expect((await spoofed(2)).status).toBe(401);
      expect((await spoofed(3)).status).toBe(429);
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'ERR_ERL_UNEXPECTED_X_FORWARDED_FOR' }),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('TRUST_PROXY=1: nur der vom Proxy angehängte letzte Eintrag zählt', async () => {
    const limited = await appWithDb(pool, { LOGIN_RATE_LIMIT: '2', TRUST_PROXY: '1' });
    // Client fälscht den ersten Eintrag, der Proxy hängt die echte Adresse an
    const viaProxy = (fake: string) => login(limited, wrong(), `${fake}, 192.0.2.50`);
    expect((await viaProxy('10.1.1.1')).status).toBe(401);
    expect((await viaProxy('10.2.2.2')).status).toBe(401);
    expect((await viaProxy('10.3.3.3')).status).toBe(429);
  });
});

describe('Sortiment & Bestand', () => {
  it('Produkt aus dem Sortiment nehmen -> verschwindet im Shop', async () => {
    const cookie = await login();
    const res = await request(app)
      .patch(`/api/admin/products/${ids.margherita}`)
      .set('Cookie', cookie)
      .send({ active: false });
    expect(res.status).toBe(200);
    expect(res.body.product.active).toBe(false);
    const shop = await request(app).get('/api/products');
    expect(shop.body.products.map((p: { name: string }) => p.name)).not.toContain('Margherita');
  });

  it('Bestand setzen und relativ anpassen', async () => {
    const cookie = await login();
    const set = await request(app)
      .patch(`/api/admin/products/${ids.salami}/stock`)
      .set('Cookie', cookie)
      .send({ mode: 'set', value: 20 });
    expect(set.body.stock).toBe(20);
    const adj = await request(app)
      .patch(`/api/admin/products/${ids.salami}/stock`)
      .set('Cookie', cookie)
      .send({ mode: 'adjust', value: -5 });
    expect(adj.body.stock).toBe(15);
  });

  it('Bestand kann nicht negativ werden', async () => {
    const cookie = await login();
    const res = await request(app)
      .patch(`/api/admin/products/${ids.salami}/stock`)
      .set('Cookie', cookie)
      .send({ mode: 'adjust', value: -3 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('STOCK_OUT_OF_RANGE');
  });

  it('neues Produkt anlegen, doppelter Name -> 409', async () => {
    const cookie = await login();
    const body = { name: 'Hawaii', category: 'pizza', priceCents: 1000, stock: 5 };
    const ok = await request(app).post('/api/admin/products').set('Cookie', cookie).send(body);
    expect(ok.status).toBe(201);
    const dup = await request(app).post('/api/admin/products').set('Cookie', cookie).send(body);
    expect(dup.status).toBe(409);
  });

  it('Update ohne Felder oder mit unbekanntem Feld -> 400', async () => {
    const cookie = await login();
    const empty = await request(app)
      .patch(`/api/admin/products/${ids.cola}`)
      .set('Cookie', cookie)
      .send({});
    expect(empty.status).toBe(400);
    const extra = await request(app)
      .patch(`/api/admin/products/${ids.cola}`)
      .set('Cookie', cookie)
      .send({ stock: 999 }); // Bestand nur über den Stock-Endpunkt
    expect(extra.status).toBe(400);
  });
});

describe('Bestellungen verwalten', () => {
  async function placeOrder(quantity = 2) {
    const res = await request(app)
      .post('/api/orders')
      .send({ items: [{ productId: ids.margherita, quantity }], customer: validCustomer });
    return res.body.order.id as string;
  }

  it('listet Bestellungen inkl. Kundendaten nur für Admins', async () => {
    await placeOrder();
    const cookie = await login();
    const res = await request(app).get('/api/admin/orders').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.orders[0].customerName).toBe(validCustomer.name);
  });

  it('erlaubt nur gültige Statusübergänge', async () => {
    const id = await placeOrder();
    const cookie = await login();
    const patch = (status: string) =>
      request(app).patch(`/api/admin/orders/${id}/status`).set('Cookie', cookie).send({ status });
    expect((await patch('delivered')).status).toBe(409); // received -> delivered übersprungen
    expect((await patch('baking')).status).toBe(200);
    expect((await patch('delivering')).status).toBe(200);
    expect((await patch('cancelled')).status).toBe(409); // unterwegs -> nicht mehr stornierbar
    expect((await patch('delivered')).status).toBe(200);
  });

  it('Stornierung bucht den Bestand zurück', async () => {
    const id = await placeOrder(3);
    const cookie = await login();
    const before = await pool.query<{ stock: number }>('SELECT stock FROM products WHERE id = $1', [
      ids.margherita,
    ]);
    expect(before.rows[0]?.stock).toBe(7);
    const res = await request(app)
      .patch(`/api/admin/orders/${id}/status`)
      .set('Cookie', cookie)
      .send({ status: 'cancelled' });
    expect(res.status).toBe(200);
    const after = await pool.query<{ stock: number }>('SELECT stock FROM products WHERE id = $1', [
      ids.margherita,
    ]);
    expect(after.rows[0]?.stock).toBe(10);
  });
});

describe('Log-Ansicht', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pizza-admin-logs-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('ohne Session 401, keine Logdaten', async () => {
    const res = await request(app).get('/api/admin/logs');
    expect(res.status).toBe(401);
    expect(res.body.categories).toBeUndefined();
  });

  it('liefert die Logdatei nach Kategorien getrennt', async () => {
    const file = join(dir, 'app.log');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Testdatei im eigenen Temp-Verzeichnis
    await writeFile(
      file,
      [
        JSON.stringify({ event: 'health.heartbeat', level: 'info', status: 'healthy' }),
        JSON.stringify({ event: 'admin.login.failed', level: 'warn', username: 'eve' }),
        JSON.stringify({ event: 'app.crash', level: 'fatal', levelValue: 60 }),
        JSON.stringify({ event: 'order.created', level: 'info' }),
      ].join('\n'),
    );
    const logApp = await appWithDb(pool, { LOG_FILE: file });
    const loginRes = await request(logApp)
      .post('/api/admin/login')
      .send({ username: 'admin', password: ADMIN_PASSWORD });
    const cookie = (loginRes.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';

    const res = await request(logApp).get('/api/admin/logs?limit=5').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.available).toBe(true);
    expect(res.body.counts).toEqual({ status: 1, security: 1, error: 1, request: 1 });
    expect(res.body.categories.security[0].event).toBe('admin.login.failed');
  });

  it('weist unbekannte oder zu große Parameter ab', async () => {
    const cookie = await login();
    const tooBig = await request(app).get('/api/admin/logs?limit=100000').set('Cookie', cookie);
    expect(tooBig.status).toBe(400);
    const unknown = await request(app)
      .get('/api/admin/logs?file=/etc/passwd')
      .set('Cookie', cookie);
    expect(unknown.status).toBe(400);
  });
});
