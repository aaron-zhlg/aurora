# Data Sources

Research notes on the data an aurora forecast app needs, where to get it, and the
constraints of each source. Status as of December 2026.

> **Verification status:** endpoints below were gathered from documentation, NOAA
> service notices and community reports. They have **not yet been hit live** from
> our infrastructure. Every endpoint must be checked against a live response
> before the backend adapter for it is written (see "Open items").

## What the app needs to answer

The single question users actually have is: **"Will I see the aurora from here,
tonight, and when?"** That breaks down into five inputs:

| # | Input | Why it matters |
|---|-------|----------------|
| 1 | Aurora oval / probability at a location | Is the aurora overhead or on the horizon? |
| 2 | Geomagnetic activity now and forecast (Kp, Hp30) | How strong, and when in the next 3 days |
| 3 | Real-time solar wind (Bz, speed, density) | Short-term (30–60 min) "is it about to go off" signal |
| 4 | Cloud cover by hour | The most common reason people see nothing |
| 5 | Darkness: sun and moon | Twilight and a bright moon wash out faint aurora |

Optional, later: light pollution, CME arrival alerts, satellite cloud imagery,
user sighting reports, and Earth textures for the globe renderer.

---

## 1. Aurora probability: NOAA SWPC OVATION

- **Endpoint:** `https://services.swpc.noaa.gov/json/ovation_aurora_latest.json`
- **Content:** global grid, 1° × 1° (360 × 181 ≈ 65k cells). `coordinates` is a list
  of `[longitude, latitude, probability]`, where probability is the 0–100 chance of
  visible aurora. Also includes `Forecast Time` (`%Y-%m-%dT%H:%M:%SZ`).
- **Cadence:** a new 30-minute forecast about every 5 minutes.
- **Size:** about 900 KB uncompressed. **Too big to download on a phone every few
  minutes.** That is the main reason to have a backend: fetch once, serve a point
  query or a compact tile to clients.
- **Model:** OVATION Prime 2020, driven by L1 solar wind. It falls back to a
  Kp-driven estimate when solar wind data is bad.
- **Hemispheric power:** text only, at
  `https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt`.
- **License:** US government work, public domain. Credit "NOAA SWPC".
- **Caveat:** this is a 30–90 minute nowcast, not a multi-day forecast. "Tonight"
  and "next 3 days" come from Kp forecasts (section 2).

**Horizon visibility:** a user can see aurora that is overhead several hundred km
poleward of them (roughly 5–10° of latitude, depending on the aurora's height and
the local terrain). The scoring should look poleward of the user, not just at the
user's own grid cell.

## 2. Geomagnetic indices: NOAA SWPC Kp and GFZ Kp / Hp30

### NOAA SWPC

| Data | Endpoint |
|------|----------|
| Observed Kp (3-hourly) | `https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json` |
| Kp forecast (3-hourly, 3 days) | `https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json` |
| Estimated Kp (1-minute) | `https://services.swpc.noaa.gov/json/planetary_k_index_1m.json` |
| 3-day forecast (text) | `https://services.swpc.noaa.gov/text/3-day-forecast.txt` |
| 27-day outlook (text) | `https://services.swpc.noaa.gov/text/27-day-outlook.txt` |
| Alerts, watches, warnings | `https://services.swpc.noaa.gov/products/alerts.json` |

**Format change in 2026:** under NWS Service Change Notice 26-21, several SWPC
products moved to standard JSON. `noaa-planetary-k-index.json` now returns **objects**
(`{"time_tag": ..., "Kp": ...}`) instead of the old array-of-arrays with a header row.
The parser must accept both layouts and check field names against a live response.

### GFZ Potsdam (second source)

- Kp is defined by GFZ; it is the authoritative definitive Kp.
- **Hp30 / Hp60:** Kp-like indices at 30- and 60-minute cadence. They react much
  faster than 3-hour Kp, which suits "is it happening right now?"
- Nowcast and **3-day forecast JSON** for Kp, Hp30 and Hp60 are listed on
  `https://spaceweather.gfz.de/products-data/forecasts`. Historical data is
  downloadable via HTTPS and a web service API (`https://kp.gfz.de/en/data`).
- **License:** CC BY 4.0. Credit GFZ.
- **Open:** exact JSON URLs, rate limits, and whether the forecast files are meant for
  programmatic use.

**Plan:** NOAA as primary, GFZ as cross-check and fallback. Hp30 is worth evaluating
as the "live activity" number shown in the UI.

## 3. Real-time solar wind: NOAA SWPC RTSW (DSCOVR / ACE)

