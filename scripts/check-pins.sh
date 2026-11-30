#!/usr/bin/env bash
# Pinning-Check (Build & Supply Chain, Kriterium 3.1): bricht ab, sobald eine Fremd-Version nicht fest
# mit Tag + Prüfsumme/Commit referenziert ist. Läuft als erster Schritt im CI-Job "quality".
#
#   bash scripts/check-pins.sh            prüft das Repository, in dem das Skript liegt
#   bash scripts/check-pins.sh <verz>     prüft ein anderes Verzeichnis (z.B. eine Kopie für den Positivtest)
#
# Regeln:
#   1. Jede Action (uses:) per 40-stelligem Commit-SHA; docker://-Actions per @sha256-Digest
#   2. Jedes Container-Image (Workflows: image:/container:/driver-opts, Compose: image:, Dockerfile: FROM) mit @sha256-Digest
#      (Ausnahme: pizza-shop:local in docker-compose.build.yml = lokales Build-Ergebnis, kein Fremd-Image)
#   3. Kein "# syntax="-Frontend ohne Digest, kein ARG/Variable im FROM (für Dependabot unsichtbar)
#   4. Actions, die Tools nachladen, mit expliziter Version (trivy-action: version, sbom-action: syft-version,
#      setup-buildx-action: driver-opts image=); gitleaks-action (Binary ohne Prüfsumme) ist verboten
#   5. .nvmrc = exakte Node-Version des Basis-Images im Dockerfile
#   6. Postgres-Image im CI-Service = Postgres-Image in docker-compose.yml (Tag + Digest)
set -euo pipefail
shopt -s nullglob

root="${1:-$(dirname "$0")/..}"
cd "$root"

fail=0
checked=0
err() { printf 'FEHLER: %s\n' "$*" >&2; fail=1; }

