# 🍕 Pizzeria Sicher – Security-by-Design-Webshop

[![CI](https://github.com/Eebebeebe/security-by-design/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/Eebebeebe/security-by-design/actions/workflows/ci.yml?query=branch%3Adev)
[![Security](https://github.com/Eebebeebe/security-by-design/actions/workflows/security.yml/badge.svg?branch=dev)](https://github.com/Eebebeebe/security-by-design/actions/workflows/security.yml?query=branch%3Adev)
[![Release](https://github.com/Eebebeebe/security-by-design/actions/workflows/release.yml/badge.svg)](https://github.com/Eebebeebe/security-by-design/actions/workflows/release.yml)

Ein kleiner Pizza-Webshop (Web-API + Website + PostgreSQL), an dem **DevSecOps- und Security-by-Design-Maßnahmen** praktisch umgesetzt und nachgewiesen werden. Die App ist bewusst überschaubar, bietet aber echte Angriffsfläche: Eingaben, Datenflüsse in eine Datenbank, eine Bestandslogik mit Nebenläufigkeit und einen geschützten Admin-Bereich.

➡️ **Schutzkonzept (Prüfungsdokument):** [docs/SCHUTZKONZEPT.md](docs/SCHUTZKONZEPT.md)
➡️ **Datenfluss & Vertrauensgrenzen:** [docs/datenfluss.md](docs/datenfluss.md)
➡️ **Nachweise:** [docs/evidence/](docs/evidence/README.md)
➡️ **Präsentation (Gliederung):** [docs/PRAESENTATION.md](docs/PRAESENTATION.md)

**Schnellstart:** `cp .env.example .env` (Passwörter setzen) → `docker compose up -d` (Release-Image; das GHCR-Package ist derzeit privat → vorher `docker login ghcr.io` oder [Variante B](#variante-b-selbst-bauen)) → `./scripts/healthcheck.sh` → Shop auf <http://localhost:3000>, Admin auf <http://localhost:3000/admin.html>. Details: [Installation](#installation), API per `curl`: [Ausprobieren](#ausprobieren-per-curl).

## Team

| Name | GitHub | Schwerpunkt |
|---|---|---|
| TODO | TODO | TODO |
| TODO | TODO | TODO |
<!-- TODO(user): Namen, GitHub-Handles und Schwerpunkte (z.B. Feld 2 / Feld 4 / Präsentationsteil) eintragen; jedes Teammitglied muss einen Beitrag haben. -->

---

## Was kann die App?

### Shop (öffentlich) – `http://localhost:3000`
- Speisekarte mit Suche und Kategorien (Pizza, Getränke, Desserts). Angezeigt werden nur Produkte, die **im Sortiment** sind und **Bestand** haben.
- Warenkorb und Bestellung mit Lieferadresse. Preise und Summe berechnet **ausschließlich der Server**.
- Nach der Bestellung: Bestellnummer + geheimer **Tracking-Code**. Damit lässt sich der Status abfragen (Eingegangen → Im Ofen → Unterwegs → Geliefert).

### Admin-Panel – `http://localhost:3000/admin.html`
- Login (Benutzer/Passwort aus der Konfiguration, Session-Cookie, Brute-Force-Bremse).
- **Sortiment:** Produkte anlegen, bearbeiten, **aus dem Sortiment nehmen** und wieder aufnehmen.
- **Bestandskontrolle:** Bestand setzen oder relativ anpassen (z.B. +10 nach Lieferung). Bestand kann nie negativ werden.
- **Bestellungen:** Liste mit Kundendaten, Statuswechsel nach festem Ablauf; Stornierung bucht den Bestand automatisch zurück.
- Jede Admin-Aktion erzeugt einen Audit-Log-Eintrag (wer, was, vorher/nachher).
- **Logs:** Auszug aus der Logdatei des Containers, getrennt nach **Sicherheit**, **Fehler**, **Status** (z.B. Heartbeats) und **Anfragen** (siehe [Logs](#logs)). Das vollständige Log bleibt unverändert unter `docker compose logs -f app`.

### API (Auszug)

| Methode | Pfad | Zweck | Schutz |
|---|---|---|---|
| GET | `/api/products?category=&q=` | Speisekarte | öffentlich |
| GET | `/api/products/:id` | Produktdetail | öffentlich |
| POST | `/api/orders` | Bestellung anlegen | öffentlich, Validierung, Rate-Limit |
| GET | `/api/orders/:id` + Header `X-Order-Token` | Bestellstatus | Tracking-Token |
| POST | `/api/admin/login` · `/logout` | Anmeldung | Rate-Limit, Origin-Check |
| GET/POST/PATCH | `/api/admin/products[/:id]` | Sortiment | Admin-Session |
| PATCH | `/api/admin/products/:id/stock` | Bestand | Admin-Session |
| GET / PATCH | `/api/admin/orders[/:id/status]` | Bestellungen (GET liefert Kundendaten) | Admin-Session |
| GET | `/api/admin/logs?limit=` | Logs nach Kategorien (`status`, `security`, `error`, `request`), neueste zuerst | Admin-Session |
| GET | `/api/admin/me` | angemeldeter Admin (Session prüfen) | Admin-Session |
| GET | `/healthz` · `/readyz` | Liveness / Readiness | öffentlich |

Fehler kommen immer im Format `{ "error": { "code", "message", "requestId" } }` – die `requestId` findet sich im Log wieder.

---

## Installation

### Variante A: Fertiges Image aus der Registry (empfohlen)

Jeder Merge auf `main` veröffentlicht automatisch ein geprüftes Image nach GitHub Container Registry ([`ghcr.io/eebebeebe/pizza-shop`](https://github.com/users/Eebebeebe/packages/container/package/pizza-shop)).
Voraussetzung: Docker mit Compose v2. Das Package ist derzeit **privat**: vorher `docker login ghcr.io` mit einem Konto, das Leserecht auf das Package hat; ohne Zugang Variante B.
<!-- TODO(user): GHCR-Package öffentlich machen (Package settings → Change visibility → Public) und mit dem Repo verknüpfen, anonym `docker pull` prüfen, dann den Satz "derzeit privat" hier und in SCHUTZKONZEPT 1 entfernen. -->

```bash
git clone https://github.com/Eebebeebe/security-by-design.git && cd security-by-design
cp .env.example .env
# .env bearbeiten: POSTGRES_PASSWORD und ADMIN_PASSWORD setzen (stark, siehe Konfiguration)
#   z.B.  POSTGRES_PASSWORD: openssl rand -hex 24   (landet in DATABASE_URL -> keine /+= )
#         ADMIN_PASSWORD:    openssl rand -base64 24
# APP_IMAGE ist in .env.example auf ein Release (Tag + Digest) gesetzt; für ein neueres Release
# die Zeile "APP_IMAGE=…:vX-build.N@sha256:…" aus dessen Release-Notizen übernehmen.
docker compose up -d
./scripts/healthcheck.sh          # -> HEALTHY   (Windows: .\scripts\healthcheck.ps1)
```

Unter Windows ohne `openssl` erzeugen diese PowerShell-Befehle gleichwertige Zufallswerte (24 Byte, PowerShell 5.1 und 7):

```powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$b = New-Object byte[] 24; $rng.GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''  # hex -> POSTGRES_PASSWORD
$b = New-Object byte[] 24; $rng.GetBytes($b); [Convert]::ToBase64String($b)  # base64 -> ADMIN_PASSWORD
```

Ohne `git clone`: Jedes Release hängt `docker-compose.yml` und `env.example` an, in denen `APP_IMAGE` bereits auf Tag + Digest dieses Releases steht. Die Befehle stehen in den Release-Notizen (`curl` beider Dateien, `.env` anlegen, `docker compose up -d --wait`). <!-- TODO(user): gilt ab dem ersten Release-Lauf nach dem Merge dieser release.yml auf main; dann Link auf /releases/latest prüfen. -->

Shop: <http://localhost:3000> · Admin: <http://localhost:3000/admin.html>

> Ohne starkes `ADMIN_PASSWORD` (und in Produktion ohne starkes DB-Passwort, also nicht mit dem Platzhalter aus `.env.example`) startet der Container absichtlich **nicht** (Exit-Code 78, Log-Event `app.config.invalid`).
> Das Image wird immer mit Tag **und** Digest referenziert (`ghcr.io/eebebeebe/pizza-shop:v1.0.0-build.2@sha256:a098…`), nie über das veränderliche `latest`.

### Variante B: Selbst bauen

Voraussetzung: Node.js 24.22.3 + npm (`.nvmrc`; `build.sh` führt vorher Lint, Tests und Audit aus) und Docker mit buildx und Compose v2.

```bash
cp .env.example .env              # Passwörter setzen
./scripts/build.sh                # CI-Gates ohne Integrationstests/Trivy (Node = .nvmrc, Lint, Typcheck, Unit-Tests, npm audit), dann Image
APP_IMAGE=pizza-shop:local docker compose up -d
# oder ohne build.sh, nur Compose (Override-Datei mit build:, Ergebnis pizza-shop:local):
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

`docker-compose.yml` selbst enthält kein `build:`: Schlägt der Pull des Release-Images fehl, bricht Compose ab, statt still lokal zu bauen. `scripts/build.sh` braucht Docker mit buildx und bricht ab, wenn `node --version` nicht `.nvmrc` entspricht (`ALLOW_NODE_MISMATCH=1` macht daraus eine Warnung). `npm audit` läuft mit denselben Flags wie im CI, dazu `npm audit signatures`. `scripts/build.sh --no-checks` baut nur das Image, `--help` zeigt alle Optionen. `IMAGE=…` ändert den Image-Namen. Das Image wird mit dem Git-Commit getaggt (`pizza-shop:<sha>`).

### Variante C: Lokale Entwicklung (ohne Docker für die App)

Benötigt Node.js 24.22.3 (`.nvmrc`, identisch mit dem Basis-Image im `Dockerfile`) und eine PostgreSQL-Instanz.

```bash
npm ci
docker compose up -d db           # oder eigene Postgres; Port dann in docker-compose freigeben
export DATABASE_URL=postgres://pizza:<pw>@localhost:5432/pizza
export ADMIN_PASSWORD="$(openssl rand -base64 24)" COOKIE_SECURE=true NODE_ENV=development
npm run dev                       # http://localhost:3000, Migrationen laufen automatisch
```

### Ausprobieren per `curl`

```bash
B=http://localhost:3000
curl -s "$B/api/products?category=pizza"                       # Speisekarte
curl -s -X POST $B/api/orders -H 'Content-Type: application/json' -d '{
  "items": [{ "productId": 1, "quantity": 2 }],
  "customer": { "name": "Max Muster", "street": "Hauptstr. 1", "zip": "12345", "city": "Berlin", "phone": "+49 30 123456" }
}'                                                             # -> order.id + trackingToken (nur einmal angezeigt)
curl -s $B/api/orders/<order.id> -H 'X-Order-Token: <trackingToken>'   # Status
# Admin (Cookie-Jar; vorher ADMIN_PASSWORD aus .env in die Shell übernehmen):
curl -s -c jar -X POST $B/api/admin/login -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$ADMIN_PASSWORD\"}"
curl -s -b jar $B/api/admin/me
curl -s -b jar "$B/api/admin/orders?limit=5"
```

Ungültige Eingaben (z.B. `"quantity": -1` oder ein Feld `priceCents`) ⇒ `400 VALIDATION_FAILED`, ohne Datenbankzugriff.

### Konfiguration

| Variable | Default | Bedeutung |
|---|---|---|
| `DATABASE_URL` | – (Pflicht) | `postgres://user:pw@host:5432/db`; bei `NODE_ENV=production` muss ein enthaltenes Passwort die Regeln für `ADMIN_PASSWORD` erfüllen (in `development`/`test` nicht geprüft) |
| `ADMIN_PASSWORD` | – (Pflicht, stark) | Initiales Admin-Passwort (nur beim ersten Start gesetzt). In jeder Umgebung geprüft: ≥ 12 Zeichen, kein Platzhalter/Standardwort, keine Wiederholungen/Folgen, geschätzt ≥ 64 Bit ([`src/config.ts`](src/config.ts)) |
| `ADMIN_USERNAME` | `admin` | Admin-Benutzername |
| `PORT` | `3000` | HTTP-Port |
| `COOKIE_SECURE` | `true` | Session-Cookie nur über HTTPS (localhost ist für Browser ausgenommen) |
| `TRUST_PROXY` | `false` | Welchen Proxys `X-Forwarded-For` geglaubt wird (Client-IP für Rate-Limits/Logs): `false`, Hop-Anzahl `1`–`5` (Compose hinter einem TLS-Proxy: `1`) oder kommagetrennte Proxy-IPs/CIDRs. `true` wird abgewiesen (IP fälschbar) |
| `SESSION_TTL_MINUTES` | `60` | Lebensdauer der Admin-Session |
| `LOG_LEVEL` | `info` | `fatal`…`trace` |
| `LOG_FILE` | – | Zusätzlich JSON-Logs in diese Datei (Compose: `/var/log/pizza/app.log`) |
| `HEARTBEAT_INTERVAL_MS` | `30000` | Abstand der Health-Heartbeats im Log |
| `LOGIN_RATE_LIMIT` | `10` | Login-Fehlversuche pro IP + Benutzername und 15 min; pro IP insgesamt das 5-Fache. Erfolgreiche Logins zählen nicht |

Jede Variable wird beim Start validiert; ungültige Werte → kein Start (Fail Fast).

---

## Entwicklung & Qualitätssicherung

| Befehl | Zweck |
|---|---|
| `npm run lint` | ESLint inkl. `eslint-plugin-security` und XSS-Regeln fürs Frontend |
| `npm run typecheck` | TypeScript (strict) statisch prüfen |
| `npm run test:unit` | Unit-Tests (ohne DB) |
| `npm test` | Alle Tests, braucht `DATABASE_URL` auf eine **leere Test-DB** |
| `npm run test:coverage` | Alle Tests mit Code-Abdeckung (v8) für `src/`; Bericht in `coverage/` (`index.html`, nicht versioniert). Mindestwerte in `vitest.config.ts` – darunter Exit ≠ 0. Braucht wie `npm test` Postgres |
| `npm run test:report` | Tests + Markdown-Bericht nach `docs/evidence/testing/testbericht.md` (auch bei roten Tests) |
| `npm run sast` | Semgrep wie im CI (gepinntes Image, braucht Docker): erst Regeltests (`tests/semgrep/`), dann Scan |
| `npm run audit` | Abhängigkeiten auf bekannte Schwachstellen prüfen |
| `npm run sbom` | SBOM (CycloneDX) der Laufzeit-Abhängigkeiten lokal erzeugen |
| `npm run deps:update` | Abhängigkeiten im erlaubten SemVer-Bereich aktualisieren + Audit |
| `npm run demo-branches` | Demo-Branches mit absichtlichen Fehlern für Positivtests anlegen (nur die ausgegebenen `demo/*`-Branches per Namen pushen, nie `--all`; `demo/secret-leak` danach löschen) |

Ein **pre-commit Hook** (husky) führt gitleaks (falls installiert), ESLint und den Typcheck aus. Er ist nur Komfort (schnelles Feedback, mit `--no-verify` umgehbar); verbindliches Gate ist die CI.

### CI/CD (GitHub Actions)

| Workflow | Trigger | Inhalt |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | PR, Push auf `dev` und `demo/**` (Feature-Branches nur per PR) | Pinning-Check, Lockfile-Check, Lint, Typcheck, `npm audit`, Signaturen, Tests gegen Postgres, Docker-Build, Trivy (Report als Artefakt + Job-Summary), Fail-Fast-Smoke-Test |
| [`security.yml`](.github/workflows/security.yml) | PR, Push auf `dev` und `demo/**`, wöchentlich | Semgrep (Regeltests + SAST, SARIF → Security-Tab), CodeQL, gitleaks (`gitleaks git`, gesamte Historie aller Branches) |
| [`release.yml`](.github/workflows/release.yml) | Push/Merge auf `main` (manuell nur auf `main`) | alle Gates aus ci + security → Image bauen → Smoke-Test mit Postgres (`compose up --wait` + `healthcheck.sh`) → Push (nur sha-Tag) → Trivy + SBOM auf genau diesen Digest → Tags `vX-build.N`/`latest` → GitHub-Release mit SBOM, Scan-Report, `docker-compose.yml` + `env.example` (Tag + Digest); Rechte je Job minimal |
| [`weekly-scan.yml`](.github/workflows/weekly-scan.yml) | wöchentlich, manuell | `npm audit` auf `main`, Trivy auf das Image des neuesten Releases (per Digest) – findet neue CVEs ohne Code-Änderung |
| [`dependabot.yml`](.github/dependabot.yml) | wöchentlich / on-demand | Update-PRs für npm, Node-Basis-Image (Dockerfile), Postgres (Compose), Actions |

Empfohlene Repository-Einstellung: **Branch Protection für `main`** (PR erforderlich; Pflicht-Checks sind die Jobs *Lint, Typecheck, Dependency-Audit*, *Anwendungstests (Postgres)*, *Docker-Build + Image-Scan (Trivy)*, *SAST (Semgrep)*, *SAST (CodeQL, Datenfluss-Analyse)* und *Secret Scanning (gitleaks, gesamte Historie)*; dazu eine `code_scanning`-Regel, die bei CodeQL-Alerts ab *High* blockiert).
<!-- TODO(user): Ruleset `main-block` (ID 27843502) entsprechend konfigurieren; erst danach als umgesetzt dokumentieren. -->

### Abhängigkeiten aktualisieren (Dependabot)

- Automatisch: jeden Montag öffnet Dependabot PRs gegen `main` (npm-Dev-Tools und Actions gruppiert, Laufzeit-Pakete einzeln). Die PRs laufen durch alle Gates.
- **On-demand:** GitHub → *Insights* → *Dependency graph* → *Dependabot* → bei einem Ökosystem *Last checked … → Check for updates*. Lokal ohne GitHub: `npm run deps:update` (nur im erlaubten SemVer-Bereich, danach `npm audit`).
- Abweichungen vom Standard (begründet als Kommentare in [`.github/dependabot.yml`](.github/dependabot.yml)): Gruppierung; zusätzliches Ökosystem `docker-compose`; **ignoriert werden Major-Updates** von `typescript` (erst wenn typescript-eslint sie unterstützt), `@types/node` und `node` (nur zusammen mit einem Wechsel der Node-LTS) sowie `postgres` (Datenformat ändert sich → geplante Migration).
- Von Hand (Dependabot sieht sie nicht): Images in den Workflows – Postgres-Service, Semgrep, gitleaks, BuildKit. Neuen `tag@sha256:…` eintragen, dann `bash scripts/check-pins.sh`.
- Umgang mit Update-PRs: siehe [SCHUTZKONZEPT](docs/SCHUTZKONZEPT.md), Abschnitt 3 (*Umgang mit Update-PRs*).

---

## Betrieb

### Health Checks
- `GET /healthz` – Prozess lebt (Liveness).
- `GET /readyz` – Datenbank erreichbar **und** Schema aktuell (Readiness). `200` = healthy, `503` = unhealthy. Ergebnis wird 1 s wiederverwendet (gleichzeitige Probes teilen sich einen DB-Check).
- Der Container hat einen `HEALTHCHECK` → `docker compose ps` zeigt `healthy`/`unhealthy`.

**Health-Check-Skript** (für Cron, Monitoring, manuell):

```bash
./scripts/healthcheck.sh [URL]          # Linux/macOS/Git-Bash
.\scripts\healthcheck.ps1 [-Url URL]     # Windows
docker compose exec app node dist/tools/healthcheck.js   # im Container
```

Alle drei liefern dieselben Meldungen: `HEALTHY: Datenbank erreichbar, Schema aktuell` (Exit 0) oder `UNHEALTHY: <Grund>` (Exit 1); die Gründe und ihre Behebung stehen unter [Troubleshooting](#troubleshooting-unhealthy-beheben) (Zuordnung im Code: [`src/tools/healthVerdict.ts`](src/tools/healthVerdict.ts), Test: `tests/unit/healthcheck.test.ts`). Beispiel: [docs/evidence/logging/healthcheck-unhealthy.txt](docs/evidence/logging/healthcheck-unhealthy.txt).

### Logs

Die App schreibt **eine JSON-Zeile pro Ereignis** auf STDOUT (und optional in `LOG_FILE`). Jedes relevante Ereignis hat ein Feld `event`:

| Event | Bedeutung |
|---|---|
| `http.request` | jede Anfrage: Methode, Pfad (ohne Query), Route, Status, Dauer, requestId, Client-IP (`ip`), bei Admin-Requests `admin` (Benutzername); Health-Probes mit `probe: true` (ok: debug, fehlgeschlagen: warn) |
| `order.created` | Bestellung: ID, Anzahl Positionen, Summe (keine Kundendaten) |
| `admin.login.succeeded` / `.failed` / `.rate_limited` | Anmeldeversuche |
| `audit` | Admin-Aktion mit `action`, vorher/nachher |
| `health.heartbeat` | alle 30 s: healthy/unhealthy + Checks; unhealthy mit Fehlercode `reason` (z.B. `ECONNREFUSED`, `TIMEOUT`, `28P01`, `MIGRATIONS_PENDING`) |
| `app.error.handled` / `app.error.unhandled` | erwartete / unerwartete Fehler (mit requestId) |
| `app.started`, `app.stopping`, `app.stopped`, `app.crash`, `app.config.invalid` | Lebenszyklus |

**Im Admin-Panel (Tab „Logs“)** zeigt die App das Ende von `LOG_FILE` (höchstens die letzten 2 MiB) in vier Listen, neueste zuerst ([`src/services/logService.ts`](src/services/logService.ts)):

| Liste | Einträge |
|---|---|
| Sicherheit | `admin.*` (Logins, Logout, Rate-Limit), `audit`, abgewiesene Anfragen mit 401/403/429 |
| Fehler | alles ab Level `error` (z.B. `app.crash`, `app.error.unhandled`, `db.pool.error`, 5xx) |
| Status | `health.heartbeat` (auch unhealthy), `app.started`/`stopping`/`stopped`, `db.migration.applied`, Health-Probes |
| Anfragen | übrige Requests und Fachereignisse (z.B. `order.created`, Validierungsfehler) |

Die Ansicht liest nur; STDOUT und damit `docker compose logs -f app` bleiben vollständig. Ohne `LOG_FILE` zeigt der Tab einen Hinweis statt Einträgen.

Jede Zeile trägt `instance` (zufällige ID je Prozessstart), damit Neustarts und mehrere Instanzen unterscheidbar sind. Personenbezogen sind nur die Client-IP (`http.request`) und Benutzernamen (Admin; bei `admin.login.failed` der eingegebene Name) – bewusst, zur Erkennung von Brute Force und für das Audit; begrenzt wird die Aufbewahrung durch die Rotation unten. Passwörter, Tokens, Cookies und Telefonnummern werden automatisch geschwärzt (`[REDACTED]`). Fehlerobjekte werden nur mit erlaubten Feldern geloggt (`type`, `message`, `stack`, `code`, pg-`severity`/`routine`, …) – z.B. nie der pg-Client samt Zugangsdaten.

**Rotation / Aufbewahrung**

- **STDOUT** (`docker compose logs`): Docker-Treiber `json-file` mit `max-size: 10m`, `max-file: 5` ⇒ höchstens ca. 50 MB je Container, Ältestes wird verworfen ([`docker-compose.yml`](docker-compose.yml)).
- **`LOG_FILE`** (Compose: `/var/log/pizza/app.log` im Volume `pizza-shop_app-logs`): Die App rotiert diese Datei **nicht selbst**, ohne Rotation wächst sie unbegrenzt. Rotation auf dem Docker-Host mit logrotate und `copytruncate` (die App läuft weiter; sie öffnet die Datei mit `O_APPEND` und schreibt nach dem Kürzen am neuen Dateiende weiter, Test: `observability.test.ts`):

```conf
# /etc/logrotate.d/pizza-shop – Pfad prüfen: docker volume inspect -f '{{ .Mountpoint }}' pizza-shop_app-logs
/var/lib/docker/volumes/pizza-shop_app-logs/_data/app.log {
  daily
  maxsize 50M
  rotate 14
  compress
  delaycompress
  missingok
  notifempty
  copytruncate
}
```

Über die Rotationsgrenze auswerten: `analyze-logs app.log.1 app.log` (mehrere Dateien, Reihenfolge egal – Einträge werden nach Zeit sortiert; `.gz`-Dateien vorher entpacken).
<!-- TODO(user): logrotate-Konfiguration einmal auf dem Docker-Host testen: sudo logrotate -d /etc/logrotate.d/pizza-shop, dann sudo logrotate -f … und prüfen, dass app.log weiter wächst -->

### Log-Auswertung (Verfügbarkeit & Fehlerquote)

```bash
docker compose logs app --no-log-prefix | docker compose exec -T app node dist/tools/analyze-logs.js -
docker compose exec app node dist/tools/analyze-logs.js /var/log/pizza/app.log
npm run analyze-logs -- logs/app.log --since 2026-11-22T00:00:00Z
npm run analyze-logs -- logs/app.log --format json
npm run analyze-logs -- logs/app.log --min-availability 99.5   # Exit 2 bei Unterschreitung -> Alerting
npm run analyze-logs -- logs/app.log --until last               # archiviertes Log: nur bis zum letzten Eintrag
```

Ergebnis: Verfügbarkeit in %, Uptime/Downtime, Heartbeat-Lücken (Prozess weg), Neustarts/Instanzen, Anzahl Requests, 5xx-Quote (ohne Health-Probes, die separat gezählt werden), Error-Events gesamt und pro Stunde, häufigste Fehler. Ausgewertet wird bis `--until` (Default: jetzt) – kommt nach dem letzten Heartbeat nichts mehr, zählt diese Zeit als Ausfall. Ungültige Optionen ⇒ Exit 64.
Beispiel: [docs/evidence/logging/demo-outage-analyse.md](docs/evidence/logging/demo-outage-analyse.md), reproduzierbar mit `./scripts/demo-outage.sh` (Compose: Fehl-Logins + Rate-Limit, Audit, DB-Ausfall, App-Kill + Neustart). Live-Demo für die Präsentation (Build + Start, Fail Fast, ESLint/Semgrep, ein Positivtest, Log-Auswertung mit Ausfall), ohne Nachweise zu überschreiben: `./scripts/praesentation.sh [build|failfast|sast|positivtest|logs]` (`--auto` ohne Pausen).

### Troubleshooting (UNHEALTHY beheben)

| Meldung | Ursache | Behebung |
|---|---|---|
| `UNHEALTHY: Anwendung unter <URL> nicht erreichbar (…)` | keine Verbindung/Timeout: Container/Prozess läuft nicht, falscher Port | `docker compose ps`; `docker compose logs app --tail 50`. Event `app.config.invalid` → `.env` korrigieren (siehe `problems`). Event `app.startup.failed` → meist DB nicht erreichbar. Dann `docker compose up -d`. |
| `UNHEALTHY: Datenbank nicht erreichbar` | `/readyz` meldet `database: down` (das Schema wird dann nicht geprüft, daher `migrations: unknown`): Postgres gestoppt, Netzwerk, falsches Passwort | `docker compose ps db`; `docker compose logs db`; `docker compose up -d db`. Passwort in `.env` und Volume müssen zusammenpassen (Ursache im Log: `health.heartbeat` → `reason`, z.B. `ECONNREFUSED` = DB läuft nicht, `ENOTFOUND` = DB-Container unter Compose gestoppt (Hostname `db` nicht auflösbar), `28P01` = Passwort falsch, `TIMEOUT` = Netzwerk/DB hängt). Die App verbindet sich automatisch neu – kein Neustart nötig. |
| `UNHEALTHY: Datenbankschema veraltet (Migrationen fehlen)` | `/readyz` meldet `migrations: pending`: Migrationen fehlen (z.B. neue Version gegen alte DB) oder Tabelle `schema_migrations` fehlt | `docker compose restart app` (Migrationen laufen beim Start) oder `npm run migrate`. |
| `UNHEALTHY: unerwartete Antwort von /readyz (HTTP <code>)` | Antwort ist nicht der erwartete Health-Report, z.B. Proxy-Fehlerseite (502/504), falsche URL, anderer Dienst auf dem Port | URL/Port prüfen; `curl -i <URL>/readyz` direkt gegen die App; Reverse-Proxy-Logs ansehen. |
| Container `unhealthy`, App antwortet aber | Health-Check-Timeout (DB sehr langsam) | `docker stats`, DB-Last prüfen; Log-Events `db.pool.error` ansehen. |
| Admin-Login immer 401 | Admin existiert schon mit altem Passwort (wird nicht überschrieben) | Passwort-Rotation: Benutzer in `admin_users` löschen und App neu starten – sie legt ihn mit dem aktuellen `ADMIN_PASSWORD` an. |
| Login 429 | Rate-Limit nach zu vielen Fehlversuchen von dieser IP | 15 min warten; Log-Event `admin.login.rate_limited` prüfen (Angriff?). Betrifft es alle Clients gleichzeitig und alle Logs zeigen dieselbe `ip`: `TRUST_PROXY` hinter dem Reverse-Proxy setzen. |

---

## Projektstruktur

```
src/
  app.ts               Express-App, Middleware-Reihenfolge, Security-Header
  server.ts            Start: Config prüfen, Migrationen, Heartbeat, Graceful Shutdown
  config.ts            Validierte Konfiguration (zod) mit sicheren Defaults
  schemas/             Eingabe-Validierung (zod, Allowlist, strict)
  services/            Fachlogik: Bestellung (Transaktion, Locks), Produkte, Auth, Krypto
  middleware/          Request-Logging, Auth/CSRF, zentrale Fehlerbehandlung
  health.ts            /healthz, /readyz, Heartbeat
  tools/               healthcheck.ts, analyze-logs.ts (+ logAnalysis.ts)
db/migrations/         SQL-Schema mit DB-Constraints
public/                Frontend (Vanilla JS, kein innerHTML, strikte CSP)
tests/                 unit/ (ohne DB), integration/ (Postgres), semgrep/ (Fixtures für die eigenen Semgrep-Regeln)
scripts/               build.sh, release-assets.sh, sast.sh, healthcheck.sh/.ps1, create-demo-branches.mjs, junit-summary.mjs, test-report.mjs,
                       demo-outage.sh (Nachweise), praesentation.sh (Live-Demo)
.semgrep/              projektspezifische SAST-Regeln (getestet per semgrep --test)
.github/               Workflows, Dependabot
docs/                  Schutzkonzept, Datenfluss, Nachweise
```
