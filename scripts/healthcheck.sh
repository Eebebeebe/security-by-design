#!/usr/bin/env bash
# Prüft, ob der Pizza-Shop arbeitsfähig ist. Ausgabe: HEALTHY oder UNHEALTHY (+ Grund).
# Exit-Code: 0 = HEALTHY, 1 = UNHEALTHY  -> nutzbar in Cron, Monitoring, CI.
#
#   ./scripts/healthcheck.sh                     (Default: http://127.0.0.1:3000)
#   ./scripts/healthcheck.sh https://shop.example.org
#
# Was wird geprüft?
#   1. /healthz  – lebt der Prozess / ist der Port erreichbar?
#   2. /readyz   – ist die Datenbank erreichbar und das Schema aktuell?
# Meldungen sind in allen drei Skripten gleich (healthcheck.sh/.ps1, src/tools/healthcheck.ts);
# Zuordnung Antwort -> Grund: src/tools/healthVerdict.ts. Behebung je Meldung: README.md, "Troubleshooting".
set -uo pipefail

BASE="${1:-${HEALTHCHECK_URL:-http://127.0.0.1:3000}}"
BASE="${BASE%/}"
UNREACHABLE="UNHEALTHY: Anwendung unter $BASE nicht erreichbar (Prozess/Container läuft nicht oder Port falsch)"

if ! curl -fsS --max-time 4 "$BASE/healthz" >/dev/null 2>&1; then
  echo "$UNREACHABLE"
  exit 1
fi

if ! BODY="$(curl -sS --max-time 4 -w '\n%{http_code}' "$BASE/readyz" 2>/dev/null)"; then
  echo "$UNREACHABLE"
  exit 1
fi
CODE="$(printf '%s' "$BODY" | tail -n1)"
# Whitespace entfernen -> unabhängig von der JSON-Formatierung (kompakt oder eingerückt).
JSON="$(printf '%s' "$BODY" | sed '$d' | tr -d '[:space:]')"
has() { case "$JSON" in *"$1"*) return 0 ;; *) return 1 ;; esac; }

if [ "$CODE" = "200" ] && has '"status":"healthy"' && has '"database":"up"' && has '"migrations":"ok"'; then
  echo "HEALTHY: Datenbank erreichbar, Schema aktuell"
  exit 0
fi

REASONS=()
has '"database":"down"' && REASONS+=("Datenbank nicht erreichbar")
has '"migrations":"pending"' && REASONS+=("Datenbankschema veraltet (Migrationen fehlen)")
[ ${#REASONS[@]} -eq 0 ] && REASONS+=("unerwartete Antwort von /readyz (HTTP $CODE)")
# Mehrere Gründe mit "; " trennen (wie die TS-/PowerShell-Variante).
MSG="$(printf '; %s' "${REASONS[@]}")"
echo "UNHEALTHY: ${MSG#; }"
exit 1
