# Präsentation – Gliederung (15–20 min)

Vertiefungen: **2 Code Security** und **4 Logging & Betrieb**. Jede Folie verweist auf den Abschnitt im [Schutzkonzept](SCHUTZKONZEPT.md); gezeigt wird nur, was im Repo nachweisbar ist.

<!-- TODO(user): Sprecher je Teil eintragen (jedes Teammitglied mindestens ein Teil), Zeiten an die Gruppengröße anpassen. -->

| # | Teil | Zeit | Sprecher | Inhalt | Live / vorbereitet |
|---|---|---|---|---|---|
| 1 | App & Angriffsfläche | 2 min | TODO | Shop ohne Konto, Tracking-Token, Admin-Panel; Diagramm aus [datenfluss.md](datenfluss.md) (TLS-Proxy → App → Postgres, Vertrauensgrenzen); Tabelle Angriffsfläche ([§0](SCHUTZKONZEPT.md#0-überblick-anwendung-und-angriffsfläche)) | Shop im Browser: Bestellung + Status |
| 2 | Überblick der 5 Felder | 2 min | TODO | Tabelle *Kriterien auf einen Blick* (§0): Stufe, erfüllte Punkte, Hauptnachweis; CI-Pipeline kurz (ci, security, release, weekly-scan) | README-Badges, Actions-Übersicht |
| 3 | Vertiefung 2a: Fail Fast & sichere Defaults | 2 min | TODO | zod `strictObject` vor jedem DB-Zugriff, Config-Prüfung (Exit 78), zentraler Error-Handler (Code + requestId, kein Stacktrace) ([§2.1/2.2](SCHUTZKONZEPT.md#21-frühe-validierung-fail-fast--statische-typprüfung)) | `curl` mit `"quantity": -1` bzw. `priceCents` ⇒ 400 (README *Ausprobieren*); `failfast.test.ts` (DB-Attrappe wird nie aufgerufen) |
| 4 | Vertiefung 2b: SAST & Secret Scanning | 3 min | TODO | ESLint, Semgrep (eigene Taint-Regel + Regeltests), CodeQL, gitleaks über die gesamte Historie; Positivtest je Scanner; echte Funde: gitleaks-Lauf 45032169672, CodeQL-Alert #1 ([§2.3](SCHUTZKONZEPT.md#23-sast--secret-scanning-automatisiert)) | live `npm run sast` (braucht Docker); Fallback: [`demo-sast-sqli-lokal.txt`](evidence/code-security/demo-sast-sqli-lokal.txt), [`demo-secret-leak-lokal.txt`](evidence/code-security/demo-secret-leak-lokal.txt) <!-- TODO(user): nach dem Push der demo/*-Branches die roten Läufe zeigen --> |
| 5 | Vertiefung 2c: Risiken | 1 min | TODO | mitigiert vs. Restrisiko (Tabelle §2): Taint nur innerhalb einer Funktion, XSS-Umwege, Logikfehler nur per Test | – |
| 6 | Vertiefung 4a: Logs & Health Checks | 2 min | TODO | pino-JSON mit `event`, `requestId`, `instance`; Redaction; `/healthz` vs. `/readyz` (1 s Cache); [§4.1–4.3](SCHUTZKONZEPT.md#41-strukturierte-maschinenlesbare-logs) | live: `docker compose stop db` ⇒ `./scripts/healthcheck.sh` ⇒ `UNHEALTHY: Datenbank nicht erreichbar` (Exit 1), `docker compose start db` ⇒ HEALTHY; Fallback: [`healthcheck-unhealthy.txt`](evidence/logging/healthcheck-unhealthy.txt) |
| 7 | Vertiefung 4b: Log-Auswertung | 2 min | TODO | Heartbeat ⇒ Verfügbarkeit, Lücken, Neustarts, Error-Events/h, 5xx-Quote; Alarm per Exit-Code ([§4.4](SCHUTZKONZEPT.md#44-log-auswertung-verfügbarkeit--fehlerquote-vertiefung)) | live: `npm run analyze-logs -- --until 2026-11-29T22:21:49Z --min-availability 99 docs/evidence/logging/demo-outage.log` ⇒ ALERT 37,15 %, Exit 2; Bericht: [`demo-outage-analyse.md`](evidence/logging/demo-outage-analyse.md) |
| 8 | Vertiefung 4c: Risiken | 1 min | TODO | Tabelle §4: Selbstsicht statt Blackbox-Check, keine zentrale Log-Ablage, IP/Benutzername im Log (Zweck + Rotation) | – |
| 9 | Felder 1, 3, 5 kurz | 2 min | TODO | Release-Workflow (Smoke-Test → Push → Trivy + SBOM auf den Digest), Pinning- und Lockfile-Check, Dependabot; 275 Tests, `demo/broken-stock` ⇒ 4 rot | [Release `v1.0.0-build.2`](https://github.com/Eebebeebe/security-by-design/releases/tag/v1.0.0-build.2), [Testbericht](evidence/testing/testbericht.md) |
| 10 | Restrisiken & nächste Schritte | 2 min | TODO | Auswahl aus [§6](SCHUTZKONZEPT.md#6-restrisiken--nächste-schritte): DAST (ZAP), Bestell-Automatisierung, stille Admin-Passwort-Rotation, SAST-Lücken, Datenfeeds (Semgrep-Regeln, Trivy-DB) | – |
| | Fragen | Rest | alle | | |

**Vorbereitung:** App per Compose starten (`docker compose up -d`, README Variante A/B) und einmal bestellen; alle Fallback-Dateien offen halten, falls Docker oder Netz ausfällt.
