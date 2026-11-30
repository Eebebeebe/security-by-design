# Datenfluss & Vertrauensgrenzen

## Überblick

```mermaid
flowchart LR
  subgraph Internet["🌐 Nicht vertrauenswürdig"]
    K[Kunde / Browser]
    A[Admin / Browser]
    X[Angreifer]
  end

  P["TLS-Reverse-Proxy<br/>(nicht Teil des Repos)<br/>setzt X-Forwarded-For"]
  M[Monitoring / Docker-HEALTHCHECK]

  subgraph App["🔒 Container: pizza-shop (non-root, read-only FS, Port nur 127.0.0.1)"]
    direction TB
    H["Health: /healthz · /readyz<br/>vor dem Rate-Limit,<br/>/readyz: 1 s Cache, 1 DB-Check gleichzeitig"]
    MW["① Security-Middleware<br/>Helmet (CSP, HSTS …) · Rate-Limit<br/>JSON ≤ 10 kB · requestId · TRUST_PROXY"]
    AUTH["② Admin-Schutz<br/>Origin/JSON-Check (CSRF)<br/>Session-Cookie → DB-Lookup"]
    VAL["③ Validierung (zod, strict)<br/>Fail Fast: ungültig ⇒ 400,<br/>KEIN DB-Zugriff"]
    SVC["④ Route-Handler + Fachlogik<br/>Preise aus DB · Transaktion · FOR UPDATE<br/>Zustandsautomat Bestellstatus"]
    ERR["⑤ Fehlerbehandlung<br/>Client: Code + requestId<br/>Log: Details"]
    LOG[("JSON-Logs<br/>STDOUT / Datei<br/>(Redaction)")]
  end

  subgraph DB["🔒 Netz 'backend' (nicht exponiert)"]
    PG[("PostgreSQL<br/>CHECK-Constraints<br/>Token nur als Hash")]
  end

  K -- "HTTPS: Bestellung, Tracking-Token im Header" --> P
  A -- "HTTPS: Login, Admin-Aktionen, Bestellliste (Cookie)" --> P
  X -. "Injection, XSS, CSRF, Brute Force, IDOR, Bestell-Flut" .-> P
  P -- "HTTP (nur lokal/intern)" --> MW
  P -- HTTP --> H
  M -- "HTTP, ohne Anmeldung" --> H
  H -- "SELECT 1 + Migrationsstand" --> PG
  MW --> AUTH --> VAL
  MW --> VAL
  VAL --> SVC -- "nur parametrisierte SQL" --> PG
  SVC -. Fehler .-> ERR
  VAL -. ValidationError .-> ERR
  MW -- "http.request (IP, Admin-Name)" --> LOG
  SVC -- "audit / order.created" --> LOG
  H -- "health.heartbeat" --> LOG
  ERR --> LOG
```

