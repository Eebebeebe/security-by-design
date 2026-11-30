// npm run test:report: Tests ausführen und den Markdown-Testbericht schreiben – auch wenn Tests
// scheitern (gerade dann braucht man den Bericht). Der Exit-Code bleibt der von vitest.
// Zusätzliche Argumente gehen an vitest, z. B. `npm run test:report -- tests/unit`.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';

const junit = 'test-results/junit.xml';
const report = 'docs/evidence/testing/testbericht.md';

// Alten JUnit-Bericht entfernen, damit ein abgebrochener Lauf nicht den letzten grünen zeigt.
rmSync(junit, { force: true });

const vitest = spawnSync(
  process.execPath,
  [
    'node_modules/vitest/vitest.mjs',
    'run',
    '--reporter=default',
    '--reporter=junit',
    `--outputFile.junit=${junit}`,
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit' },
);
const summary = spawnSync(process.execPath, ['scripts/junit-summary.mjs', junit, report], {
  stdio: 'inherit',
});
console.log(`Testbericht: ${report}`);

const testCode = vitest.status ?? 1; // null = per Signal beendet
process.exit(testCode !== 0 ? testCode : (summary.status ?? 1));
