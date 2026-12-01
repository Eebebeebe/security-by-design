# Datenfluss und Vertrauensgrenzen

Das Diagramm zeigt, welche Wege Daten durch die App nehmen und an welchen Stellen sie geprüft werden. Die Kreise ① bis ⑤ markieren die Reihenfolge der Schutzschichten in einem Request.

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

## Vertrauensgrenzen

**0. Internet → TLS-Proxy → App.** Die App spricht nur HTTP und lauscht unter Compose nur auf `127.0.0.1`. TLS übernimmt ein Reverse-Proxy, der nicht Teil des Repos ist. Den Header `X-Forwarded-For` glaubt die App nur so vielen Hops oder nur den Proxy-IPs bzw. CIDRs, die in `TRUST_PROXY` stehen. Standardmäßig ist das keiner, und `true` verhindert den Start. Sonst könnte jeder seine IP fälschen und damit Rate-Limits und Logs aushebeln. `COOKIE_SECURE=true` und HSTS funktionieren nur, wenn der Proxy HTTPS anbietet.

**1. Internet → App.** Alles, was im Request steckt, ist nicht vertrauenswürdig: Body, Query, Pfad, Header und Cookies. In Schritt ③ wird alles gegen eine Allowlist geprüft.

**2. App → Datenbank.** Es gibt nur parametrisierte Queries, Spaltennamen kommen nie aus Eingaben. Die Datenbank sichert zusätzlich ihre eigenen Regeln ab: Bestand ≥ 0, Preis > 0 und nur gültige Status.

**3. App → Log.** Geheimnisse wie Passwort, Token und Cookie werden geschwärzt, ebenso die Telefonnummer. Name und Adresse von Kunden loggen wir gar nicht. Client-IP und Benutzername (Admin, Fehl-Login) loggen wir dagegen absichtlich, um Angriffe zu erkennen und für das Audit. Wie lange sie bleiben, begrenzt die Log-Rotation ([Schutzkonzept 4.1](SCHUTZKONZEPT.md#41-strukturierte-maschinenlesbare-logs)). Steuerzeichen lehnt schon die Validierung ab, damit niemand gefälschte Zeilen ins Log schreiben kann.

**4. Server → Browser.** Der Server antwortet nur mit JSON. Das Frontend fügt Daten ausschließlich per `textContent` ein, und die CSP verbietet Inline-Skripte.

## Schutzbedürftige Datenflüsse

| # | Fluss | Daten | Eingangsprüfung | Ziel | Schutz |
|---|---|---|---|---|---|
| F1 | Kunde → `POST /api/orders` → `orders`, `order_items`, `products.stock` | Name, Adresse, Telefon, Produkt-IDs, Mengen | `createOrderBody`: strict, Längen, Regex, Menge 1–20, keine Duplikate | Postgres (Transaktion) | Preise kommen nur aus der DB, Kunden können sie also nicht manipulieren. `SELECT … FOR UPDATE` verhindert Überverkauf. Die Bestellung wird ganz oder gar nicht gespeichert. |
| F2 | Server → Kunde: Tracking-Token | 256-Bit-Zufallstoken | – | Antwort (nur einmal) | Gespeichert wird nur der SHA-256-Hash. |
| F3 | Kunde → `GET /api/orders/:id` | Bestell-UUID, Token im Header | `uuidParam`, `orderTokenHeader` | Postgres | Hash-Vergleich in konstanter Zeit. „Falsches Token“ und „gibt es nicht“ liefern dieselbe 404, damit niemand fremde Bestellungen erraten kann (IDOR). Die Antwort enthält keine Personendaten. |
| F4 | Admin → `POST /api/admin/login` | Benutzername, Passwort | `loginBody` | Postgres `admin_users` | scrypt-Hash. Auch bei unbekanntem Benutzer wird ein Dummy-Hash berechnet, damit man an der Antwortzeit nicht erkennt, ob es ihn gibt. Dazu Rate-Limit und immer dieselbe Fehlermeldung. |
| F5 | Server → Admin: Session | 256-Bit-Token | – | Cookie | `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/admin`. Die DB speichert nur den Hash. Sitzungen laufen ab und werden beim Logout auch serverseitig beendet. |
| F6 | Admin → Sortiment, Bestand, Status | Produktdaten, Bestandswerte, Status | `createProductBody`, `updateProductBody`, `stockBody`, `orderStatusBody` | Postgres | Nur mit Session, mit CSRF-Schutz. Spalten werden über eine feste Zuordnung gewählt. Der Status folgt einem Zustandsautomaten, jede Änderung kommt ins Audit-Log. |
| F7 | Kunde → `GET /api/products?q=` | Suchbegriff | `productListQuery`: höchstens 50 Zeichen, keine Steuerzeichen | Postgres `ILIKE` | Als Parameter übergeben, Platzhalterzeichen werden maskiert. |
| F8 | App → Logs | Request-Metadaten mit Client-IP, Benutzername (Admin oder Fehl-Login), Fehler, Audit | – | STDOUT/Datei | Pfad ohne Query-String, Schwärzung, keine Kundendaten in Fach-Events. Die Rotation begrenzt die Aufbewahrung. |
| F9 | Admin → `GET /api/admin/orders?status=&limit=` | **liest** Name, Adresse, PLZ, Ort und Telefon aller Bestellungen | `adminOrdersQuery`: Status aus fester Liste, `limit` 1–100 | Antwort an den Admin-Browser | Nur mit Session, `Cache-Control: no-store`, nur parametrisierte SQL. Im Log steht nur `http.request` mit Admin-Name und Pfad (ohne Query). Für Lesezugriffe gibt es kein eigenes `audit`-Event, das ist ein bekanntes Restrisiko ([Schutzkonzept §6](SCHUTZKONZEPT.md#6-restrisiken-und-nächste-schritte)). |
| F10 | Monitoring → `/healthz`, `/readyz` | Status, Checks (`database`, `migrations`), `uptimeSec` | – (keine Eingaben) | Postgres (`/readyz`) | Öffentlich und absichtlich nicht gedrosselt. Das Ergebnis von `/readyz` wird eine Sekunde wiederverwendet, gleichzeitige Aufrufe teilen sich einen Check. So gibt es höchstens einen DB-Check pro Sekunde, mit 2 Sekunden Timeout. Den Fehlergrund (`reason`) gibt es nur im Log, nicht in der Antwort. |

## Wo die Prüfungen im Code liegen

- Eingabe-Schemas: [`src/schemas/index.ts`](../src/schemas/index.ts)
- Konfiguration: [`src/config.ts`](../src/config.ts)
- Reihenfolge der Middleware: [`src/app.ts`](../src/app.ts)
- Admin-Schutz und CSRF: [`src/middleware/auth.ts`](../src/middleware/auth.ts)
- Fehlerbehandlung: [`src/middleware/errorHandler.ts`](../src/middleware/errorHandler.ts), [`src/errors.ts`](../src/errors.ts)
- Bestelllogik: [`src/services/orderService.ts`](../src/services/orderService.ts)
- Health-Endpunkte: [`src/health.ts`](../src/health.ts)
- Regeln in der Datenbank: [`db/migrations/001_init.sql`](../db/migrations/001_init.sql)
