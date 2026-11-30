#!/usr/bin/env bash
# Live-Demo für die Präsentation: zeigt jede Maßnahme aus dem Schutzkonzept mit echtem Aufruf und Ergebnis,
# in der Reihenfolge von docs/PRAESENTATION.md. Schreibt NICHTS nach docs/evidence/ (dafür: demo-outage.sh).
#
#   ./scripts/praesentation.sh               alle Teile, mit Pause (Enter) vor jedem Schritt
#   ./scripts/praesentation.sh sast logging  nur diese Teile (Reihenfolge wie angegeben)
#   ./scripts/praesentation.sh --auto        ohne Pausen (Generalprobe)
#   ./scripts/praesentation.sh --list        Teile anzeigen
#
# Teile:  app       Shop, Bestellung, Tracking-Token, IDOR                      (Folie 1, Schutzkonzept §0)
#         failfast  Validierung vor DB-Zugriff, Config-Prüfung (Exit 78)        (Folie 3, §2.1)
#         defaults  Security-Header, Cookie-Flags, CSRF, Rate-Limit, Fehler     (Folie 3, §2.2)
#         sast      ESLint, Semgrep, gitleaks, CodeQL + Positivtests live       (Folie 4, §2.3)
#         logging   JSON-Logs, Redaction, requestId, Health-Checks, Ausfall     (Folie 6, §4.1–4.3)
#         analyse   Log-Auswertung des Live-Logs + Alarm per Exit-Code          (Folie 7, §4.4)
#         supply    Pinning, Lockfile, npm audit, SBOM, Trivy + Positivtests    (Folie 9, §3)
#         tests     275 Tests gegen Postgres + Positivtest demo/broken-stock    (Folie 9, §5)
#
# Voraussetzungen: Docker (Compose), Node + npm ci, curl, .env mit ADMIN_PASSWORD (Vorlage .env.example).
# Achtung: "app" erstellt den App-Container neu (5-s-Heartbeat, frisches Log); "logging" stoppt kurz die
# Datenbank und beendet die App einmal hart. Am Ende läuft alles wieder.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

ALL_PARTS=(app failfast defaults sast logging analyse supply tests)
PAUSE=1
PARTS=()
for arg in "$@"; do
  case "$arg" in
    --auto) PAUSE=0 ;;
    --list) printf '%s\n' "${ALL_PARTS[@]}"; exit 0 ;;
    -h | --help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *)
      if [[ " ${ALL_PARTS[*]} " == *" $arg "* ]]; then PARTS+=("$arg")
      else echo "Unbekannter Teil: $arg (verfügbar: ${ALL_PARTS[*]})" >&2; exit 64; fi ;;
  esac
done
[ "${#PARTS[@]}" -gt 0 ] || PARTS=("${ALL_PARTS[@]}")

# ---------- Ausgabe ----------
if [ -t 1 ]; then
  B=$'\033[1m' DIM=$'\033[2m' RED=$'\033[31m' GRN=$'\033[32m' YEL=$'\033[33m' CYN=$'\033[36m' MAG=$'\033[35m' R=$'\033[0m'
else
  B='' DIM='' RED='' GRN='' YEL='' CYN='' MAG='' R=''
fi
part()  { printf '\n%s%s════ %s ════%s\n' "$B" "$MAG" "$*" "$R"; }
step()  { printf '\n%s▶ %s%s\n' "$B" "$*" "$R"; }
note()  { printf '%s  %s%s\n' "$DIM" "$*" "$R"; }
cmd()   { printf '%s$ %s%s\n' "$CYN" "$*" "$R"; }
ok()    { printf '%s  ✔ %s%s\n' "$GRN" "$*" "$R"; }
bad()   { printf '%s  ✘ %s%s\n' "$RED" "$*" "$R"; }
warn()  { printf '%s  ! %s%s\n' "$YEL" "$*" "$R"; }
pause() { [ "$PAUSE" = 1 ] && [ -t 0 ] && { printf '%s  [Enter]%s' "$DIM" "$R"; read -r _; }; return 0; }
indent() { sed 's/^/    /'; }

# Erwarteten Exit-Code prüfen und farbig melden: expect_exit <erwartet> <ist> <text>
expect_exit() {
  if [ "$2" = "$1" ]; then ok "Exit $2 – $3"; else bad "Exit $2, erwartet $1 – $3"; fi
}
# JSON hübsch ausgeben (Fallback: Rohtext)
json() {
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.stringify(JSON.parse(s),null,2))}catch{process.stdout.write(s)}})'
}
# HTTP-Aufruf: zeigt Status + Body; Status in $STATUS, Body in $BODY_FILE
STATUS='' BODY_FILE=''
http() {
  STATUS="$(curl -sS -o "$BODY_FILE" -w '%{http_code}' "$@")" || STATUS="000"
  printf '  HTTP %s%s%s\n' "$B" "$STATUS" "$R"
  [ -s "$BODY_FILE" ] && json <"$BODY_FILE" | head -n 25 | indent
  return 0
}
expect_status() { if [ "$STATUS" = "$1" ]; then ok "$2"; else bad "HTTP $STATUS statt $1 – $2"; fi; }

