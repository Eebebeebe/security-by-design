/**
 * Health-Check-Tool: gibt HEALTHY oder UNHEALTHY (+ Grund) aus, Exit-Code 0 bzw. 1.
 * Wird vom Docker-HEALTHCHECK genutzt (im Image gibt es kein curl) und ist auch manuell nutzbar:
 *   npm run healthcheck                       (lokal)
 *   docker compose exec app node dist/tools/healthcheck.js
 *   HEALTHCHECK_URL=http://host:3000 npm run healthcheck
 * Meldungen (gleich in scripts/healthcheck.sh/.ps1): siehe ./healthVerdict.ts.
 */
import { readyzVerdict, unreachableMessage } from './healthVerdict.js';

const base = (
  process.env.HEALTHCHECK_URL ?? `http://127.0.0.1:${process.env.PORT ?? '3000'}`
).replace(/\/$/, '');
const TIMEOUT_MS = 4_000;

async function main(): Promise<number> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/readyz`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch {
    console.log(unreachableMessage(base));
    return 1;
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // kein JSON -> readyzVerdict wertet das als unerwartete Antwort
  }
  const { healthy, message } = readyzVerdict(res.status, body);
  console.log(message);
  return healthy ? 0 : 1;
}

process.exitCode = await main();
