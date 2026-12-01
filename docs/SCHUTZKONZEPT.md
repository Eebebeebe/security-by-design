# Schutzkonzept – Pizzeria Sicher

Unsere Vertiefungen sind **Feld 2 (Code Security)** und **Feld 4 (Logging & Betrieb)**. Die übrigen Felder setzen wir im geforderten Mindestmaß um, Feld 3 sogar mit allen vier Punkten. Die Nachweise liegen unter [`docs/evidence/`](evidence/README.md) oder in den Läufen der GitHub Actions.

## 0. Überblick: Anwendung und Angriffsfläche

Die Anwendung ist ein Pizza-Webshop. Kunden bestellen ohne Konto, bekommen einen geheimen Tracking-Code und können damit den Status abfragen. Ein Admin pflegt Sortiment, Bestand und Bestellstatus. Technisch besteht sie aus Node.js 24 mit TypeScript und Express 5, PostgreSQL 17 und einem Frontend in reinem JavaScript. Ausgeliefert wird alles als ein Docker-Image. Mehr dazu in der [README](../README.md), die Datenflüsse stehen in [datenfluss.md](datenfluss.md).

| Angriffsfläche | Beispiel-Risiko | Wichtigste Maßnahme |
|---|---|---|
| Bestell-Endpoint (öffentlich, schreibt in die DB) | SQL-Injection, manipulierte Preise, Überverkauf, DoS durch große Bodies | strikte Validierung, Preise aus der DB, Transaktion mit Row-Locks, Body-Limit |
| Abfrage des Bestellstatus | IDOR, also fremde Bestellungen lesen | 256-Bit-Token, gespeichert wird nur der Hash, immer dieselbe 404 |
| Admin-Login | Brute Force, Ausprobieren von Benutzernamen | scrypt, Rate-Limit, gleiche Antwort und gleiche Laufzeit |
| Admin-Aktionen | CSRF, gestohlene Session, Mass Assignment | SameSite=Strict mit Origin-Check, HttpOnly-Cookie, `strictObject` |
| Frontend | XSS | kein `innerHTML` (ESLint und Semgrep prüfen das), CSP ohne Inline-Skripte |
| Fehler und Logs | Informationsabfluss, Log-Injection | allgemeine Fehlermeldungen mit requestId, Schwärzung, Steuerzeichen verboten |
| Lieferkette | kompromittierte Action, Image oder Paket | Pinning per SHA bzw. Digest, Lockfile, Audit, Trivy, SBOM, Dependabot |

