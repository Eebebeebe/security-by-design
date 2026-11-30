// Prüft package-lock.json auf vollständige Integritätsangaben (Supply Chain, Pinning).
// Jeder Paketeintrag (außer Root und lokalen Links) braucht:
//   - "integrity": sha512-Hash -> npm ci verwirft Tarballs, die nicht zum Hash passen
//   - "resolved":  https-URL der npm-Registry -> keine fremden Quellen (git, http, file)
// `npm audit signatures` prüft das NICHT, es prüft nur die Registry-Signaturen installierter Pakete.
// Nutzung: node scripts/check-lockfile.mjs [pfad/zu/package-lock.json]   (Exit-Code 1 bei Verstoß)
import { readFileSync } from 'node:fs';

const REGISTRY = 'https://registry.npmjs.org/';
const file = process.argv[2] ?? 'package-lock.json';

// eslint-disable-next-line security/detect-non-literal-fs-filename -- CLI-Argument des Entwicklers
const lock = JSON.parse(readFileSync(file, 'utf8'));
if (!lock.packages || !(lock.lockfileVersion >= 2)) {
  console.error(`${file}: lockfileVersion >= 2 mit "packages" erwartet.`);
  process.exit(1);
}

const problems = [];
let checked = 0;
for (const [path, entry] of Object.entries(lock.packages)) {
  if (path === '' || entry.link) continue; // Root-Projekt bzw. lokaler Symlink: kein Tarball
  checked++;
  const missing = [];
  if (!entry.integrity?.startsWith('sha512-')) missing.push('integrity (sha512)');
  if (!entry.resolved?.startsWith(REGISTRY)) missing.push(`resolved (${REGISTRY})`);
  if (missing.length > 0) problems.push(`${path}: ohne ${missing.join(', ')}`);
}

if (problems.length > 0) {
  console.error(`${file}: ${problems.length} von ${checked} Paketeinträgen unvollständig:`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `${file}: alle ${checked} Paketeinträge mit sha512-integrity und ${REGISTRY}-resolved.`,
);
