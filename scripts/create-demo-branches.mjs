#!/usr/bin/env node
// Erzeugt Demo-Branches mit ABSICHTLICH fehlerhaftem/unsicherem Code für die Positivtests.
// Jeder Branch muss in der CI rot werden (bzw. bei CodeQL einen Alert erzeugen).
// Diese Branches werden NIE nach main gemerged.
//
//   node scripts/create-demo-branches.mjs          -> legt alle Branches lokal an (ab aktuellem HEAD)
//   git push origin demo/sast-sqli demo/xss-frontend ...
//                                                   -> NUR die Demo-Branches mit Namen pushen (Liste gibt
//                                                      das Skript am Ende aus); NIE "git push --all".
//                                                      CI + Security laufen per push-Trigger auf demo/**.
//                                                      Erneut erzeugt (switch -C) -> "--force-with-lease".
//   git push origin --delete demo/secret-leak       -> nach dem roten Lauf wieder löschen: gitleaks scannt
//                                                      alle Branches, sonst wird auch dev/main rot.
//
// Voraussetzung: sauberer Working Tree.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const npm = (...args) =>
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

function replaceIn(file, search, replacement) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- feste Dateien dieses Repos
  const text = readFileSync(file, 'utf8');
  if (!text.includes(search))
    throw new Error(`${file}: Suchtext nicht gefunden – Skript an Code anpassen`);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- feste Dateien dieses Repos
  writeFileSync(file, text.replace(search, replacement));
}

// Zufälliger, ungültiger GitHub-Token im echten Format ghp_[0-9A-Za-z]{36} (nur alphanumerisch,
// sonst greift die github-pat-Regel von gitleaks/Trivy nicht). Präfix zusammengesetzt, damit
// dieses Skript selbst auf main nicht anschlägt.
const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const fakeTokenBody = () => Array.from(randomBytes(36), (b) => ALNUM[b % ALNUM.length]).join('');
const fakeGithubToken = () => ['gh', 'p_'].join('') + fakeTokenBody();

