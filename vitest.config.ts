import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Integrationstests teilen sich eine Datenbank -> nicht parallel ausführen.
    fileParallelism: false,
    testTimeout: 15_000,
    reporters: ['default'],
    // Nur mit `npm run test:coverage` aktiv (Bericht in coverage/, nicht versioniert).
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'text', 'html', 'json-summary'],
      reportsDirectory: 'coverage',
      // Knapp unter dem aktuellen Stand (mit Postgres): sinkt die Abdeckung, schlägt der Lauf fehl.
      thresholds: { statements: 80, lines: 80, functions: 85, branches: 75 },
    },
  },
});
