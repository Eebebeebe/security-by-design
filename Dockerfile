# Basis-Image mit exaktem Release-Tag UND Digest gepinnt (Supply Chain: reproduzierbar, nicht austauschbar).
# Bewusst als Literal in beiden FROM-Zeilen (kein ARG), damit Dependabot (package-ecosystem: docker) es erkennt.
# Kein "# syntax="-Header: es wird nur das im BuildKit eingebaute Dockerfile-Frontend genutzt (kein Nachladen).
# Tag muss zu .nvmrc passen – erzwungen durch scripts/check-pins.sh (CI).

# ---------- Build-Stage: kompiliert TypeScript, enthält Dev-Abhängigkeiten ----------
FROM node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS build
WORKDIR /app
COPY package.json package-lock.json ./
# npm ci: installiert exakt den Lockfile-Stand inkl. Integritäts-Hashes; --ignore-scripts: keine install-Hooks fremder Pakete
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

# ---------- Runtime-Stage: nur was zur Laufzeit nötig ist ----------
FROM node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS runtime
ARG VERSION=dev
LABEL org.opencontainers.image.title="pizza-shop" \
      org.opencontainers.image.description="Pizza-Webshop (Security-by-Design-Demo)" \
      org.opencontainers.image.version="${VERSION}"
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
# npm/npx/corepack werden zur Laufzeit nicht gebraucht -> entfernen (kleinere Angriffsfläche, weniger CVEs)
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# Dateien gehören root, der Prozess läuft als "node" -> die App kann ihren eigenen Code nicht verändern
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY public ./public
COPY db/migrations ./db/migrations
# Einziges beschreibbares Verzeichnis: Log-Datei (für scripts/analyze-logs). Rest bleibt read-only.
RUN mkdir -p /var/log/pizza && chown node:node /var/log/pizza
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "dist/tools/healthcheck.js"]
CMD ["node", "dist/server.js"]
