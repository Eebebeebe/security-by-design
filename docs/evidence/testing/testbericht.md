## Testbericht

Commit `2cdd21c` + nicht committete Änderungen · Testlauf 2026-11-30T00:36:06.642Z

**275 bestanden**, 0 fehlgeschlagen, 0 übersprungen (gesamt 275)

### tests/integration/admin.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Admin-Authentifizierung > Session-Cookie ist HttpOnly, SameSite=Strict und auf /api/admin beschränkt | 93 ms |
| ✅ | Admin-Authentifizierung > falsches Passwort und unbekannter Benutzer liefern dieselbe Antwort | 125 ms |
| ✅ | Admin-Authentifizierung > Session-Token wird nur gehasht gespeichert | 61 ms |
| ✅ | Admin-Authentifizierung > Logout invalidiert die Session serverseitig | 69 ms |
| ✅ | Admin-Authentifizierung > abgelaufene Session wird abgelehnt | 64 ms |
| ✅ | Admin-Authentifizierung > Rate-Limit bremst Brute-Force auf den Login | 153 ms |
| ✅ | Login-Rate-Limit (IP + Benutzername, Proxy-Vertrauen) > erfolgreiche Logins zählen nicht -> der Admin sperrt sich nicht selbst aus | 242 ms |
| ✅ | Login-Rate-Limit (IP + Benutzername, Proxy-Vertrauen) > Varianten des Benutzernamens (Groß/Klein, Leerzeichen) teilen sich einen Zähler | 119 ms |
| ✅ | Login-Rate-Limit (IP + Benutzername, Proxy-Vertrauen) > Sperre gilt nur für die IP des Angreifers, nicht für den Admin an anderer IP | 153 ms |
| ✅ | Login-Rate-Limit (IP + Benutzername, Proxy-Vertrauen) > Durchprobieren vieler Benutzernamen von einer IP wird pro IP begrenzt | 352 ms |
| ✅ | Login-Rate-Limit (IP + Benutzername, Proxy-Vertrauen) > ohne TRUST_PROXY wird ein gefälschtes X-Forwarded-For ignoriert | 121 ms |
| ✅ | Login-Rate-Limit (IP + Benutzername, Proxy-Vertrauen) > TRUST_PROXY=1: nur der vom Proxy angehängte letzte Eintrag zählt | 123 ms |
| ✅ | Sortiment & Bestand > Produkt aus dem Sortiment nehmen -> verschwindet im Shop | 67 ms |
| ✅ | Sortiment & Bestand > Bestand setzen und relativ anpassen | 65 ms |
| ✅ | Sortiment & Bestand > Bestand kann nicht negativ werden | 62 ms |
| ✅ | Sortiment & Bestand > neues Produkt anlegen, doppelter Name -> 409 | 63 ms |
| ✅ | Sortiment & Bestand > Update ohne Felder oder mit unbekanntem Feld -> 400 | 70 ms |
| ✅ | Bestellungen verwalten > listet Bestellungen inkl. Kundendaten nur für Admins | 67 ms |
| ✅ | Bestellungen verwalten > erlaubt nur gültige Statusübergänge | 69 ms |
| ✅ | Bestellungen verwalten > Stornierung bucht den Bestand zurück | 65 ms |

### tests/integration/shop.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Produktkatalog > zeigt nur aktive Produkte mit Bestand | 58 ms |
| ✅ | Produktkatalog > filtert nach Kategorie und Suchbegriff | 40 ms |
| ✅ | Produktkatalog > LIKE-Wildcards im Suchbegriff werden wörtlich genommen | 35 ms |
| ✅ | Produktkatalog > inaktives Produkt ist auch per ID nicht abrufbar | 33 ms |
| ✅ | Bestellung > legt Bestellung an, rechnet mit DB-Preisen und reduziert den Bestand | 40 ms |
| ✅ | Bestellung > lehnt Überverkauf ab und ändert dann NICHTS (atomar) | 35 ms |
| ✅ | Bestellung > lehnt inaktive oder unbekannte Produkte ab | 36 ms |
| ✅ | Bestellung > parallele Bestellungen verkaufen nie mehr als vorhanden | 42 ms |
| ✅ | Bestellung > Bestellstatus nur mit korrektem Token (IDOR-Schutz) | 43 ms |
| ✅ | Bestellung > Tracking-Token wird nur gehasht gespeichert | 37 ms |
| ✅ | Health > readyz ist healthy, wenn DB und Schema passen | 35 ms |