# ---------- Umgebung ----------
command -v docker >/dev/null || { echo "docker fehlt" >&2; exit 1; }
command -v curl >/dev/null || { echo "curl fehlt" >&2; exit 1; }
command -v node >/dev/null || { echo "node fehlt (für npm-Skripte und JSON-Ausgabe)" >&2; exit 1; }
[ -f .env ] || { echo "Fehlt: .env (Vorlage .env.example)" >&2; exit 1; }
env_value() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2-; }
ADMIN_USERNAME="$(env_value ADMIN_USERNAME)"; ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"
ADMIN_PASSWORD="$(env_value ADMIN_PASSWORD)"
[ -n "$ADMIN_PASSWORD" ] || { echo "ADMIN_PASSWORD fehlt in .env" >&2; exit 1; }
LIMIT="$(env_value LOGIN_RATE_LIMIT)"; LIMIT="${LIMIT:-10}"
PORT="$(env_value PORT)"; PORT="${PORT:-3000}"
BASE="http://127.0.0.1:$PORT"

TMP="$(mktemp -d)"
BODY_FILE="$TMP/body"
TESTDB=''
DB_STOPPED=0
cleanup() {
  [ "$DB_STOPPED" = 1 ] && docker compose start db >/dev/null 2>&1
  [ -n "$TESTDB" ] && docker rm -f "$TESTDB" >/dev/null 2>&1
  rm -rf "$TMP"
}
trap cleanup EXIT
trap 'echo; exit 130' INT

# Gepinnte Tool-Images: Semgrep/gitleaks wie in security.yml, Trivy in der CI-Version v0.70.0
SEMGREP_IMAGE="$(grep -oE 'semgrep/semgrep:[^[:space:]]+@sha256:[0-9a-f]{64}' .github/workflows/security.yml | head -n1)"
GITLEAKS_IMAGE="$(grep -oE 'ghcr\.io/gitleaks/gitleaks:[^[:space:]]+@sha256:[0-9a-f]{64}' .github/workflows/security.yml | head -n1)"
TRIVY_IMAGE='aquasec/trivy:0.70.0@sha256:be1190afcb28352bfddc4ddeb71470835d16462af68d310f9f4bca710961a41e'
PG_IMAGE="$(grep -oE 'postgres:[^[:space:]]+@sha256:[0-9a-f]{64}' docker-compose.yml | head -n1)"

want_node="$(tr -d '[:space:]v' <.nvmrc)"; have_node="$(node --version)"; have_node="${have_node#v}"
[ "$have_node" = "$want_node" ] || warn "Node $have_node statt $want_node (.nvmrc) – Ergebnisse können vom CI abweichen"
[ -d node_modules ] || { echo "node_modules fehlt: erst 'npm ci --ignore-scripts'" >&2; exit 1; }

wait_healthy() {
  for _ in $(seq 1 60); do
    ./scripts/healthcheck.sh "$BASE" >/dev/null 2>&1 && return 0
    sleep 2
  done
  bad "App wurde nicht HEALTHY"; return 1
}
ensure_app() {
  if ! ./scripts/healthcheck.sh "$BASE" >/dev/null 2>&1; then
    note "App läuft nicht – starte docker compose …"
    HEARTBEAT_INTERVAL_MS=5000 docker compose up -d --wait >/dev/null 2>&1 || true
    wait_healthy
  fi
}
app_image() { docker inspect "$(docker compose ps -q app)" --format '{{.Config.Image}}' 2>/dev/null; }
login_cookie() {
  curl -sS -D - -o /dev/null -H 'Content-Type: application/json' -X POST "$BASE/api/admin/login" \
    -d "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}" |
    grep -i '^set-cookie:' | head -n1 | sed -E 's/^[^:]*: *([^;]*).*/\1/' | tr -d '\r'
}
first_product_id() { curl -sS "$BASE/api/products" | grep -oE '"id":[0-9]+' | head -n1 | cut -d: -f2; }
# Kopie des aktuellen Commits (für Positivtests mit absichtlich kaputtem Code; Repo bleibt unberührt)
make_copy() {
  local dir="$TMP/$1"
  mkdir -p "$dir" && git archive HEAD | tar -x -C "$dir" && ln -s "$PWD/node_modules" "$dir/node_modules"
  echo "$dir"
}
# replace_in <datei> <suchtext> <ersatz> (Node: kein Escaping-Ärger mit sed)
replace_in() {
  node -e 'const fs=require("fs");const [f,a,b]=process.argv.slice(1);const t=fs.readFileSync(f,"utf8");
    if(!t.includes(a)){console.error(f+": Suchtext nicht gefunden");process.exit(1)}fs.writeFileSync(f,t.replace(a,b))' "$@"
}

