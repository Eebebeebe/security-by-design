# Präsentation – Gliederung (15–20 Minuten)

Wir vertiefen die Felder **2 Code Security** und **4 Logging & Betrieb**. Jede Folie verweist auf den passenden Abschnitt im [Schutzkonzept](SCHUTZKONZEPT.md). Wir zeigen nur, was sich im Repo auch nachweisen lässt.

<!-- TODO(user): Sprecher je Teil eintragen (jedes Teammitglied mindestens ein Teil), Zeiten an die Gruppengröße anpassen. -->

| # | Teil | Zeit | Sprecher | Inhalt | Live oder vorbereitet |
|---|---|---|---|---|---|
| 1 | App und Angriffsfläche | 2 min | TODO | Shop ohne Konto, Tracking-Token, Admin-Bereich. Dazu das Diagramm aus [datenfluss.md](datenfluss.md) (TLS-Proxy → App → Postgres, Vertrauensgrenzen) und die Tabelle zur Angriffsfläche ([§0](SCHUTZKONZEPT.md#0-überblick-anwendung-und-angriffsfläche)). | `./scripts/praesentation.sh build`, dann im Browser bestellen und den Status abfragen |
| 2 | Die 5 Felder im Überblick | 2 min | TODO | Tabelle *Kriterien auf einen Blick* aus §0: Stufe, erfüllte Punkte, wichtigster Nachweis. Kurz die CI-Pipeline: ci, security, release, weekly-scan. | Badges in der README, Übersicht unter Actions |
| 3 | Vertiefung 2a: Fail Fast und sichere Defaults | 2 min | TODO | zod-`strictObject` vor jedem DB-Zugriff, Prüfung der Konfiguration (Exit 78), zentraler Error-Handler, der nur Code und requestId zurückgibt und keinen Stacktrace ([§2.1/2.2](SCHUTZKONZEPT.md#21-frühe-validierung-fail-fast-und-statische-typprüfung)). | `./scripts/praesentation.sh failfast`. Mit `curl` und `"quantity": -1` oder `priceCents` kommt 400 (README *Ausprobieren*). Dazu `failfast.test.ts`: Die DB-Attrappe wird nie aufgerufen. |
| 4 | Vertiefung 2b: SAST und Secret Scanning | 3 min | TODO | ESLint, Semgrep (eigene Taint-Regel mit Regeltests), CodeQL und gitleaks über die ganze Historie. Pro Scanner ein Positivtest. Echte Funde: gitleaks-Lauf 45032169672 und CodeQL-Alert #1 ([§2.3](SCHUTZKONZEPT.md#23-sast-und-secret-scanning-automatisiert)). | `./scripts/praesentation.sh sast positivtest`, live `npm run sast` (braucht Docker). Falls das nicht klappt: [`demo-sast-sqli-lokal.txt`](evidence/code-security/demo-sast-sqli-lokal.txt), [`demo-secret-leak-lokal.txt`](evidence/code-security/demo-secret-leak-lokal.txt) <!-- TODO(user): nach dem Push der demo/*-Branches die roten Läufe zeigen --> |
| 5 | Vertiefung 2c: Risiken | 1 min | TODO | Was abgedeckt ist und was offen bleibt (Tabelle in §2): Taint-Analyse nur innerhalb einer Funktion, Umwege bei XSS, Logikfehler findet nur ein Test. | – |
| 6 | Vertiefung 4a: Logs und Health Checks | 2 min | TODO | pino-JSON mit `event`, `requestId` und `instance`, Schwärzung, Unterschied `/healthz` und `/readyz` (1 s Cache), [§4.1–4.3](SCHUTZKONZEPT.md#41-strukturierte-maschinenlesbare-logs). | Live: `docker compose stop db`, dann meldet `./scripts/healthcheck.sh` `UNHEALTHY: Datenbank nicht erreichbar` (Exit 1). Nach `docker compose start db` wieder HEALTHY. Ersatz: [`healthcheck-unhealthy.txt`](evidence/logging/healthcheck-unhealthy.txt) |
| 7 | Vertiefung 4b: Log-Auswertung | 2 min | TODO | Aus den Heartbeats werden Verfügbarkeit, Lücken und Neustarts, dazu Error-Events pro Stunde und die 5xx-Quote. Alarm über den Exit-Code ([§4.4](SCHUTZKONZEPT.md#44-log-auswertung-verfügbarkeit-und-fehlerquote)). | `./scripts/praesentation.sh logs`. Live: `npm run analyze-logs -- --until 2026-11-30T13:18:57Z --min-availability 99 docs/evidence/logging/demo-outage.log` ergibt ALERT mit 44,23 % und Exit 2. Bericht: [`demo-outage-analyse.md`](evidence/logging/demo-outage-analyse.md) |
| 8 | Vertiefung 4c: Risiken | 1 min | TODO | Tabelle in §4: Die App beurteilt sich selbst, es gibt keinen Blick von außen und keine zentrale Log-Ablage. IP und Benutzername stehen im Log, mit Begründung und Rotation. | – |
| 9 | Felder 1, 3 und 5 kurz | 2 min | TODO | Release-Workflow (Smoke-Test, Push, dann Trivy und SBOM auf den Digest), Pinning- und Lockfile-Check, Dependabot. 275 Tests, mit `demo/broken-stock` werden 4 rot. | [Release `v1.0.0-build.2`](https://github.com/Eebebeebe/security-by-design/releases/tag/v1.0.0-build.2), [Testbericht](evidence/testing/testbericht.md) |
| 10 | Restrisiken und nächste Schritte | 2 min | TODO | Auswahl aus [§6](SCHUTZKONZEPT.md#6-restrisiken-und-nächste-schritte): DAST mit ZAP, automatisierte Bestellungen, stille Rotation des Admin-Passworts, Lücken in der SAST, Datenquellen der Tools (Semgrep-Regeln, Trivy-DB). | – |
| | Fragen | Rest | alle | | |

## Live-Demo

Das Skript [`scripts/praesentation.sh`](../scripts/praesentation.sh) hat mehrere Teile, die in der letzten Spalte den Folien zugeordnet sind:

- `build`: Image bauen, starten, HEALTHY prüfen
- `failfast`: 400 bei einer ungültigen Bestellung, Exit 78 bei unsicherer Konfiguration
- `sast`: ESLint und Semgrep, 0 Befunde
- `positivtest`: eine eingebaute SQL-Injection, Semgrep wird rot
- `logs`: frisches Log, etwas Last, 15 s DB-Ausfall, danach `analyze-logs` mit Verfügbarkeit, Uptime und Downtime, 5xx-Quote, Error-Events pro Stunde und Alarm mit Exit 2

Ohne Argument laufen alle Teile nacheinander, vor jedem Schritt wartet das Skript auf Enter. Mit `--auto` läuft es ohne Pausen durch, das dauert etwa eine Minute. Das Skript schreibt keine Nachweise, und der Positivtest läuft in einer Wegwerf-Kopie.

## Vorbereitung

- `.env` anlegen (README, Variante A oder B).
- Einmal `./scripts/praesentation.sh --auto` als Generalprobe laufen lassen. Dabei werden die Images geladen und die App gestartet.
- Alle Ersatz-Dateien geöffnet halten, falls Docker oder das Netz ausfällt.
