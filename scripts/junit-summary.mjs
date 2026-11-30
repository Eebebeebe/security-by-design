// Wandelt einen JUnit-XML-Bericht (vitest) in einen lesbaren Markdown-Testbericht um.
// Nutzung: node scripts/junit-summary.mjs test-results/junit.xml [ausgabe.md]
// Ohne Ausgabedatei geht der Bericht nach stdout (CI: >> "$GITHUB_STEP_SUMMARY").
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2] ?? 'test-results/junit.xml';
const outFile = process.argv[3];
let xml;
try {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- CLI-Argument des Entwicklers
  xml = readFileSync(file, 'utf8');
} catch {
  xml = undefined;
}

// Attribut exakt per Namen: "name" darf nicht in "classname" treffen (sonst steht dort der Dateiname).
// eslint-disable-next-line security/detect-non-literal-regexp -- name ist eine feste Konstante im Skript
const attr = (s, name) => (s.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`)) ?? [])[1] ?? '';
const unescape = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
// Text als Markdown-Tabellenzelle: erst Backslashes verdoppeln, dann Pipes escapen.
// Ohne Backslash-Escaping wird aus "\|" im Testnamen "\\|": ein escapter Backslash plus eine
// rohe Pipe, die die Tabelle zerschneidet (CodeQL js/incomplete-sanitization, Alert #1).
const mdCell = (s) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

// Stand, gegen den getestet wurde: Commit + Hinweis auf nicht committete Änderungen.
// Die Ausgabedatei selbst zählt nicht (sie wird gerade neu geschrieben).
function commitInfo() {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const sha = git('rev-parse', '--short', 'HEAD');
    const exclude = outFile ? [`:(exclude)${outFile}`] : [];
    const dirty = git('status', '--porcelain', '--', '.', ...exclude) !== '';
    return `\`${sha}\`${dirty ? ' + nicht committete Änderungen' : ''}`;
  } catch {
    return 'unbekannt (kein Git)';
  }
}

const header = ['## Testbericht', ''];
if (xml === undefined) {
  header.push(`> Kein Testbericht gefunden (${file}).`);
  emit(header);
  process.exit(0);
}

const suites = [...xml.matchAll(/<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g)];
let total = 0;
let failed = 0;
let skipped = 0;
const lines = [];
for (const [, head, body] of suites) {
  lines.push(
    `\n### ${unescape(attr(head, 'name'))}\n`,
    '| Ergebnis | Test | Dauer |',
    '|---|---|---|',
  );
  for (const [, caseHead, caseBody = ''] of body.matchAll(
    /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g,
  )) {
    total++;
    const isFail = /<failure|<error/.test(caseBody);
    const isSkip = /<skipped/.test(caseBody);
    if (isFail) failed++;
    if (isSkip) skipped++;
    const icon = isFail ? '❌' : isSkip ? '⏭️' : '✅';
    const name = mdCell(unescape(attr(caseHead, 'name')));
    lines.push(`| ${icon} | ${name} | ${Math.round(Number(attr(caseHead, 'time')) * 1000)} ms |`);
  }
}

const runAt = attr(suites[0]?.[1] ?? '', 'timestamp') || new Date().toISOString();
header.push(
  `Commit ${commitInfo()} · Testlauf ${unescape(runAt)}`,
  '',
  `**${total - failed - skipped} bestanden**, ${failed} fehlgeschlagen, ${skipped} übersprungen (gesamt ${total})`,
);
emit([...header, ...lines]);

function emit(out) {
  const text = out.join('\n') + '\n';
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- CLI-Argument des Entwicklers
  if (outFile) writeFileSync(outFile, text);
  else process.stdout.write(text);
}
