import { Router } from 'express';
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { UnauthorizedError } from '../errors.js';
import {
  readSessionCookie,
  requireAdmin,
  sameOriginOnly,
  SESSION_COOKIE,
  sessionCookieOptions,
} from '../middleware/auth.js';
import {
  adminLogsQuery,
  adminOrdersQuery,
  createProductBody,
  idParam,
  loginBody,
  orderStatusBody,
  parse,
  stockBody,
  updateProductBody,
  uuidParam,
} from '../schemas/index.js';
import type { AuthService } from '../services/authService.js';
import type { LogService } from '../services/logService.js';
import type { OrderService } from '../services/orderService.js';
import type { ProductService } from '../services/productService.js';

const LOGIN_WINDOW_MS = 15 * 60_000;
/** Faktor für das IP-weite Limit gegenüber LOGIN_RATE_LIMIT (pro IP + Benutzername). */
export const LOGIN_IP_FACTOR = 5;

/**
 * Benutzername für den Rate-Limit-Schlüssel, normalisiert wie ihn ein Angreifer variieren könnte
 * (Leerzeichen, Groß-/Kleinschreibung, Unicode-Varianten). Läuft VOR der Validierung, daher auch
 * für fehlende oder falsch typisierte Werte definiert und in der Länge begrenzt.
 */
export function loginKeyUsername(body: unknown): string {
  const raw = (body as { username?: unknown } | undefined)?.username;
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFKC').trim().toLowerCase().slice(0, 64);
}

export interface AdminRouterDeps {
  auth: AuthService;
  products: ProductService;
  orders: OrderService;
  logs: LogService;
  cookieSecure: boolean;
  sessionTtlMinutes: number;
  loginRateLimit: number;
}

/**
 * Admin-API (privilegierte Vorgänge). Reihenfolge der Schutzschichten:
 *   sameOriginOnly -> (Login: Rate-Limits) -> requireAdmin -> Validierung -> Aktion -> Audit-Log
 */
export function adminRouter(d: AdminRouterDeps): Router {
  const r = Router();
  r.use(sameOriginOnly);

  // Brute-Force-Bremse, zwei Stufen (je 15 Minuten, nur Fehlversuche zählen):
  //  1. pro IP + Benutzername: N Fehlversuche. Ein Angreifer kann so nicht den Admin für alle
  //     sperren – der Zähler gilt nur für seine eigene IP (hinter einem Proxy: TRUST_PROXY setzen).
  //  2. pro IP: 5 × N Fehlversuche, damit das Durchprobieren vieler Benutzernamen nicht hilft.
  // Erfolgreiche Logins (Status < 400) werden nicht gezählt -> der Admin sperrt sich nicht selbst aus.
  const limiterOptions: Partial<Options> = {
    windowMs: LOGIN_WINDOW_MS,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (_req, res) => {
      res.locals.log.warn({ event: 'admin.login.rate_limited' }, 'login rate limit hit');
      res.status(429).json({
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Zu viele Anmeldeversuche.',
          requestId: res.locals.requestId,
        },
      });
    },
  };
  const loginLimiterPerIp = rateLimit({
    ...limiterOptions,
    limit: d.loginRateLimit * LOGIN_IP_FACTOR,
    identifier: 'login-ip',
  });
  const loginLimiterPerAccount = rateLimit({
    ...limiterOptions,
    limit: d.loginRateLimit,
    identifier: 'login-account',
    // ipKeyGenerator fasst IPv6 zu /56-Netzen zusammen (sonst beliebig viele Adressen pro Angreifer).
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${loginKeyUsername(req.body)}`,
  });

  r.post('/login', loginLimiterPerIp, loginLimiterPerAccount, async (req, res) => {
    const { username, password } = parse(loginBody, req.body);
    const result = await d.auth.login(username, password);
    if (!result) {
      res.locals.log.warn({ event: 'admin.login.failed', username }, 'admin login failed');
      // Gleiche Meldung für "Benutzer unbekannt" und "Passwort falsch".
      throw new UnauthorizedError('Benutzername oder Passwort falsch.');
    }
    res.locals.log.info(
      { event: 'admin.login.succeeded', adminId: result.admin.id, username },
      'admin login',
    );
    res.cookie(
      SESSION_COOKIE,
      result.token,
      sessionCookieOptions(d.cookieSecure, d.sessionTtlMinutes * 60_000),
    );
    res.json({ admin: { username: result.admin.username }, expiresAt: result.expiresAt });
  });

  r.post('/logout', async (req, res) => {
    const token = readSessionCookie(req);
    if (token) await d.auth.logout(token);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions(d.cookieSecure));
    res.locals.log.info({ event: 'admin.logout' }, 'admin logout');
    res.status(204).end();
  });

  // ---- ab hier nur mit gültiger Session ----
  r.use(requireAdmin(d.auth));

  r.get('/me', (_req, res) => {
    res.json({ admin: { username: res.locals.admin?.username } });
  });

  r.get('/products', async (_req, res) => {
    res.json({ products: await d.products.listAll() });
  });

  r.post('/products', async (req, res) => {
    const input = parse(createProductBody, req.body);
    const product = await d.products.create(input);
    res.locals.log.info(
      { event: 'audit', action: 'product.create', productId: product.id, after: product },
      'audit',
    );
    res.status(201).json({ product });
  });

  r.patch('/products/:id', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(updateProductBody, req.body);
    const { before, after } = await d.products.update(id, input);
    const action =
      input.active === false
        ? 'product.deactivate'
        : input.active === true
          ? 'product.activate'
          : 'product.update';
    res.locals.log.info({ event: 'audit', action, productId: id, before, after }, 'audit');
    res.json({ product: after });
  });

  r.patch('/products/:id/stock', async (req, res) => {
    const { id } = parse(idParam, req.params);
    const input = parse(stockBody, req.body);
    const { before, after } = await d.products.changeStock(id, input);
    res.locals.log.info(
      {
        event: 'audit',
        action: 'stock.change',
        productId: id,
        mode: input.mode,
        value: input.value,
        before,
        after,
      },
      'audit',
    );
    res.json({ productId: id, stock: after });
  });

  r.get('/orders', async (req, res) => {
    const query = parse(adminOrdersQuery, req.query);
    res.json({ orders: await d.orders.listForAdmin(query) });
  });

  r.patch('/orders/:id/status', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { status } = parse(orderStatusBody, req.body);
    const change = await d.orders.changeStatus(id, status);
    res.locals.log.info(
      { event: 'audit', action: 'order.status', orderId: id, ...change },
      'audit',
    );
    res.json({ orderId: id, status: change.after });
  });

  // Logs nach Kategorien (Status, Sicherheit, Fehler, Anfragen). Nur lesend; STDOUT/docker logs
  // bleiben unverändert vollständig.
  r.get('/logs', async (req, res) => {
    const { limit } = parse(adminLogsQuery, req.query);
    res.json(await d.logs.overview(limit));
  });

  return r;
}