### tests/unit/authService.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | AuthService.login > erfolgreicher Login speichert nur den Hash des Session-Tokens | 33 ms |
| ✅ | AuthService.login > Session läuft nach der konfigurierten TTL ab | 30 ms |
| ✅ | AuthService.login > jeder Login erzeugt ein neues Token (keine Session Fixation) | 59 ms |
| ✅ | AuthService.login > räumt abgelaufene Sessions beim Login auf | 27 ms |
| ✅ | AuthService.login > falsches Passwort -> null, keine Session | 30 ms |
| ✅ | AuthService.login > unbekannter Benutzer -> null und trotzdem Hash-Berechnung (gleiche Laufzeit) | 54 ms |
| ✅ | AuthService Sessions > resolveSession sucht nur per Hash und nur nicht abgelaufene Sessions | 0 ms |
| ✅ | AuthService Sessions > logout löscht die Session per Hash | 0 ms |
| ✅ | AuthService Sessions > ensureAdmin überschreibt ein bestehendes Passwort nicht | 27 ms |

### tests/unit/config.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Konfiguration (Fail Fast beim Start) > sichere Defaults: production, Secure-Cookies, kein Proxy-Trust | 3 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > verweigert Start ohne Admin-Passwort | 1 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > verweigert zu kurze / triviale Admin-Passwörter | 1 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > prüft ADMIN_PASSWORD auch in Entwicklung und Test | 0 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > Produktion: schwaches Passwort in DATABASE_URL -> Start verweigert | 1 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > Produktion: starkes DB-Passwort oder keins in der URL (PGPASSWORD/.pgpass) ist erlaubt | 0 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > Entwicklung/Test: triviales DB-Passwort erlaubt (lokale Test-DB, CI: test:test) | 0 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > meldet alle Probleme auf einmal (fehlendes Admin-Passwort UND schwaches DB-Passwort) | 1 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > verweigert ungültige Werte | 1 ms |
| ✅ | Konfiguration (Fail Fast beim Start) > gibt in der Fehlermeldung niemals den geheimen Wert aus | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > false/0/leer -> keinem Proxy vertrauen | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > Hop-Anzahl 1-5 | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > kommagetrennte IPs/CIDRs und Express-Namen | 5 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > true wird abgewiesen (jeder Client könnte X-Forwarded-For fälschen) | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > zu viele Hops -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > negative Zahl -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > keine kanonische Zahl -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > Kommazahl -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > keine IP -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > IPv4-Präfix > 32 -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > IPv6-Präfix > 128 -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > IPv4-Präfix /0 (= jedem vertrauen) -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > IPv6-Präfix /0 (= jedem vertrauen) -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > leerer Listeneintrag -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > doppelter Schrägstrich -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > Bool-Variante -> Start verweigert | 0 ms |
| ✅ | TRUST_PROXY (Reverse-Proxy-Vertrauen) > Fehlermeldung nennt nur die Position, nicht den Wert | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > zu kurz -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Platzhalter change-me… -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Standardwort mit Ziffern/Zeichen -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Standardwort Admin -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Standardwort in Leetspeak -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Standardwort mit Zeichen davor -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Wiederholung -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Zeichenfolge -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > zu wenige verschiedene Zeichen -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > zu wenig Entropie (nur Kleinbuchstaben, 13 Zeichen) -> abgewiesen | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Zufallswert (openssl rand -base64 24) -> akzeptiert | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > drei Zeichenklassen, 12 Zeichen -> akzeptiert | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > Passphrase -> akzeptiert | 0 ms |
| ✅ | passwordWeakness (Passwortstärke) > 14 Kleinbuchstaben -> akzeptiert | 0 ms |