**Die Kriterien auf einen Blick.** Details und alle Nachweise stehen in den einzelnen Abschnitten, die Restrisiken aller Felder in [§6](#6-restrisiken-und-nächste-schritte).

| Feld | Stufe | Erfüllt | Umsetzung (Auszug) | Wichtigster Nachweis |
|---|---|---|---|---|
| [1 Building](#1-building-von-artefakten-mindestmaß) | Mindestmaß | 1.1, 1.2 und automatische Veröffentlichung | README *Installation*, `scripts/build.sh`, `release.yml` | [Release `v1.0.0-build.2`](https://github.com/Eebebeebe/security-by-design/releases/tag/v1.0.0-build.2) |
| [2 Code Security](#2-code-security-vertiefung) | **Vertiefung** | 2.1, 2.2, 2.3 | zod-Schemas, Prüfung der Konfiguration, zentraler Error-Handler, ESLint, Semgrep, CodeQL, gitleaks | `failfast.test.ts`, [`demo-*-lokal.txt`](evidence/README.md), CodeQL-Alert #1, gitleaks-Lauf 45032169672 |
| [3 Supply Chain](#3-build-und-supply-chain-alle-vier-punkte) | Mindestmaß (3.1 ist Pflicht) | 3.1, 3.2, 3.3, 3.4 | `check-pins.sh`, `check-lockfile.mjs`, Syft, Trivy, `npm audit`, Dependabot | Positivtests für [Pinning-](evidence/supply-chain/pinning-check-positivtest-lokal.txt) und [Lockfile-Check](evidence/supply-chain/lockfile-check-positivtest-lokal.txt), SBOM am Release |
| [4 Logging & Betrieb](#4-logging-und-betrieb-vertiefung) | **Vertiefung** | 4.1, 4.2, 4.3 und Log-Auswertung | pino-JSON, `/healthz` und `/readyz`, `healthcheck.sh`, `analyze-logs` | [Ausfall-Analyse](evidence/logging/demo-outage-analyse.md), [Health-Check](evidence/logging/healthcheck-unhealthy.txt) |
| [5 Testing](#5-dynamisches-testing-mindestmaß) | Mindestmaß | 5.1 | vitest und supertest gegen Postgres in der CI | [Testbericht](evidence/testing/testbericht.md), [`demo/broken-stock`](evidence/testing/positivtest-broken-stock-lokal.txt) |

## 1. Building von Artefakten (Mindestmaß)

Beide Punkte sind erfüllt. Zusätzlich wird bei jedem Merge auf `main` automatisch veröffentlicht.

**1.1 Build und Packaging sind dokumentiert.** Die README beschreibt unter [*Installation*](../README.md#installation) drei Wege: das fertige Image, selbst bauen und lokale Entwicklung.

**1.2 Es gibt ein Build-Skript.** [`scripts/build.sh`](../scripts/build.sh) führt dieselben Prüfungen mit denselben Optionen aus wie `ci.yml`. Nur Integrationstests, Trivy und Smoke-Test fehlen, die laufen ausschließlich in der CI. Die Schritte in dieser Reihenfolge:

1. Node-Version mit `.nvmrc` vergleichen, bei Abweichung abbrechen
2. Pinning- und Lockfile-Check
3. `npm ci --ignore-scripts`
4. Lint, Typcheck, Unit-Tests
5. `npm audit --audit-level=high` und `npm audit signatures`
6. `docker buildx build --load`, getaggt mit dem Git-SHA

**Automatische Veröffentlichung.** Nach einem Merge auf `main` läuft [`release.yml`](../.github/workflows/release.yml). Veröffentlicht wird nur von `main`, auch wenn man den Workflow von Hand startet. Ablauf:

1. Image bauen.
2. Smoke-Test mit Postgres: `docker compose up --wait` und `healthcheck.sh` müssen HEALTHY melden.
3. Das Image nur mit dem SHA-Tag nach `ghcr.io/eebebeebe/pizza-shop` pushen.
4. Trivy und SBOM auf genau diesen Digest.
5. Erst danach die Tags `vX-build.N` und `latest` setzen.
6. GitHub-Release anlegen, mit `docker-compose.yml` und `env.example`. Darin steht `APP_IMAGE` schon mit Tag und Digest, erzeugt von [`scripts/release-assets.sh`](../scripts/release-assets.sh).

Jeder Job bekommt nur die Token-Rechte, die er braucht, der Standard für den Workflow ist „keine“.

Der letzte Lauf war [Release-Lauf 45052417206](https://github.com/Eebebeebe/security-by-design/actions/runs/45052417206) auf `main` @ `c470149`. Das war noch die `release.yml` *vor* der oben beschriebenen Härtung: Gescannt wurde der Kandidat statt des Digests, und Smoke-Test und Compose-Anhang fehlten. Das Ergebnis ist [Release `v1.0.0-build.2`](https://github.com/Eebebeebe/security-by-design/releases/tag/v1.0.0-build.2) mit `sbom.cdx.json` und `trivy-report.txt` sowie das Image [`ghcr.io/eebebeebe/pizza-shop`](https://github.com/users/Eebebeebe/packages/container/package/pizza-shop). Das Package ist im Moment noch **privat**. Laden kann man es nur nach `docker login ghcr.io` mit Leserecht, sonst bleibt README Variante B. <!-- TODO(user): GHCR-Package öffentlich machen + mit dem Repo verknüpfen, mit anonymem docker pull prüfen, dann den Satz "derzeit privat" hier und im README entfernen; nach dem ersten Lauf der neuen release.yml auf main Lauf + Release (mit docker-compose.yml/env.example) verlinken. -->

**Das Artefakt.** Das [Dockerfile](../Dockerfile) arbeitet in zwei Stufen. In der Build-Stufe sind die Entwicklungswerkzeuge, in der Laufzeit-Stufe nur `dist/`, die Produktions-Abhängigkeiten und die Migrationen. Der Container läuft als Benutzer `node` (nicht root), die Dateien gehören `root`, npm und npx sind entfernt, und ein `HEALTHCHECK` ist eingebaut.

## 2. Code Security (Vertiefung)

Alle drei Punkte sind umgesetzt.

### 2.1 Frühe Validierung (Fail Fast) und statische Typprüfung

**Eingaben.** Das Erste, was ein Handler tut, ist die Eingabe gegen ein zod-Schema zu prüfen ([`src/schemas/index.ts`](../src/schemas/index.ts)). Wir nutzen `strictObject`: Unbekannte Felder sind ein Fehler. Das verhindert Mass Assignment, also etwa ein eingeschmuggeltes `priceCents` in der Bestellung. Dazu kommen feste Grenzen für Längen und Werte, reguläre Ausdrücke ohne verschachtelte Quantoren und ein Verbot von Steuerzeichen. Ist etwas ungültig, antwortet die App mit `400 VALIDATION_FAILED`, **bevor** sie die Datenbank überhaupt anfasst.

**Konfiguration.** Auch die Konfiguration wird beim Start geprüft ([`src/config.ts`](../src/config.ts)). Der Prozess startet nicht und endet mit Exit 78, wenn ein starkes Admin-Passwort fehlt. Stark heißt: mindestens 12 Zeichen, kein Platzhalter oder Standardwort, keine Wiederholungen oder Folgen und geschätzt mindestens 64 Bit. In Produktion gilt dasselbe für das Passwort in `DATABASE_URL`, der Platzhalter aus `.env.example` reicht also nicht. Getestet wird das in [`tests/unit/config.test.ts`](../tests/unit/config.test.ts).

**Typen.** TypeScript läuft mit `strict`, `noUncheckedIndexedAccess` und `exactOptionalPropertyTypes`. Die Typen der Service-Schicht werden aus den zod-Schemas abgeleitet, es gibt also nur eine Quelle dafür. `tsc --noEmit` läuft in der CI und im pre-commit-Hook.

**Positivtest.** In [`tests/unit/failfast.test.ts`](../tests/unit/failfast.test.ts) läuft die App mit einer Datenbank-Attrappe, die bei *jedem* Zugriff eine Exception wirft.

- 9 ungültige Bestellungen liefern `400 VALIDATION_FAILED`, z.B. eine negative Menge, SQL im `productId`, ein Preis vom Client oder Steuerzeichen zur Log-Injection.
- 8 weitere Fälle liefern `400`, `413` oder `415`: Steuerzeichen im Login-Namen, kaputte Formate von ID, Token und Prozent-Kodierung, kaputtes JSON, ein zu großer Body und ein falscher Zeichensatz.
- Die Attrappe wird dabei **nie aufgerufen**.

Zusätzlich gibt es in [`ci.yml`](../.github/workflows/ci.yml) einen Smoke-Test: Ein Container ohne `ADMIN_PASSWORD` muss mit Exit-Code 78 enden.

### 2.2 Sichere Defaults und explizite Fehlerbehandlung

| Sicherer Default | Wo |
|---|---|
| Helmet setzt die CSP (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), HSTS, nosniff und `Referrer-Policy: no-referrer`. `x-powered-by` ist abgeschaltet. | [`src/app.ts`](../src/app.ts) |
| Standardwerte sind `COOKIE_SECURE=true`, `TRUST_PROXY=false` und `NODE_ENV=production`. `TRUST_PROXY` nimmt nur eine Hop-Anzahl oder eine Liste von Proxy-IPs bzw. CIDRs. Mit `true` würde die App jedem Hop vertrauen, dann wäre `X-Forwarded-For` fälschbar. Deshalb startet sie damit nicht. | [`src/config.ts`](../src/config.ts) |
| Das Session-Cookie ist `HttpOnly`, `SameSite=Strict`, auf `Path=/api/admin` beschränkt und hat eine Ablaufzeit. | [`src/middleware/auth.ts`](../src/middleware/auth.ts) |
| Bodies nur als JSON bis 10 kB, `query parser: simple` und `Cache-Control: no-store`. Rate-Limits: global 300 pro Minute und IP. Login-Fehlversuche zählen pro IP und normalisiertem Benutzernamen (`LOGIN_RATE_LIMIT`, 15 Minuten) und pro IP (das Fünffache). Erfolgreiche Logins zählen nicht. Ein Angreifer sperrt damit nur sich selbst aus, nicht den Admin. | [`src/app.ts`](../src/app.ts), [`src/routes/admin.ts`](../src/routes/admin.ts) |
| Nur parametrisierte SQL. Dynamische Spalten gibt es nur über eine feste Zuordnung. | [`src/services/productService.ts`](../src/services/productService.ts) |
| Passwörter werden mit scrypt und Salt gehasht. Tokens sind 256 Bit aus `crypto.randomBytes`, in der DB liegt nur ihr SHA-256. | [`src/services/crypto.ts`](../src/services/crypto.ts) |
| Constraints in der DB als zweite Absicherung: Bestand ≥ 0, Preis > 0, Status aus einer festen Liste. | [`db/migrations/001_init.sql`](../db/migrations/001_init.sql) |
| Der Container läuft nicht als root, mit `read_only`, `cap_drop: ALL` und `no-new-privileges`. Der DB-Port ist nicht nach außen offen, die App lauscht nur auf 127.0.0.1. | [`Dockerfile`](../Dockerfile), [`docker-compose.yml`](../docker-compose.yml) |

**Fehlerbehandlung.** Es gibt eigene Fehlerklassen ([`src/errors.ts`](../src/errors.ts)) mit Status, einem festen Code und einer Meldung, die der Client sehen darf. Der zentrale Handler ([`src/middleware/errorHandler.ts`](../src/middleware/errorHandler.ts)) unterscheidet drei Fälle:

- Erwartete Fehler bekommen ihre festgelegte Antwort.
- Client-Fehler aus Express oder dem Body-Parser mit einem `status` im 4xx-Bereich bekommen eine allgemeine Meldung und werden nur als `warn` geloggt: kaputtes JSON (400), zu groß (413), falscher Zeichensatz (415) und kaputte Prozent-Kodierung im Pfad wie `/api/products/%E0%A4%A` (400).
- Alles Unerwartete wird zu einer allgemeinen 500. Den Stacktrace gibt es nur im Log.

Jede Antwort enthält die `requestId`. Ausdrücklich behandelt werden außerdem: Überverkauf (409 mit den betroffenen IDs), ungültige Statuswechsel (409) und doppelte Produktnamen (409). `unhandledRejection` und `uncaughtException` führen zu einem `fatal`-Log und einem kontrollierten Exit. Dazu kommen ein geordnetes Herunterfahren und ein Statement-Timeout in der DB.

Positivtests dazu:

- `failfast.test.ts`: *Sichere Fehlerbehandlung*, *Sichere Defaults*
- `admin.test.ts`: Cookie-Flags, Enumeration, Logout, Ablauf, Rate-Limit (gesperrt wird nur die IP des Angreifers), wechselnde Benutzernamen, gefälschtes `X-Forwarded-For`
- `config.test.ts`: Formate von `TRUST_PROXY`
- `shop.test.ts`: Überverkauf atomar, IDOR, Token-Hash

### 2.3 SAST und Secret Scanning (automatisiert)

| Werkzeug | Was es findet | Wann es läuft | Konfiguration |
|---|---|---|---|
| **ESLint** mit `eslint-plugin-security` und `typescript-eslint strict-type-checked` | eval, unsichere RegExp und Dateizugriffe, unsichere Datenflüsse mit `any`. Im Frontend `innerHTML` und `insertAdjacentHTML`. | pre-commit, CI | [`eslint.config.js`](../eslint.config.js) |
| **Semgrep** mit p/javascript, p/typescript, p/nodejsscan, p/expressjs, p/secrets und 5 eigenen Regeln | Injection: Eine eigene Regel macht eine **Taint-Analyse** von HTTP-Eingaben und Funktionsparametern bis in den SQL-Text von `query()`. Außerdem XSS-Senken, schwache Zufallszahlen, unsichere Cookies und Fehlerdetails, die an den Client gehen (auch verschachtelt). | CI bei PRs, Pushes auf `dev` und `demo/**` und wöchentlich. Zuerst prüft `semgrep --test` unsere Regeln gegen Fixtures mit `ruleid`- und `ok`-Annotationen, dann läuft der Scan. Er blockiert ab WARNING. Befunde landen außerdem als SARIF im Security-Tab (Code Scanning, Kategorie `semgrep`, nur solange das Repo öffentlich ist) und als Workflow-Artefakt. Lokal macht `npm run sast` genau dasselbe. | [`security.yml`](../.github/workflows/security.yml), [`scripts/sast.sh`](../scripts/sast.sh), [`.semgrep/project-rules.yml`](../.semgrep/project-rules.yml), [`tests/semgrep/`](../tests/semgrep/) |
| **CodeQL** (security-extended) | Taint- und Datenfluss-Analyse über Funktionsgrenzen hinweg. Analysiert wird der gesamte JS/TS-Code (`src/`, `public/`, `scripts/`, Konfigurationsdateien), nur `tests/` nicht. | CI bei PRs, Pushes auf `dev` und `demo/**` und wöchentlich, nur solange das Repo öffentlich ist. Befunde erscheinen als Alert im Security-Tab, der Job selbst scheitert nicht. <!-- TODO(user): blockierend erst mit Ruleset-Regel `code_scanning` (CodeQL, high_or_higher) auf main; danach hier ergänzen --> | [`security.yml`](../.github/workflows/security.yml), [`.github/codeql/codeql-config.yml`](../.github/codeql/codeql-config.yml) |
| **gitleaks** mit den Standardregeln und 3 eigenen: jede `*PASS*`-Variable mit Klartextwert, in Anführungszeichen oder in `.env`, YAML und Shell (auch `${VAR:-default}`), und Postgres-URLs mit Passwort | Secrets im Code und in der **gesamten Git-Historie**. In der CI läuft `gitleaks git` über alle Commits aller Branches, mit dem gepinnten Image `ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:…`. Ausnahmen gelten immer nur für eine Regel und nur für Pfad und Wert zusammen, z.B. Testwerte `test-…` nur unter `tests/`. | Verbindlich in der CI bei PRs, Pushes auf `dev` und `demo/**` und wöchentlich. Der pre-commit-Hook ist nur eine Hilfe: lokal, nur für gestagte Änderungen, nur wenn gitleaks installiert ist, und mit `--no-verify` umgehbar. | [`.gitleaks.toml`](../.gitleaks.toml), [`security.yml`](../.github/workflows/security.yml), [`.husky/pre-commit`](../.husky/pre-commit) |
| **Trivy** (secret und misconfig im Image) | Secrets und Fehlkonfigurationen im fertigen Image | CI, Release | [`ci.yml`](../.github/workflows/ci.yml), [`release.yml`](../.github/workflows/release.yml) |

**Positivtests.** Für jeden Scanner gibt es ein eingebautes Problem, das er finden muss und das den Lauf scheitern lässt. Die Branches erzeugt `npm run demo-branches` (siehe [`scripts/create-demo-branches.mjs`](../scripts/create-demo-branches.mjs)). Jeden Branch haben wir in einem Wegwerf-Klon erzeugt und lokal mit den Werkzeugen der CI geprüft. Ausnahmen: CodeQL läuft nur auf GitHub, und Trivy lief ohne Docker auf einem nachgestellten Dateisystem des Images.

| Branch | Eingebautes Problem | Erwartung | Nachweis |
|---|---|---|---|
| `demo/sast-sqli` | SQL per String-Verkettung im Service | Semgrep ❌ (`pizza-sql-string-concat`) | [lokal](evidence/code-security/demo-sast-sqli-lokal.txt) <!-- TODO(user): Branch pushen, Link zum roten Security-Lauf ergänzen --> |
| `demo/codeql-sqli` | Der Query-Parameter `q` (`req.query`) geht ungeprüft vom Router bis in den SQL-Text von `pool.query()`. | CodeQL-Alert `js/sql-injection`, Semgrep ❌ (`pizza-sql-string-concat`), ESLint und Typcheck grün | [lokal](evidence/code-security/demo-codeql-sqli-lokal.txt) (Semgrep; CodeQL läuft nur auf GitHub) <!-- TODO(user): Branch pushen, URL des CodeQL-Alerts ergänzen --> |
| `demo/xss-frontend` | `innerHTML` mit dem Produktnamen und mit `location.hash` | ESLint ❌ (2×), Semgrep ❌ (`pizza-dom-xss-sink` 2×, njsscan `dom_xss`) | [lokal](evidence/code-security/demo-xss-frontend-lokal.txt) <!-- TODO(user): Branch pushen, Links zum roten CI- und Security-Lauf ergänzen --> |
| `demo/secret-leak` | `deploy/prod.env` mit Admin-Passwort und einem GitHub-Token (zufällig, ungültig) | gitleaks ❌ (`pizza-password-env` und `github-pat`). Weil gitleaks alle Branches scannt, löschen wir den Branch nach dem Nachweis wieder, sonst würden auch `dev` und `main` rot. | [lokal](evidence/code-security/demo-secret-leak-lokal.txt) <!-- TODO(user): Branch pushen, Link zum roten Security-Lauf ergänzen --> |
| `demo/trivy-secret` | Das Token wird erst beim Bauen ins Image geschrieben. Im Git-Stand steht es nicht am Stück, deshalb bleiben gitleaks und Semgrep grün. | Trivy ❌ (Secret `github-pat`, CRITICAL) | [lokal](evidence/supply-chain/demo-trivy-secret-lokal.txt) (Dateisystem des Images nachgestellt, ohne Docker) <!-- TODO(user): Branch pushen, Link zum roten CI-Job "Docker-Build + Image-Scan (Trivy)" ergänzen --> |
| Regeltests in `tests/semgrep/` | Jede eigene Regel hat Fälle, die sie treffen muss (`ruleid`), und Fälle, die sie nicht treffen darf (`ok`). | Der Semgrep-Job wird rot, sobald eine Regel einen Fall verfehlt oder falsch meldet. | [lokal](evidence/code-security/semgrep-regeltests-lokal.txt), läuft in jeder CI |
| Fail Fast | ungültige Eingaben | automatisierter Test (siehe 2.1) | läuft in jeder CI |

**Echter Fund in der CI: gitleaks.** Schon der erste Push auf `dev` (Commit `9bf4230`) ließ den gitleaks-Job scheitern ([Security-Lauf 45032169672](https://github.com/Eebebeebe/security-by-design/actions/runs/45032169672)): `leaks found: 3`, alle mit der Regel `pizza-admin-password`, in `README.md:83` und `tests/unit/config.test.ts:6,23`. Beim Prüfen stellte sich heraus, dass es Platzhalter und Testwerte waren, keine echten Zugangsdaten. In Commit `587733f` haben wir das behoben:

- Testwerte haben jetzt das Präfix `test-`, und die Ausnahme dafür ist eng gefasst (heute nur unter `tests/`).
- Die README erzeugt das Passwort mit `openssl rand`.
- Die drei Funde im schon veröffentlichten Commit stehen mit Fingerprint und Begründung in [`.gitleaksignore`](../.gitleaksignore). Die Historie schreiben wir nicht um.

Danach war der Lauf grün ([Lauf 45033439518](https://github.com/Eebebeebe/security-by-design/actions/runs/45033439518)). Der rote PR-Lauf 45032995718 vom selben Tag war dagegen kein Fund, sondern ein Rechteproblem der damaligen gitleaks-Action (HTTP 403 beim Lesen der PR-Commits).

**Echter Fund in der CI: CodeQL.** [Alert #1](https://github.com/Eebebeebe/security-by-design/security/code-scanning/1) meldet `js/incomplete-sanitization` (High), gefunden im [Security-Lauf 46166429416](https://github.com/Eebebeebe/security-by-design/actions/runs/46166429416) auf `dev` @ `f7098b2`. [`scripts/junit-summary.mjs`](../scripts/junit-summary.mjs) hat in Testnamen für die Markdown-Tabelle zwar `|` maskiert, aber keine Backslashes. `a\|b` hätte die Tabelle zerstört. Die Hilfsfunktion `mdCell` verdoppelt jetzt zuerst die Backslashes und maskiert dann `|`. Der Regressionstest [`tests/unit/junitSummary.test.ts`](../tests/unit/junitSummary.test.ts) schlägt mit dem alten Skript fehl. Der Alert bleibt offen, bis die Behebung auf `dev` gepusht und analysiert ist. <!-- TODO(user): nach dem Push prüfen: gh api repos/Eebebeebe/security-by-design/code-scanning/alerts/1 --jq '.most_recent_instance.state' ⇒ fixed; dann "noch offen …" durch "behoben in Commit <sha>" ersetzen -->

Weitere lokale Ergebnisse:

- [`evidence/code-security/semgrep-regeltests-lokal.txt`](evidence/code-security/semgrep-regeltests-lokal.txt): Regeltests, Gegenprobe, 0 Befunde im echten Code
- [`evidence/code-security/gitleaks-regeln-lokal.txt`](evidence/code-security/gitleaks-regeln-lokal.txt): Die eigenen Regeln finden Postgres-URLs, `*PASS*`-Werte und `${VAR:-default}`, die Historie ist sauber.
- [`evidence/code-security/semgrep-positivtest-lokal.txt`](evidence/code-security/semgrep-positivtest-lokal.txt): erster Semgrep-Lauf und Positivtest für ESLint

**Umgang mit Fehlalarmen.** INFO-Befunde blockieren nicht, das sind Bestätigungen wie „Helmet ist gesetzt“. Einen echten Fehlalarm, eine ReDoS-Warnung an einem linearen regulären Ausdruck, haben wir im Code per `nosemgrep` **mit Begründung** markiert. ESLint-Ausnahmen tragen ebenfalls eine Begründung (`-- Begründung`). So lässt sich jede Ausnahme im Review nachvollziehen, statt dass eine Regel überall abgeschaltet wird.

*Beispiel CodeQL:* Nachdem wir die Unit-Tests eingeführt hatten, meldete CodeQL [`js/insufficient-password-hash`](https://github.com/Eebebeebe/security-by-design/security/code-scanning/2) (High) an `sha256Hex` in [`src/services/crypto.ts`](../src/services/crypto.ts). Den Datenfluss haben wir nachverfolgt: Die einzige Quelle war der Test [`authService.test.ts`](../tests/unit/authService.test.ts). Er hasht das Session-Token aus `login()`, um zu prüfen, dass wirklich nur der Hash gespeichert wird. CodeQL hält das Ergebnis von Login wegen des Namens für ein Passwort. Tatsächlich ist es ein 256-Bit-Zufallstoken, und dafür ist SHA-256 angemessen. Ein langsamer Hash schützt nur Eingaben, die leicht zu erraten sind, wie Passwörter. Echte Passwörter hashen wir mit scrypt. Die Maßnahme: CodeQL analysiert keinen Testcode mehr. `tests/` ist mit Begründung in der [CodeQL-Konfiguration](../.github/codeql/codeql-config.yml) ausgenommen. ESLint prüft die Tests weiterhin, Semgrep überspringt `tests/` über seine Standard-Ignore-Liste.

### Was Feld 2 abdeckt und was offen bleibt

| Abgedeckt | Restrisiko und nächster Schritt |
|---|---|
| SQL-Injection (Parameter, Schema, SAST) | Die Taint-Regel von Semgrep verfolgt Daten nur innerhalb einer Funktion und kennt nur `query()` als Senke. Neue Muster, etwa ein ORM, bräuchten neue Regeln. CodeQL verfolgt den Datenfluss über Funktionsgrenzen, ist für private Repos aber nur mit GHAS verfügbar. |
| Mass Assignment, manipulierte Preise | – |
| XSS (textContent, CSP, Lint, SAST) | ESLint und `pizza-dom-xss-sink` erkennen nur direkte Zuweisungen und Aufrufe (`x.innerHTML = …`, `insertAdjacentHTML`, `document.write`). Umwege wie `Object.assign(el, { innerHTML: … })`, `setAttribute('href', …)` oder berechnete Property-Namen sehen sie nicht. Dann greift als zweite Linie die CSP (`script-src 'self'`). Skripte von Drittanbietern würden die CSP aufweichen, deshalb verwenden wir keine. |
| CSRF (SameSite=Strict, nur JSON, Origin-Check) | Sehr alte Browser kennen kein SameSite. Dann greift der Origin-Check als zweite Linie. |
| Brute Force und Ausprobieren von Benutzernamen | Das Rate-Limit liegt im Speicher einer Instanz. Bei mehreren Replikas bräuchte man einen zentralen Speicher wie Redis. Verteilte Angriffe über viele IPs werden pro IP gezählt, nicht pro Konto. Das ist Absicht, sonst könnte jeder den Admin aussperren. In dem Fall schützt nur noch das starke Passwort. Clients hinter derselben NAT-IP teilen sich das Limit. Steht die App hinter einem Proxy und `TRUST_PROXY` ist falsch gesetzt, teilen sich alle Clients die IP des Proxys. Es gibt kein 2FA. |
| Secrets im Repo | gitleaks arbeitet mit Mustern und Entropie und erkennt nicht jedes Format. Unsere eigenen Regeln greifen erst ab 8 Zeichen. Der pre-commit-Hook ist freiwillig, ein Secret fällt deshalb oft erst nach dem Push in der CI auf und muss dann ausgetauscht werden. Secrets liegen in der `.env`, die nicht im Repo ist. Nächster Schritt wäre ein Secret-Store, z.B. Docker Secrets. |
| Informationsabfluss über Fehler | – |
| Schwache Passwörter in der Konfiguration (Prüfung beim Start) | Die Prüfung ist eine Heuristik, keine Liste geleakter Passwörter. Tastaturfolgen wie `qwertzuiopasdf` kommen durch. Ein DB-Passwort außerhalb der URL (`PGPASSWORD`, `.pgpass`) wird nicht geprüft. |
| TLS | Die App spricht HTTP. TLS übernimmt ein Reverse-Proxy, der nicht Teil des Repos ist. |

## 3. Build und Supply Chain (alle vier Punkte)

### 3.1 Versionen mit Tag und Prüfsumme oder Commit (Pflicht)

- Alle GitHub Actions sind per **Commit-SHA** eingebunden, der Tag steht als Kommentar daneben.
- Alle Images haben Tag und Digest:
  - `node:24.22.3-alpine@sha256:…` im Dockerfile, als Literal ohne `# syntax=`-Frontend
  - `postgres:17.12-alpine@sha256:…` in Compose, identisch mit dem Service in der CI
  - `semgrep/semgrep:1.186.0@sha256:…`
  - `ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:…`
  - BuildKit `moby/buildkit:v0.35.1@sha256:…`
  - das App-Image `APP_IMAGE=…:v1.0.0-build.2@sha256:…`, kein `latest`
- Werkzeuge, die Actions nachladen, haben eine feste Version: Trivy `v0.70.0`, Syft `v1.54.0`.
- `.nvmrc` steht auf `24.22.3`, passend zum Basis-Image.
- Erzwungen wird das durch [`scripts/check-pins.sh`](../scripts/check-pins.sh), den ersten Schritt im CI-Job `quality`. Die Images in den Workflows (Postgres-Service, Semgrep, gitleaks, BuildKit) sieht Dependabot nicht. Wir aktualisieren sie von Hand, und der Check sorgt dafür, dass CI und Compose zusammenpassen.
- Für npm sorgt `package-lock.json`: Jeder Eintrag hat Version, sha512-`integrity` und Registry-URL. Das erzwingt [`scripts/check-lockfile.mjs`](../scripts/check-lockfile.mjs) im CI-Job `quality`. Installiert wird nur mit `npm ci`, zusätzlich prüft `npm audit signatures` die Signaturen der Registry.

Nachweise: [`Dockerfile`](../Dockerfile), [`docker-compose.yml`](../docker-compose.yml), [`.github/workflows/`](../.github/workflows/), [`package-lock.json`](../package-lock.json), [Positivtest Lockfile-Check](evidence/supply-chain/lockfile-check-positivtest-lokal.txt), [Positivtest Pinning-Check](evidence/supply-chain/pinning-check-positivtest-lokal.txt)

### 3.2 SBOM automatisch erzeugt

Der Release-Workflow erzeugt mit Syft eine **CycloneDX-SBOM** aus dem veröffentlichten Image. Sie liegt als Workflow-Artefakt vor und hängt am GitHub-Release. Außerdem hängt am Image eine SBOM- und Provenance-Attestation von BuildKit.

Nachweis: [Release `v1.0.0-build.2`](https://github.com/Eebebeebe/security-by-design/releases/tag/v1.0.0-build.2) mit [`sbom.cdx.json`](https://github.com/Eebebeebe/security-by-design/releases/download/v1.0.0-build.2/sbom.cdx.json) aus [Lauf 45052417206](https://github.com/Eebebeebe/security-by-design/actions/runs/45052417206). Lokal geht es mit `npm run sbom`.

### 3.3 Prüfung auf Schwachstellen

- `npm audit --audit-level=high` läuft in der CI und in `build.sh`.
- **Trivy** scannt das Image und bricht bei HIGH oder CRITICAL ab, wenn es einen Fix gibt. In der CI scannt es das lokal gebaute Image *vor* dem Push. Im Release scannt es zusätzlich genau den gepushten Digest, *bevor* Versions-Tags und Release entstehen. Der Bericht hängt mit Digest am Release, in der CI gibt es ihn als Artefakt `trivy-report` und in der Job-Zusammenfassung.
- Einmal pro Woche läuft [`weekly-scan.yml`](../.github/workflows/weekly-scan.yml), auch ohne Änderung am Code: `npm audit` auf `main` und Trivy auf das Image des neuesten Releases, per Digest aus der Release-Notiz.

Nachweise: [CI-Lauf 46167550641](https://github.com/Eebebeebe/security-by-design/actions/runs/46167550641) (`dev` @ `2cdd21c`, Stand vor den aktuellen Änderungen: Trivy im Log, noch ohne Artefakt), der Scan am Release [`trivy-report.txt`](https://github.com/Eebebeebe/security-by-design/releases/download/v1.0.0-build.2/trivy-report.txt), lokal `npm run audit`. <!-- TODO(user): nach dem ersten Lauf von weekly-scan.yml und der neuen ci.yml Links zum Weekly-Scan-Lauf und zum Artefakt trivy-report ergänzen --> Positivtests: Branch `demo/vulnerable-dependency` (lodash 4.17.20) lässt `npm audit` scheitern ❌ ([lokal](evidence/supply-chain/demo-vulnerable-dependency-lokal.txt)), Branch `demo/trivy-secret` lässt Trivy scheitern ❌ (siehe 2.3). <!-- TODO(user): Branches pushen, Links zu den roten CI-Läufen ergänzen -->

### 3.4 Werkzeug für Updates

**Dependabot** prüft wöchentlich npm, das Node-Basis-Image im Dockerfile, Postgres in Compose und die Actions. Auf Abruf geht es über „Check for updates“ oder lokal mit `npm run deps:update`. Vom Standard weichen wir ab bei der Gruppierung, mit dem zusätzlichen Ökosystem `docker-compose` und mit ignorierten Major-Updates für `typescript`, `@types/node`, `node` und `postgres`. Die Begründung steht jeweils als Kommentar dabei. Die Images in den Workflows pflegen wir von Hand (siehe 3.1).

Nachweise: [`.github/dependabot.yml`](../.github/dependabot.yml), README *Abhängigkeiten aktualisieren*, Umgang mit PRs direkt hier drunter.

**Umgang mit Update-PRs.** Jeder Dependabot-PR läuft durch alle Prüfungen aus CI und Security.

- Patch oder Minor und grün: kurz ins Changelog schauen, dann mergen.
- Rot: nicht mergen. Entweder auf dem PR-Branch nachbessern oder mit Begründung schließen.
- Zwei Fälle scheitern absichtlich am Pinning-Check und werden auf dem PR-Branch nachgezogen. Beim Node-Image muss die `.nvmrc` angepasst werden. Bei Postgres in Compose muss derselbe `tag@digest` im Service der CI stehen, damit die Tests gegen die neue Version laufen.
- Major-Versionen, die in `dependabot.yml` ignoriert sind, planen wir und stellen sie von Hand um, zusammen mit allem, was davon abhängt: TypeScript und typescript-eslint, Node mit `.nvmrc` und `@types/node`, Postgres mit einer Datenmigration.
<!-- TODO(user): offene Dependabot-PRs triagieren (mergen: #11 Actions, #4 @types/supertest; schließen mit Begründung: #6 TS 7, #2 @types/node 26, #10 Postgres 19, #3/#5 emnapi – Pakete seit Lockfile-Neuaufbau entfernt). Danach hier als Nachweis verlinken. -->

**Weitere Maßnahmen.**

- `npm ci --ignore-scripts`, damit keine Install-Hooks fremder Pakete laufen
- wenige Abhängigkeiten: 6 Laufzeit-Pakete, Cookies und Passwort-Hashing ohne zusätzliche Pakete
- Das Workflow-Token hat standardmäßig nur `contents: read` oder gar keine Rechte. Schreibrechte haben nur die Jobs, die sie brauchen: Push, Tags und Release im Release-Workflow sowie `security-events: write` zum Hochladen der Ergebnisse von Semgrep und CodeQL.
- `persist-credentials: false`

## 4. Logging und Betrieb (Vertiefung)

Alle Punkte sind umgesetzt, dazu kommt eine Log-Auswertung.

### 4.1 Strukturierte, maschinenlesbare Logs

- Wir loggen mit **pino**: eine JSON-Zeile pro Ereignis auf **STDOUT**, wie bei Containern üblich, und auf Wunsch zusätzlich in eine Datei (`LOG_FILE`), siehe [`src/logger.ts`](../src/logger.ts).
- Alle Zeilen haben dieselben Felder: `time` (ISO), `level` und `levelValue`, `service`, `event`, `requestId` und wo passend `adminId`. Die fachlichen Events (`order.created`, `audit`, `admin.login.failed`, `health.heartbeat` usw.) sind in der [README](../README.md#logs) aufgelistet. Ein Monitoring kann also nach `event` filtern, statt Freitext zu zerlegen.
- **Zuordnung.** Die `requestId` steht im Log *und* in der Fehlerantwort bzw. im Header `X-Request-Id`. IDs vom Client übernehmen wir nur, wenn ihr Format sicher ist.
- **Datenschutz und Sicherheit.**
  - Passwort, Token, Cookie und Telefonnummer werden geschwärzt.
  - Von Fehlerobjekten loggt `serializeError` nur erlaubte Felder: `type`, `message`, `stack`, `code` und bei Postgres `severity` und `routine`. Nie den pg-Client mit DB-Benutzer und `secretKey` und nie `detail` mit Zeilenwerten.
  - Pfade werden ohne Query-String geloggt, und Steuerzeichen lehnt schon die Validierung ab.
  - Getestet in [`observability.test.ts`](../tests/unit/observability.test.ts). Im Demo-Log stehen weder Passwort noch Telefonnummer, `secretKey` oder Hash (`grep -Eic 'secretKey|password|hash'` ergibt 0).
- **Personenbezogene Daten im Log.** Kundendaten (Name, Adresse, Telefon) stehen in keinem Event, `order.created` enthält nur Bestell-ID, Anzahl und Summe. Absichtlich geloggt werden die Client-IP (bei jeder Anfrage in `http.request`) und Benutzernamen (Admin bei Login und Requests, bei `admin.login.failed` der *eingegebene* Name). Der Zweck ist, Brute Force und Missbrauch zu erkennen und Admin-Aktionen nachvollziehen zu können (berechtigtes Interesse). Wie lange die Daten bleiben, begrenzt nur die Rotation:
  - STDOUT höchstens 5 × 10 MB.
  - `LOG_FILE` ist in Compose standardmäßig aktiv. Begrenzt ist es nur, wenn die logrotate-Konfiguration aus der README auf dem Host eingerichtet ist: aktuelle Datei plus 14 tägliche Rotationen, also etwa 15 Tage. Ohne sie bleibt alles unbegrenzt.
- **Absturz.** `app.crash` loggt die Ursache als `err`, auch bei `unhandledRejection`. Die Logdatei wird synchron geschrieben, die letzte Zeile steht also in `LOG_FILE`, bevor `process.exit()` läuft.
- **Rotation.** STDOUT rotiert der Docker-Treiber `json-file` mit `max-size: 10m` und `max-file: 5` ([`docker-compose.yml`](../docker-compose.yml)). `LOG_FILE` rotiert die App nicht selbst. Das übernimmt logrotate auf dem Host mit `copytruncate` (Konfiguration in der [README](../README.md#logs)). Weil die Datei mit `O_APPEND` geöffnet ist, entsteht nach dem Kürzen keine Lücke (Test: `observability.test.ts`). `analyze-logs` liest mehrere Dateien (`app.log.1 app.log`) in zeitlicher Reihenfolge.

### 4.2 Health Check der Anwendung

- `/healthz` prüft die Liveness. `/readyz` prüft die Readiness: DB erreichbar **und** Schema vollständig migriert, mit 2 Sekunden Timeout ([`src/health.ts`](../src/health.ts)).
- `/readyz` ist öffentlich und nicht gedrosselt, damit Monitoring es nutzen kann. Das Ergebnis wird eine Sekunde wiederverwendet, und gleichzeitige Aufrufe teilen sich **einen** laufenden Check. Selbst eine Flut von Abfragen erzeugt so höchstens einen DB-Check pro Sekunde und blockiert den Pool nicht. Getestet in `observability.test.ts`: 10 parallele Aufrufe von `/readyz` lösen 1 DB-Query aus.
- Das Image hat einen Docker-`HEALTHCHECK` ([`Dockerfile`](../Dockerfile)). In Compose hat Postgres einen eigenen Healthcheck, und die App wartet mit `depends_on: service_healthy` darauf.
- Positivtests: `/readyz` liefert ohne DB 503 ([`failfast.test.ts`](../tests/unit/failfast.test.ts)) und mit DB 200 ([`shop.test.ts`](../tests/integration/shop.test.ts)).

### 4.3 Eigenes Health-Check-Skript

- Es gibt drei Varianten: [`scripts/healthcheck.sh`](../scripts/healthcheck.sh), [`scripts/healthcheck.ps1`](../scripts/healthcheck.ps1) und im Container [`src/tools/healthcheck.ts`](../src/tools/healthcheck.ts). Alle geben `HEALTHY` oder `UNHEALTHY: <Grund>` aus, mit Exit 0 oder 1, und zwar mit denselben Meldungen. Die Zuordnung steht an einer Stelle: [`src/tools/healthVerdict.ts`](../src/tools/healthVerdict.ts).
- Die möglichen Gründe sind *nicht erreichbar*, *Datenbank nicht erreichbar*, *Schema veraltet* und *unerwartete Antwort* (z.B. eine Fehlerseite des Proxys). `migrations: unknown` bei einem DB-Ausfall ist kein eigener Grund. Das Shell-Skript wertet das JSON unabhängig von Leerzeichen und Einrückung aus.
- Getestet in `tests/unit/healthcheck.test.ts`: Bei denselben Antworten von `/readyz` (gesund kompakt und eingerückt, DB down, Migrationen fehlen, HTML-502, nicht erreichbar) liefern `healthcheck.sh` und die TS-Variante dieselbe Meldung und denselben Exit-Code. Die PowerShell-Variante nutzt dieselben Texte, wird aber nicht automatisch getestet, weil es in der CI kein PowerShell gibt. <!-- TODO(user): healthcheck.ps1 einmal unter Windows gegen die laufende App ausführen (HEALTHY + DB gestoppt) -->
- Nachweis aus einem lokalen Lauf (`node dist/server.js` gegen Postgres): [healthy](evidence/logging/healthcheck-healthy.txt) und [unhealthy](evidence/logging/healthcheck-unhealthy.txt). Ohne Migration kommt *Schema veraltet*, bei gestoppter DB *Datenbank nicht erreichbar*, bei beendeter App *nicht erreichbar*. Shell- und TS-Variante melden jeweils dasselbe mit Exit 1.
- Nachweis unter Docker Compose:
  - [Skript und Health-Check im Container](evidence/logging/healthcheck-compose.txt): Gesund kommt `HEALTHY`. Nach `docker compose stop db` kommt *Datenbank nicht erreichbar*. Nach `docker compose kill app` kommt *nicht erreichbar*, und der Container bleibt trotz `restart: unless-stopped` gestoppt.
  - [Docker-`HEALTHCHECK`](evidence/logging/healthcheck-docker-ps.txt): `docker compose ps` zeigt `healthy`, nach 3 fehlgeschlagenen Prüfungen ohne DB `unhealthy` und mit DB wieder `healthy`.
- Wie man es benutzt und jeden ungesunden Zustand **behebt**, steht in der README unter [*Troubleshooting*](../README.md#troubleshooting-unhealthy-beheben).

### 4.4 Log-Auswertung: Verfügbarkeit und Fehlerquote

Die App schreibt alle 30 Sekunden (`HEARTBEAT_INTERVAL_MS`) ein Event `health.heartbeat`: healthy oder unhealthy, mit den einzelnen Checks. Bei unhealthy steht der Fehlercode in `reason`, z.B. `ECONNREFUSED`, `TIMEOUT`, ein SQLSTATE von Postgres oder `MIGRATIONS_PENDING`. Der Grund steht nur im Log, nicht in der Antwort von `/readyz`. Jede Zeile trägt `instance`, eine ID pro Prozessstart.

Daraus berechnet [`src/tools/analyze-logs.ts`](../src/tools/analyze-logs.ts) ([Logik](../src/tools/logAnalysis.ts), [Tests](../tests/unit/logAnalysis.test.ts)):

- **Verfügbarkeit in Prozent** sowie Uptime und Downtime im Zeitraum *vom ersten Heartbeat bis `--until`* (Standard: jetzt). Als Ausfall zählen unhealthy-Heartbeats, **Lücken über 2 Intervalle** (Prozess weg oder hängt), Stille nach dem letzten Heartbeat und die Zeit nach `app.crash` oder `app.stopping`. Ausgewertet wird pro `instance`, verfügbar ist die App, wenn mindestens eine Instanz gesund ist.
- Neustarts (`app.started`) und die Anzahl der Instanzen.
- **Error-Events** (`level ≥ error`) als Anzahl und **pro Stunde**, die häufigsten Fehler-Events und die **5xx-Quote** der Requests. Health-Probes (`probe: true`, `/healthz` und `/readyz`) zählen getrennt und weder als Request noch als Error-Event. Ihre 503 während eines Ausfalls ist eine Messung, den Ausfall selbst meldet der Heartbeat.
- Optionen: `--since`, `--until`, `--format md|json` und `--min-availability <pct>`. Wird der Wert unterschritten, endet das Tool mit Exit 2, das lässt sich für Alarme oder Cron nutzen. Ungültige Optionen enden mit Exit 64, statt stillschweigend „ok“ zu melden.

Das funktioniert mit einer Datei, mit `docker compose logs` per Pipe oder direkt im Container. Ein externes Monitoring braucht man dafür nicht.

**Log-Ansicht im Admin-Bereich.** `GET /api/admin/logs` ([`src/services/logService.ts`](../src/services/logService.ts), [Tests](../tests/unit/logService.test.ts)) liest das Ende von `LOG_FILE` und teilt die Einträge auf: Sicherheit (Logins, Audit, 401/403/429), Fehler (ab `error`), Status (Heartbeats, Lebenszyklus) und Anfragen. Geschützt ist das so:

- nur mit Admin-Session
- Den Pfad bestimmt allein die Konfiguration, nicht der Request. Unbekannte Parameter ergeben 400.
- Gelesen werden höchstens 2 MiB.
- Das Frontend gibt alles nur per `textContent` aus.
- Geheimnisse sind schon beim Schreiben geschwärzt.

STDOUT (`docker compose logs -f app`) bleibt unverändert vollständig.

**Nachweis mit einer Ausfall-Demo.** Die Schritte entsprechen [`scripts/demo-outage.sh`](../scripts/demo-outage.sh):

1. App mit Heartbeat alle 5 Sekunden starten.
2. Eine Bestellung, ein Admin-Login und eine Audit-Aktion.
3. Fehl-Logins bis zum Limit: 10 Fehlversuche pro IP und Benutzername, der erfolgreiche Login zählt nicht mit. Das ergibt 10 × HTTP 401, dann HTTP 429 und `admin.login.rate_limited`.
4. Die Datenbank 25 Sekunden lang stoppen.
5. Die App per SIGKILL beenden (`docker compose kill app`) und nach 30 Sekunden neu starten.
6. Zum Schluss geordnet stoppen.

Den [Ablauf mit Zeitstempeln](evidence/logging/demo-outage-ablauf.txt) haben wir mit `./scripts/demo-outage.sh` unter Docker Compose aufgezeichnet, mit lokal gebautem Image, `docker compose stop db` und `docker compose kill app`.

Ergebnis der Analyse:

- **Verfügbarkeit 44,23 %** (Uptime 52 s, Downtime 65 s)
- 16 Heartbeats, davon 11 healthy und 5 unhealthy mit `reason: ENOTFOUND`, weil der gestoppte DB-Container im Compose-Netz nicht mehr aufgelöst werden kann
- **2 Lücken** (Kill und Stopp), **1 Neustart mit 2 Instanzen**
- 6 Error-Events (5 Heartbeats und 1 `db.pool.error`)
- 5xx-Quote 0 %, die 4 fehlgeschlagenen Probes auf `/readyz` sind getrennt ausgewiesen
- Mit `--min-availability 99` gibt es `ALERT` und **Exit 2**

Dazu gehören der [Bericht](evidence/logging/demo-outage-analyse.md), der [Alarm](evidence/logging/demo-outage-alert.txt) und das [Roh-Log](evidence/logging/demo-outage.log). Ruft man das Tool mit dem `--until` aus dem Alarm-Nachweis erneut auf, kommt derselbe Bericht heraus.

### Was Feld 4 abdeckt und was offen bleibt

| Abgedeckt | Restrisiko und nächster Schritt |
|---|---|
| Ausfälle bleiben nicht unbemerkt: Health Checks, Heartbeat, Alarm per Exit-Code | Der Heartbeat zeigt nur, wie die App sich selbst sieht. Fällt das Netz davor aus, merkt sie das nicht. Nächster Schritt wäre ein externer Blackbox-Check, z.B. Uptime-Kuma. |
| Angriffe und Missbrauch werden sichtbar: `admin.login.failed`, `rate_limited`, `audit`, 4xx-Logs | Bei Angriffsmustern gibt es keinen automatischen Alarm. Nächster Schritt: Logs an Loki oder ELK schicken und Alarmregeln anlegen. |
| Fehler lassen sich mit Kontext analysieren: requestId, Fehlerklassen, Stacktrace im Log | – |
| Logs verletzen nicht den Datenschutz: Schwärzung, keine Kundendaten in Events, IP und Benutzername nur für einen klaren Zweck, Aufbewahrung durch Rotation begrenzt | Die Schwärzung greift nur bei bekannten Feldnamen, neue Felder müssen wir ergänzen. IPs speichern wir vollständig. Tippt ein Admin sein Passwort versehentlich ins Benutzerfeld, steht es in `admin.login.failed`. Außerhalb der Rotation gibt es keine automatische Löschfrist. |
| Manipulation von Logs | Die Logs liegen lokal und sind nicht signiert. Nächster Schritt wäre eine zentrale Ablage, in die man nur anhängen kann. |
| Die Platte läuft nicht durch Logs voll: Limits für `json-file`, logrotate für `LOG_FILE` | logrotate ist Konfiguration auf dem Host und wird vom Repo nicht erzwungen. Mit `copytruncate` können Zeilen verloren gehen, die genau zwischen Kopieren und Kürzen geschrieben werden. |

## 5. Dynamisches Testing (Mindestmaß)

Punkt 1 ist erfüllt.

### 5.1 Automatisierte Anwendungstests

Es gibt **275 Tests** mit vitest und supertest.

**244 Unit-Tests** laufen ohne Datenbank. Die Services bekommen dafür eine DB-Attrappe, die alle Aufrufe mitschreibt ([`tests/unit/fakeDb.ts`](../tests/unit/fakeDb.ts)). Getestet werden:

- Preisberechnung, Transaktion und ROLLBACK, Row-Locks, Zustandsautomat
- SQL-Aufbau ohne Injection, LIKE-Escaping, Grenzen beim Bestand
- Hashing bei Login und Session, Eingabe-Schemas, Schutz für CSRF und Cookies
- Fehlerbehandlung, Schwärzung im Log, Request-Log ohne Query
- Health-Zustände inklusive Timeout, Logdatei übersteht Rotation (`O_APPEND`), Log-Auswertung

**31 Integrationstests** laufen gegen eine echte PostgreSQL, in der CI als Service-Container: Katalog, Bestellung, Überverkauf atomar, parallele Bestellungen, IDOR, Admin-Anmeldung, Sortiment, Bestand und Rückbuchung bei Storno.

Die Tests laufen bei jedem PR und jedem Push auf `dev` und `demo/**`. `npm run test:report` schreibt einen Bericht mit Testnamen, Commit und Zeitpunkt, auch wenn Tests rot sind, und endet dann mit einem Exit-Code ungleich 0.

Nachweise: [`tests/`](../tests/), [Testbericht](evidence/testing/testbericht.md) (lokal, Postgres 17), unter Actions → CI → *Anwendungstests (Postgres)* mit JUnit-Artefakt und Job-Zusammenfassung, z.B. [Lauf auf `dev` @ 2cdd21c](https://github.com/Eebebeebe/security-by-design/actions/runs/46167550641) (Stand vor den aktuellen Änderungen).

**Die Tests scheitern bei einer fehlerhaften Änderung.** Im Branch `demo/broken-stock` wird der Bestand nicht mehr reduziert. Die gesamte Suite meldet dann 4 rote Tests ❌: 2 in `shop.test.ts`, 1 in `admin.test.ts` und 1 Unit-Test, mit Exit-Code 1. Zusätzlich haben wir eine Mutationsprobe gemacht. 5 absichtlich eingebaute Sicherheitsfehler werden jeweils von den Unit-Tests erkannt:

- Origin-Check gegen CSRF entfernt
- LIKE-Escaping entfernt
- Storno nach der Lieferung erlaubt
- Preis vom Client statt aus der DB
- Session-Token im Klartext gespeichert

Nachweise: [lokaler Nachweis](evidence/testing/positivtest-broken-stock-lokal.txt), [Mutationsprobe](evidence/testing/mutationsprobe-lokal.txt) <!-- TODO(user): demo/broken-stock pushen (npm run demo-branches) und Link zum roten CI-Lauf hier ergänzen -->

**Code-Abdeckung.** Optional und nicht in der CI: `npm run test:coverage` (v8, nur `src/`) mit Mindestwerten in [`vitest.config.ts`](../vitest.config.ts): Zeilen und Anweisungen 80 %, Funktionen 85 %, Branches 75 %. Darunter endet der Lauf mit einem Exit-Code ungleich 0. Lokal mit Postgres am 2026-11-30 erreichten wir 85 % der Zeilen und 79 % der Branches. Nicht erfasst sind die Einstiegspunkte der Kommandozeile (`server.ts`, `tools/analyze-logs.ts`, `tools/healthcheck.ts`). Sie laufen nur als eigener Prozess (`healthcheck.test.ts`), oder ihre Logik liegt in Modulen, die getestet sind.

DAST haben wir nicht umgesetzt, für das Mindestmaß ist es optional (siehe §6).

## 6. Restrisiken und nächste Schritte

Die Restrisiken der beiden Vertiefungen stehen ausführlich in den Tabellen unter §2 und §4. Hier die wichtigsten aus allen Feldern:

| Bereich | Restrisiko | Nächster Schritt |
|---|---|---|
| Betrieb und TLS | Der TLS-Proxy ist nicht Teil des Repos. Ohne HTTPS oder mit falschem `TRUST_PROXY` wirken Secure-Cookie, HSTS und das Rate-Limit pro IP nicht wie gedacht. | Einen Proxy (z.B. Caddy) mit Konfiguration in Compose aufnehmen |
| Fachlogik: automatisierte Bestellungen | Es gibt keine Bezahlung und kein Captcha. Für `POST /api/orders` gilt nur das globale Limit von 300 pro Minute und IP. Ein Skript kann pro Bestellung bis zu 20 × 20 Stück reservieren und so den Bestand leerkaufen. Zurück kommt der Bestand nur, wenn der Admin storniert. | Eigenes Limit für Bestellungen, Höchstmenge pro Zeitraum, Bestand erst nach Bestätigung oder Bezahlung reservieren |
| Admin-Konto | Gibt es den Admin schon, wirkt ein geändertes `ADMIN_PASSWORD` nicht (`ensureAdmin` nutzt `ON CONFLICT DO NOTHING`), und es wird auch nicht geloggt. Ein vermeintlicher Passwortwechsel bleibt also still wirkungslos (Vorgehen: README *Troubleshooting*). Es gibt nur ein Admin-Konto und kein 2FA. | Warn-Event beim Start, wenn das Passwort abweicht, Passwortwechsel im Admin-Bereich, 2FA |
| Datenschutz | Wenn der Admin Kundendaten liest ([F9](datenfluss.md#schutzbedürftige-datenflüsse)), entsteht kein `audit`-Event, nur `http.request`. Kundendaten bleiben ohne Löschfrist in der DB. | `audit`-Event für Lesezugriffe, Löschjob nach der Lieferung plus Frist |
| 1 Building | Das GHCR-Package ist privat (siehe §1). Smoke-Test und Push nutzen zwei Builds aus demselben Cache. Die sind sehr wahrscheinlich, aber nicht nachweislich bytegleich. Scheitert der Trivy-Scan, bleibt ein `sha-…`-Image ohne Versions-Tag in GHCR liegen. Die Images sind nicht signiert. | Nach dem Smoke-Test genau dieses Image pushen, ungescannte `sha-…`-Tags aufräumen, mit cosign signieren |
| 2 Lücken der SAST | Bekannte Klassen von Fehlern, die durchrutschen: Die Taint-Regel von Semgrep arbeitet nur innerhalb einer Funktion und kennt nur `query()` als Senke. Die XSS-Regeln übersehen Umwege (`Object.assign`, `setAttribute('href', …)`, berechnete Property-Namen). Logikfehler wie IDOR, falsche Preis- oder Bestandslogik und Race Conditions findet keine SAST, nur die Tests. CodeQL läuft nur, solange das Repo öffentlich ist, und blockiert noch nicht. | Weitere eigene Regeln mit Regeltests, Ruleset-Regel `code_scanning` auf `main`, DAST (siehe unten) |
| 2/3 Datenquellen der Tools | Die Registry-Regeln von Semgrep (`p/javascript` usw.) werden bei jedem Lauf frisch geladen, gepinnt ist nur das Image. Trivy lädt seine Schwachstellen-Datenbank, `npm audit` fragt die Advisory-Datenbank ab. Derselbe Code kann deshalb ohne Änderung plötzlich rot werden oder einen Fund erst später zeigen. Zero-Days und Lücken ohne Advisory bleiben unerkannt. | Das ist Absicht, so sind die Daten aktuell, und der wöchentliche Scan fängt neue CVEs ab. Für reproduzierbare Läufe könnte man einen Schnappschuss der Regeln ins Repo legen und Wechsel per PR machen. |
| 2 Secrets | gitleaks scannt alle Branches. Ein Secret auf irgendeinem Branch macht alle Läufe rot, bis der Branch gelöscht oder der Fund in `.gitleaksignore` begründet ist. Ein gepushtes Secret muss ausgetauscht werden. | Push Protection in den GitHub-Einstellungen, Secret-Store |
| 3 Supply Chain | Die Images in den Workflows (Postgres-Service, Semgrep, gitleaks, BuildKit) und die ignorierten Major-Updates pflegen wir von Hand, ohne automatischen Hinweis. Der wöchentliche Scan prüft nur das neueste Release (Digest aus der Release-Notiz, die man bearbeiten kann). Er pausiert nach 60 Tagen ohne Aktivität im Repo und meldet Fehler nur per Mail. | Renovate o. Ä. für die Images in den Workflows, Alarm als Issue |
| 4 Betrieb | Der Heartbeat zeigt nur die Selbstsicht. Es gibt keinen externen Blackbox-Check, keine zentrale und manipulationssichere Log-Ablage und keine Alarmregeln für Angriffsmuster (siehe §4). `/readyz` zeigt ohne Anmeldung `uptimeSec` und den Migrationsstand. Der Timeout bricht eine laufende Query nicht ab, die Grenze setzt `statement_timeout` mit 10 Sekunden. `healthcheck.sh` wertet JSON per Textvergleich aus, nicht mit einem Parser. | Uptime-Kuma o. Ä., Loki oder ELK mit Alarmregeln, Details von `/readyz` nur intern |
| 5 Testing | Kein DAST: Header, Container- und Proxy-Konfiguration der laufenden App prüfen nur unsere eigenen Tests. Die Mindestwerte für die Abdeckung erzwingt die CI nicht. `healthcheck.ps1` wird nicht automatisch getestet. | API-Scan mit OWASP ZAP gegen die per Compose gestartete App (`workflow_dispatch`, Bericht als Artefakt), Job für die Abdeckung in der CI |
| Prozess | Die Prüfungen blockieren einen Merge auf `main` erst, wenn das Ruleset sie als Pflicht-Checks verlangt. Die Veröffentlichung blockieren sie schon jetzt, weil `release.yml` `ci` und `security` voraussetzt. <!-- TODO(user): Ruleset main-block mit Pflicht-Checks konfigurieren (README CI/CD), dann diese Zeile anpassen --> | Pflicht-Checks im Ruleset `main-block` |