# =====================================================================================================
part_app() {
  part "Folie 1 · App & Angriffsfläche (Schutzkonzept §0)"
  step "App-Container frisch starten (5-s-Heartbeat, damit die Log-Auswertung später Daten hat)"
  cmd "HEARTBEAT_INTERVAL_MS=5000 docker compose up -d --wait --force-recreate app"
  HEARTBEAT_INTERVAL_MS=5000 docker compose up -d --wait --force-recreate app 2>&1 | grep -E 'Healthy|Error' | indent
  wait_healthy && ok "App läuft: $BASE (Admin: $BASE/admin.html)"
  pause

  step "Speisekarte (öffentlich, nur lesend)"
  cmd "curl $BASE/api/products"
  # shellcheck disable=SC2016 # JavaScript-Template-Strings, keine Shell-Expansion gewollt
  curl -sS "$BASE/api/products" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s).products;
    for(const x of p.slice(0,5))console.log(`    #${x.id}  ${x.name.padEnd(26)} ${(x.priceCents/100).toFixed(2)} €`);console.log(`    … ${p.length} Produkte`)})'
  pause

  step "Bestellung ohne Konto – der Server rechnet den Preis aus der DB, der Kunde bekommt einen Tracking-Token"
  PID="$(first_product_id)"
  cmd "curl -X POST $BASE/api/orders -d '{\"items\":[{\"productId\":$PID,\"quantity\":2}],\"customer\":{…}}'"
  http -H 'Content-Type: application/json' -X POST "$BASE/api/orders" \
    -d "{\"items\":[{\"productId\":$PID,\"quantity\":2}],\"customer\":{\"name\":\"Max Muster\",\"street\":\"Hauptstr. 1\",\"zip\":\"12345\",\"city\":\"Berlin\",\"phone\":\"+49 30 123456\"}}"
  ORDER_ID="$(grep -oE '"id":"[0-9a-f-]{36}"' "$BODY_FILE" | head -n1 | cut -d'"' -f4)"
  TOKEN="$(grep -oE '"trackingToken":"[^"]+"' "$BODY_FILE" | cut -d'"' -f4)"
  expect_status 201 "Bestellung angelegt; Token nur jetzt sichtbar, in der DB liegt nur sein SHA-256-Hash"
  pause

  step "Status abfragen: mit Token ⇒ 200 (keine Personendaten in der Antwort)"
  cmd "curl $BASE/api/orders/$ORDER_ID -H 'X-Order-Token: ${TOKEN:0:8}…'"
  http "$BASE/api/orders/$ORDER_ID" -H "X-Order-Token: $TOKEN"
  expect_status 200 "eigene Bestellung lesbar"
  step "IDOR-Versuch: richtige ID, falscher Token ⇒ dieselbe 404 wie für eine nicht existierende Bestellung"
  FAKE="$(node -e 'console.log(require("crypto").randomBytes(32).toString("base64url"))')"
  cmd "curl $BASE/api/orders/$ORDER_ID -H 'X-Order-Token: <geraten>'"
  http "$BASE/api/orders/$ORDER_ID" -H "X-Order-Token: $FAKE"
  expect_status 404 "fremde Bestellung nicht lesbar, Existenz wird nicht verraten"
  pause
}

# =====================================================================================================
part_failfast() {
  part "Folie 3 · Fail Fast: Validierung vor jedem DB-Zugriff (§2.1)"
  ensure_app
  PID="$(first_product_id)"
  local cust='"customer":{"name":"Max Muster","street":"Hauptstr. 1","zip":"12345","city":"Berlin","phone":"+49 30 123456"}'
  try_order() { # try_order <titel> <erwartet> <json>
    step "$1"
    cmd "curl -X POST $BASE/api/orders -d '$(printf '%s' "$3" | cut -c1-90)…'"
    http -H 'Content-Type: application/json' -X POST "$BASE/api/orders" -d "$3"
    expect_status "$2" "abgelehnt, bevor die Datenbank angefasst wird"
  }
  try_order "Negative Menge" 400 "{\"items\":[{\"productId\":$PID,\"quantity\":-1}],$cust}"
  pause
  try_order "Mass Assignment: Kunde schickt einen eigenen Preis mit (strictObject)" 400 \
    "{\"items\":[{\"productId\":$PID,\"quantity\":1,\"priceCents\":1}],$cust}"
  pause
  try_order "SQL im productId" 400 "{\"items\":[{\"productId\":\"1 OR 1=1\",\"quantity\":1}],$cust}"
  try_order "Log Injection: Zeilenumbruch im Namen (Steuerzeichen verboten)" 400 \
    "{\"items\":[{\"productId\":$PID,\"quantity\":1}],\"customer\":{\"name\":\"Max\\nlevel=info msg=gefälscht\",\"street\":\"Hauptstr. 1\",\"zip\":\"12345\",\"city\":\"Berlin\",\"phone\":\"+49 30 123456\"}}"
  pause

  step "Zu großer Body (> 10 kB) ⇒ 413, kaputter Zeichensatz ⇒ 415"
  head -c 11000 /dev/zero | tr '\0' 'a' | sed 's/^/{"x":"/; s/$/"}/' >"$TMP/big.json"
  cmd "curl -X POST $BASE/api/orders --data @big.json   (11 kB)"
  http -H 'Content-Type: application/json' -X POST "$BASE/api/orders" --data "@$TMP/big.json"
  expect_status 413 "Body-Limit greift vor dem Parsen"
  cmd "curl -X POST $BASE/api/orders -H 'Content-Type: application/json; charset=x-unbekannt' -d '{}'"
  http -H 'Content-Type: application/json; charset=x-unbekannt' -X POST "$BASE/api/orders" -d '{}'
  expect_status 415 "unbekannter Zeichensatz abgelehnt"
  pause

  step "Beweis, dass die DB nie angefasst wird: Unit-Test mit einer DB-Attrappe, die bei JEDEM Zugriff wirft"
  cmd "npx vitest run tests/unit/failfast.test.ts"
  npx vitest run tests/unit/failfast.test.ts 2>&1 | grep -E '✓|✗|×|Test Files|Tests ' | tail -n 6 | indent
  pause

  step "Fail Fast beim Start: unsichere Konfiguration ⇒ der Container startet nicht (Exit 78)"
  local img rc strong; img="$(app_image)"; strong="$(node -e 'console.log(require("crypto").randomBytes(18).toString("hex"))')"
  cmd "docker run --rm -e DATABASE_URL=postgres://x:y@localhost/z $img          (kein ADMIN_PASSWORD)"
  docker run --rm -e DATABASE_URL=postgres://x:y@localhost/z "$img" 2>&1 | json | indent; rc=${PIPESTATUS[0]}
  expect_exit 78 "$rc" "fehlendes Admin-Passwort, schwaches DB-Passwort"
  cmd "docker run --rm -e ADMIN_PASSWORD=change-me-to-a-long-random-value … $img   (Platzhalter aus .env.example)"
  docker run --rm -e ADMIN_PASSWORD=change-me-to-a-long-random-value \
    -e "DATABASE_URL=postgres://pizza:$strong@db/pizza" "$img" 2>&1 | json | indent; rc=${PIPESTATUS[0]}
  expect_exit 78 "$rc" "Platzhalter-Passwort erkannt"
  cmd "docker run --rm -e TRUST_PROXY=true … $img"
  docker run --rm -e TRUST_PROXY=true -e "ADMIN_PASSWORD=$strong" \
    -e "DATABASE_URL=postgres://pizza:$strong@db/pizza" "$img" 2>&1 | json | indent; rc=${PIPESTATUS[0]}
  expect_exit 78 "$rc" "TRUST_PROXY=true würde jedem X-Forwarded-For glauben"
  pause
}

