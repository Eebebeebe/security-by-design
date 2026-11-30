# Log-Auswertung

Zeitraum: 2026-11-29T22:19:58.975Z bis 2026-11-29T22:21:49.000Z (110 s)
Zeilen: 64 (davon nicht auswertbar: 0)

## Verfügbarkeit

| Kennzahl | Wert |
|---|---|
| Verfügbarkeit | **37.15 %** |
| Uptime / Downtime | 41 s / 69 s |
| Heartbeats (healthy / unhealthy) | 14 (9 / 5) |
| Heartbeat-Lücken (Prozess weg) | 2 |
| Neustarts / Instanzen | 1 / 2 |

## Requests & Fehler

| Kennzahl | Wert |
|---|---|
| Requests gesamt | 15 |
| 2xx / 4xx / 5xx | 4 / 11 / 0 |
| 5xx-Quote | **0 %** |
| Health-Probes (fehlgeschlagen) | 3 (3) |
| Error-Events (level >= error) | 6 (196.3 pro Stunde) |

Häufigste Error-Events:

- `health.heartbeat`: 5
- `db.pool.error`: 1

Requests und 5xx-Quote ohne Health-Probes (/healthz, /readyz; erfolgreiche Probes nur bei
LOG_LEVEL=debug im Log). Error-Events pro Stunde = Anzahl / Dauer des Zeitraums.

