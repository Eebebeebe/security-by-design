# Log-Auswertung

Zeitraum: 2026-11-30T13:16:59.740Z bis 2026-11-30T13:18:57.000Z (117 s)
Zeilen: 64 (davon nicht auswertbar: 0)

## Verfügbarkeit

| Kennzahl | Wert |
|---|---|
| Verfügbarkeit | **44.23 %** |
| Uptime / Downtime | 52 s / 65 s |
| Heartbeats (healthy / unhealthy) | 16 (11 / 5) |
| Heartbeat-Lücken (Prozess weg) | 2 |
| Neustarts / Instanzen | 1 / 2 |

## Requests & Fehler

| Kennzahl | Wert |
|---|---|
| Requests gesamt | 15 |
| 2xx / 4xx / 5xx | 4 / 11 / 0 |
| 5xx-Quote | **0 %** |
| Health-Probes (fehlgeschlagen) | 4 (4) |
| Error-Events (level >= error) | 6 (184.2 pro Stunde) |

Häufigste Error-Events:

- `health.heartbeat`: 5
- `db.pool.error`: 1

Requests und 5xx-Quote ohne Health-Probes (/healthz, /readyz; erfolgreiche Probes nur bei
LOG_LEVEL=debug im Log). Error-Events pro Stunde = Anzahl / Dauer des Zeitraums.

