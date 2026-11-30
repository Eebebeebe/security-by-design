#!/usr/bin/env bash
# Live-Demo für die Präsentation (schreibt nichts nach docs/evidence/).
#
#   ./scripts/praesentation.sh                  alle Teile, mit Pause (Enter) vor jedem Schritt
#   ./scripts/praesentation.sh sast positivtest nur diese Teile
#   ./scripts/praesentation.sh --auto           ohne Pausen (Generalprobe)
#
# Teile:  build        Image bauen, mit Postgres starten, HEALTHY           (Folie 1, Schutzkonzept §1)
#         failfast     ungültige Eingabe ⇒ 400, unsichere Konfiguration ⇒ 78 (Folie 3, §2.1)
#         sast         ESLint + Semgrep auf dem echten Code ⇒ 0 Befunde     (Folie 4, §2.3)
#         positivtest  SQL-Injection in einer Wegwerf-Kopie ⇒ Semgrep rot   (Folie 4, §2.3)
#         logs         Uptime + Fehlerquote aus den Logs, Alarm per Exit-Code (Folie 7, §4.4)
#                      (frisches Log, Last, 15 s DB-Ausfall, dann analyze-logs; ca. 45 s)
#
# Voraussetzungen: Docker (Compose), Node + npm ci, curl, .env mit ADMIN_PASSWORD (Vorlage .env.example).
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

ALL_PARTS=(build failfast sast positivtest logs)
PAUSE=1
PARTS=()
for arg in "$@"; do
  case "$arg" in
    --auto) PAUSE=0 ;;
    -h | --help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *)
      if [[ " ${ALL_PARTS[*]} " == *" $arg "* ]]; then PARTS+=("$arg")
      else echo "Unbekannter Teil: $arg (verfügbar: ${ALL_PARTS[*]})" >&2; exit 64; fi ;;
  esac
done
[ "${#PARTS[@]}" -gt 0 ] || PARTS=("${ALL_PARTS[@]}")

if [ -t 1 ]; then
  B=$'\033[1m' DIM=$'\033[2m' RED=$'\033[31m' GRN=$'\033[32m' CYN=$'\033[36m' MAG=$'\033[35m' R=$'\033[0m'
else
  B='' DIM='' RED='' GRN='' CYN='' MAG='' R=''
fi
part()  { printf '\n%s%s════ %s ════%s\n' "$B" "$MAG" "$*" "$R"; }
step()  { printf '\n%s▶ %s%s\n' "$B" "$*" "$R"; }
cmd()   { printf '%s$ %s%s\n' "$CYN" "$*" "$R"; }
ok()    { printf '%s  ✔ %s%s\n' "$GRN" "$*" "$R"; }
bad()   { printf '%s  ✘ %s%s\n' "$RED" "$*" "$R"; }
pause() { [ "$PAUSE" = 1 ] && [ -t 0 ] && { printf '%s  [Enter]%s' "$DIM" "$R"; read -r _; }; return 0; }
indent() { sed 's/^/    /'; }
check() { if [ "$2" = "$1" ]; then ok "$3"; else bad "Ergebnis $2, erwartet $1 – $3"; fi; }
json() {
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.stringify(JSON.parse(s),null,2))}catch{process.stdout.write(s)}})'
}

[ -f .env ] || { echo "Fehlt: .env (Vorlage .env.example)" >&2; exit 1; }
PORT="$(grep -E '^PORT=' .env | tail -n1 | cut -d= -f2-)"
BASE="http://127.0.0.1:${PORT:-3000}"
SEMGREP_IMAGE="$(grep -oE 'semgrep/semgrep:[^[:space:]]+@sha256:[0-9a-f]{64}' .github/workflows/security.yml | head -n1)"
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.build.yml)
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# ---------------------------------------------------------------------------------------------------
part_build() {
  part "Build & Start: Image aus dem Quellcode bauen und mit Postgres starten"
  step "Image bauen (Multi-Stage, npm ci nach Lockfile, läuft als non-root) und starten"
  cmd "docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build --wait"
  "${COMPOSE[@]}" up -d --build --wait >"$TMP/build.txt" 2>&1
  local rc=$?
  grep -E 'naming to|Built|Healthy|ERROR|error' "$TMP/build.txt" | sed -E 's/^ +//' | indent
  check 0 "$rc" "gebaut und gestartet"
  pause
  step "Läuft es? Container-Status und separates Health-Check-Skript"
  cmd "docker compose ps"
  "${COMPOSE[@]}" ps --format '{{.Service}}  {{.Image}}  {{.Status}}' | cut -c1-110 | indent
  cmd "./scripts/healthcheck.sh $BASE"
  ./scripts/healthcheck.sh "$BASE" | indent
  check 0 "${PIPESTATUS[0]}" "HEALTHY – Shop auf $BASE, Admin auf $BASE/admin.html"
  pause
}

