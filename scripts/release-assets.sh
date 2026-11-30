#!/usr/bin/env bash
# Erzeugt die Installationsdateien für ein GitHub-Release (aufgerufen von .github/workflows/release.yml):
#   <ziel>/docker-compose.yml   docker-compose.yml mit APP_IMAGE-Default = <image>:<tag>@sha256:<digest>
#   <ziel>/env.example          .env.example mit derselben APP_IMAGE-Zeile (ohne führenden Punkt, weil
#                               GitHub Release-Anhänge mit "." am Anfang umbenennt)
# Damit ist das Release ohne git clone installierbar und zeigt fest auf das geprüfte Image.
#
#   bash scripts/release-assets.sh ghcr.io/eebebeebe/pizza-shop:v1.0.0-build.3@sha256:<64 hex> release-assets
set -euo pipefail

ref="${1:?Aufruf: release-assets.sh <image>:<tag>@sha256:<digest> <zielverzeichnis>}"
out="${2:?Zielverzeichnis fehlt}"
cd "$(dirname "$0")/.."

# Nur Tag + Digest zulassen (keine Sonderzeichen, die sed oder YAML stören könnten)
if ! [[ "$ref" =~ ^[a-z0-9]+([._/-][a-z0-9]+)*:[A-Za-z0-9_][A-Za-z0-9._-]{0,127}@sha256:[0-9a-f]{64}$ ]]; then
  echo "FEHLER: Image-Referenz muss <name>:<tag>@sha256:<digest> sein: $ref" >&2
  exit 1
fi

mkdir -p "$out"
{
  echo "# Release-Datei: App-Image fest auf ${ref%%@*} + Digest gepinnt (erzeugt von scripts/release-assets.sh)."
  sed -E "s|^([[:space:]]*image:[[:space:]]*)\\$\\{APP_IMAGE:-[^}]*\\}|\\1\${APP_IMAGE:-${ref}}|" docker-compose.yml
} >"$out/docker-compose.yml"
sed -E "s|^APP_IMAGE=.*|APP_IMAGE=${ref}|" .env.example >"$out/env.example"

# Jede Ersetzung muss genau einmal gegriffen haben (sonst hat sich das Format der Vorlage geändert)
n_compose="$(grep -cF "image: \${APP_IMAGE:-${ref}}" "$out/docker-compose.yml" || true)"
n_env="$(grep -cxF "APP_IMAGE=${ref}" "$out/env.example" || true)"
if [ "$n_compose" != 1 ] || [ "$n_env" != 1 ]; then
  echo "FEHLER: APP_IMAGE nicht eindeutig ersetzt (docker-compose.yml: $n_compose, .env.example: $n_env)" >&2
  exit 1
fi
echo "Release-Dateien in $out/: docker-compose.yml, env.example (APP_IMAGE=${ref})"