- **The old files are gone.** `products/solar-wind/mag-*.json` and
  `products/solar-wind/plasma-*.json` were deprecated by SCN 26-21 and are reported to
  return HTTP 404. Many existing aurora apps broke because of this.
- **Replacements:** `rtsw_mag_1m.json` (IMF Bx/By/**Bz**, Bt) and `rtsw_wind_1m.json`
  (speed, density, temperature) under `services.swpc.noaa.gov/json/rtsw/`. The exact
  path needs confirming.
- **Shape:** a list of named records with `time_tag`, **newest first**. Records from more
  than one spacecraft are mixed together. Keep only records with `active == true`,
  and read `source` for the spacecraft name.
- **Data quality gotchas** (reported by other integrators):
  - `-9999` and `null` mean missing data.
  - Responses sometimes end with trailing **NUL bytes**. Strip them before parsing.
- **What to show users:** Bz (southward = good), speed, density, and the time until
  that plasma reaches Earth (about 30–60 min from L1, distance ÷ speed).

## 4. Cloud cover

| | **MET Norway Locationforecast 2.0** | **Open-Meteo** |
|---|---|---|
| Endpoint | `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=..&lon=..` | `https://api.open-meteo.com/v1/forecast?latitude=..&longitude=..&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high` |
| Coverage | Global; best in the Nordics | Global, blends many national models |
| Variables | `cloud_area_fraction` (+ low/mid/high in `complete`) | total + low/mid/high cloud |
| Commercial use | **Free**, data under CC BY 4.0 | **Free tier is non-commercial only**; paid plan needed for commercial use |
| Limits | Must send an identifying `User-Agent` (app name, version, contact) or get **blocked**. Cache at least 30 min (Nordics) / 3 h (rest of the world) per the Nov 2026 terms. | 10k calls/day, 5k/h, 600/min on the free tier |
| No SLA | Yes | Yes (free tier) |

**Decision (Dec 2026): start free with MET Norway.**
- Call weather providers **only from the backend**, never directly from apps. That
  lets us set a proper User-Agent, respect the caching rules, and switch providers
  without an app release.
- Cache cloud cover per grid cell (location rounded to about 0.1°). The number of
  upstream calls then grows with the number of distinct areas users are in, not
  with the number of users.
- Keep Open-Meteo behind the same provider interface. Its free tier is for local
  development only. If we later want its model blend in production, move to the
  paid Standard plan (reportedly about €29/month for 1M calls/month; price not
  confirmed on the official page).

## 5. Darkness: sun and moon (computed, no API)

Sun altitude (civil, nautical and astronomical twilight), moonrise and moonset, moon
altitude and illumination can all be computed locally with standard algorithms (the
same ones the `suncalc` library uses). No network call is needed, so this works
offline and gives identical results on every platform.

**Plan:** implement once in the backend and once in each client's core module, with
shared test vectors so all implementations agree.

---

## Optional / later

### Space weather events: NASA DONKI
- CMEs, geomagnetic storms, notifications: `https://api.nasa.gov/DONKI/{CME,GST,notifications}`
  (needs an api.nasa.gov key; `DEMO_KEY` is heavily rate-limited), or directly from
  CCMC at `https://kauai.ccmc.gsfc.nasa.gov/DONKI/`.
- Use: "A CME is expected to arrive around Tuesday 18:00 UTC" headline cards and
  push alerts.

### Global cloud cover for the globe: NOAA GFS (in use, Dec 2026)
- NOAA Open Data on AWS, `noaa-gfs-bdp-pds`, public, CORS enabled. 1° file
  `gfs.tHHz.pgrb2.1p00.fFFF`; read the `.idx`, then range-request the record
  `TCDC:entire atmosphere` (`anl` or `N hour fcst`, not the `ave` one), ~70 KB.
- GRIB2 grid 3.0, complex packing with spatial differencing (5.3). Decoded by
  `packages/core/src/weather/grib2.ts`, tested against ecCodes.
- Runs at 00/06/12/18 UTC, published ~4 h later; we take the newest run at the
  3-hour step nearest to now.
- Why not infrared satellite imagery (NOAA GMGSI, also on AWS): in winter, cold
  snow and ice are as bright as cloud in the infrared, so Siberia, Greenland and
  northern Canada (the aurora zone) showed a permanent false haze, and coverage
  stops at ±72.7°. GFS gives a cloud fraction with neither problem, at ~100 km
  detail. Local forecasts still use MET Norway, which is finer; the two can differ.

### Satellite cloud imagery: NASA GIBS
- Free WMTS tiles: `https://gibs.earthdata.nasa.gov/wmts/epsg4326/{best,nrt}/...`
- Geostationary layers (GOES-East, GOES-West, Himawari) at **10-minute** steps for the
  last 30 days, including clean-infrared bands that show clouds at night.
- Polar-orbiter VIIRS layers are available within about 3.5 h.
- No `current` time keyword: always pass an explicit time.
- Use: a live "clouds right now" overlay on the map or globe. Credit NASA GIBS.

### Light pollution
- No free hosted tile API with a clear license was found.
- Candidates for self-hosting:
  - Falchi et al. 2016 World Atlas (GFZ Data Services, DOI `10.5880/GFZ.1.4.2016.001`;
    license to confirm)
  - NASA Black Marble (VNP46) raw radiance
  - the 2024 djlorenz VIIRS recalculation (license unknown)
- Use: "Drive 40 min north for a darker sky" suggestions.

### Earth textures for the globe renderer
- **NASA Blue Marble / Blue Marble Next Generation** (day, up to 500 m/px) and
  **Black Marble** (night lights). NASA imagery is US public domain. Credit
  "NASA Earth Observatory / Reto Stöckli" as good practice.
- Ship low-resolution textures in the app and stream higher-resolution tiles from the
  backend or CDN.

### Not found / not usable
- **China (NSMC / 国家空间天气监测预警中心):** no public aurora or Kp API found. The
  global NOAA and GFZ data cover Mohe and other Chinese locations fine.
- **SpaceWeatherLive, auroras.live, etc.:** third-party sites that mostly re-serve
  NOAA data. No documented API or terms, so don't build on them.

---

## Implications for the architecture

1. **The backend is not optional.**
   - The OVATION grid is about 900 KB every 5 min.
   - NOAA formats change without much warning; SCN 26-21 broke many apps in 2026.
   - Weather APIs require identification and caching.
   - Push alerts need a server that watches conditions.

   The backend fetches, normalizes and caches everything. Clients get one small,
   stable JSON per location.
2. **One versioned API contract** (`/v1/forecast?lat=&lon=`) shared by iOS, Android and
   Web. Data-source changes are absorbed server-side.
3. **Format-change detection.** Schema-validate every upstream response and alert
   on mismatch, so a NOAA change is caught before users notice.
4. **Push notifications:**
   - APNs for iOS.
   - FCM for Android, plus a non-Google path for devices without Google Play
     Services (common in mainland China).
5. **Globe rendering** needs the OVATION grid as a texture or tile (both hemispheres),
   cloud tiles from GIBS, and Earth textures. The backend should pre-render the
   OVATION grid into a compact PNG/KTX texture each cycle.
6. **Attribution screen:** NOAA SWPC, GFZ (CC BY 4.0), MET Norway (CC BY 4.0), NASA.

## Open items

- [ ] Hit every endpoint live and save sample responses as test fixtures (blocked in
      the current dev sandbox: NOAA, GFZ and weather hosts are not on its network
      allowlist).
- [ ] Confirm the RTSW file paths and fields.
- [ ] Confirm GFZ Hp30 forecast JSON URLs and terms.
- [x] Decide on a cloud provider: MET Norway (free, commercial use allowed) to
      start. Paid Open-Meteo stays an option.
- [ ] Choose a non-FCM push channel for Android devices without Google services.
- [ ] Confirm the light-pollution dataset license.

## References

- NOAA SWPC JSON index: https://services.swpc.noaa.gov/json/
- Aurora 30-minute forecast: https://www.swpc.noaa.gov/products/aurora-30-minute-forecast
- NWS SCN 26-21, SWPC data format changes: https://www.weather.gov/media/notification/pdf_2026/scn26-21_Data_Format_Changes_Impacting_SWPC_Products.pdf
- Community report on the 2026 changes: https://github.com/qso-graph/solar-mcp/pull/5
- GFZ forecasts: https://spaceweather.gfz.de/products-data/forecasts
- GFZ Kp data: https://kp.gfz.de/en/data, Hp30: https://kp.gfz.de/en/hp30-hp60
- MET Norway terms: https://docs.api.met.no/doc/TermsOfService, FAQ: https://docs.api.met.no/doc/FAQ
- Open-Meteo terms: https://open-meteo.com/en/terms, pricing: https://open-meteo.com/en/pricing
- NASA DONKI: https://ccmc.gsfc.nasa.gov/tools/DONKI
- NASA GIBS: https://www.earthdata.nasa.gov/gibs
- Blue Marble history: https://science.nasa.gov/earth/earth-observatory/history-of-the-blue-marble
- Light pollution atlas: https://djlorenz.github.io/astronomy/lp
