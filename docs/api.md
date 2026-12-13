# API v1

The API is shaped by the UI: each block of the forecast maps to one part of a screen.
Types live in `packages/core/src/contract.ts` and are shared by every client. Changes
to v1 are additive only.

| Endpoint | Used by | Cache |
|---|---|---|
| `GET /v1/forecast?lat=&lon=` | Tonight, Outlook | 2 min |
| `GET /v1/places?at=lat,lon;lat,lon` (≤ 12) | Places list | 2 min |
| `GET /v1/snapshot` | Sky (globe), live data | 1 min |
| `GET /v1/ovation` | Globe texture (native apps) | 1 min |
| `GET /v1/clouds` | Global cloud cover for the globe: 1° grid, base64 `Uint8` 0–100 %, same layout as OVATION | 10 min |
| `GET /health` | Monitoring | none |

Coordinates are rounded to 2 decimals (~1 km) on arrival and are never logged.

## `ForecastV1`

| Field | Screen element |
|---|---|
| `verdict` (`level`, `score`, `bestStart`/`bestEnd`, `headline`, `detail`, `limitingFactor`) | Tonight hero |
| `factors.activity / clouds / darkness` | The three factor tiles |
| `hourly[72]` (`score`, `activity`, `clarity`, `darkness`, `kp`, `cloudCover`, …) | Hour-by-hour strip |
| `nights[≤3]` (`score`, `level`, `bestTime`, `kpMax`, `cloudCover`, `moonIllumination`) | Outlook, Places |
| `live` (`kp`, `kpTimeline`, `solarWind`, `solarWindSeries`) | "Right now", Kp chart, Sky |
| `location.kpNeeded` | "Needed here" line on the Kp chart |
| `location.timezone` | Clients show every time in the place's zone |

Levels: `go` (score ≥ 50), `maybe` (25–49), `unlikely`, `no_darkness`.

Errors: `{"error": {"code": "...", "message": "..."}}` with 400 (bad input), 404,
or 503 (`warming_up`, before the first ingest).
