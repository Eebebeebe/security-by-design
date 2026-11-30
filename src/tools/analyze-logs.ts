/**
 * Wertet die JSON-Logs der Anwendung aus: Verfügbarkeit, 5xx-Quote, Anzahl/Quote der Error-Events.
 *
 * Nutzung:
 *   npm run analyze-logs -- logs/app.log
 *   docker compose logs app --no-log-prefix | npm run analyze-logs -- -
 *   node dist/tools/analyze-logs.js --format json --since 2026-01-01T00:00:00Z app.log
 *   ... --until 2026-01-02T00:00:00Z  -> Auswertungsende (Default: jetzt; "last" = letzter Log-Eintrag)
 *   ... --min-availability 99.5      -> Exit-Code 2, wenn Verfügbarkeit darunter liegt (für Alerting/CI)
 * Ungültige Optionen -> Exit-Code 64 (fail closed, kein stilles "alles ok").
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { analyze, toMarkdown } from './logAnalysis.js';

function usageError(message: string): never {
  console.error(message);
  process.exit(64); // EX_USAGE
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      format: { type: 'string', default: 'md' },
      since: { type: 'string' },
      until: { type: 'string', default: 'now' },
      'min-availability': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
} catch (err) {
  // unbekannte Option, fehlender Wert, "--min-availability -1" ... -> Nutzungsfehler statt Stacktrace
  usageError(err instanceof Error ? err.message : String(err));
}
const { values, positionals } = parsed;

if (values.help) {
  console.log(
    'Usage: analyze-logs [--format md|json] [--since ISO-DATE] [--until ISO-DATE|now|last] ' +
      '[--min-availability PCT] <file...|->',
  );
  process.exit(0);
}

async function readLines(sources: string[]): Promise<string[]> {
  const lines: string[] = [];
  for (const src of sources.length ? sources : ['-']) {
    const input =
      src === '-'
        ? process.stdin
        : // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-CLI: Pfad kommt bewusst vom aufrufenden Admin, kein Netzwerk-Input
          createReadStream(src, { encoding: 'utf8' });
    for await (const line of createInterface({ input, crlfDelay: Infinity })) lines.push(line);
  }
  return lines;
}

if (values.format !== 'md' && values.format !== 'json') usageError('--format: md oder json');

const since = values.since ? new Date(values.since) : undefined;
if (since && Number.isNaN(since.getTime())) usageError('--since: ungültiges Datum');

// "now": Stille nach dem letzten Heartbeat zählt bis jetzt (abgestürzte App fällt auf).
// "last": nur bis zum letzten Eintrag – für archivierte Logs.
let until: Date | undefined;
if (values.until === 'now') until = new Date();
else if (values.until !== 'last') {
  until = new Date(values.until);
  if (Number.isNaN(until.getTime())) usageError('--until: ungültiges Datum (ISO, now oder last)');
}

const min = values['min-availability'];
const threshold = min === undefined ? undefined : min.trim() === '' ? NaN : Number(min);
if (
  threshold !== undefined &&
  !(Number.isFinite(threshold) && threshold >= 0 && threshold <= 100)
) {
  usageError('--min-availability: Zahl zwischen 0 und 100 erwartet');
}

const report = analyze(await readLines(positionals), { since, until });
console.log(values.format === 'json' ? JSON.stringify(report, null, 2) : toMarkdown(report));

if (threshold !== undefined) {
  const actual = report.availability.availabilityPct;
  if (actual === null || actual < threshold) {
    console.error(`ALERT: Verfügbarkeit ${actual ?? 'n/a'} % < Schwellwert ${threshold} %`);
    process.exitCode = 2;
  }
}
