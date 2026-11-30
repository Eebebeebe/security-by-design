#!/usr/bin/env bash
# Baut das Docker-Artefakt reproduzierbar – lokal mit den Gates und Flags aus ci.yml (Job "quality" + Unit-Tests;
# Integrationstests, Trivy und Smoke-Test laufen nur im CI).
set -euo pipefail

usage() {
  cat <<'EOF'
Aufruf: scripts/build.sh [--no-checks] [-h|--help]

  (ohne Option)   Gates aus dem CI (ohne Integrationstests/Trivy), dann Docker-Image:
                  Node-Version = .nvmrc, Pinning-Check, Lockfile-Check, npm ci, Lint,
                  Typcheck, Unit-Tests, npm audit (ab high), npm audit signatures
  --no-checks     nur das Docker-Image bauen (kein Node nötig)
  -h, --help      diese Hilfe

Umgebung:
  IMAGE=<name>              Image-Name (Default: pizza-shop)
  ALLOW_NODE_MISMATCH=1     abweichende Node-Version nur warnen statt abbrechen

Ergebnis: Image <IMAGE>:<git-sha>[-dirty] und <IMAGE>:local (docker buildx build --load)
EOF
}

CHECKS=1
case "$#:${1:-}" in
  0:) ;;
  1:--no-checks) CHECKS=0 ;;
  1:-h | 1:--help)
    usage
    exit 0
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac

cd "$(dirname "$0")/.."
IMAGE="${IMAGE:-pizza-shop}"
VERSION="$(git rev-parse --short HEAD 2>/dev/null || echo dev)"
if [ -n "$(git status --porcelain 2>/dev/null)" ]; then VERSION="${VERSION}-dirty"; fi

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() {
  printf '\033[1;31mFehler: %s\033[0m\n' "$*" >&2
  exit 1
}

# Docker + buildx vorab prüfen, damit die Gates nicht umsonst laufen
command -v docker >/dev/null 2>&1 || die "docker nicht gefunden"
docker buildx version >/dev/null 2>&1 || die "docker buildx nicht verfügbar (Paket docker-buildx bzw. Docker Desktop)"

if [ "$CHECKS" = 1 ]; then
  log "Node-Version prüfen (.nvmrc, wie setup-node im CI)"
  command -v node >/dev/null 2>&1 || die "node nicht gefunden"
  want="$(tr -d '[:space:]' <.nvmrc)"
  want="${want#v}"
  have="$(node --version)"
  have="${have#v}"
  if [ "$have" != "$want" ]; then
    msg="Node ${have} statt ${want} (.nvmrc) – z.B. 'nvm use' oder 'fnm use'"
    if [ "${ALLOW_NODE_MISMATCH:-0}" = 1 ]; then
      printf '\033[1;33mWarnung: %s\033[0m\n' "$msg" >&2
    else
      die "${msg}; ALLOW_NODE_MISMATCH=1 macht daraus eine Warnung"
    fi
  else
    echo "Node ${have} = .nvmrc"
  fi

  log "Pinning-Check (Actions per SHA, Images per Digest, .nvmrc = Dockerfile)"
  bash scripts/check-pins.sh
  log "Lockfile-Integrität (jeder Eintrag mit sha512-integrity + Registry-URL)"
  node scripts/check-lockfile.mjs
  log "Abhängigkeiten exakt nach Lockfile installieren (npm ci, ohne Install-Skripte)"
  npm ci --ignore-scripts --no-fund
  log "Lint (inkl. eslint-plugin-security)"
  npm run lint
  log "Statischer Typcheck (tsc --noEmit)"
  npm run typecheck
  log "Unit-Tests"
  npm run test:unit
  log "Bekannte Schwachstellen in Abhängigkeiten (npm audit, ab high – wie CI)"
  npm audit --audit-level=high
  log "Registry-Signaturen und Attestierungen (npm audit signatures – wie CI)"
  npm audit signatures
fi

log "Docker-Image bauen (buildx, --load): ${IMAGE}:${VERSION}"
docker buildx build --pull --load \
  --build-arg VERSION="${VERSION}" \
  -t "${IMAGE}:${VERSION}" -t "${IMAGE}:local" .

log "Fertig"
echo "Starten:  APP_IMAGE=${IMAGE}:${VERSION} docker compose up -d"
echo "          (ohne build.sh: docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build)"
echo "Prüfen:   ./scripts/healthcheck.sh"
