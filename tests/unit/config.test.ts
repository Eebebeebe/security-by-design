import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, passwordWeakness } from '../../src/config.js';

// Testwerte mit Präfix "test-" -> von der gitleaks-Allowlist als Platzhalter erkannt.
// DB-URLs werden zusammengesetzt, damit kein Klartext-Passwort in einer postgres://-URL steht.
const dbUrl = (pw: string) => `postgres://pizza:${pw}@db:5432/pizza`;
const base = {
  DATABASE_URL: dbUrl('test-db-Pw-7f3k9q'),
  ADMIN_PASSWORD: 'test-very-long-password',
};
const withPassword = (pw: string) => ({ ...base, ADMIN_PASSWORD: pw });
const withDbPassword = (pw: string, env: Record<string, string> = {}) => ({
  ...base,
  ...env,
  DATABASE_URL: dbUrl(pw),
});

describe('Konfiguration (Fail Fast beim Start)', () => {
  it('sichere Defaults: production, Secure-Cookies, kein Proxy-Trust', () => {
    const c = loadConfig(base);
    expect(c.NODE_ENV).toBe('production');
    expect(c.COOKIE_SECURE).toBe(true);
    expect(c.TRUST_PROXY).toBe(false);
  });

  it('verweigert Start ohne Admin-Passwort', () => {
    expect(() => loadConfig({ DATABASE_URL: base.DATABASE_URL })).toThrow(ConfigError);
  });

  it('verweigert zu kurze / triviale Admin-Passwörter', () => {
    expect(() => loadConfig(withPassword('short'))).toThrow(/mindestens 12/);
    // lang genug, aber eine reine Ziffernfolge
    expect(() => loadConfig(withPassword('123456789012'))).toThrow(/vorhersehbar/);
    // Platzhalter aus .env.example
    expect(() => loadConfig(withPassword('change-me-to-a-long-random-value'))).toThrow(
      /Platzhalter/,
    );
  });

  it('prüft ADMIN_PASSWORD auch in Entwicklung und Test', () => {
    for (const NODE_ENV of ['development', 'test']) {
      expect(() => loadConfig({ ...withPassword('aaaaaaaaaaaaaaaa'), NODE_ENV })).toThrow(
        /ADMIN_PASSWORD ist zu vorhersehbar/,
      );
    }
  });

  it('Produktion: schwaches Passwort in DATABASE_URL -> Start verweigert', () => {
    expect(() => loadConfig(withDbPassword('change-me-to-a-long-random-value'))).toThrow(
      /DATABASE_URL: Das Passwort in DATABASE_URL ist ein bekannter Platzhalter/,
    );
    expect(() => loadConfig(withDbPassword('pizza'))).toThrow(/DATABASE_URL.*mindestens 12/);
    // prozent-kodierte Zeichen werden vor der Prüfung dekodiert ("%61" = "a")
    expect(() => loadConfig(withDbPassword('%61'.repeat(16)))).toThrow(/vorhersehbar/);
  });

  it('Produktion: starkes DB-Passwort oder keins in der URL (PGPASSWORD/.pgpass) ist erlaubt', () => {
    expect(loadConfig(withDbPassword('test-Kx9mP2vL4qRt')).NODE_ENV).toBe('production');
    expect(loadConfig({ ...base, DATABASE_URL: 'postgres://pizza@db:5432/pizza' }).NODE_ENV).toBe(
      'production',
    );
  });

  it('Entwicklung/Test: triviales DB-Passwort erlaubt (lokale Test-DB, CI: test:test)', () => {
    for (const NODE_ENV of ['development', 'test']) {
      expect(loadConfig(withDbPassword('test', { NODE_ENV })).NODE_ENV).toBe(NODE_ENV);
    }
  });

  it('meldet alle Probleme auf einmal (fehlendes Admin-Passwort UND schwaches DB-Passwort)', () => {
    try {
      loadConfig({ DATABASE_URL: dbUrl('y') });
      expect.unreachable();
    } catch (err) {
      expect((err as ConfigError).problems).toEqual([
        'ADMIN_PASSWORD: ADMIN_PASSWORD ist Pflicht',
        'DATABASE_URL: Das Passwort in DATABASE_URL muss mindestens 12 Zeichen lang sein',
      ]);
    }
  });

  it('verweigert ungültige Werte', () => {
    expect(() => loadConfig({ ...base, PORT: '99999' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, DATABASE_URL: 'mysql://x' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, COOKIE_SECURE: 'yes' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, LOGIN_RATE_LIMIT: '0' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, SESSION_TTL_MINUTES: '1' })).toThrow(ConfigError);
  });

  it('gibt in der Fehlermeldung niemals den geheimen Wert aus', () => {
    for (const env of [withPassword('geheim'), withDbPassword('geheim-geheim')]) {
      try {
        loadConfig(env);
        expect.unreachable();
      } catch (err) {
        expect(String(err)).not.toContain('geheim');
      }
    }
  });
});