# ---------------------------------------------------------------------------------------------------
part_failfast() {
  part "Fail Fast (Schutzkonzept §2.1)"
  step "Ungültige Bestellung (negative Menge) ⇒ 400, bevor die Datenbank angefasst wird"
  cmd "curl -X POST $BASE/api/orders -d '{\"items\":[{\"productId\":1,\"quantity\":-1}],\"customer\":{…}}'"
  local status
  status="$(curl -sS -o "$TMP/body" -w '%{http_code}' -H 'Content-Type: application/json' -X POST "$BASE/api/orders" \
    -d '{"items":[{"productId":1,"quantity":-1}],"customer":{"name":"Max Muster","street":"Hauptstr. 1","zip":"12345","city":"Berlin","phone":"+49 30 123456"}}')"
  printf '  HTTP %s%s%s\n' "$B" "$status" "$R"
  json <"$TMP/body" | indent
  check 400 "$status" "zod-Schema lehnt ab, kein DB-Zugriff"
  pause
  step "Unsichere Konfiguration ⇒ der Container startet gar nicht erst (Exit 78)"
  local img; img="$(docker inspect "$("${COMPOSE[@]}" ps -q app)" --format '{{.Config.Image}}' 2>/dev/null)"
  cmd "docker run --rm -e DATABASE_URL=postgres://x:y@localhost/z ${img:-pizza-shop:local}   (ohne ADMIN_PASSWORD)"
  docker run --rm -e DATABASE_URL=postgres://x:y@localhost/z "${img:-pizza-shop:local}" 2>&1 | json | indent
  check 78 "${PIPESTATUS[0]}" "Start verweigert, Grund im Log"
  pause
}

# ---------------------------------------------------------------------------------------------------
part_sast() {
  part "Statische Code-Analyse (Schutzkonzept §2.3)"
  step "ESLint mit eslint-plugin-security und typescript-eslint strict-type-checked"
  cmd "npm run lint"
  npm run --silent lint >"$TMP/lint.txt" 2>&1
  local rc=$?
  tail -n 5 "$TMP/lint.txt" | indent
  check 0 "$rc" "keine Befunde"
  pause
  step "Semgrep: erst die Regeltests der eigenen Regeln, dann Registry- und eigene Regeln (gepinntes Image wie im CI)"
  cmd "npm run sast"
  npm run --silent sast >"$TMP/sast.txt" 2>&1
  rc=$?
  rm -f semgrep.sarif
  grep -E '==>|All tests passed|failed|Ran [0-9]+ rules' "$TMP/sast.txt" | indent
  check 0 "$rc" "Regeltests grün, 0 Befunde"
  pause
}