const demos = [
  {
    branch: 'demo/sast-sqli',
    expect: 'Security / SAST (Semgrep) schlägt fehl: pizza-sql-string-concat',
    apply() {
      replaceIn(
        'src/services/productService.ts',
        '  async getPublic(id: number): Promise<Product> {',
        `  // DEMO: absichtlich unsicher – SQL per String-Verkettung
  async searchUnsafe(term: string): Promise<Product[]> {
    const { rows } = await this.pool.query<Product>(
      "SELECT * FROM products WHERE name = '" + term + "'",
    );
    return rows;
  }

  async getPublic(id: number): Promise<Product> {`,
      );
    },
  },
  {
    branch: 'demo/codeql-sqli',
    expect:
      'Security / CodeQL meldet js/sql-injection (HTTP-Parameter q -> SQL-Text), Semgrep schlägt fehl: pizza-sql-string-concat',
    apply() {
      // Quelle (req.query) im Router, Senke (pool.query) im Service: Datenfluss über Funktions-
      // und Dateigrenzen, den CodeQL als "remote flow source -> SQL" erkennt.
      replaceIn(
        'src/services/productService.ts',
        '  async getPublic(id: number): Promise<Product> {',
        `  // DEMO: absichtlich unsicher – Suchbegriff direkt im SQL-Text
  async searchByNameUnsafe(term: string): Promise<Product[]> {
    const { rows } = await this.pool.query<Product>(
      \`SELECT \${COLUMNS} FROM products WHERE active AND name ILIKE '%\${term}%'\`,
    );
    return rows;
  }

  async getPublic(id: number): Promise<Product> {`,
      );
      replaceIn(
        'src/routes/shop.ts',
        "  r.get('/products/:id', async (req, res) => {",
        `  // DEMO: absichtlich unsicher – Query-Parameter ohne Schema-Validierung an den Service
  r.get('/products-search', async (req, res) => {
    const term = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ products: await products.searchByNameUnsafe(term) });
  });

  r.get('/products/:id', async (req, res) => {`,
      );
    },
  },
  {
    branch: 'demo/xss-frontend',
    expect:
      'CI / ESLint (no-restricted-properties) + Security / Semgrep (pizza-dom-xss-sink, njsscan dom_xss) schlagen fehl',
    apply() {
      replaceIn(
        'public/shop.js',
        "'use strict';",
        `'use strict';
// DEMO: absichtlich unsicher – Produktname (aus der DB) und URL-Fragment als HTML (XSS-Senken)
function htmlTitle(name) {
  const h = document.createElement('h3');
  h.innerHTML = name;
  return h;
}
document.getElementById('products').innerHTML = decodeURIComponent(location.hash.slice(1));`,
      );
      replaceIn('public/shop.js', "        el('h3', {}, p.name),", '        htmlTitle(p.name),');
    },
  },
  {
    branch: 'demo/secret-leak',
    expect: 'Security / Secret Scanning (gitleaks) schlägt fehl: pizza-password-env + github-pat',
    apply() {
      mkdirSync('deploy', { recursive: true });
      // Zufällig erzeugte, ungültige Werte im Format echter Secrets
      // Schlüsselnamen zusammengesetzt, damit dieses Skript selbst auf main nicht anschlägt.
      const pwKey = ['ADMIN', 'PASSWORD'].join('_');
      const fakePw = 'Pr0d-' + randomBytes(6).toString('hex') + '!';
      writeFileSync(
        'deploy/prod.env',
        `# DEMO: versehentlich eingecheckte Produktiv-Konfiguration\n${pwKey}=${fakePw}\nGITHUB_TOKEN=${fakeGithubToken()}\n`,
      );
    },
  },
  {
    branch: 'demo/trivy-secret',
    expect:
      'CI / Docker-Build + Image-Scan (Trivy) schlägt fehl: Secret github-pat (CRITICAL) im Image',
    apply() {
      // Der Token entsteht erst beim Image-Build (printf fügt zwei Teile zusammen): im Git-Stand
      // steht er nicht am Stück, gitleaks/Semgrep sehen ihn nicht – nur der Scan des fertigen
      // Images (Trivy, scanners: secret) kann ihn finden.
      replaceIn(
        'Dockerfile',
        'COPY db/migrations ./db/migrations\n',
        `COPY db/migrations ./db/migrations
# DEMO: absichtlich unsicher – Zugangsdaten beim Build ins Image geschrieben
RUN printf '%s%s\\n' 'GITHUB_TOKEN=gh' 'p_${fakeTokenBody()}' > /app/deploy.env
`,
      );
    },
  },
  {
    branch: 'demo/vulnerable-dependency',
    expect: 'CI / npm audit schlägt fehl (lodash 4.17.20: Command Injection, high)',
    apply() {
      npm('install', '--save-exact', '--ignore-scripts', '--no-audit', 'lodash@4.17.20');
    },
  },
  {
    branch: 'demo/broken-stock',
    expect: 'CI / Anwendungstests schlagen fehl: Bestand wird nach Bestellung nicht reduziert',
    apply() {
      replaceIn(
        'src/services/orderService.ts',
        "'UPDATE products SET stock = stock - $2, updated_at = now() WHERE id = $1'",
        "'UPDATE products SET updated_at = now() WHERE id = $1 AND $2::int > 0'",
      );
    },
  },
];

if (git('status', '--porcelain')) {
  console.error('Working Tree ist nicht sauber. Bitte erst committen/stashen.');
  process.exit(1);
}
const base = git('rev-parse', '--abbrev-ref', 'HEAD');
for (const demo of demos) {
  console.log(`\n==> ${demo.branch}\n    Erwartung: ${demo.expect}`);
  git('switch', '-C', demo.branch, base);
  demo.apply();
  git('add', '-A');
  git('commit', '-m', `demo: Positivtest – ${demo.expect}`, '--no-verify');
  git('switch', base);
}
console.log(
  `\nFertig. Nur diese Branches pushen (nie --all):\n  git push --force-with-lease origin ${demos.map((d) => d.branch).join(' ')}`,
);
console.log(
  'Nach dem roten Security-Lauf demo/secret-leak wieder löschen (gitleaks scannt alle Branches):\n  git push origin --delete demo/secret-leak',
);