**Vertrauensgrenzen**
0. **Internet → TLS-Proxy → App:** Die App spricht nur HTTP und lauscht in Compose nur auf `127.0.0.1`; TLS terminiert ein Reverse-Proxy außerhalb des Repos. `X-Forwarded-For` wird nur so vielen Hops bzw. nur den Proxy-IPs/CIDRs geglaubt, die `TRUST_PROXY` nennt (Default: keinem, `true` verweigert den Start) – sonst könnte jeder seine IP für Rate-Limits und Logs fälschen. `COOKIE_SECURE=true` + HSTS setzen voraus, dass der Proxy HTTPS anbietet.
1. **Internet → App:** Alles aus dem Request (Body, Query, Pfad, Header, Cookies) ist unvertrauenswürdig und wird in ③ gegen eine Allowlist geprüft.
2. **App → Datenbank:** Nur parametrisierte Queries; Spaltennamen kommen nie aus Eingaben. Die DB erzwingt zusätzlich Invarianten (Bestand ≥ 0, Preis > 0, gültige Status).
3. **App → Log:** Geheimnisse (Passwort, Token, Cookie) und Telefonnummer werden geschwärzt, Kundendaten (Name, Adresse) nicht geloggt. Client-IP und Benutzername (Admin, Fehl-Login) werden bewusst geloggt (Angriffserkennung, Audit), Aufbewahrung über die Log-Rotation begrenzt ([SCHUTZKONZEPT 4.1](SCHUTZKONZEPT.md#41-strukturierte-maschinenlesbare-logs)). Steuerzeichen werden schon bei der Validierung abgelehnt (Log-Injection).
4. **Server → Browser:** Ausgabe nur als JSON; das Frontend fügt Daten ausschließlich per `textContent` ein, die CSP verbietet Inline-Skripte.

## Schutzbedürftige Datenflüsse

| # | Fluss | Daten | Eingangsprüfung | Senke | Schutz |
|---|---|---|---|---|---|
| F1 | Kunde → `POST /api/orders` → `orders`, `order_items`, `products.stock` | Name, Adresse, Telefon, Produkt-IDs, Mengen | `createOrderBody` (strict, Längen, Regex, Menge 1–20, Duplikate) | Postgres (Transaktion) | Preise nur aus DB (keine Preismanipulation), `SELECT … FOR UPDATE` (kein Überverkauf), atomar (alles oder nichts) |
| F2 | Server → Kunde: Tracking-Token | 256-Bit-Zufallstoken | – | Antwort (einmalig) | Nur SHA-256-Hash gespeichert |
| F3 | Kunde → `GET /api/orders/:id` | Order-UUID, Token (Header) | `uuidParam`, `orderTokenHeader` | Postgres | Timing-sicherer Hash-Vergleich, gleiche 404 für „falsches Token“ und „existiert nicht“ (IDOR), keine Personendaten in der Antwort |
| F4 | Admin → `POST /api/admin/login` | Benutzername, Passwort | `loginBody` | Postgres `admin_users` | scrypt-Hash, Dummy-Hash gegen User-Enumeration, Rate-Limit, gleiche Fehlermeldung |
| F5 | Server → Admin: Session | 256-Bit-Token | – | Cookie | `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/admin`; DB speichert nur Hash; Ablauf + serverseitiger Logout |
| F6 | Admin → Sortiment/Bestand/Status | Produktdaten, Bestandswerte, Status | `createProductBody`, `updateProductBody`, `stockBody`, `orderStatusBody` | Postgres | Session-Pflicht, CSRF-Schutz, Allowlist-Spalten-Mapping, Zustandsautomat, Audit-Log |
| F7 | Kunde → `GET /api/products?q=` | Suchbegriff | `productListQuery` (≤ 50 Zeichen, keine Steuerzeichen) | Postgres `ILIKE` | Parameter + escapte Wildcards |
| F8 | App → Logs | Request-Metadaten inkl. Client-IP, Benutzername (Admin/Fehl-Login), Fehler, Audit | – | STDOUT/Datei | Pfad ohne Query-String, Redaction, keine Kundendaten in Fach-Events, Rotation begrenzt die Aufbewahrung |
| F9 | Admin → `GET /api/admin/orders?status=&limit=` | **liest** Name, Adresse, PLZ, Ort, Telefon aller Bestellungen | `adminOrdersQuery` (Status-Enum, `limit` 1–100) | Antwort an Admin-Browser | Session-Pflicht, `Cache-Control: no-store`, nur parametrisierte SQL; im Log nur `http.request` mit Admin-Name und Pfad (ohne Query), kein eigenes `audit`-Event für Lesezugriffe (Restrisiko, [SCHUTZKONZEPT §6](SCHUTZKONZEPT.md#6-restrisiken--nächste-schritte)) |
| F10 | Monitoring → `/healthz`, `/readyz` | Status, Checks (`database`, `migrations`), `uptimeSec` | – (keine Eingaben) | Postgres (`/readyz`) | öffentlich und bewusst ungedrosselt; `/readyz`-Ergebnis 1 s wiederverwendet, gleichzeitige Aufrufe teilen sich einen Check (höchstens ein DB-Check pro Sekunde), 2-s-Timeout; Fehlerursache (`reason`) nur im Log, nicht in der Antwort |

## Wo die Prüfungen im Code liegen

- Eingabe-Schemas: [`src/schemas/index.ts`](../src/schemas/index.ts)
- Konfiguration: [`src/config.ts`](../src/config.ts)
- Middleware-Reihenfolge: [`src/app.ts`](../src/app.ts)
- Admin-Schutz/CSRF: [`src/middleware/auth.ts`](../src/middleware/auth.ts)
- Fehlerbehandlung: [`src/middleware/errorHandler.ts`](../src/middleware/errorHandler.ts), [`src/errors.ts`](../src/errors.ts)
- Bestelllogik: [`src/services/orderService.ts`](../src/services/orderService.ts)
- Health-Endpunkte: [`src/health.ts`](../src/health.ts)
- DB-Constraints: [`db/migrations/001_init.sql`](../db/migrations/001_init.sql)