### tests/unit/crypto.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Passwort-Hashing & Tokens > hash ist gesalzen und verifizierbar | 119 ms |
| ✅ | Passwort-Hashing & Tokens > kaputte Hash-Formate werden sicher abgelehnt | 0 ms |
| ✅ | Passwort-Hashing & Tokens > Tokens sind 256 Bit, URL-sicher und eindeutig | 2 ms |

### tests/unit/failfast.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > leere Bestellung -> 400 VALIDATION_FAILED, keine DB-Abfrage | 30 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > negative Menge -> 400 VALIDATION_FAILED, keine DB-Abfrage | 4 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > Menge zu groß -> 400 VALIDATION_FAILED, keine DB-Abfrage | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > Preis vom Client (Mass Assignment) -> 400 VALIDATION_FAILED, keine DB-Abfrage | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > SQL im productId -> 400 VALIDATION_FAILED, keine DB-Abfrage | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > doppeltes Produkt -> 400 VALIDATION_FAILED, keine DB-Abfrage | 2 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > ungültige PLZ -> 400 VALIDATION_FAILED, keine DB-Abfrage | 2 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > Steuerzeichen im Namen (Log Injection) -> 400 VALIDATION_FAILED, keine DB-Abfrage | 2 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > unbekanntes Feld -> 400 VALIDATION_FAILED, keine DB-Abfrage | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > Steuerzeichen im Login-Benutzernamen (Log Injection) -> 400 ohne DB | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > ungültige Produkt-ID im Pfad -> 400 ohne DB | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > Order-Lookup ohne gültiges Token-Format -> 400 ohne DB | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > kaputtes JSON -> 400 MALFORMED_REQUEST | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > zu großer Body (> 10 kB) -> 413 | 3 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > unbekannter Zeichensatz im Body -> 415 ohne DB | 2 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > kaputte Prozent-Kodierung im Pfad (/api/products/%E0%A4%A) -> 400 MALFORMED_REQUEST, warn statt error, ohne DB | 5 ms |
| ✅ | Fail Fast: ungültige Eingaben erreichen die Datenbank nie > kaputte Prozent-Kodierung im Pfad (/api/orders/%ZZ) -> 400 MALFORMED_REQUEST, warn statt error, ohne DB | 3 ms |
| ✅ | Sichere Fehlerbehandlung > unerwarteter Fehler -> generische 500 ohne Stacktrace/Interna, mit requestId | 4 ms |
| ✅ | Sichere Fehlerbehandlung > unbekannter API-Endpunkt -> 404 im Standardformat | 2 ms |
| ✅ | Sichere Fehlerbehandlung > Readiness meldet unhealthy (503), wenn die DB nicht erreichbar ist | 2 ms |
| ✅ | Sichere Defaults (HTTP-Header & Admin-Schutz) > setzt Security-Header und verrät kein Framework | 2 ms |
| ✅ | Sichere Defaults (HTTP-Header & Admin-Schutz) > API-Antworten werden nicht gecacht | 2 ms |
| ✅ | Sichere Defaults (HTTP-Header & Admin-Schutz) > Admin-Endpunkte ohne Session -> 401, ohne DB-Zugriff | 2 ms |
| ✅ | Sichere Defaults (HTTP-Header & Admin-Schutz) > Admin-Schreibzugriff von fremdem Origin -> 403 (CSRF-Schutz) | 2 ms |
| ✅ | Sichere Defaults (HTTP-Header & Admin-Schutz) > Admin-Schreibzugriff als Formular statt JSON -> 403 | 2 ms |
| ✅ | Sichere Defaults (HTTP-Header & Admin-Schutz) > übernimmt nur wohlgeformte X-Request-Id vom Client | 3 ms |