# =====================================================================================================
part_defaults() {
  part "Folie 3 · Sichere Defaults & Fehlerbehandlung (§2.2)"
  ensure_app
  step "Security-Header jeder Antwort (Helmet), kein Framework-Fingerprint"
  cmd "curl -I $BASE/api/products"
  curl -sS -o /dev/null -D - "$BASE/api/products" | tr -d '\r' |
    grep -iE '^(content-security-policy|strict-transport-security|x-content-type-options|referrer-policy|x-frame-options|cache-control|x-request-id|x-powered-by):' | indent
  if curl -sS -o /dev/null -D - "$BASE/api/products" | grep -qi '^x-powered-by'; then bad "x-powered-by gesetzt"
  else ok "kein X-Powered-By, CSP ohne Inline-Skripte, nosniff, no-store"; fi
  [ "$(env_value COOKIE_SECURE)" = false ] &&
    note "HSTS fehlt hier, weil .env COOKIE_SECURE=false setzt (lokal ohne HTTPS); Default true ⇒ HSTS an"
  pause

  step "Admin-Login: Session-Cookie HttpOnly, SameSite=Strict, nur für /api/admin (Wert gekürzt)"
  cmd "curl -X POST $BASE/api/admin/login -d '{\"username\":\"$ADMIN_USERNAME\",\"password\":\"***\"}'"
  curl -sS -D - -o /dev/null -H 'Content-Type: application/json' -X POST "$BASE/api/admin/login" \
    -d "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}" | tr -d '\r' |
    grep -i '^set-cookie:' | sed -E 's/=([A-Za-z0-9_-]{6})[A-Za-z0-9_-]+/=\1…/' | indent
  COOKIE="$(login_cookie)"; PID="$(first_product_id)"
  pause

  step "Admin-API ohne Session ⇒ 401"
  cmd "curl $BASE/api/admin/orders"
  http "$BASE/api/admin/orders"
  expect_status 401 "keine Session, kein Zugriff"
  step "CSRF: gültiges Cookie, aber Anfrage von fremder Seite (Origin) ⇒ 403"
  cmd "curl -X PATCH $BASE/api/admin/products/$PID/stock -H 'Cookie: <session>' -H 'Origin: https://evil.example'"
  http -X PATCH "$BASE/api/admin/products/$PID/stock" -H "Cookie: $COOKIE" -H 'Origin: https://evil.example' \
    -H 'Content-Type: application/json' -d '{"mode":"adjust","value":1}'
  expect_status 403 "Origin-Check blockiert"
  step "CSRF per HTML-Formular (kein JSON) ⇒ 403"
  cmd "curl -X PATCH …/stock -H 'Cookie: <session>' -H 'Content-Type: application/x-www-form-urlencoded' -d 'mode=adjust&value=1'"
  http -X PATCH "$BASE/api/admin/products/$PID/stock" -H "Cookie: $COOKIE" \
    -H 'Content-Type: application/x-www-form-urlencoded' -d 'mode=adjust&value=1'
  expect_status 403 "nur JSON erlaubt"
  step "Dieselbe Aktion korrekt (gleicher Origin, JSON) ⇒ 200 und ein audit-Event im Log"
  cmd "curl -X PATCH …/stock -H 'Cookie: <session>' -d '{\"mode\":\"adjust\",\"value\":1}'"
  http -X PATCH "$BASE/api/admin/products/$PID/stock" -H "Cookie: $COOKIE" \
    -H 'Content-Type: application/json' -d '{"mode":"adjust","value":1}'
  expect_status 200 "erlaubt"
  pause

  step "Brute Force: $LIMIT Fehlversuche je IP + Benutzername, danach 429 (zählt nur Fehlversuche)"
  local user codes="" c
  user="angreifer-$(date +%s)"
  cmd "for i in 1..$((LIMIT + 1)); do curl -X POST $BASE/api/admin/login -d '{\"username\":\"$user\",\"password\":\"falsch\"}'; done"
  for _ in $(seq 1 $((LIMIT + 1))); do
    c="$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -X POST "$BASE/api/admin/login" \
      -d "{\"username\":\"$user\",\"password\":\"falsch\"}")"
    codes+="$c "
  done
  printf '    %s\n' "$codes"
  if [[ "$codes" == *429* ]]; then ok "Sperre beim $((LIMIT + 1)). Versuch"; else bad "kein 429"; fi
  step "Der echte Admin ist davon nicht betroffen (anderer Zähler) ⇒ Login 200"
  cmd "curl -X POST $BASE/api/admin/login -d '{\"username\":\"$ADMIN_USERNAME\",\"password\":\"***\"}'"
  c="$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -X POST "$BASE/api/admin/login" \
    -d "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}")"
  printf '  HTTP %s%s%s\n' "$B" "$c" "$R"
  if [ "$c" = 200 ]; then ok "Angreifer sperrt nur sich selbst"; else bad "Admin-Login: $c"; fi
  pause

  step "Fehlerbehandlung: unbekannter Pfad ⇒ Standardformat mit requestId, kein Stacktrace"
  cmd "curl $BASE/api/gibt-es-nicht"
  http "$BASE/api/gibt-es-nicht"
  expect_status 404 "Code + Meldung + requestId (Korrelation mit dem Log: Teil logging)"
  pause
}

