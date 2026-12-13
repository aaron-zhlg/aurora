# Aurora

An aurora forecast app that answers one question well: **will I see the aurora from
here tonight, and when?**

| | |
|---|---|
| `web/` | Web app (React + Vite). The design reference for the native apps. |
| `packages/core/` | Shared model: NOAA and weather parsers, sun and moon, scoring, and the v1 API contract. |
| `backend/` | Node + TypeScript API and ingest job, deployed to AWS (us-east-1) with CDK. |
| `ios/`, `android/` | Native apps (SwiftUI, Jetpack Compose) on the same API. See [apps](docs/apps.md). |
| `docs/` | [Data sources](docs/data-sources.md), [API](docs/api.md), [deploying](docs/deploy.md), [native apps](docs/apps.md). |

## Try it

Requires Node 22+.

```sh
npm install
npm run dev:web        # http://localhost:5173
```

In this mode the browser fetches live data directly from NOAA and Open-Meteo, so no
backend is needed. If those can't be reached (offline, or a sandboxed preview), the
app switches to generated sample data and says so on screen.

Against a local backend:

```sh
npm run dev:backend                                   # API on :8787, live NOAA + MET Norway
VITE_DATA_MODE=api VITE_API_BASE=http://localhost:8787 npm run dev:web
```

`npm run dev:demo -w backend` serves sample data with no network.

## The screens

- **Forecast:** one verdict for tonight ("Go out tonight" / "Worth watching" /
  "Clouds in the way") with a 0–100 score and the best window; the three things
  that decide it (activity, clouds, darkness); an hour-by-hour table with a row
  for each of those and the resulting chance, where tapping an hour explains it in
  a sentence; the next three nights; the solar wind right now; and the Kp forecast
  with the Kp needed at your location drawn on it.
- **Sky:** a globe with the live aurora oval (NOAA OVATION), day and night, and
  global cloud cover (NOAA GFS, toggleable), drag to rotate; and the solar wind
  explained.
- **Location:** on first open the app asks for your location and forecasts for
  where you are (named via BigDataCloud's reverse geocoding, rounded to ~1 km).
  If you decline, it falls back to well-known aurora spots and offers search.
- **Places:** your location first, then saved places ranked by tonight's chances.
  Search any city worldwide, in your browser's language (e.g. 漠河, Tromsø).
- **Night vision:** the eye button turns the whole app red, which protects dark
  adaptation outdoors.

## How the score works

For each hour, `score = 100 × activity × clarity × darkness`:

- **activity:** can the aurora reach this location, and how bright will it be?
  Kp is mapped to the auroral oval's edge in geomagnetic latitude. For the next
  hours this is blended with NOAA's OVATION nowcast, looking up to ~1000 km away,
  and nudged by southward Bz in the solar wind.
- **clarity:** from the hourly cloud cover, penalised steeply.
- **darkness:** from the sun's altitude through twilight, reduced by a bright,
  high moon.

50+ is "go", 25–49 "worth watching". See `packages/core/src/model/`.

## Checks

```sh
npm run typecheck && npm test
```

CI runs these, builds the web app and synthesizes the AWS stack on every push.
