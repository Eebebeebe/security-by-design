# Nachweise

Hier liegen die Belege zum [Schutzkonzept](../SCHUTZKONZEPT.md), sortiert nach den fünf Feldern. Dateien mit `-lokal` im Namen sind auf einem Entwicklungsrechner entstanden, nicht in der CI.

| Feld | Nachweis | Was er zeigt |
|---|---|---|
| 1 Build | [Release-Lauf 45052417206](https://github.com/Eebebeebe/security-by-design/actions/runs/45052417206), daraus [Release `v1.0.0-build.2`](https://github.com/Eebebeebe/security-by-design/releases/tag/v1.0.0-build.2) und das Image [`ghcr.io/eebebeebe/pizza-shop`](https://github.com/users/Eebebeebe/packages/container/package/pizza-shop) | `main` wird automatisch veröffentlicht. Das Package ist noch privat, siehe Schutzkonzept Abschnitt 1. |
| 2 Code Security | [code-security/semgrep-positivtest-lokal.txt](code-security/semgrep-positivtest-lokal.txt) | Positivtests für Semgrep und ESLint |
| 2 Code Security | [code-security/semgrep-regeltests-lokal.txt](code-security/semgrep-regeltests-lokal.txt) | `semgrep --test` für unsere eigenen Regeln (läuft auch in der CI). Gegenprobe: Den Code aus `demo/sast-sqli` findet die Taint-Regel. |
| 2 Code Security | [code-security/gitleaks-regeln-lokal.txt](code-security/gitleaks-regeln-lokal.txt) | Unsere gitleaks-Regeln finden Passwörter in Postgres-URLs, `*PASS*`-Werte und `${VAR:-default}`. Repo und Historie sind sauber. Gleiche Version wie in der CI. |
| 2 Code Security | [code-security/demo-sast-sqli-lokal.txt](code-security/demo-sast-sqli-lokal.txt) | Branch `demo/sast-sqli`: Semgrep schlägt mit `pizza-sql-string-concat` an ❌ |
| 2 Code Security | [code-security/demo-codeql-sqli-lokal.txt](code-security/demo-codeql-sqli-lokal.txt) | Branch `demo/codeql-sqli` (`req.query` → `pool.query`): ESLint und Typcheck bleiben grün, Semgrep schlägt an ❌. CodeQL läuft nur auf GitHub. |
| 2 Code Security | [code-security/demo-xss-frontend-lokal.txt](code-security/demo-xss-frontend-lokal.txt) | Branch `demo/xss-frontend`: ESLint ❌ und Semgrep ❌ |
| 2 Code Security | [code-security/demo-secret-leak-lokal.txt](code-security/demo-secret-leak-lokal.txt) | Branch `demo/secret-leak`: gitleaks findet `pizza-password-env` und `github-pat` ❌ |
| 2 Code Security | [CodeQL-Alert #1](https://github.com/Eebebeebe/security-by-design/security/code-scanning/1) | Echter Fund in der CI: `js/incomplete-sanitization` (High) in `scripts/junit-summary.mjs`, aufgetaucht im [Security-Lauf 46166429416](https://github.com/Eebebeebe/security-by-design/actions/runs/46166429416). Behoben, mit Regressionstest in `tests/unit/junitSummary.test.ts`. Der Alert schließt sich nach dem Push (siehe Schutzkonzept 2.3). <!-- TODO(user): nach dem Push Status "fixed" prüfen und Fix-Commit eintragen --> |
| 2 Code Security | [CodeQL-Alert #2](https://github.com/Eebebeebe/security-by-design/security/code-scanning/2) | Fehlalarm `js/insufficient-password-hash`: Die Quelle war nur Testcode. Wir haben ihn geprüft und mit `paths-ignore: tests/` erledigt (siehe Schutzkonzept 2.3). |
| 2 Code Security | [Security-Lauf 45032169672](https://github.com/Eebebeebe/security-by-design/actions/runs/45032169672) | Echter Fund in der CI: gitleaks meldet `leaks found: 3`. Geprüft und über [`.gitleaksignore`](../../.gitleaksignore) behandelt (siehe Schutzkonzept 2.3). |
| 2 Code Security | CI-Läufe der `demo/*`-Branches | <!-- TODO(user): Demo-Branches pushen (nur per Namen, nie --all) und hier die URLs der roten Läufe bzw. des CodeQL-Alerts eintragen --> noch nicht gepusht |
| 2 Code Security | [`tests/unit/failfast.test.ts`](../../tests/unit/failfast.test.ts) | Positivtest für Fail Fast, läuft in jeder CI |
| 3 Supply Chain | [`sbom.cdx.json`](https://github.com/Eebebeebe/security-by-design/releases/download/v1.0.0-build.2/sbom.cdx.json), [`trivy-report.txt`](https://github.com/Eebebeebe/security-by-design/releases/download/v1.0.0-build.2/trivy-report.txt) | SBOM und Image-Scan am Release `v1.0.0-build.2` |
| 3 Supply Chain | [supply-chain/lockfile-check-positivtest-lokal.txt](supply-chain/lockfile-check-positivtest-lokal.txt) | Der Lockfile-Check schlägt an, wenn `integrity` oder `resolved` fehlt. |
| 3 Supply Chain | [supply-chain/pinning-check-positivtest-lokal.txt](supply-chain/pinning-check-positivtest-lokal.txt) | Der Pinning-Check schlägt an, etwa bei einer Action ohne SHA, einem Image ohne Digest oder wenn `.nvmrc` nicht zum Dockerfile passt. |
| 3 Supply Chain | [supply-chain/demo-vulnerable-dependency-lokal.txt](supply-chain/demo-vulnerable-dependency-lokal.txt) | Branch `demo/vulnerable-dependency`: `npm audit` schlägt an ❌ (lodash 4.17.20, high), der Lockfile-Check bleibt grün. |
| 3 Supply Chain | [supply-chain/demo-trivy-secret-lokal.txt](supply-chain/demo-trivy-secret-lokal.txt) | Branch `demo/trivy-secret`: Das Token steckt nur im Image. gitleaks und Semgrep bleiben deshalb grün, Trivy meldet `github-pat` als CRITICAL ❌. Lokal ohne Docker, das Dateisystem des Images wurde nachgestellt. <!-- TODO(user): Link zum roten CI-Job "Docker-Build + Image-Scan (Trivy)" ergänzen --> |
| 4 Logging & Betrieb | [logging/demo-outage.log](logging/demo-outage.log) | Echtes JSON-Log des App-Containers (`docker compose logs`) mit Bestellung, Audit, Fehl-Logins bis zum Rate-Limit, DB-Ausfall, Absturz und Neustart der App und Stopp |
| 4 Logging & Betrieb | [logging/demo-outage-ablauf.txt](logging/demo-outage-ablauf.txt) | Ablauf mit Zeitstempeln, gleiche Schritte wie in `scripts/demo-outage.sh` |
| 4 Logging & Betrieb | [logging/demo-outage-analyse.md](logging/demo-outage-analyse.md) | Auswertung: Verfügbarkeit 44,23 %, 2 Lücken, 1 Neustart mit 2 Instanzen, 6 Error-Events, Health-Probes getrennt gezählt |
| 4 Logging & Betrieb | [logging/demo-outage-alert.txt](logging/demo-outage-alert.txt) | Mit `--min-availability 99` gibt es ALERT und Exit 2. |
| 4 Logging & Betrieb | [logging/healthcheck-healthy.txt](logging/healthcheck-healthy.txt), [logging/healthcheck-unhealthy.txt](logging/healthcheck-unhealthy.txt) | Health-Check mit `healthcheck.sh` und der TS-Variante: einmal HEALTHY, einmal UNHEALTHY mit gleicher Meldung bei fehlender Migration, DB-Ausfall und beendeter App (Exit 1) |
| 4 Logging & Betrieb | [logging/healthcheck-compose.txt](logging/healthcheck-compose.txt) | Health-Check unter Compose, per Skript und mit `node dist/tools/healthcheck.js` im Container: gesund, DB gestoppt, App per SIGKILL beendet |
| 4 Logging & Betrieb | [logging/healthcheck-docker-ps.txt](logging/healthcheck-docker-ps.txt) | Docker-`HEALTHCHECK`: `docker compose ps` zeigt healthy, nach dem Stoppen der DB unhealthy, danach wieder healthy. |
| 5 Testing | [CI-Lauf 46167550641](https://github.com/Eebebeebe/security-by-design/actions/runs/46167550641) | Tests gegen Postgres in der CI (`dev` @ `2cdd21c`, Stand vor den aktuellen Änderungen), JUnit-Artefakt `test-results` |
| 5 Testing | [testing/testbericht.md](testing/testbericht.md) | Lesbarer Testbericht: 275 von 275, lokal gegen Postgres 17, mit Commit und Zeitpunkt |
| 5 Testing | [testing/mutationsprobe-lokal.txt](testing/mutationsprobe-lokal.txt) | Absichtlich eingebaute Sicherheitsfehler werden von den Unit-Tests erkannt. |
| 5 Testing | [testing/positivtest-broken-stock-lokal.txt](testing/positivtest-broken-stock-lokal.txt) | Branch `demo/broken-stock`: Bei einer fehlerhaften Änderung schlagen die Tests fehl (ganze Suite, 4 Tests rot). |

Die Seiten der CodeQL-Alerts im Security-Tab sieht man nur, wenn man bei GitHub angemeldet ist, sonst kommt 404. Die verlinkten Actions-Läufe sind öffentlich. <!-- TODO(user): prüfen, dass der Dozent die Alert-Seiten öffnen kann (Repo-Zugriff), sonst Screenshot/JSON-Export unter code-security/ ablegen -->

## Nachweise aktualisieren

- Testbericht: `DATABASE_URL=… npm run test:report`. Braucht Postgres für die Integrationstests.
- Logging-Demo mit Compose: `./scripts/demo-outage.sh`. Das schreibt `logging/demo-outage*` und `logging/healthcheck-compose.txt` neu.
- Nur die Auswertung: `npm run analyze-logs -- --until <ISO-Zeit> <log> > logging/….md`
- Positivtests in der CI: `npm run demo-branches` und dann nur die genannten `demo/*`-Branches pushen. Die lokalen Nachweise `demo-*-lokal.txt` stammen aus einem Wegwerf-Klon.
- Semgrep: `npm run sast` führt die Regeltests und den Scan aus.
