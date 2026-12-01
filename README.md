# Pizzeria Sicher – ein Webshop nach Security by Design

[![CI](https://github.com/Eebebeebe/security-by-design/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/Eebebeebe/security-by-design/actions/workflows/ci.yml?query=branch%3Adev)
[![Security](https://github.com/Eebebeebe/security-by-design/actions/workflows/security.yml/badge.svg?branch=dev)](https://github.com/Eebebeebe/security-by-design/actions/workflows/security.yml?query=branch%3Adev)
[![Release](https://github.com/Eebebeebe/security-by-design/actions/workflows/release.yml/badge.svg)](https://github.com/Eebebeebe/security-by-design/actions/workflows/release.yml)

Ein kleiner Pizza-Webshop mit Web-API, Website und PostgreSQL. An ihm zeigen wir, wie sich DevSecOps- und Security-by-Design-Maßnahmen in der Praxis umsetzen und nachweisen lassen. Die App ist mit Absicht überschaubar, hat aber eine echte Angriffsfläche: Benutzereingaben, Daten, die in eine Datenbank fließen, eine Bestandslogik, bei der Bestellungen gleichzeitig eintreffen können, und einen geschützten Admin-Bereich.

Weitere Dokumente:

- [Schutzkonzept](docs/SCHUTZKONZEPT.md) – das eigentliche Prüfungsdokument
- [Datenfluss und Vertrauensgrenzen](docs/datenfluss.md)
- [Nachweise](docs/evidence/README.md)
- [Gliederung der Präsentation](docs/PRAESENTATION.md)

**Schnellstart:** `cp .env.example .env` und in der `.env` die Passwörter setzen, dann `docker compose up -d` und zum Prüfen `./scripts/healthcheck.sh`. Danach läuft der Shop auf <http://localhost:3000> und der Admin-Bereich auf <http://localhost:3000/admin.html>. Das Release-Image liegt in einem noch privaten GHCR-Package. Ohne `docker login ghcr.io` also besser [selbst bauen](#variante-b-selbst-bauen). Mehr dazu unter [Installation](#installation), die API zum Ausprobieren unter [Ausprobieren per curl](#ausprobieren-per-curl).

## Team

| Name | GitHub | Schwerpunkt |
|---|---|---|
| TODO | TODO | TODO |
| TODO | TODO | TODO |
<!-- TODO(user): Namen, GitHub-Handles und Schwerpunkte (z.B. Feld 2 / Feld 4 / Präsentationsteil) eintragen; jedes Teammitglied muss einen Beitrag haben. -->

## Was die App kann

### Shop (öffentlich) – `http://localhost:3000`

- Speisekarte mit Suche und den Kategorien Pizza, Getränke und Desserts. Es erscheinen nur Produkte, die im Sortiment sind und noch Bestand haben.
- Warenkorb und Bestellung mit Lieferadresse. Preise und Summe rechnet allein der Server aus.
- Nach der Bestellung bekommt man eine Bestellnummer und einen geheimen Tracking-Code. Damit lässt sich der Status abfragen: Eingegangen, Im Ofen, Unterwegs, Geliefert.

### Admin-Bereich – `http://localhost:3000/admin.html`

- Anmeldung mit Benutzer und Passwort aus der Konfiguration. Die Sitzung läuft über ein Cookie, zu viele Fehlversuche werden gebremst.
- Sortiment: Produkte anlegen, bearbeiten, aus dem Sortiment nehmen und wieder aufnehmen.
- Bestand: auf einen Wert setzen oder anpassen, etwa +10 nach einer Lieferung. Negativ werden kann er nicht.
- Bestellungen: Liste mit Kundendaten. Der Status lässt sich nur in fester Reihenfolge ändern. Bei einer Stornierung wird der Bestand automatisch zurückgebucht.
- Jede Admin-Aktion landet im Audit-Log: wer was geändert hat, mit dem Wert vorher und nachher.
- Logs: ein Auszug aus der Logdatei des Containers, aufgeteilt in Sicherheit, Fehler, Status (z.B. Heartbeats) und Anfragen (siehe [Logs](#logs)). Das komplette Log gibt es weiterhin mit `docker compose logs -f app`.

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

Fehler haben immer dieselbe Form: `{ "error": { "code", "message", "requestId" } }`. Über die `requestId` findet man den passenden Eintrag im Log.

## Installation

### Variante A: Fertiges Image aus der Registry (empfohlen)

Bei jedem Merge auf `main` baut die Pipeline ein geprüftes Image und legt es in der GitHub Container Registry ab ([`ghcr.io/eebebeebe/pizza-shop`](https://github.com/users/Eebebeebe/packages/container/package/pizza-shop)). Man braucht dafür nur Docker mit Compose v2.

Das Package ist im Moment noch privat. Vorher ist also ein `docker login ghcr.io` mit einem Konto nötig, das Leserechte darauf hat. Ohne Zugang nimmt man Variante B.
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

Unter Windows gibt es meist kein `openssl`. Diese PowerShell-Befehle erzeugen genauso gute Zufallswerte (24 Byte, läuft in PowerShell 5.1 und 7):

```powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$b = New-Object byte[] 24; $rng.GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''  # hex -> POSTGRES_PASSWORD
$b = New-Object byte[] 24; $rng.GetBytes($b); [Convert]::ToBase64String($b)  # base64 -> ADMIN_PASSWORD
```

Es geht auch ohne `git clone`: An jedem Release hängen eine `docker-compose.yml` und eine `env.example`, in denen `APP_IMAGE` schon auf Tag und Digest dieses Releases steht. Die nötigen Befehle stehen in den Release-Notizen (beide Dateien mit `curl` laden, `.env` anlegen, `docker compose up -d --wait`). <!-- TODO(user): gilt ab dem ersten Release-Lauf nach dem Merge dieser release.yml auf main; dann Link auf /releases/latest prüfen. -->

Shop: <http://localhost:3000> · Admin: <http://localhost:3000/admin.html>

Zwei Dinge sind Absicht:

- Ohne starkes `ADMIN_PASSWORD` startet der Container nicht. In Produktion gilt das auch für das Datenbank-Passwort, der Platzhalter aus `.env.example` reicht also nicht. Die App beendet sich dann mit Exit-Code 78 und schreibt das Log-Event `app.config.invalid`.
- Das Image wird immer mit Tag und Digest angegeben, z.B. `ghcr.io/eebebeebe/pizza-shop:v1.0.0-build.2@sha256:a098…`, nie über `latest`, weil sich `latest` jederzeit ändern kann.

### Variante B: Selbst bauen

Dafür braucht man Node.js 24.22.3 mit npm (siehe `.nvmrc`) und Docker mit buildx und Compose v2. Node ist nötig, weil `build.sh` vor dem Bauen Lint, Tests und Audit laufen lässt.

```bash
cp .env.example .env              # Passwörter setzen
./scripts/build.sh                # CI-Gates ohne Integrationstests/Trivy (Node = .nvmrc, Lint, Typcheck, Unit-Tests, npm audit), dann Image
APP_IMAGE=pizza-shop:local docker compose up -d
# oder ohne build.sh, nur Compose (Override-Datei mit build:, Ergebnis pizza-shop:local):
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

Ein paar Details dazu:

- In der `docker-compose.yml` selbst steht kein `build:`. Wenn das Release-Image nicht geladen werden kann, bricht Compose deshalb ab, statt heimlich lokal zu bauen.
- `scripts/build.sh` braucht Docker mit buildx. Es bricht ab, wenn `node --version` nicht zur `.nvmrc` passt. Mit `ALLOW_NODE_MISMATCH=1` wird daraus nur eine Warnung.
- `npm audit` läuft mit denselben Optionen wie in der CI, dazu kommt `npm audit signatures`.
- `scripts/build.sh --no-checks` baut nur das Image, `--help` zeigt alle Optionen. Mit `IMAGE=…` lässt sich der Image-Name ändern. Getaggt wird das Image mit dem Git-Commit (`pizza-shop:<sha>`).

### Variante C: Lokale Entwicklung (App ohne Docker)

Hier braucht man Node.js 24.22.3 (dieselbe Version wie im Basis-Image des `Dockerfile`) und eine PostgreSQL-Datenbank.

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

Bei ungültigen Eingaben, etwa `"quantity": -1` oder einem zusätzlichen Feld `priceCents`, kommt `400 VALIDATION_FAILED` zurück. Die Datenbank wird dabei gar nicht erst angefragt.

### Konfiguration

| Variable | Default | Bedeutung |
|---|---|---|
| `DATABASE_URL` | – (Pflicht) | `postgres://user:pw@host:5432/db`. Bei `NODE_ENV=production` muss ein enthaltenes Passwort dieselben Regeln erfüllen wie `ADMIN_PASSWORD`. In `development` und `test` wird es nicht geprüft. |
| `ADMIN_PASSWORD` | – (Pflicht, stark) | Admin-Passwort für den ersten Start. Wird immer geprüft: mindestens 12 Zeichen, kein Platzhalter oder Standardwort, keine Wiederholungen oder Folgen, geschätzt mindestens 64 Bit ([`src/config.ts`](src/config.ts)). |
| `ADMIN_USERNAME` | `admin` | Admin-Benutzername |
| `PORT` | `3000` | HTTP-Port |
| `COOKIE_SECURE` | `true` | Session-Cookie nur über HTTPS. Für localhost machen Browser eine Ausnahme. |
| `TRUST_PROXY` | `false` | Welchen Proxys die App beim Header `X-Forwarded-For` glaubt. Daraus ergibt sich die Client-IP für Rate-Limits und Logs. Erlaubt sind `false`, eine Hop-Anzahl von `1` bis `5` (Compose hinter einem TLS-Proxy: `1`) oder eine kommagetrennte Liste von Proxy-IPs bzw. CIDRs. `true` wird abgelehnt, weil dann jeder seine IP fälschen könnte. |
| `SESSION_TTL_MINUTES` | `60` | Wie lange eine Admin-Sitzung gilt |
| `LOG_LEVEL` | `info` | `fatal` bis `trace` |
| `LOG_FILE` | – | Schreibt die JSON-Logs zusätzlich in diese Datei (Compose: `/var/log/pizza/app.log`) |
| `HEARTBEAT_INTERVAL_MS` | `30000` | Abstand der Health-Heartbeats im Log |
| `LOGIN_RATE_LIMIT` | `10` | Erlaubte Fehlversuche beim Login pro IP und Benutzername in 15 Minuten. Pro IP insgesamt das Fünffache. Erfolgreiche Logins zählen nicht mit. |

Die App prüft alle Variablen beim Start. Ist ein Wert ungültig, startet sie nicht (Fail Fast).

## Entwicklung und Qualitätssicherung

| Befehl | Zweck |
|---|---|
| `npm run lint` | ESLint mit `eslint-plugin-security` und XSS-Regeln für das Frontend |
| `npm run typecheck` | TypeScript im Strict-Modus prüfen |
| `npm run test:unit` | Unit-Tests, ohne Datenbank |
| `npm test` | Alle Tests. Braucht eine `DATABASE_URL`, die auf eine leere Test-Datenbank zeigt. |
| `npm run test:coverage` | Alle Tests mit Code-Abdeckung (v8) für `src/`. Der Bericht landet in `coverage/` (`index.html`, nicht im Repo). Die Mindestwerte stehen in `vitest.config.ts`, darunter schlägt der Lauf fehl. Braucht wie `npm test` eine Postgres. |
| `npm run test:report` | Tests ausführen und einen Markdown-Bericht nach `docs/evidence/testing/testbericht.md` schreiben, auch wenn Tests rot sind |
| `npm run sast` | Semgrep wie in der CI, mit dem gepinnten Image (braucht Docker). Zuerst laufen die Regeltests in `tests/semgrep/`, dann der Scan. |
| `npm run audit` | Abhängigkeiten auf bekannte Schwachstellen prüfen |
| `npm run sbom` | SBOM (CycloneDX) der Laufzeit-Abhängigkeiten erzeugen |
| `npm run deps:update` | Abhängigkeiten innerhalb des erlaubten SemVer-Bereichs aktualisieren, danach Audit |
| `npm run demo-branches` | Demo-Branches mit absichtlich eingebauten Fehlern für die Positivtests anlegen. Nur die ausgegebenen `demo/*`-Branches einzeln pushen, nie mit `--all`. `demo/secret-leak` danach wieder löschen. |

Vor jedem Commit führt ein Hook (husky) gitleaks aus, sofern installiert, außerdem ESLint und den Typcheck. Das ist nur eine Hilfe für schnelles Feedback und lässt sich mit `--no-verify` umgehen. Verbindlich ist die CI.

### CI/CD (GitHub Actions)

| Workflow | Wann | Was |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | bei PRs und Pushes auf `dev` und `demo/**` (Feature-Branches nur per PR) | Pinning- und Lockfile-Check, Lint, Typcheck, `npm audit`, Signaturen, Tests gegen Postgres, Docker-Build, Trivy (Bericht als Artefakt und in der Job-Zusammenfassung), Smoke-Test für Fail Fast |
| [`security.yml`](.github/workflows/security.yml) | bei PRs, Pushes auf `dev` und `demo/**` und einmal pro Woche | Semgrep (Regeltests und SAST, Ergebnisse als SARIF im Security-Tab), CodeQL, gitleaks (`gitleaks git`) über die gesamte Historie aller Branches |
| [`release.yml`](.github/workflows/release.yml) | bei Push oder Merge auf `main` (manuell nur auf `main`) | Alle Prüfungen aus CI und Security, dann Image bauen und mit Postgres testen (`compose up --wait` und `healthcheck.sh`). Danach wird das Image nur mit dem SHA-Tag gepusht. Trivy und SBOM laufen auf genau diesem Digest, erst dann folgen die Tags `vX-build.N` und `latest` und das GitHub-Release mit SBOM, Scan-Bericht, `docker-compose.yml` und `env.example`. Jeder Job hat nur die Rechte, die er braucht. |
| [`weekly-scan.yml`](.github/workflows/weekly-scan.yml) | wöchentlich und manuell | `npm audit` auf `main` und Trivy auf das Image des neuesten Releases. So fallen neue Schwachstellen auch dann auf, wenn sich am Code nichts ändert. |
| [`dependabot.yml`](.github/dependabot.yml) | wöchentlich und auf Abruf | Update-PRs für npm, das Node-Basis-Image, Postgres in Compose und die Actions |

Wir empfehlen, `main` per Branch Protection zu schützen: Änderungen nur per PR, und diese Jobs müssen grün sein: *Lint, Typecheck, Dependency-Audit*, *Anwendungstests (Postgres)*, *Docker-Build + Image-Scan (Trivy)*, *SAST (Semgrep)*, *SAST (CodeQL, Datenfluss-Analyse)* und *Secret Scanning (gitleaks, gesamte Historie)*. Dazu kommt eine `code_scanning`-Regel, die bei CodeQL-Funden ab *High* blockiert.
<!-- TODO(user): Ruleset `main-block` (ID 27843502) entsprechend konfigurieren; erst danach als umgesetzt dokumentieren. -->

### Abhängigkeiten aktualisieren (Dependabot)

- Jeden Montag öffnet Dependabot PRs gegen `main`. Dev-Tools aus npm und die Actions kommen gesammelt, Laufzeit-Pakete einzeln. Alle PRs laufen durch dieselben Prüfungen wie normaler Code.
- Auf Abruf geht es über GitHub: *Insights*, *Dependency graph*, *Dependabot* und dann beim jeweiligen Ökosystem *Last checked … → Check for updates*. Ohne GitHub geht es lokal mit `npm run deps:update`. Das aktualisiert nur im erlaubten SemVer-Bereich und ruft danach `npm audit` auf.
- Wo wir vom Standard abweichen, steht mit Begründung als Kommentar in [`.github/dependabot.yml`](.github/dependabot.yml): die Gruppierung, das zusätzliche Ökosystem `docker-compose` und die ignorierten Major-Updates. Das betrifft `typescript` (erst, wenn typescript-eslint die neue Version kann), `@types/node` und `node` (nur zusammen mit einem Wechsel der Node-LTS) und `postgres` (das Datenformat ändert sich, das braucht eine geplante Migration).
- Die Images in den Workflows sieht Dependabot nicht, also den Postgres-Service, Semgrep, gitleaks und BuildKit. Die tragen wir von Hand nach: neuen `tag@sha256:…` eintragen und `bash scripts/check-pins.sh` laufen lassen.
- Wie wir mit Update-PRs umgehen, steht im [Schutzkonzept](docs/SCHUTZKONZEPT.md) in Abschnitt 3 unter *Umgang mit Update-PRs*.

## Betrieb

### Health Checks

- `GET /healthz` sagt nur, ob der Prozess lebt (Liveness).
- `GET /readyz` prüft, ob die Datenbank erreichbar und das Schema aktuell ist (Readiness). Antwort `200` heißt healthy, `503` unhealthy. Das Ergebnis wird eine Sekunde lang wiederverwendet, damit gleichzeitige Abfragen nur einen DB-Check auslösen.
- Der Container hat einen `HEALTHCHECK`, daher zeigt `docker compose ps` direkt `healthy` oder `unhealthy`.

Für Cron, Monitoring oder zum Nachsehen von Hand gibt es ein Health-Check-Skript:

```bash
./scripts/healthcheck.sh [URL]          # Linux/macOS/Git-Bash
.\scripts\healthcheck.ps1 [-Url URL]     # Windows
docker compose exec app node dist/tools/healthcheck.js   # im Container
```

Alle drei Varianten geben dieselben Meldungen aus: `HEALTHY: Datenbank erreichbar, Schema aktuell` mit Exit-Code 0 oder `UNHEALTHY: <Grund>` mit Exit-Code 1. Was die Gründe bedeuten und wie man sie behebt, steht unter [Troubleshooting](#troubleshooting-unhealthy-beheben). Die Zuordnung im Code liegt in [`src/tools/healthVerdict.ts`](src/tools/healthVerdict.ts), getestet in `tests/unit/healthcheck.test.ts`. Ein Beispiel zeigt [docs/evidence/logging/healthcheck-unhealthy.txt](docs/evidence/logging/healthcheck-unhealthy.txt).

### Logs

Die App schreibt für jedes Ereignis eine JSON-Zeile auf STDOUT und, wenn gesetzt, zusätzlich in `LOG_FILE`. Jedes relevante Ereignis hat ein Feld `event`:

| Event | Bedeutung |
|---|---|
| `http.request` | jede Anfrage mit Methode, Pfad (ohne Query), Route, Status, Dauer, requestId und Client-IP (`ip`). Bei Admin-Requests steht der Benutzername in `admin`. Health-Probes haben `probe: true` und werden als debug geloggt, wenn sie fehlschlagen als warn. |
| `order.created` | Bestellung mit ID, Anzahl der Positionen und Summe, ohne Kundendaten |
| `admin.login.succeeded` / `.failed` / `.rate_limited` | Anmeldeversuche |
| `audit` | Admin-Aktion mit `action` und dem Zustand vorher und nachher |
| `health.heartbeat` | alle 30 Sekunden healthy oder unhealthy mit den Einzel-Checks. Bei unhealthy steht der Fehlercode in `reason`, z.B. `ECONNREFUSED`, `TIMEOUT`, `28P01` oder `MIGRATIONS_PENDING`. |
| `app.error.handled` / `app.error.unhandled` | erwartete und unerwartete Fehler, jeweils mit requestId |
| `app.started`, `app.stopping`, `app.stopped`, `app.crash`, `app.config.invalid` | Lebenszyklus der App |

Im Admin-Bereich zeigt der Tab „Logs“ das Ende von `LOG_FILE`, höchstens die letzten 2 MiB, in vier Listen mit den neuesten Einträgen oben ([`src/services/logService.ts`](src/services/logService.ts)):

| Liste | Einträge |
|---|---|
| Sicherheit | `admin.*` (Logins, Logout, Rate-Limit), `audit`, abgewiesene Anfragen mit 401/403/429 |
| Fehler | alles ab Level `error` (z.B. `app.crash`, `app.error.unhandled`, `db.pool.error`, 5xx) |
| Status | `health.heartbeat` (auch unhealthy), `app.started`/`stopping`/`stopped`, `db.migration.applied`, Health-Probes |
| Anfragen | übrige Requests und Fachereignisse (z.B. `order.created`, Validierungsfehler) |

Der Tab liest nur. STDOUT und damit `docker compose logs -f app` bleiben vollständig. Ist kein `LOG_FILE` gesetzt, zeigt der Tab statt Einträgen einen Hinweis.

Jede Zeile enthält `instance`, eine zufällige ID pro Prozessstart. Daran erkennt man Neustarts und kann mehrere Instanzen auseinanderhalten.

An personenbezogenen Daten stehen nur zwei Dinge im Log: die Client-IP bei `http.request` und Benutzernamen im Admin-Bereich, bei `admin.login.failed` also auch der eingegebene Name. Das brauchen wir, um Brute-Force-Versuche zu erkennen und für das Audit. Wie lange die Daten bleiben, regelt die Rotation weiter unten. Passwörter, Tokens, Cookies und Telefonnummern werden automatisch durch `[REDACTED]` ersetzt. Von Fehlerobjekten loggen wir nur ausgewählte Felder (`type`, `message`, `stack`, `code`, bei Postgres `severity` und `routine` usw.). Der pg-Client mit seinen Zugangsdaten landet so nie im Log.

**Rotation und Aufbewahrung**

- **STDOUT** (`docker compose logs`): Der Docker-Treiber `json-file` ist auf `max-size: 10m` und `max-file: 5` eingestellt. Pro Container bleiben also höchstens etwa 50 MB, das Älteste fällt weg ([`docker-compose.yml`](docker-compose.yml)).
- **`LOG_FILE`** (in Compose `/var/log/pizza/app.log` im Volume `pizza-shop_app-logs`): Diese Datei rotiert die App nicht selbst. Ohne Rotation wächst sie immer weiter. Wir rotieren sie auf dem Docker-Host mit logrotate und `copytruncate`. Die App läuft dabei einfach weiter: Sie öffnet die Datei mit `O_APPEND` und schreibt nach dem Kürzen am neuen Ende weiter. Das deckt `observability.test.ts` ab.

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

Wer über die Rotationsgrenze hinweg auswerten will, gibt mehrere Dateien an: `analyze-logs app.log.1 app.log`. Die Reihenfolge ist egal, weil die Einträge nach Zeit sortiert werden. `.gz`-Dateien muss man vorher entpacken.
<!-- TODO(user): logrotate-Konfiguration einmal auf dem Docker-Host testen: sudo logrotate -d /etc/logrotate.d/pizza-shop, dann sudo logrotate -f … und prüfen, dass app.log weiter wächst -->

### Log-Auswertung (Verfügbarkeit und Fehlerquote)

```bash
docker compose logs app --no-log-prefix | docker compose exec -T app node dist/tools/analyze-logs.js -
docker compose exec app node dist/tools/analyze-logs.js /var/log/pizza/app.log
npm run analyze-logs -- logs/app.log --since 2026-11-22T00:00:00Z
npm run analyze-logs -- logs/app.log --format json
npm run analyze-logs -- logs/app.log --min-availability 99.5   # Exit 2 bei Unterschreitung -> Alerting
npm run analyze-logs -- logs/app.log --until last               # archiviertes Log: nur bis zum letzten Eintrag
```

Die Auswertung liefert:

- Verfügbarkeit in Prozent, Uptime und Downtime
- Lücken in den Heartbeats (dann war der Prozess weg), Neustarts und Anzahl der Instanzen
- Anzahl der Requests und den Anteil an 5xx-Antworten. Health-Probes zählen dabei nicht mit, sie werden getrennt ausgewiesen.
- Error-Events insgesamt und pro Stunde und die häufigsten Fehler

Ausgewertet wird bis `--until`, standardmäßig bis jetzt. Kommt nach dem letzten Heartbeat nichts mehr, zählt diese Zeit als Ausfall. Bei ungültigen Optionen endet das Tool mit Exit-Code 64.

Ein Beispiel ist [docs/evidence/logging/demo-outage-analyse.md](docs/evidence/logging/demo-outage-analyse.md). Es lässt sich mit `./scripts/demo-outage.sh` nachstellen: Das Skript erzeugt unter Compose Fehl-Logins bis zum Rate-Limit, eine Audit-Aktion, einen DB-Ausfall und einen Absturz der App mit Neustart.

Für die Präsentation gibt es eine Live-Demo, die keine Nachweise überschreibt: `./scripts/praesentation.sh [build|failfast|sast|positivtest|logs]` (mit `--auto` ohne Pausen). Sie zeigt Build und Start, Fail Fast, ESLint und Semgrep, einen Positivtest und die Log-Auswertung mit Ausfall.

### Troubleshooting (UNHEALTHY beheben)

| Meldung | Ursache | Behebung |
|---|---|---|
| `UNHEALTHY: Anwendung unter <URL> nicht erreichbar (…)` | Keine Verbindung oder Timeout: Container bzw. Prozess läuft nicht oder der Port stimmt nicht. | `docker compose ps` und `docker compose logs app --tail 50` ansehen. Steht dort `app.config.invalid`, die `.env` korrigieren (Details unter `problems`). Bei `app.startup.failed` ist meist die DB nicht erreichbar. Danach `docker compose up -d`. |
| `UNHEALTHY: Datenbank nicht erreichbar` | `/readyz` meldet `database: down`. Das Schema wird dann nicht geprüft, deshalb steht dort `migrations: unknown`. Mögliche Gründe: Postgres ist gestoppt, das Netzwerk hakt oder das Passwort ist falsch. | `docker compose ps db`, `docker compose logs db`, `docker compose up -d db`. Das Passwort in `.env` muss zu dem im Volume passen. Den genauen Grund zeigt `reason` im Event `health.heartbeat`: `ECONNREFUSED` heißt, die DB läuft nicht. `ENOTFOUND` heißt, der DB-Container ist unter Compose gestoppt und der Hostname `db` lässt sich nicht auflösen. `28P01` ist ein falsches Passwort, `TIMEOUT` ein hängendes Netzwerk oder eine hängende DB. Die App verbindet sich von selbst neu, ein Neustart ist nicht nötig. |
| `UNHEALTHY: Datenbankschema veraltet (Migrationen fehlen)` | `/readyz` meldet `migrations: pending`. Es fehlen Migrationen, etwa weil eine neue Version auf eine alte DB trifft, oder die Tabelle `schema_migrations` fehlt. | `docker compose restart app` (die Migrationen laufen beim Start) oder `npm run migrate`. |
| `UNHEALTHY: unerwartete Antwort von /readyz (HTTP <code>)` | Die Antwort ist kein Health-Report, z.B. eine Fehlerseite des Proxys (502/504), eine falsche URL oder ein anderer Dienst auf dem Port. | URL und Port prüfen, mit `curl -i <URL>/readyz` direkt die App fragen, Logs des Reverse-Proxys ansehen. |
| Container `unhealthy`, App antwortet aber | Der Health-Check läuft in einen Timeout, weil die DB sehr langsam ist. | Mit `docker stats` die Last der DB prüfen und nach Log-Events `db.pool.error` suchen. |
| Admin-Login immer 401 | Der Admin existiert schon mit einem alten Passwort. Das wird beim Start nicht überschrieben. | Zum Wechseln des Passworts den Benutzer in `admin_users` löschen und die App neu starten. Sie legt ihn dann mit dem aktuellen `ADMIN_PASSWORD` neu an. |
| Login 429 | Von dieser IP kamen zu viele Fehlversuche (Rate-Limit). | 15 Minuten warten und das Log-Event `admin.login.rate_limited` prüfen, vielleicht ist es ein Angriff. Trifft es alle Clients gleichzeitig und zeigen alle Logs dieselbe `ip`, muss hinter dem Reverse-Proxy `TRUST_PROXY` gesetzt werden. |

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