# ---------------------------------------------------------------------------------------------------
part_positivtest() {
  part "Positivtest: Semgrep erkennt eine eingebaute SQL-Injection"
  step "Kopie des aktuellen Commits, darin SQL per String-Verkettung (wie Branch demo/sast-sqli)"
  local copy="$TMP/kopie"
  mkdir -p "$copy" && git archive HEAD | tar -x -C "$copy"
  node -e 'const fs=require("fs");const f=process.argv[1];const a="  async getPublic(id: number): Promise<Product> {";
    const t=fs.readFileSync(f,"utf8");if(!t.includes(a)){console.error("Suchtext nicht gefunden");process.exit(1)}
    fs.writeFileSync(f,t.replace(a,"  async searchUnsafe(term: string): Promise<Product[]> {\n    const { rows } = await this.pool.query<Product>(\"SELECT * FROM products WHERE name = '"'"'\" + term + \"'"'"'\");\n    return rows;\n  }\n\n"+a))' \
    "$copy/src/services/productService.ts" || return
  cmd "eingefügt in src/services/productService.ts:"
  grep -n -A3 'searchUnsafe' "$copy/src/services/productService.ts" | indent
  pause
  cmd "semgrep scan --config .semgrep/project-rules.yml --error src/services/productService.ts"
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$copy:/src:ro" -w /src "$SEMGREP_IMAGE" \
    semgrep scan --metrics=off --disable-version-check --config .semgrep/project-rules.yml --error --quiet \
    src/services/productService.ts >"$TMP/pos.txt" 2>&1
  local rc=$?
  grep -E 'pizza-|┆' "$TMP/pos.txt" | head -n 6 | indent
  check 1 "$rc" "Semgrep schlägt an (im CI wäre der Lauf rot) – das Repo selbst bleibt unverändert"
  pause
}

# ---------------------------------------------------------------------------------------------------
part_logs() {
  part "Log-Auswertung: Uptime und Fehlerquote aus den Logs (Schutzkonzept §4.4)"
  local c codes rc
  step "Frisches Log: App neu starten, Heartbeat alle 5 s (im Betrieb 30 s)"
  cmd "HEARTBEAT_INTERVAL_MS=5000 docker compose up -d --wait --force-recreate app"
  HEARTBEAT_INTERVAL_MS=5000 "${COMPOSE[@]}" up -d --wait --force-recreate app >/dev/null 2>&1
  check 0 "$?" "App läuft, jede Zeile im Log trägt event, time und instance"
  sleep 5
  step "Normaler Betrieb: 10 gültige und 5 ungültige Anfragen"
  codes=""
  for _ in $(seq 1 10); do codes+="$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/api/products") "; done
  for _ in $(seq 1 5); do
    codes+="$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -X POST "$BASE/api/orders" -d '{}') "
  done
  printf '    %s
' "$codes"
  pause
  step "Störung: Datenbank 15 s weg – Kunden bekommen 500, der Heartbeat meldet unhealthy"
  cmd "docker compose stop db"
  docker compose stop db >/dev/null 2>&1
  codes=""
  for _ in 1 2 3; do
    sleep 4
    c="$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/api/products")"; codes+="$c "
  done
  printf '    Anfragen während des Ausfalls: %s
' "$codes"
  sleep 3
  cmd "docker compose start db"
  docker compose start db >/dev/null 2>&1
  for _ in $(seq 1 30); do ./scripts/healthcheck.sh "$BASE" >/dev/null 2>&1 && break; sleep 2; done
  for _ in $(seq 1 5); do curl -sS -o /dev/null "$BASE/api/products"; done
  sleep 6
  ok "wieder HEALTHY"
  pause

  step "Auswertung genau dieses Logs: Verfügbarkeit, Uptime/Downtime, 5xx-Quote, Error-Events pro Stunde"
  "${COMPOSE[@]}" logs --no-color --no-log-prefix app >"$TMP/app.log" 2>/dev/null
  cmd "docker compose logs --no-log-prefix app > app.log"
  cmd "npm run analyze-logs -- app.log"
  npm run --silent analyze-logs -- "$TMP/app.log" 2>&1 | grep -vE '^$|^Requests und 5xx|^LOG_LEVEL' | indent
  pause
  step "Als Alarm (z.B. per Cron alle 15 min): Verfügbarkeit unter 99 % ⇒ Exit-Code 2"
  cmd "npm run analyze-logs -- --min-availability 99 app.log"
  npm run --silent analyze-logs -- --min-availability 99 "$TMP/app.log" 2>&1 >/dev/null | indent
  rc=${PIPESTATUS[0]}
  check 2 "$rc" "ALERT – ohne Ausfall wäre der Exit-Code 0"
  pause
}

printf '%sSecurity by Design · Pizzeria Sicher · Live-Demo%s  (Teile: %s)\n' "$B" "$R" "${PARTS[*]}"
for p in "${PARTS[@]}"; do "part_$p"; done
part "Fertig"
ok "App läuft weiter: $BASE"
