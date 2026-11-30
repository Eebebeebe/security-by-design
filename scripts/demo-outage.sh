#!/usr/bin/env bash
# Reproduzierbare Betriebs-Demo für Feld 4 (Logging & Betrieb) mit docker compose.
# Erzeugt die Nachweise unter docs/evidence/logging/ (oder dem Verzeichnis aus $1):
#   healthcheck-compose.txt                              – Health-Check (Skript + Container) je Zustand
#   demo-outage.log                                      – rohes JSON-Log des App-Containers
#   demo-outage-analyse.md, demo-outage-alert.txt        – Log-Auswertung (+ Alarm, Exit 2)
#   demo-outage-ablauf.txt                               – Zeitstempel jedes Schritts
#
# Ablauf: Bestellung, Admin-Login + Audit-Aktion, Fehl-Logins bis zum Rate-Limit,
#         Datenbank stoppen/starten, App hart beenden (SIGKILL) + Neustart, App geordnet stoppen.
#
#   ./scripts/demo-outage.sh                  Voraussetzung: .env mit ADMIN_PASSWORD, Docker, curl
#   APP_IMAGE=pizza-shop:local ./scripts/demo-outage.sh     (lokal gebautes Image)
#
# Achtung: erstellt den App-Container neu (frisches Container-Log) und lässt die App am Ende laufen.
# Überschreibt die Nachweise unter docs/evidence/logging/. Für die Live-Präsentation: scripts/praesentation.sh
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:-docs/evidence/logging}"
PORT="${PORT:-3000}"
BASE="http://127.0.0.1:$PORT"
export HEARTBEAT_INTERVAL_MS=5000 # 5-s-Heartbeat, damit die Demo nur wenige Minuten dauert
DB_DOWN_SEC=25
APP_DOWN_SEC=30
TAIL_SEC=15

[ -f .env ] || { echo "Fehlt: .env (Vorlage .env.example)" >&2; exit 1; }
env_value() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2-; }
ADMIN_USERNAME="$(env_value ADMIN_USERNAME)"
ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"
ADMIN_PASSWORD="$(env_value ADMIN_PASSWORD)"
[ -n "$ADMIN_PASSWORD" ] || { echo "ADMIN_PASSWORD fehlt in .env" >&2; exit 1; }

mkdir -p "$OUT"
LOG="$OUT/demo-outage.log"
STEPS="$OUT/demo-outage-ablauf.txt"
: >"$STEPS"
step() { printf '%s  %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$STEPS"; }
api() { curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' "$@"; }
wait_healthy() {
  for _ in $(seq 1 60); do
    ./scripts/healthcheck.sh "$BASE" >/dev/null 2>&1 && return 0
    sleep 2
  done
  echo "App wurde nicht wieder HEALTHY" >&2
  return 1
}
# Gibt "$ <befehl>" und die Ausgabe samt Exit-Code aus (UNHEALTHY = Exit 1 ist hier erwartet).
record() {
  local rc=0 out
  out="$("$@" 2>&1)" || rc=$?
  printf '$ %s\n%s\n(exit %s)\n\n' "$*" "$out" "$rc"
}

step "App-Container neu erstellen (HEARTBEAT_INTERVAL_MS=$HEARTBEAT_INTERVAL_MS)"
docker compose up -d --wait --force-recreate app
wait_healthy

step "Health-Check: HEALTHY erwartet"
{
  echo "# App gesund (docker compose)"
  record ./scripts/healthcheck.sh "$BASE"
  record docker compose exec -T app node dist/tools/healthcheck.js
} >"$OUT/healthcheck-compose.txt"
sleep 15 # einige gesunde Heartbeats als Ausgangslage

step "Bestellung anlegen"
PRODUCT_ID="$(curl -sS "$BASE/api/products" | grep -oE '"id":[0-9]+' | head -n1 | cut -d: -f2)"
api -X POST "$BASE/api/orders" -d "{\"items\":[{\"productId\":$PRODUCT_ID,\"quantity\":1}],\"customer\":{\"name\":\"Demo Kunde\",\"street\":\"Demoweg 1\",\"zip\":\"12345\",\"city\":\"Demostadt\",\"phone\":\"+49 123 456789\"}}" >/dev/null

step "Admin-Login + Audit-Aktion (Bestand +1)"
COOKIE="$(curl -sS -D - -o /dev/null -H 'Content-Type: application/json' -X POST "$BASE/api/admin/login" \
  -d "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}" |
  grep -i '^set-cookie:' | head -n1 | sed -E 's/^[^:]*: *([^;]*).*/\1/' | tr -d '\r')"
api -X PATCH -H "Cookie: $COOKIE" "$BASE/api/admin/products/$PRODUCT_ID/stock" -d '{"mode":"adjust","value":1}' >/dev/null

step "Fehl-Logins bis zum Rate-Limit (HTTP 429)"
for i in $(seq 1 20); do
  code="$(api -X POST "$BASE/api/admin/login" -d '{"username":"demo-angreifer","password":"falsch"}')"
  [ "$code" = "429" ] && { step "Rate-Limit: HTTP 429 beim $i. Fehlversuch"; break; }
done

step "Datenbank stoppen ($DB_DOWN_SEC s)"
docker compose stop db
sleep "$DB_DOWN_SEC"
{
  echo "# Datenbank gestoppt (docker compose stop db)"
  record ./scripts/healthcheck.sh "$BASE"
  record docker compose exec -T app node dist/tools/healthcheck.js
} >>"$OUT/healthcheck-compose.txt"
step "Datenbank starten"
docker compose start db
wait_healthy
sleep 12 # Erholung im Log sichtbar machen (gesunde Heartbeats)

step "App hart beenden (SIGKILL, $APP_DOWN_SEC s)"
docker compose kill app
sleep 3
{
  echo "# App-Prozess beendet (docker compose kill app)"
  record ./scripts/healthcheck.sh "$BASE"
} >>"$OUT/healthcheck-compose.txt"
sleep "$((APP_DOWN_SEC - 3))"
step "App starten"
docker compose start app
wait_healthy
sleep 10

step "App geordnet stoppen (SIGTERM), $TAIL_SEC s warten"
docker compose stop app
sleep "$TAIL_SEC"
UNTIL="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
step "Auswertungsende (--until) $UNTIL"

docker compose logs --no-color --no-log-prefix app >"$LOG"
npm run --silent analyze-logs -- --until "$UNTIL" "$LOG" >"$OUT/demo-outage-analyse.md"
{
  printf '$ npm run analyze-logs -- --until %s --min-availability 99 %s\n' "$UNTIL" "$LOG"
  rc=0
  # nur stderr (ALERT-Zeile) festhalten, der Bericht steht schon in demo-outage-analyse.md
  { npm run --silent analyze-logs -- --until "$UNTIL" --min-availability 99 "$LOG" >/dev/null; } 2>&1 || rc=$?
  echo "(exit $rc)"
} >"$OUT/demo-outage-alert.txt"

# Keine Geheimnisse im Nachweis (pg-Client/secretKey, Passwörter, Hashes).
if grep -Eil 'secretKey|password|hash' "$OUT"/demo-outage* "$OUT"/healthcheck-*.txt ||
  grep -Fl -- "$ADMIN_PASSWORD" "$OUT"/demo-outage* "$OUT"/healthcheck-*.txt; then
  echo "FEHLER: Geheimnis-Muster im Nachweis gefunden" >&2
  exit 1
fi

step "Ausgangszustand: App wieder starten"
docker compose start app
echo "Fertig. Nachweise in $OUT/"
