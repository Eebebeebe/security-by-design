import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HEALTHY_MESSAGE,
  readyzVerdict,
  unreachableMessage,
} from '../../src/tools/healthVerdict.js';

// Gleiche /readyz-Antwort ⇒ gleiche Meldung in scripts/healthcheck.sh und src/tools/healthcheck.ts.
// (scripts/healthcheck.ps1 nutzt dieselben Texte, ist hier mangels PowerShell aber nicht getestet.)
const run = promisify(execFile);

interface Fixture {
  name: string;
  status: number;
  body: string;
  expected: string;
}

const fixtures: Fixture[] = [
  {
    name: 'gesund (kompaktes JSON)',
    status: 200,
    body: '{"status":"healthy","checks":{"database":"up","migrations":"ok"},"uptimeSec":3}',
    expected: HEALTHY_MESSAGE,
  },
  {
    name: 'gesund (eingerücktes JSON)',
    status: 200,
    body: JSON.stringify(
      { status: 'healthy', checks: { database: 'up', migrations: 'ok' }, uptimeSec: 3 },
      null,
      2,
    ),
    expected: HEALTHY_MESSAGE,
  },
  {
    name: 'DB down (migrations=unknown ist kein eigener Grund)',
    status: 503,
    body: '{"status":"unhealthy","checks":{"database":"down","migrations":"unknown"},"uptimeSec":3}',
    expected: 'UNHEALTHY: Datenbank nicht erreichbar',
  },
  {
    name: 'Migrationen fehlen',
    status: 503,
    body: '{ "status": "unhealthy", "checks": { "database": "up", "migrations": "pending" } }',
    expected: 'UNHEALTHY: Datenbankschema veraltet (Migrationen fehlen)',
  },
  {
    name: 'keine JSON-Antwort (z.B. Proxy-Fehlerseite)',
    status: 502,
    body: '<html>Bad Gateway</html>',
    expected: 'UNHEALTHY: unerwartete Antwort von /readyz (HTTP 502)',
  },
  {
    name: '200, aber Status nicht healthy',
    status: 200,
    body: '{"status":"unhealthy","checks":{"database":"up","migrations":"ok"}}',
    expected: 'UNHEALTHY: unerwartete Antwort von /readyz (HTTP 200)',
  },
];

let current: Fixture | undefined;
let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"status":"alive"}');
      return;
    }
    res.writeHead(current?.status ?? 500, { 'content-type': 'application/json' });
    res.end(current?.body ?? '');
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

async function shellCheck(url: string): Promise<{ out: string; code: number }> {
  try {
    const { stdout } = await run('bash', ['scripts/healthcheck.sh', url]);
    return { out: stdout.trim(), code: 0 };
  } catch (err) {
    const e = err as { stdout: string; code: number };
    return { out: e.stdout.trim(), code: e.code };
  }
}

describe('Health-Check-Meldungen (healthVerdict + healthcheck.sh)', () => {
  for (const f of fixtures) {
    it(f.name, async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(f.body);
      } catch {
        parsed = undefined;
      }
      const verdict = readyzVerdict(f.status, parsed);
      expect(verdict.message).toBe(f.expected);
      expect(verdict.healthy).toBe(f.expected === HEALTHY_MESSAGE);

      current = f;
      const sh = await shellCheck(base);
      expect(sh.out).toBe(f.expected);
      expect(sh.code).toBe(verdict.healthy ? 0 : 1);
    });
  }

  it('nicht erreichbar: gleiche Meldung, Exit 1', async () => {
    const dead = 'http://127.0.0.1:9'; // Port 9 (discard): keine Anwendung
    const sh = await shellCheck(`${dead}/`);
    expect(sh.out).toBe(unreachableMessage(dead));
    expect(sh.code).toBe(1);
  });
});