### tests/unit/healthcheck.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Health-Check-Meldungen (healthVerdict + healthcheck.sh) > gesund (kompaktes JSON) | 19 ms |
| ✅ | Health-Check-Meldungen (healthVerdict + healthcheck.sh) > gesund (eingerücktes JSON) | 13 ms |
| ✅ | Health-Check-Meldungen (healthVerdict + healthcheck.sh) > DB down (migrations=unknown ist kein eigener Grund) | 13 ms |
| ✅ | Health-Check-Meldungen (healthVerdict + healthcheck.sh) > Migrationen fehlen | 13 ms |
| ✅ | Health-Check-Meldungen (healthVerdict + healthcheck.sh) > keine JSON-Antwort (z.B. Proxy-Fehlerseite) | 13 ms |
| ✅ | Health-Check-Meldungen (healthVerdict + healthcheck.sh) > 200, aber Status nicht healthy | 13 ms |
| ✅ | Health-Check-Meldungen (healthVerdict + healthcheck.sh) > nicht erreichbar: gleiche Meldung, Exit 1 | 6 ms |

### tests/unit/junitSummary.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | junit-summary: Markdown-Escaping der Testnamen > Pipes im Testnamen zerschneiden die Tabelle nicht | 28 ms |
| ✅ | junit-summary: Markdown-Escaping der Testnamen > Backslash vor Pipe wird mit escaped (CodeQL js/incomplete-sanitization) | 26 ms |
| ✅ | junit-summary: Inhalt und Kopfzeile > zeigt den Testnamen, nicht den Dateinamen aus classname | 29 ms |
| ✅ | junit-summary: Inhalt und Kopfzeile > nennt Commit und Zeitpunkt des Testlaufs | 27 ms |

### tests/unit/logAnalysis.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Log-Auswertung > 100 % Verfügbarkeit bei durchgehend gesunden Heartbeats | 2 ms |
| ✅ | Log-Auswertung > zählt unhealthy-Heartbeats als Ausfall | 0 ms |
| ✅ | Log-Auswertung > erkennt Lücken (Prozess weg) als Ausfall | 0 ms |
| ✅ | Log-Auswertung > zählt Stille nach dem letzten Heartbeat bis --until als Ausfall (abgestürzte App) | 0 ms |
| ✅ | Log-Auswertung > kurze Stille bis --until (<= 2 Intervalle) gilt noch als abgedeckt | 0 ms |
| ✅ | Log-Auswertung > beendet die Abdeckung bei app.crash / app.stopping | 0 ms |
| ✅ | Log-Auswertung > Uptime liegt nie außerhalb des Zeitfensters | 0 ms |
| ✅ | Log-Auswertung > ignoriert Einträge nach --until | 0 ms |
| ✅ | Log-Auswertung > erkennt Neustart mit neuer Instanz als Lücke + Neustart | 0 ms |
| ✅ | Log-Auswertung > Neustart derselben Instanz (Logs ohne instance): app.started beendet die alte Abdeckung | 0 ms |
| ✅ | Log-Auswertung > Heartbeats mehrerer Instanzen verdecken keine Ausfälle | 0 ms |
| ✅ | Log-Auswertung > eine gesunde Instanz reicht für Verfügbarkeit | 0 ms |
| ✅ | Log-Auswertung > ohne Heartbeats: Verfügbarkeit n/a | 0 ms |
| ✅ | Log-Auswertung > berechnet 5xx-Quote und Error-Events, ignoriert Fremdzeilen | 1 ms |
| ✅ | Log-Auswertung > Health-Probes zählen nicht als Requests/5xx/Error-Events, werden aber separat ausgewiesen | 1 ms |
| ✅ | Log-Auswertung > Error-Events pro Stunde = Anzahl / Dauer des Zeitraums | 0 ms |
| ✅ | Log-Auswertung > filtert mit --since | 0 ms |
| ✅ | Log-Auswertung > erzeugt lesbares Markdown | 0 ms |
| ✅ | analyze-logs CLI > --min-availability "abc" -> Exit 64 | 56 ms |
| ✅ | analyze-logs CLI > --min-availability "" -> Exit 64 | 54 ms |
| ✅ | analyze-logs CLI > --min-availability "101" -> Exit 64 | 54 ms |
| ✅ | analyze-logs CLI > --format "xml" -> Exit 64 | 58 ms |
| ✅ | analyze-logs CLI > --until "gestern" -> Exit 64 | 55 ms |
| ✅ | analyze-logs CLI > --min-availability "-1" -> Exit 64 | 55 ms |
| ✅ | analyze-logs CLI > --min-availability=-1 undefined -> Exit 64 | 56 ms |
| ✅ | analyze-logs CLI > --unbekannt undefined -> Exit 64 | 53 ms |
| ✅ | analyze-logs CLI > Default --until=now: lange zurückliegender letzter Heartbeat -> ALERT, Exit 2 | 59 ms |
| ✅ | analyze-logs CLI > --until last: archiviertes Log ohne Stille am Ende -> Exit 0 | 57 ms |

