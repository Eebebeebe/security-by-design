import { isIP } from 'node:net';
import { z } from 'zod';

/**
 * Zentrale, validierte Konfiguration (Fail Fast).
 * Fehlt etwas oder ist es unsicher, startet die Anwendung gar nicht erst –
 * statt später mit einem unsicheren Default zu laufen.
 */
const booleanFromEnv = z.enum(['true', 'false']).transform((v) => v === 'true');

// ---------- Passwortstärke ----------
// Gilt für ADMIN_PASSWORD (immer) und das Passwort in DATABASE_URL (nur in Produktion).
// Bewusst einfache, nachvollziehbare Regeln statt einer Bibliothek:
//  1. Mindestlänge
//  2. kein bekannter Platzhalter / kein Standardwort (auch nicht mit Ziffern/Sonderzeichen davor/dahinter)
//  3. genug verschiedene Zeichen, keine Wiederholungen oder Folgen ("aaaa…", "1234…", "abcd…")
//  4. geschätzte Entropie: Länge × log2(Größe der verwendeten Zeichenklassen) ≥ 64 Bit
//     (z.B. ≥ 14 Kleinbuchstaben, ≥ 12 Zeichen aus drei Klassen; `openssl rand -base64 24` ≈ 190 Bit)
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MIN_BITS = 64;
const PASSWORD_MIN_DISTINCT = 8;
// Vergleich nach Normalisierung (Kleinbuchstaben, nur a-z0-9)
const WEAK_WORDS = new Set([
  'admin',
  'administrator',
  'default',
  'geheim',
  'letmein',
  'passwort',
  'password',
  'pizza',
  'pizzashop',
  'postgres',
  'qwerty',
  'qwertz',
  'root',
  'secret',
  'welcome',
]);

const LEET: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '0': 'o',
  $: 's',
  '5': 's',
  '7': 't',
};
/** Leetspeak zurückübersetzen und alles außer a-z entfernen. */
const deLeet = (s: string) => s.replace(/[@431!0$57]/g, (c) => LEET[c] ?? c).replace(/[^a-z]/g, '');

/**
 * Prüft ein Passwort und liefert das erste Problem als Text – oder undefined, wenn es stark genug ist.
 * Die Meldung enthält nie den Wert selbst (landet im Startlog).
 */
export function passwordWeakness(pw: string): string | undefined {
  const chars = Array.from(pw); // Codepoints statt UTF-16-Einheiten (Länge von Emojis/Umlauten korrekt)
  if (chars.length < PASSWORD_MIN_LENGTH) {
    return `muss mindestens ${String(PASSWORD_MIN_LENGTH)} Zeichen lang sein`;
  }

  // Platzhalter wie "change-me…" (auch der Wert aus .env.example) und Standardwörter mit
  // Ziffern/Zeichen am Rand ("Admin2024!") oder Leetspeak ("P@ssw0rd") – Rand abschneiden,
  // Leetspeak zurückübersetzen, dann nur a-z vergleichen.
  const lower = pw.toLowerCase();
  const core = deLeet(lower.replace(/^[^a-z]+/, '').replace(/[^a-z]+$/, ''));
  if (deLeet(lower).includes('changeme') || WEAK_WORDS.has(core)) {
    return 'ist ein bekannter Platzhalter oder ein Standardwort';
  }

  // Wiederholungen/Folgen: Anteil benachbarter Zeichen mit Codepoint-Abstand ≤ 1
  const codes = chars.map((c) => c.codePointAt(0) ?? 0);
  let predictable = 0;
  for (let i = 1; i < codes.length; i++) {
    if (Math.abs((codes[i] ?? 0) - (codes[i - 1] ?? 0)) <= 1) predictable++;
  }
  if (new Set(chars).size < PASSWORD_MIN_DISTINCT || predictable * 2 >= codes.length - 1) {
    return 'ist zu vorhersehbar (zu wenige verschiedene Zeichen, Wiederholungen oder Folgen)';
  }

  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 33;
  if (chars.length * Math.log2(pool) < PASSWORD_MIN_BITS) {
    return 'ist zu schwach (länger machen oder mehr Zeichenklassen verwenden)';
  }
  return undefined;
}

