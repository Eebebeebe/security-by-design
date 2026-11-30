#!/bin/sh
# SAST mit Semgrep – lokal und im CI mit denselben Regeln, Flags und derselben Semgrep-Version.
#
#   npm run sast                 startet das in security.yml gepinnte Semgrep-Image (Tag + Digest) per Docker
#   sh scripts/sast.sh --inner   läuft direkt mit dem semgrep im PATH (so im CI-Job, der im Image läuft)
#
# Ablauf: 1) Regeltests: jede "ruleid:"/"ok:"-Annotation in tests/semgrep/ muss stimmen
#         2) Scan: Registry-Regeln + .semgrep/project-rules.yml, Abbruch ab WARNING (--error)
set -eu

cd "$(dirname "$0")/.."

if [ "${1:-}" != "--inner" ]; then
  # Single Source of Truth für die Version: das Image aus dem CI-Workflow
  image="$(grep -oE 'semgrep/semgrep:[^[:space:]]+@sha256:[0-9a-f]{64}' .github/workflows/security.yml | head -n 1)"
  [ -n "$image" ] || { echo "sast: gepinntes Semgrep-Image in security.yml nicht gefunden" >&2; exit 1; }
  exec docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$PWD:/src" -w /src "$image" sh scripts/sast.sh --inner
fi

echo "==> Semgrep-Regeltests (tests/semgrep/)"
# semgrep --test akzeptiert nur ein Ziel je Aufruf -> TS- und JS-Fixtures getrennt
for fixture in tests/semgrep/project-rules.ts tests/semgrep/project-rules.js; do
  semgrep --test --metrics=off --config .semgrep/project-rules.yml "$fixture"
done

echo "==> Semgrep-Scan (Registry-Regeln + projektspezifische Regeln)"
# INFO-Befunde (z.B. "Helmet ist korrekt gesetzt") blockieren nicht.
# tests/semgrep enthält absichtlich unsicheren Code (Fixtures) -> vom Scan ausgenommen.
semgrep scan --metrics=off \
  --config p/javascript --config p/typescript --config p/nodejsscan \
  --config p/expressjs --config p/secrets \
  --config .semgrep/project-rules.yml \
  --exclude node_modules --exclude docs --exclude tests/semgrep \
  --severity ERROR --severity WARNING \
  --sarif-output=semgrep.sarif --text --error