### tests/unit/middleware.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | readSessionCookie > findet das Session-Cookie zwischen anderen Cookies | 1 ms |
| ✅ | readSessionCookie > kein Cookie-Header -> undefined | 0 ms |
| ✅ | readSessionCookie > anderes Cookie -> undefined | 0 ms |
| ✅ | readSessionCookie > zu kurzes Token -> undefined | 0 ms |
| ✅ | readSessionCookie > Sonderzeichen im Token -> undefined | 0 ms |
| ✅ | readSessionCookie > Injection-Versuch -> undefined | 0 ms |
| ✅ | sessionCookieOptions > HttpOnly, SameSite=Strict, auf /api/admin beschränkt | 1 ms |
| ✅ | sessionCookieOptions > ohne maxAge (Logout) kein maxAge-Feld | 0 ms |
| ✅ | sameOriginOnly (CSRF-Schutz) > lesende Anfragen passieren immer | 1 ms |
| ✅ | sameOriginOnly (CSRF-Schutz) > JSON vom eigenen Host passiert | 0 ms |
| ✅ | sameOriginOnly (CSRF-Schutz) > JSON ohne Origin-Header (z.B. curl) passiert | 0 ms |
| ✅ | sameOriginOnly (CSRF-Schutz) > kein JSON -> ForbiddenError | 0 ms |
| ✅ | sameOriginOnly (CSRF-Schutz) > fremder Origin -> ForbiddenError | 0 ms |
| ✅ | sameOriginOnly (CSRF-Schutz) > Origin "null" (Sandbox/iframe) -> ForbiddenError | 0 ms |
| ✅ | sameOriginOnly (CSRF-Schutz) > ähnlicher Host -> ForbiddenError | 0 ms |
| ✅ | requireAdmin > ohne Cookie -> UnauthorizedError, ohne DB-Abfrage | 2 ms |
| ✅ | requireAdmin > abgelaufene/unbekannte Session -> UnauthorizedError | 0 ms |
| ✅ | requireAdmin > gültige Session -> Admin in res.locals, next() wird aufgerufen | 1 ms |
| ✅ | errorHandler > ValidationError: Die Anfrage ist ungültig. -> 400 VALIDATION_FAILED | 1 ms |
| ✅ | errorHandler > UnauthorizedError: Anmeldung erforderlich. -> 401 UNAUTHORIZED | 0 ms |
| ✅ | errorHandler > ForbiddenError: Aktion nicht erlaubt. -> 403 FORBIDDEN | 0 ms |
| ✅ | errorHandler > NotFoundError: Produkt nicht gefunden. -> 404 NOT_FOUND | 0 ms |
| ✅ | errorHandler > OutOfStockError: Nicht genügend Bestand für mindestens ein Produkt. -> 409 OUT_OF_STOCK | 0 ms |
| ✅ | errorHandler > ConflictError: y -> 409 X | 0 ms |
| ✅ | errorHandler > Body-Parser-Fehler: kaputtes JSON 400, zu groß 413 | 1 ms |
| ✅ | errorHandler > Client-Fehler mit status/statusCode 4xx -> derselbe Status, generische Meldung | 1 ms |
| ✅ | errorHandler > kein Client-Fehler (status 500) -> generische 500 | 0 ms |
| ✅ | errorHandler > kein Client-Fehler (status 399) -> generische 500 | 0 ms |
| ✅ | errorHandler > kein Client-Fehler (kein Integer) -> generische 500 | 0 ms |
| ✅ | errorHandler > kein Client-Fehler (Status als String) -> generische 500 | 0 ms |
| ✅ | errorHandler > unerwarteter Fehler -> 500 ohne interne Details | 0 ms |
| ✅ | errorHandler > auch Nicht-Error-Werte (throw "string") werden sicher behandelt | 0 ms |
| ✅ | errorHandler > wenn die Antwort schon gesendet wurde, wird an Express weitergereicht | 0 ms |
| ✅ | loginKeyUsername (Schlüssel für das Login-Rate-Limit) > normalisiert Leerzeichen, Groß-/Kleinschreibung und Unicode-Varianten | 0 ms |
| ✅ | loginKeyUsername (Schlüssel für das Login-Rate-Limit) > läuft vor der Validierung: fehlende/falsche Typen und überlange Werte sind abgesichert | 1 ms |