# =====================================================================================================
part_sast() {
  part "Folie 4 · SAST & Secret Scanning (§2.3)"
  step "ESLint mit eslint-plugin-security und typescript-eslint strict-type-checked"
  cmd "npm run lint"
  local rc
  npm run --silent lint >"$TMP/lint.txt" 2>&1; rc=$?
  tail -n 5 "$TMP/lint.txt" | indent
  expect_exit 0 "$rc" "keine Befunde im echten Code"
  pause

  step "Semgrep: zuerst Regeltests der 5 eigenen Regeln, dann Registry-Regeln + eigene Regeln (gepinntes Image)"
  cmd "npm run sast"
  npm run --silent sast >"$TMP/sast.txt" 2>&1; rc=$?
  grep -E '==>|All tests passed|failed|Ran [0-9]+ rules|Findings:' "$TMP/sast.txt" | indent
  rm -f semgrep.sarif
  expect_exit 0 "$rc" "Regeltests grün, 0 Befunde"
  pause

  step "gitleaks über die GESAMTE Git-Historie (gepinntes Image wie im CI)"
  cmd "docker run $GITLEAKS_IMAGE git --config .gitleaks.toml --redact ."
  docker run --rm --entrypoint sh -v "$PWD:/repo:ro" -w /repo "$GITLEAKS_IMAGE" -c \
    'git config --global --add safe.directory /repo && gitleaks git --config .gitleaks.toml --redact --no-banner . 2>&1' |
    sed -E 's/\x1b\[[0-9;]*m//g' | grep -E 'commits scanned|leaks|WRN' | indent
  rc=${PIPESTATUS[0]}
  expect_exit 0 "$rc" "keine Secrets in irgendeinem Commit"
  pause

  step "CodeQL (Datenfluss über Funktionsgrenzen) läuft nur auf GitHub – Alerts im Security-Tab"
  local repo
  repo="$(git remote get-url origin 2>/dev/null | sed -E 's#(git@github\.com:|https://github\.com/)##; s#\.git$##')"
  if command -v gh >/dev/null && [ -n "$repo" ]; then
    local ref; ref="refs/heads/$(git branch --show-current)"
    cmd "gh api repos/$repo/code-scanning/alerts?ref=$ref"
    gh api "repos/$repo/code-scanning/alerts?per_page=10&ref=$ref" \
      --jq '.[] | "#\(.number)  \(.rule.id)  \(.rule.security_severity_level // .rule.severity)  \(.state)  \(.most_recent_instance.location.path)"' 2>&1 | indent
  else
    note "gh nicht verfügbar – im Browser: Security → Code scanning"
  fi
  pause

  step "Positivtests LIVE: absichtlich unsicherer Code in einer Wegwerf-Kopie – jeder Scanner muss rot werden"
  local copy; copy="$(make_copy positiv)"
  note "1) SQL per String-Verkettung (wie Branch demo/sast-sqli)"
  replace_in "$copy/src/services/productService.ts" '  async getPublic(id: number): Promise<Product> {' \
    '  async searchUnsafe(term: string): Promise<Product[]> {
    const { rows } = await this.pool.query<Product>("SELECT * FROM products WHERE name = '"'"'" + term + "'"'"'");
    return rows;
  }

  async getPublic(id: number): Promise<Product> {'
  cmd "semgrep scan --config .semgrep/project-rules.yml src/services/productService.ts"
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$copy:/src:ro" -w /src "$SEMGREP_IMAGE" \
    semgrep scan --metrics=off --disable-version-check --config .semgrep/project-rules.yml --error --quiet \
    src/services/productService.ts >"$TMP/semgrep-pos.txt" 2>&1; rc=$?
  grep -E 'pizza-|❯|┆' "$TMP/semgrep-pos.txt" | head -n 6 | indent
  expect_exit 1 "$rc" "Semgrep erkennt die Injection"
  pause
  note "2) XSS: innerHTML im Frontend (wie Branch demo/xss-frontend)"
  replace_in "$copy/public/shop.js" "'use strict';" "'use strict';
document.getElementById('products').innerHTML = decodeURIComponent(location.hash.slice(1));"
  cmd "eslint public/shop.js"
  (cd "$copy" && node node_modules/eslint/bin/eslint.js public/shop.js) >"$TMP/eslint-pos.txt" 2>&1; rc=$?
  grep -E 'error|problem' "$TMP/eslint-pos.txt" | head -n 4 | indent
  expect_exit 1 "$rc" "ESLint verbietet innerHTML"
  pause
  note "3) Secret: Produktiv-.env mit Passwort und GitHub-Token (zufällig, ungültig; wie demo/secret-leak)"
  mkdir -p "$TMP/leak"
  { printf '%s=Pr0d-%s!\n' "ADMIN_""PASSWORD" "$(node -e 'console.log(require("crypto").randomBytes(6).toString("hex"))')"
    printf 'GITHUB_TOKEN=%s%s\n' "gh""p_" "$(node -e 'const a="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";console.log(Array.from(require("crypto").randomBytes(36),b=>a[b%62]).join(""))')"
  } >"$TMP/leak/prod.env"
  cmd "gitleaks dir --config .gitleaks.toml --redact deploy/"
  docker run --rm -v "$PWD/.gitleaks.toml:/cfg.toml:ro" -v "$TMP/leak:/scan:ro" "$GITLEAKS_IMAGE" \
    dir --config /cfg.toml --redact --no-banner --verbose /scan 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' |
    grep -E 'RuleID|leaks found' | indent
  rc=${PIPESTATUS[0]}
  expect_exit 1 "$rc" "gitleaks findet beide Secrets (CodeQL-Positivtest: Branch demo/codeql-sqli auf GitHub)"
  pause
}