describe('TRUST_PROXY (Reverse-Proxy-Vertrauen)', () => {
  const trust = (v: string) => loadConfig({ ...base, TRUST_PROXY: v }).TRUST_PROXY;

  it('false/0/leer -> keinem Proxy vertrauen', () => {
    expect(trust('false')).toBe(false);
    expect(trust('0')).toBe(false);
    expect(trust('')).toBe(false); // leer = nicht gesetzt -> Default
  });

  it('Hop-Anzahl 1-5', () => {
    expect(trust('1')).toBe(1);
    expect(trust(' 2 ')).toBe(2);
    expect(trust('5')).toBe(5);
  });

  it('kommagetrennte IPs/CIDRs und Express-Namen', () => {
    expect(trust('10.0.0.1')).toEqual(['10.0.0.1']);
    expect(trust('172.16.0.0/12, ::1 ,fd00::/8')).toEqual(['172.16.0.0/12', '::1', 'fd00::/8']);
    expect(trust('loopback,uniquelocal')).toEqual(['loopback', 'uniquelocal']);
  });

  it('true wird abgewiesen (jeder Client könnte X-Forwarded-For fälschen)', () => {
    expect(() => trust('true')).toThrow(/TRUST_PROXY=true vertraut jedem Hop/);
  });

  it.each([
    ['zu viele Hops', '6'],
    ['negative Zahl', '-1'],
    ['keine kanonische Zahl', '02'],
    ['Kommazahl', '1.5'],
    ['keine IP', 'proxy.example.org'],
    ['IPv4-Präfix > 32', '10.0.0.0/33'],
    ['IPv6-Präfix > 128', '::1/129'],
    ['IPv4-Präfix /0 (= jedem vertrauen)', '0.0.0.0/0'],
    ['IPv6-Präfix /0 (= jedem vertrauen)', '::/0'],
    ['leerer Listeneintrag', '10.0.0.1,'],
    ['doppelter Schrägstrich', '10.0.0.0/8/8'],
    ['Bool-Variante', 'yes'],
  ])('%s -> Start verweigert', (_name, v) => {
    expect(() => trust(v)).toThrow(/TRUST_PROXY/);
  });

  it('Fehlermeldung nennt nur die Position, nicht den Wert', () => {
    expect(() => trust('10.0.0.1,geheimer-host')).toThrow(/Eintrag 2 ungültig/);
    expect(() => trust('10.0.0.1,geheimer-host')).not.toThrow(/geheimer-host/);
  });
});

describe('passwordWeakness (Passwortstärke)', () => {
  it.each([
    ['zu kurz', 'Kx9#mP2$vL4', /mindestens 12/],
    ['Platzhalter change-me…', 'Change-Me-Please-2026', /Platzhalter/],
    ['Standardwort mit Ziffern/Zeichen', 'Password123!', /Standardwort/],
    ['Standardwort Admin', 'Admin2026!!!', /Standardwort/],
    ['Standardwort in Leetspeak', 'P@ssw0rd2026!', /Standardwort/],
    ['Standardwort mit Zeichen davor', '#2026Postgres', /Standardwort/],
    ['Wiederholung', 'aaaaaaaaaaaaaaaa', /vorhersehbar/],
    ['Zeichenfolge', 'abcdefghijklmnop', /vorhersehbar/],
    ['zu wenige verschiedene Zeichen', 'xyxyzxyzzyxzyxzy', /vorhersehbar/],
    ['zu wenig Entropie (nur Kleinbuchstaben, 13 Zeichen)', 'qmwnebrvtcyxu', /zu schwach/],
  ])('%s -> abgewiesen', (_name, pw, message) => {
    expect(passwordWeakness(pw)).toMatch(message);
  });

  it.each([
    ['Zufallswert (openssl rand -base64 24)', 'q3Jx9vT0bK8mWz1Lp4Rs7Yc2Hn6Fd5Ga'],
    ['drei Zeichenklassen, 12 Zeichen', 'Kx9#mP2$vL4q'],
    ['Passphrase', 'korrekt pferd batterie heftklammer'],
    ['14 Kleinbuchstaben', 'qmwnebrvtcyxuz'],
  ])('%s -> akzeptiert', (_name, pw) => {
    expect(passwordWeakness(pw)).toBeUndefined();
  });
});