### tests/unit/observability.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | Logger > schreibt JSON mit Zeitstempel, Level als Text und Zahl, Service-Name | 5 ms |
| ✅ | Logger > schwärzt Passwörter, Tokens, Telefonnummern und Cookies | 1 ms |
| ✅ | Logger > Steuerzeichen in Werten werden als JSON escaped (keine gefälschten Logzeilen) | 1 ms |
| ✅ | Logger > loggt von Fehlern nur erlaubte Felder (kein pg-Client, secretKey, detail) | 2 ms |
| ✅ | Logger > serialisiert auch Nicht-Error-Ursachen (unhandledRejection) ohne Properties | 1 ms |
| ✅ | Logger > kennzeichnet den Prozesslauf mit instance | 1 ms |
| ✅ | Logger > respektiert das Log-Level | 0 ms |
| ✅ | Logger > LOG_FILE wird angehängt (O_APPEND) -> logrotate copytruncate hinterlässt keine Lücke | 2 ms |
| ✅ | requestLogger > loggt Pfad und Route, aber nie den Query-String | 16 ms |
| ✅ | requestLogger > Log-Level folgt dem Status: 5xx error, 4xx warn, Health-Probes nur debug | 5 ms |
| ✅ | requestLogger > markiert Health-Probes mit probe:true; 503 der Probe nur warn (Ausfall meldet der Heartbeat) | 4 ms |
| ✅ | requestLogger > requestId im Log entspricht dem Response-Header | 1 ms |
| ✅ | HealthService > healthy, wenn DB antwortet und alle Migrationen angewendet sind | 1 ms |
| ✅ | HealthService > unhealthy (pending), wenn Migrationen fehlen | 0 ms |
| ✅ | HealthService > unhealthy (pending), wenn die Migrationstabelle fehlt, DB aber erreichbar ist | 0 ms |
| ✅ | HealthService > unhealthy (down), wenn die DB einen Fehler liefert | 0 ms |
| ✅ | HealthService > hängende DB wird nach 2 s als down gemeldet (Timeout) | 2 ms |
| ✅ | HealthService > Fehlergrund als kurzer Code: DB nicht erreichbar -> () => (0,__vite_ssr_import_10__.pgError)("ECONNREFUSED") | 0 ms |
| ✅ | HealthService > Fehlergrund als kurzer Code: Passwort falsch (SQLSTATE) -> () => (0,__vite_ssr_import_10__.pgError)("28P01") | 0 ms |
| ✅ | HealthService > Fehlergrund als kurzer Code: Fehler ohne Code -> () => new Error("password authentication failed for user \\"x\\"") | 0 ms |
| ✅ | HealthService > Fehlergrund als kurzer Code: Code mit unerwartetem Format -> () => (0,__vite_ssr_import_10__.pgError)("irgendwas <script>") | 0 ms |
| ✅ | HealthService > Fehlergrund bei Schema-Problemen: fehlende Tabelle (SQLSTATE) bzw. MIGRATIONS_PENDING | 1 ms |
| ✅ | HealthService > parallele Checks teilen sich EINEN DB-Check, Ergebnis wird 1 s wiederverwendet | 1 ms |
| ✅ | HealthService > auch ein hängender Check wird geteilt (keine Query-Lawine während eines Timeouts) | 0 ms |
| ✅ | HealthService > /readyz: parallele Probes -> ein DB-Check; Fehlergrund nicht in der öffentlichen Antwort | 6 ms |
| ✅ | HealthService > Heartbeat schreibt healthy als info und unhealthy als error | 52 ms |

