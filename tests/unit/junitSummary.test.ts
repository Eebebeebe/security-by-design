import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// scripts/junit-summary.mjs ist ein CLI-Skript -> als Prozess mit einer JUnit-Fixture aufrufen.
const dir = mkdtempSync(join(tmpdir(), 'junit-summary-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function summarize(testName: string): string {
  const file = join(dir, 'junit.xml');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- eigenes Temp-Verzeichnis (mkdtemp)
  writeFileSync(
    file,
    `<testsuites><testsuite name="s.test.ts">` +
      // Attributreihenfolge wie bei vitest: classname vor name.
      `<testcase classname="s.test.ts" name="${testName}" time="0.002"></testcase>` +
      `</testsuite></testsuites>`,
  );
  return execFileSync(process.execPath, ['scripts/junit-summary.mjs', file], { encoding: 'utf8' });
}

/** Zerlegt eine Markdown-Tabellenzeile wie GFM: nur unescapte Pipes trennen Zellen. */
function cells(row: string): string[] {
  return row
    .slice(1, -1)
    .split(/(?<!\\)(?:\\\\)*\|/)
    .map((c) => c.trim());
}

describe('junit-summary: Markdown-Escaping der Testnamen', () => {
  it('Pipes im Testnamen zerschneiden die Tabelle nicht', () => {
    const row = summarize('a | b')
      .split('\n')
      .find((l) => l.startsWith('| ✅'));
    expect(row).toBe('| ✅ | a \\| b | 2 ms |');
  });

  it('Backslash vor Pipe wird mit escaped (CodeQL js/incomplete-sanitization)', () => {
    const row = summarize('pfad\\|x \\ y')
      .split('\n')
      .find((l) => l.startsWith('| ✅'));
    expect(row).toBe('| ✅ | pfad\\\\\\|x \\\\ y | 2 ms |');
    expect(cells(row ?? '')).toHaveLength(3);
  });
});

describe('junit-summary: Inhalt und Kopfzeile', () => {
  it('zeigt den Testnamen, nicht den Dateinamen aus classname', () => {
    const out = summarize('Bestellung &gt; reduziert den Bestand');
    expect(out).toContain('| ✅ | Bestellung > reduziert den Bestand | 2 ms |');
    expect(out).not.toContain('| ✅ | s.test.ts |');
  });

  it('nennt Commit und Zeitpunkt des Testlaufs', () => {
    const out = summarize('x');
    expect(out).toMatch(
      /^Commit `[0-9a-f]{7,}`( \+ nicht committete Änderungen)? · Testlauf \S+$/m,
    );
  });
});