/** Passwort aus einer postgres://-URL (prozent-dekodiert); '' wenn keins enthalten ist. */
function databasePassword(url: string): string | undefined {
  try {
    const raw = new URL(url).password;
    return raw === '' ? '' : decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

// ---------- Reverse-Proxy-Vertrauen ----------
// Wert für Express `trust proxy`: Nur diesen Hops wird X-Forwarded-For geglaubt (-> req.ip für
// Rate-Limits und Logs). Bewusst KEIN `true`: das vertraut jedem Hop, d.h. jeder Client könnte
// X-Forwarded-For fälschen und so die Rate-Limits umgehen.
//   false / 0         -> kein Proxy (Default), req.ip = TCP-Gegenstelle
//   1..5              -> Anzahl Proxy-Hops direkt vor der App (z.B. 1 = ein TLS-Proxy)
//   Liste             -> IPs/CIDRs der eigenen Proxys, kommagetrennt (auch loopback, linklocal, uniquelocal)
const TRUST_PROXY_MAX_HOPS = 5;
const TRUST_PROXY_NAMES = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** Ganzzahl in kanonischer Schreibweise ("2", nicht "02"/"2.0"), sonst undefined. */
function asInteger(s: string): number | undefined {
  const n = Number(s);
  return s !== '' && Number.isInteger(n) && String(n) === s ? n : undefined;
}

/**
 * true, wenn `entry` eine IP-Adresse oder ein CIDR-Bereich (IPv4 /1-32, IPv6 /1-128) ist.
 * Präfix /0 ("0.0.0.0/0", "::/0") hieße "jedem vertrauen" – wie `true`, daher abgewiesen.
 */
function isIpOrCidr(entry: string): boolean {
  const [addr = '', prefix, ...rest] = entry.split('/');
  const family = isIP(addr);
  if (family === 0 || rest.length > 0) return false;
  if (prefix === undefined) return true;
  const bits = asInteger(prefix);
  return bits !== undefined && bits >= 1 && bits <= (family === 4 ? 32 : 128);
}

const trustProxyFromEnv = z
  .string()
  .trim()
  .transform((raw, ctx): false | number | string[] => {
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true') {
      ctx.addIssue({
        code: 'custom',
        message:
          'TRUST_PROXY=true vertraut jedem Hop (X-Forwarded-For fälschbar) – Hop-Anzahl oder Proxy-IPs/CIDRs angeben',
      });
      return z.NEVER;
    }
    const hops = asInteger(raw);
    if (hops !== undefined) {
      if (hops >= 1 && hops <= TRUST_PROXY_MAX_HOPS) return hops;
      ctx.addIssue({
        code: 'custom',
        message: `Hop-Anzahl 0-${String(TRUST_PROXY_MAX_HOPS)} erwartet`,
      });
      return z.NEVER;
    }
    const entries = raw.split(',').map((e) => e.trim());
    const invalid = entries.findIndex((e) => !TRUST_PROXY_NAMES.has(e) && !isIpOrCidr(e));
    if (invalid !== -1) {
      // Nur die Position nennen, nie den Wert (Konvention für alle Startmeldungen).
      ctx.addIssue({
        code: 'custom',
        message: `false, Hop-Anzahl 0-${String(TRUST_PROXY_MAX_HOPS)} oder kommagetrennte IPs/CIDRs (Präfix ≥ 1) erwartet (Eintrag ${String(invalid + 1)} ungültig)`,
      });
      return z.NEVER;
    }
    return entries;
  });

export const configSchema = z
  .object({
    NODE_ENV: z.enum(['production', 'development', 'test']).default('production'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL muss eine postgres:// URL sein'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    ADMIN_USERNAME: z
      .string()
      .regex(/^[a-zA-Z0-9_.-]{3,40}$/, 'ADMIN_USERNAME: 3-40 Zeichen [a-zA-Z0-9_.-]')
      .default('admin'),
    ADMIN_PASSWORD: z
      .string({ error: 'ADMIN_PASSWORD ist Pflicht' })
      .max(200)
      // Gilt in jeder Umgebung: der Admin-Zugang ist auch in Entwicklung/Test ein echter Login.
      .superRefine((pw, ctx) => {
        const problem = passwordWeakness(pw);
        if (problem) ctx.addIssue({ code: 'custom', message: `ADMIN_PASSWORD ${problem}` });
      }),
    SESSION_TTL_MINUTES: z.coerce
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .default(60),
    // Sicherer Default: Cookies nur über HTTPS. Muss für lokales HTTP bewusst abgeschaltet werden.
    COOKIE_SECURE: booleanFromEnv.default(true),
    TRUST_PROXY: trustProxyFromEnv.default(false),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    LOG_FILE: z.string().min(1).optional(),
    HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).max(600_000).default(30_000),
    LOGIN_RATE_LIMIT: z.coerce.number().int().min(1).max(1000).default(10),
  })
  .superRefine(
    (c, ctx) => {
      // DB-Passwort nur in Produktion prüfen: lokale Test-/Entwicklungs-DBs (CI: test:test) dürfen
      // triviale Zugangsdaten haben. Ohne Passwort in der URL (PGPASSWORD, .pgpass, Socket) wird
      // nichts geprüft.
      const pw = databasePassword(c.DATABASE_URL);
      if (pw === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL ist keine gültige URL',
        });
        return;
      }
      const problem = pw === '' ? undefined : passwordWeakness(pw);
      if (problem) {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: `Das Passwort in DATABASE_URL ${problem}`,
        });
      }
    },
    {
      // Auch prüfen, wenn andere Felder ungültig sind (z.B. ADMIN_PASSWORD fehlt) -> alle Probleme auf einmal.
      when: ({ value }) => {
        const v = value as { NODE_ENV?: unknown; DATABASE_URL?: unknown };
        return v.NODE_ENV === 'production' && typeof v.DATABASE_URL === 'string';
      },
    },
  );

export type Config = z.infer<typeof configSchema>;

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Ungültige Konfiguration:\n - ${problems.join('\n - ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Leere Strings wie "nicht gesetzt" behandeln, damit Defaults greifen.
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v !== ''),
  );
  const result = configSchema.safeParse(cleaned);
  if (!result.success) {
    // Nur Feldname + Problem ausgeben, niemals den (evtl. geheimen) Wert.
    throw new ConfigError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}