# =====================================================================================================
part_logging() {
  part "Folie 6 · Logs & Health Checks (§4.1–4.3)"
  ensure_app
  step "Strukturierte JSON-Logs: je Ereignis eine Zeile mit event, requestId, instance"
  cmd "docker compose logs app | (je ein Beispiel pro Event-Typ)"
  docker compose logs --no-color --no-log-prefix app 2>/dev/null >"$TMP/live.log"
  node -e 'const seen=new Set();for(const l of require("fs").readFileSync(process.argv[1],"utf8").split("\n")){let e;try{e=JSON.parse(l)}catch{continue}
    if(!e.event||seen.has(e.event))continue;seen.add(e.event);const{level,levelValue,service,...r}=e;console.log("    "+JSON.stringify(r).slice(0,230))}' "$TMP/live.log"
  pause

  step "Datenschutz im Log: Passwort, Telefon, Token und pg-secretKey kommen nicht vor"
  local pw_hits phone_hits secret_hits
  pw_hits="$(grep -cF -- "$ADMIN_PASSWORD" "$TMP/live.log")"
  phone_hits="$(grep -cF -- '+49 30 123456' "$TMP/live.log")"
  secret_hits="$(grep -ci 'secretKey' "$TMP/live.log")"
  printf '    Admin-Passwort: %s · Telefonnummer: %s · secretKey: %s Treffer\n' "$pw_hits" "$phone_hits" "$secret_hits"
  if [ "$pw_hits$phone_hits$secret_hits" = 000 ]; then ok "Redaction greift"; else bad "sensible Daten im Log"; fi
  pause

  step "Korrelation: Fehlerantwort an den Client ⇒ dieselbe requestId im Log"
  cmd "curl -X POST $BASE/api/orders -d '{\"items\":[]}'"
  http -H 'Content-Type: application/json' -X POST "$BASE/api/orders" -d '{"items":[]}'
  local rid; rid="$(grep -oE '"requestId":"[^"]+"' "$BODY_FILE" | cut -d'"' -f4)"
  sleep 1
  cmd "docker compose logs app | grep $rid"
  docker compose logs --no-color --no-log-prefix app 2>/dev/null | grep -F "$rid" | cut -c1-230 | indent
  pause

  step "Health: /healthz (lebt der Prozess) vs. /readyz (DB erreichbar + Schema aktuell)"
  cmd "curl $BASE/healthz ; curl $BASE/readyz"
  http "$BASE/healthz"; http "$BASE/readyz"
  step "Separates Health-Check-Skript, außerhalb und im Container"
  cmd "./scripts/healthcheck.sh $BASE"
  ./scripts/healthcheck.sh "$BASE" | indent
  cmd "docker compose exec app node dist/tools/healthcheck.js"
  docker compose exec -T app node dist/tools/healthcheck.js | indent
  cmd "docker compose ps"
  docker compose ps --format '{{.Service}}  {{.Status}}' | indent
  pause

  step "Ausfall 1: Datenbank stoppen"
  cmd "docker compose stop db"
  docker compose stop db >/dev/null 2>&1; DB_STOPPED=1
  note "warte 8 s (Heartbeat alle 5 s) …"; sleep 8
  local rc
  cmd "./scripts/healthcheck.sh"
  ./scripts/healthcheck.sh "$BASE" | indent; rc=${PIPESTATUS[0]}
  expect_exit 1 "$rc" "UNHEALTHY mit Grund"
  cmd "curl $BASE/readyz"
  http "$BASE/readyz"
  step "… und im Log: unhealthy-Heartbeat mit Fehlercode (nur im Log, nicht in der öffentlichen Antwort)"
  docker compose logs --no-color --no-log-prefix app 2>/dev/null | grep '"health.heartbeat"' | grep '"unhealthy"' |
    tail -n 1 | cut -c1-260 | indent
  pause
  cmd "docker compose start db"
  docker compose start db >/dev/null 2>&1; DB_STOPPED=0
  wait_healthy && ok "App verbindet sich selbst neu – kein Neustart nötig"
  ./scripts/healthcheck.sh "$BASE" | indent
  pause

  step "Ausfall 2: App-Prozess hart beenden (SIGKILL)"
  cmd "docker compose kill app"
  docker compose kill app >/dev/null 2>&1; sleep 2
  cmd "./scripts/healthcheck.sh"
  ./scripts/healthcheck.sh "$BASE" | indent; rc=${PIPESTATUS[0]}
  expect_exit 1 "$rc" "nicht erreichbar"
  note "warte 12 s (Lücke im Heartbeat, die die Log-Auswertung erkennt) …"; sleep 12
  cmd "docker compose start app"
  docker compose start app >/dev/null 2>&1
  wait_healthy && ok "wieder HEALTHY (neue instance-ID im Log)"
  note "Docker-HEALTHCHECK healthy → unhealthy dauert ~90 s (3 × 30 s): Nachweis docs/evidence/logging/healthcheck-docker-ps.txt"
  pause
}