### tests/unit/orderService.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | OrderService.create > rechnet ausschließlich mit Preisen aus der DB und reduziert den Bestand | 3 ms |
| ✅ | OrderService.create > sperrt die Produktzeilen (FOR UPDATE) in fester Reihenfolge gegen Deadlocks | 1 ms |
| ✅ | OrderService.create > speichert nur den Hash des Tracking-Tokens | 1 ms |
| ✅ | OrderService.create > Überverkauf: OutOfStockError, ROLLBACK, kein INSERT | 1 ms |
| ✅ | OrderService.create > inaktive und unbekannte Produkte: 400 PRODUCT_UNAVAILABLE | 0 ms |
| ✅ | OrderService.create > DB-Fehler mitten in der Transaktion -> ROLLBACK und Verbindung wird freigegeben | 1 ms |
| ✅ | OrderService.getForCustomer (IDOR-Schutz) > liefert die Bestellung bei passendem Token | 0 ms |
| ✅ | OrderService.getForCustomer (IDOR-Schutz) > falsches Token und unbekannte ID liefern denselben NotFoundError | 1 ms |
| ✅ | Zustandsautomat Bestellstatus > Endzustände haben keine Übergänge | 0 ms |
| ✅ | Zustandsautomat Bestellstatus > kein Status kann in sich selbst oder zurück nach "received" wechseln | 0 ms |
| ✅ | Zustandsautomat Bestellstatus > jeder Status ist von "received" aus erreichbar | 0 ms |
| ✅ | Zustandsautomat Bestellstatus > ungültiger Übergang -> ConflictError, kein UPDATE | 1 ms |
| ✅ | Zustandsautomat Bestellstatus > Stornierung bucht den Bestand zurück, normaler Wechsel nicht | 0 ms |
| ✅ | Zustandsautomat Bestellstatus > unbekannte Bestellung -> NotFoundError | 0 ms |

### tests/unit/productService.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | ProductService.listPublic > übergibt Filter nur als Parameter, nie im SQL-Text | 2 ms |
| ✅ | ProductService.listPublic > escaped LIKE-Wildcards (%, _, \\), damit sie wörtlich gesucht werden | 0 ms |
| ✅ | ProductService.listPublic > ohne Filter werden NULL-Parameter gesendet | 0 ms |
| ✅ | ProductService.listPublic > öffentliche Liste filtert inaktive und ausverkaufte Produkte | 0 ms |
| ✅ | ProductService.update (dynamisches SQL) > setzt nur übergebene Felder; Spaltennamen kommen aus fester Zuordnung | 1 ms |
| ✅ | ProductService.update (dynamisches SQL) > unerwartete Schlüssel im Eingabeobjekt landen nie im SQL | 0 ms |
| ✅ | ProductService.update (dynamisches SQL) > liefert vorher/nachher für das Audit-Log | 0 ms |
| ✅ | ProductService.update (dynamisches SQL) > unbekanntes Produkt -> NotFoundError, kein UPDATE | 1 ms |
| ✅ | ProductService.update (dynamisches SQL) > doppelter Name (unique_violation) -> ConflictError DUPLICATE_NAME | 1 ms |
| ✅ | ProductService.create > doppelter Name -> 409, andere DB-Fehler werden durchgereicht | 1 ms |
| ✅ | ProductService.changeStock > { mode: 'set', value: 25 } bei Bestand 10 -> 25 | 1 ms |
| ✅ | ProductService.changeStock > { mode: 'adjust', value: 5 } bei Bestand 10 -> 15 | 0 ms |
| ✅ | ProductService.changeStock > { mode: 'adjust', value: -10 } bei Bestand 10 -> 0 | 0 ms |
| ✅ | ProductService.changeStock > sperrt die Zeile vor dem Lesen (FOR UPDATE) -> kein Lost Update | 0 ms |
| ✅ | ProductService.changeStock > { mode: 'adjust', value: -11 } bei Bestand 10 -> STOCK_OUT_OF_RANGE, ROLLBACK | 0 ms |
| ✅ | ProductService.changeStock > { mode: 'adjust', value: 1 } bei Bestand 100000 -> STOCK_OUT_OF_RANGE, ROLLBACK | 0 ms |
| ✅ | ProductService.changeStock > unbekanntes Produkt -> NotFoundError | 0 ms |