digest_re='@sha256:[0-9a-f]{64}'
workflows=(.github/workflows/*.yml .github/workflows/*.yaml)
composefiles=(docker-compose*.yml docker-compose*.yaml compose*.yml compose*.yaml)
dockerfiles=(Dockerfile Dockerfile.* *.Dockerfile)

# Wert einer YAML-Zeile "key: wert # kommentar" ohne Anführungszeichen und Kommentar
yaml_value() { sed -E '/:/!s/.*//; s/^[^:]*:[[:space:]]*//; s/[[:space:]]+#.*$//; s/^["'\'']//; s/["'\'']$//'; }

# ---------- 1. Actions per Commit-SHA ----------
for f in "${workflows[@]}"; do
  while IFS=: read -r ln line; do
    ref="$(printf '%s' "$line" | yaml_value)"
    checked=$((checked + 1))
    case "$ref" in
      ./*) ;; # lokale Action/Workflow im selben Repo
      docker://*) [[ "$ref" =~ $digest_re$ ]] || err "$f:$ln: Docker-Action ohne @sha256-Digest: $ref" ;;
      *) [[ "$ref" =~ ^[^@[:space:]]+@[0-9a-f]{40}$ ]] || err "$f:$ln: Action nicht per Commit-SHA gepinnt: $ref" ;;
    esac
  done < <(grep -nE '^[[:space:]]*(-[[:space:]]+)?uses:' "$f" || true)
done

# ---------- 2. Container-Images in Workflows und Compose ----------
for f in "${workflows[@]}" "${composefiles[@]}"; do
  while IFS=: read -r ln line; do
    ref="$(printf '%s' "$line" | yaml_value)"
    [ -n "$ref" ] || continue # z.B. "container:" als Mapping ohne Wert
    checked=$((checked + 1))
    # Erlaubt: Digest aus einem vorherigen Schritt/Job (z.B. sbom-action auf das gerade gepushte Image)
    if [[ "$ref" =~ $digest_re ]] || [[ "$ref" =~ @\$\{\{[[:space:]]*(steps|needs)\.[A-Za-z0-9_-]+\.outputs\.digest[[:space:]]*\}\}$ ]]; then
      continue
    fi
    # Erlaubt: Name des lokalen Build-Ergebnisses in docker-compose.build.yml (wird gebaut, nie gezogen)
    if [ "$ref" = "pizza-shop:local" ] && [[ "$f" == docker-compose.build.y*ml ]]; then
      continue
    fi
    err "$f:$ln: Image ohne @sha256-Digest: $ref"
  done < <(grep -nE '^[[:space:]]*(-[[:space:]]+)?(image|container):' "$f" || true) # auch Kurzform "container: <image>"
  while IFS=: read -r ln ref; do
    checked=$((checked + 1))
    [[ "$ref" =~ $digest_re$ ]] || err "$f:$ln: BuildKit-/driver-Image ohne @sha256-Digest: ${ref#image=}"
  done < <(grep -noE 'driver-opts:.*image=[^[:space:],"'\'']+' "$f" | sed -E 's/^([0-9]+):.*(image=)/\1:\2/' || true)
done

# ---------- 3. Dockerfile: FROM mit Digest, kein ungepinntes Frontend ----------
node_versions=()
for f in "${dockerfiles[@]}"; do
  [ -f "$f" ] || continue
  if syntax="$(grep -m1 -iE '^#[[:space:]]*syntax=' "$f")"; then
    [[ "$syntax" =~ $digest_re ]] || err "$f: '# syntax=' lädt ein Frontend ohne Digest: $syntax"
  fi
  stages=" "
  while IFS=: read -r ln line; do
    # FROM [--platform=…] <ref> [AS <name>]
    read -r -a w <<<"$line"
    i=1
    [[ "${w[$i]:-}" == --* ]] && i=$((i + 1))
    ref="${w[$i]:-}"
    name="${w[$((i + 2))]:-}"
    checked=$((checked + 1))
    if [[ "$stages" == *" ${ref,,} "* ]]; then
      : # Verweis auf eine vorherige Build-Stage
    elif [[ "$ref" == *'$'* ]]; then
      err "$f:$ln: FROM mit Variable ($ref) – für Dependabot unsichtbar, bitte Literal mit Digest"
    elif ! [[ "$ref" =~ $digest_re$ ]]; then
      err "$f:$ln: Basis-Image ohne @sha256-Digest: $ref"
    fi
    if [[ "$ref" =~ ^(docker\.io/)?(library/)?node:([0-9]+\.[0-9]+\.[0-9]+)(-[^@]*)?@ ]]; then
      node_versions+=("${BASH_REMATCH[3]}")
    fi
    [ -n "$name" ] && stages+="${name,,} "
  done < <(grep -niE '^[[:space:]]*FROM[[:space:]]' "$f" || true)
done

# ---------- 4. Tool-Downloads durch Actions: explizite Version ----------
# Zerlegt jede Workflow-Datei in Listeneinträge (Steps) und prüft die Pflicht-Inputs je Action.
for f in "${workflows[@]}"; do
  out="$(awk -v file="$f" '
    function indent(s) { match(s, /^ */); return RLENGTH }
    function flush() {
      if (blk == "") return
      if (blk ~ /uses:[ \t]*aquasecurity\/trivy-action@/ && blk !~ /\n[ \t]*version:[ \t]*[^ \t0-9]?v?[0-9]+\.[0-9]+\.[0-9]+/)
        print file ":" start ": trivy-action ohne explizite Trivy-Version (with: version: vX.Y.Z)"
      if (blk ~ /uses:[ \t]*anchore\/sbom-action@/ && blk !~ /\n[ \t]*syft-version:[ \t]*[^ \t0-9]?v?[0-9]+\.[0-9]+\.[0-9]+/)
        print file ":" start ": sbom-action ohne explizite Syft-Version (with: syft-version: vX.Y.Z)"
      if (blk ~ /uses:[ \t]*docker\/setup-buildx-action@/ && blk !~ /\n[ \t]*driver-opts:[^\n]*image=/)
        print file ":" start ": setup-buildx-action ohne gepinntes BuildKit-Image (with: driver-opts: image=…@sha256:…)"
      if (blk ~ /uses:[ \t]*gitleaks\/gitleaks-action@/)
        print file ":" start ": gitleaks-action lädt das gitleaks-Binary ohne Prüfsumme – gepinntes Container-Image verwenden"
      blk = ""
    }
    /^[ \t]*(#.*)?$/ { next }
    {
      ind = indent($0)
      if ($0 ~ /^ *- / && (blk == "" || ind <= bind)) { flush(); blk = "\n" $0; bind = ind; start = NR; next }
      if (blk != "" && ind <= bind) flush()
      if (blk != "") blk = blk "\n" $0
    }
    END { flush() }
  ' "$f")"
  checked=$((checked + 1))
  if [ -n "$out" ]; then
    while IFS= read -r m; do err "$m"; done <<<"$out"
  fi
done

# ---------- 5. .nvmrc = Node-Version des Basis-Images ----------
checked=$((checked + 1))
if [ ! -f .nvmrc ]; then
  err ".nvmrc fehlt"
else
  nvmrc="$(tr -d '[:space:]' <.nvmrc)"
  nvmrc="${nvmrc#v}"
  if ! [[ "$nvmrc" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    err ".nvmrc enthält keine exakte Version (X.Y.Z): '$nvmrc'"
  elif [ "${#node_versions[@]}" -eq 0 ]; then
    err "kein node:X.Y.Z-Basis-Image im Dockerfile gefunden (Abgleich mit .nvmrc unmöglich)"
  else
    while IFS= read -r v; do
      [ "$v" = "$nvmrc" ] || err ".nvmrc ($nvmrc) ≠ Node-Version im Dockerfile ($v)"
    done < <(printf '%s\n' "${node_versions[@]}" | sort -u)
  fi
fi

# ---------- 6. Postgres: CI-Service = Compose ----------
pg_refs() { grep -hE '^[[:space:]]*(-[[:space:]]+)?image:[[:space:]]*["'\'']?(docker\.io/)?(library/)?postgres:' "$@" 2>/dev/null | yaml_value | sort -u; }
checked=$((checked + 1))
compose_pg="$( ((${#composefiles[@]})) && pg_refs "${composefiles[@]}" || true)"
ci_pg="$( ((${#workflows[@]})) && pg_refs "${workflows[@]}" || true)"
if [ -n "$compose_pg" ] && [ -n "$ci_pg" ]; then
  if [ "$(printf '%s\n' "$compose_pg" | wc -l)" -ne 1 ]; then
    err "mehrere Postgres-Images in Compose: $(echo "$compose_pg" | tr '\n' ' ')"
  fi
  while IFS= read -r r; do
    [ "$r" = "$compose_pg" ] || err "Postgres-Image im CI ($r) ≠ docker-compose ($compose_pg)"
  done <<<"$ci_pg"
fi

if [ "$fail" -ne 0 ]; then
  echo "Pinning-Check FEHLGESCHLAGEN." >&2
  exit 1
fi
echo "Pinning-Check OK: ${checked} Prüfungen – Actions per SHA, Images per Digest, Tool-Versionen explizit, .nvmrc = Dockerfile (${nvmrc}), Postgres CI = Compose."