# =====================================================================================================
part_analyse() {
  part "Folie 7 · Log-Auswertung: Verfügbarkeit & Fehlerquote (§4.4)"
  ensure_app
  step "Live-Log des App-Containers auswerten (alle Ausfälle dieser Demo sind darin)"
  docker compose logs --no-color --no-log-prefix app 2>/dev/null >"$TMP/live.log"
  cmd "docker compose logs --no-log-prefix app > live.log && npm run analyze-logs -- live.log"
  npm run --silent analyze-logs -- "$TMP/live.log" 2>&1 | indent
  pause
  step "Als Alarm: Verfügbarkeit unter 99 % ⇒ Exit-Code 2 (für Cron/Monitoring)"
  cmd "npm run analyze-logs -- --min-availability 99 live.log"
  local rc
  npm run --silent analyze-logs -- --min-availability 99 "$TMP/live.log" 2>&1 >/dev/null | indent; rc=${PIPESTATUS[0]}
  if [ "$rc" = 2 ]; then ok "Exit 2 – ALERT"
  else note "Exit $rc – ohne Ausfall (Teil logging nicht gelaufen) gibt es keinen Alarm"; fi
  step "Aufgezeichnete Ausfall-Demo (reproduzierbar, Fallback ohne Docker)"
  cmd "npm run analyze-logs -- --until 2026-11-30T13:18:57Z --min-availability 99 docs/evidence/logging/demo-outage.log"
  npm run --silent analyze-logs -- --until 2026-11-30T13:18:57Z --min-availability 99 \
    "$(git show HEAD:docs/evidence/logging/demo-outage.log >"$TMP/rec.log" && echo "$TMP/rec.log")" 2>&1 |
    grep -E 'Verfügbarkeit|Lücken|Neustarts|ALERT' | indent
  pause
}

# =====================================================================================================
part_supply() {
  part "Folie 9 · Build & Supply Chain (§3)"
  local rc
  step "Pinning: Actions per Commit-SHA, Images per Digest, .nvmrc = Dockerfile"
  cmd "grep -m1 FROM Dockerfile ; grep -m1 'uses:' .github/workflows/ci.yml"
  { grep -m1 '^FROM' Dockerfile; grep -m1 'uses:' .github/workflows/ci.yml | sed 's/^ *//'; } | cut -c1-140 | indent
  cmd "bash scripts/check-pins.sh"
  bash scripts/check-pins.sh 2>&1 | tail -n 1 | indent; rc=${PIPESTATUS[0]}
  expect_exit 0 "$rc" "alles gepinnt"
  step "Positivtest: eine Action nur per Tag statt per SHA (Kopie) ⇒ Check schlägt an"
  local copy; copy="$(make_copy pins)"
  sed -i -E '0,/uses: actions\/checkout@[0-9a-f]{40}/s//uses: actions\/checkout@v4/' "$copy/.github/workflows/ci.yml"
  cmd "bash scripts/check-pins.sh <kopie>"
  bash scripts/check-pins.sh "$copy" 2>&1 | grep -v '^$' | head -n 3 | cut -c1-160 | indent; rc=${PIPESTATUS[0]}
  expect_exit 1 "$rc" "ungepinnte Action erkannt"
  pause

  step "Lockfile: jeder Eintrag mit sha512-integrity und Registry-URL"
  cmd "node scripts/check-lockfile.mjs"
  node scripts/check-lockfile.mjs 2>&1 | indent
  step "Positivtest: express ohne Prüfsumme (Kopie) ⇒ Check schlägt an"
  node -e 'const f=process.argv[1];const l=JSON.parse(require("fs").readFileSync("package-lock.json","utf8"));
    delete l.packages["node_modules/express"].integrity;require("fs").writeFileSync(f,JSON.stringify(l))' "$TMP/lock.json"
  cmd "node scripts/check-lockfile.mjs <kopie>"
  node scripts/check-lockfile.mjs "$TMP/lock.json" 2>&1 | head -n 3 | sed "s#$TMP/##" | indent; rc=${PIPESTATUS[0]}
  expect_exit 1 "$rc" "manipuliertes Lockfile erkannt"
  pause

  step "Bekannte Schwachstellen und Registry-Signaturen"
  cmd "npm audit --audit-level=high ; npm audit signatures"
  npm audit --audit-level=high 2>&1 | tail -n 1 | indent
  npm audit signatures 2>&1 | grep -E 'verified|invalid|missing' | indent
  step "SBOM (CycloneDX) der Laufzeit-Abhängigkeiten"
  cmd "npm sbom --sbom-format=cyclonedx --omit=dev"
  # shellcheck disable=SC2016 # JavaScript-Template-Strings
  npm sbom --sbom-format=cyclonedx --omit=dev 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const b=JSON.parse(s);
    console.log(`    ${b.bomFormat} ${b.specVersion}, ${b.components.length} Komponenten, z.B. `+b.components.filter(c=>["express","pg","zod","helmet","pino"].includes(c.name)).map(c=>c.name+"@"+c.version).join(", "))})'
  note "Im Release erzeugt Syft die SBOM aus dem fertigen Image (sbom.cdx.json am GitHub-Release)"
  pause

  step "Trivy: Image-Scan mit denselben Optionen wie im CI (HIGH/CRITICAL mit Fix ⇒ Abbruch)"
  local img; img="$(app_image)"; [ -n "$img" ] || img="pizza-shop:local"
  docker save "$img" -o "$TMP/image.tar"
  cmd "trivy image $img --scanners vuln,secret,misconfig --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1"
  docker run --rm -v "$TMP/image.tar:/image.tar:ro" -v pizza-trivy-cache:/root/.cache/ "$TRIVY_IMAGE" image --quiet \
    --input /image.tar --scanners vuln,secret,misconfig --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 \
    --format json --output /dev/stdout >"$TMP/trivy.json" 2>"$TMP/trivy.err"; rc=$?
  # Zusammenfassung je Zieltyp (OS-Pakete, npm-Pakete, Secrets, Konfiguration)
  # shellcheck disable=SC2016 # JavaScript-Template-Strings
  node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const g={};
    for(const t of r.Results??[]){const k=t.Class+(t.Type?"/"+t.Type:"");g[k]??={n:0,v:0,s:0,m:0};const x=g[k];x.n++;
      x.v+=(t.Vulnerabilities??[]).length;x.s+=(t.Secrets??[]).length;x.m+=(t.Misconfigurations??[]).filter(m=>m.Status==="FAIL").length}
    console.log(`    Image: ${r.ArtifactName} (${r.Metadata?.OS?.Family??"?"} ${r.Metadata?.OS?.Name??""})`);
    for(const[k,x]of Object.entries(g))console.log(`    ${k.padEnd(22)} ${String(x.n).padStart(4)} Ziele  Lücken ${x.v}  Secrets ${x.s}  Fehlkonfig. ${x.m}`)' \
    "$TMP/trivy.json" 2>/dev/null || tail -n 5 "$TMP/trivy.err" | indent
  expect_exit 0 "$rc" "keine behebbaren HIGH/CRITICAL-Lücken, keine Secrets im Image"
  note "Positivtest Trivy-Secret: Branch demo/trivy-secret (docs/evidence/supply-chain/demo-trivy-secret-lokal.txt)"
  pause
}