### tests/unit/schemas.test.ts

| Ergebnis | Test | Dauer |
|---|---|---|
| ✅ | parse() > Fehler enthalten Pfad und Meldung, aber nie den Eingabewert | 4 ms |
| ✅ | createOrderBody > trimmt Texte und akzeptiert Umlaute | 0 ms |
| ✅ | createOrderBody > 20 Positionen sind erlaubt | 0 ms |
| ✅ | createOrderBody > 21 Positionen sind zu viele | 0 ms |
| ✅ | createOrderBody > Menge 0 | 0 ms |
| ✅ | createOrderBody > Menge als Kommazahl | 0 ms |
| ✅ | createOrderBody > Menge als String | 0 ms |
| ✅ | createOrderBody > productId 0 | 0 ms |
| ✅ | createOrderBody > productId über int32 | 0 ms |
| ✅ | createOrderBody > Telefon mit Buchstaben -> abgewiesen | 0 ms |
| ✅ | createOrderBody > Telefon zu kurz -> abgewiesen | 0 ms |
| ✅ | createOrderBody > PLZ mit 4 Ziffern -> abgewiesen | 0 ms |
| ✅ | createOrderBody > Name zu lang -> abgewiesen | 0 ms |
| ✅ | createOrderBody > Name nur Leerzeichen -> abgewiesen | 0 ms |
| ✅ | createOrderBody > Tabulator im Namen -> abgewiesen | 0 ms |
| ✅ | createOrderBody > Nullbyte in Straße -> abgewiesen | 0 ms |
| ✅ | createOrderBody > zusätzliches Feld im Kunden -> abgewiesen | 0 ms |
| ✅ | createOrderBody > fehlender Kunde oder fehlende Positionen -> abgewiesen | 0 ms |
| ✅ | Pfad-, Query- und Header-Parameter > idParam wandelt Ziffern-Strings um und lehnt alles andere ab | 1 ms |
| ✅ | Pfad-, Query- und Header-Parameter > uuidParam akzeptiert nur UUIDs | 0 ms |
| ✅ | Pfad-, Query- und Header-Parameter > orderTokenHeader verlangt exakt 43 base64url-Zeichen | 0 ms |
| ✅ | Pfad-, Query- und Header-Parameter > productListQuery: nur bekannte Kategorien und Parameter | 1 ms |
| ✅ | Admin-Schemas > createProductBody setzt sichere Defaults | 1 ms |
| ✅ | Admin-Schemas > createProductBody: Preis 0 -> abgewiesen | 0 ms |
| ✅ | Admin-Schemas > createProductBody: Preis negativ -> abgewiesen | 0 ms |
| ✅ | Admin-Schemas > createProductBody: Preis über 1000 € -> abgewiesen | 0 ms |
| ✅ | Admin-Schemas > createProductBody: Preis als Kommazahl -> abgewiesen | 0 ms |
| ✅ | Admin-Schemas > createProductBody: unbekannte Kategorie -> abgewiesen | 0 ms |
| ✅ | Admin-Schemas > createProductBody: negativer Bestand -> abgewiesen | 0 ms |
| ✅ | Admin-Schemas > createProductBody: id von außen -> abgewiesen | 0 ms |
| ✅ | Admin-Schemas > updateProductBody braucht mindestens ein Feld und kennt kein "stock" | 1 ms |
| ✅ | Admin-Schemas > stockBody unterscheidet set (>= 0) und adjust (auch negativ) | 1 ms |
| ✅ | Admin-Schemas > loginBody: Benutzername ohne Steuerzeichen (wird bei Fehlversuchen geloggt) | 1 ms |
| ✅ | Admin-Schemas > orderStatusBody kennt nur definierte Status | 0 ms |