# =====================================================================================================
part_tests() {
  part "Folie 9 · Dynamisches Testing (§5)"
  step "Wegwerf-Postgres (gleiches Image wie Compose) für die Integrationstests"
  cmd "docker run -d $PG_IMAGE"
  TESTDB="$(docker run -d --rm -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=pizza_test \
    --tmpfs /var/lib/postgresql/data -p 127.0.0.1::5432 "$PG_IMAGE")"
  for _ in $(seq 1 30); do docker exec "$TESTDB" pg_isready -h 127.0.0.1 -U test -d pizza_test >/dev/null 2>&1 && break; sleep 1; done
  sleep 2
  docker exec "$TESTDB" createdb -U test pizza_broken
  local port; port="$(docker port "$TESTDB" 5432/tcp | head -n1 | sed 's/.*://')"
  ok "Postgres auf 127.0.0.1:$port"
  pause

  step "Alle Tests: Unit (ohne DB) + Integration (gegen Postgres)"
  cmd "DATABASE_URL=postgres://test:***@127.0.0.1:$port/pizza_test npx vitest run"
  local rc
  DATABASE_URL="postgres://test:test@127.0.0.1:$port/pizza_test" npx vitest run >"$TMP/tests.txt" 2>&1; rc=$?
  grep -E '✓ tests/|Test Files|Tests ' "$TMP/tests.txt" | indent
  expect_exit 0 "$rc" "alle grün"
  pause

  step "Positivtest LIVE: Bestand wird nach einer Bestellung nicht mehr reduziert (wie Branch demo/broken-stock)"
  local copy; copy="$(make_copy broken)"
  replace_in "$copy/src/services/orderService.ts" \
    "'UPDATE products SET stock = stock - \$2, updated_at = now() WHERE id = \$1'" \
    "'UPDATE products SET updated_at = now() WHERE id = \$1 AND \$2::int > 0'"
  cmd "git diff (Kopie): stock = stock - \$2  →  (entfernt)"
  # junitSummary.test.ts braucht ein .git (Commit im Bericht) – die Kopie hat keins, daher ausgenommen
  cmd "npx vitest run   (Kopie, eigene Test-DB)"
  (cd "$copy" && DATABASE_URL="postgres://test:test@127.0.0.1:$port/pizza_broken" \
    node node_modules/vitest/vitest.mjs run --exclude tests/unit/junitSummary.test.ts) >"$TMP/broken.txt" 2>&1; rc=$?
  sed -E 's/\x1b\[[0-9;]*m//g' "$TMP/broken.txt" | grep -E '^ *FAIL ' | awk '!seen[$0]++' | cut -c1-150 | indent
  sed -E 's/\x1b\[[0-9;]*m//g' "$TMP/broken.txt" | grep -E '^ *(Test Files|Tests) ' | indent
  expect_exit 1 "$rc" "die Suite erkennt den Fehler"
  docker rm -f "$TESTDB" >/dev/null 2>&1; TESTDB=''
  pause
}

# =====================================================================================================
printf '%sSecurity by Design · Pizzeria Sicher · Live-Demo%s  (Teile: %s)\n' "$B" "$R" "${PARTS[*]}"
note "Commit $(git rev-parse --short HEAD)$( [ -n "$(git status --porcelain)" ] && echo ' + lokale Änderungen'), Node $have_node, App $BASE"
for p in "${PARTS[@]}"; do "part_$p"; done
part "Fertig"
ok "App läuft weiter: $BASE"
