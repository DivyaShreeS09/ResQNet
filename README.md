<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-dark.png">
    <img src="public/brand/logo-light.png" alt="ResQNet" width="380">
  </picture>
</p>

<p align="center">
  <b>One shared picture of a disaster, for citizens and the people who respond to it.</b><br>
  Tamil Nadu, starting with Chennai · English and Tamil
</p>

<p align="center">
  <a href="https://resqnet-tn.vercel.app"><b>Open the live demonstration</b></a> ·
  <a href="docs/TECHNICAL.md">How it works</a> ·
  <a href="docs/READINESS.md">What was tested</a> ·
  <a href="docs/TECHNICAL.md#data-sources-terms-and-permissions">Data sources</a>
</p>

> **For research, teaching and preparedness. Not an emergency service.** No government body runs or endorses ResQNet. It issues no official alerts and cannot send help. **In an emergency in India, call 112.**

![ResQNet overview: what may happen at a chosen place in the next 7 days, and what cannot be known](docs/screenshots/overview.jpg)

## The problem

When Chennai floods, the facts exist but they are scattered. Rain is in one place, shelters in another, and calls for help in a third. Officers piece them together by phone while roads, power and hospitals fail one after another.

ResQNet is a research platform that puts reports, places, stock, weather and satellite pictures together, shows where each fact came from and how old it is, and says what is not known. **A person makes every decision.**

## Before, during and after

| Stage | For citizens | For response teams |
|---|---|---|
| **Before** | 7-day outlook for any town, street or PIN code, household checklist, hospitals, routes | What can and cannot be forecast, past disasters, failure and flood simulations |
| **During** | Report a problem without an account, even offline; a 112 warning on messages that sound urgent | Check reports, run incidents, set stock aside without promising it twice |
| **After** | Advice on going home safely and keeping records for relief | Record needs, deliveries and repairs; compare forecasts with what was measured |

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/map-tamil.jpg" alt="Map and route planner in Tamil"><br><sub><b>Maps and routes, in Tamil.</b> The whole site works in English and Tamil</sub></td>
    <td width="50%"><img src="docs/screenshots/emergency.jpg" alt="Emergency warning with call buttons for 112, 108 and 101"><br><sub><b>Calls for help.</b> Recognised on the device, without a server or AI model</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/incidents.png" alt="Incident list for a district officer"><br><sub><b>Incidents.</b> Every decision kept with its history</sub></td>
    <td><img src="docs/screenshots/recovery.png" alt="Advice and tools for after a disaster"><br><sub><b>Recovery.</b> Going home, needs and repairs, forecast against outcome</sub></td>
  </tr>
</table>

<sub>Screenshots of the practice copy, 31 December 2026. The people, incidents and stock are made up.</sub>

## Try it

Open **[resqnet-tn.vercel.app](https://resqnet-tn.vercel.app)**. The map, reports and questions need no account. To see the staff side, choose **Sign in** and pick a role: state officer, district officer, responder, researcher or administrator. You get a temporary identity for four hours, with nothing to type.

It runs on free hosting, so **the first visit after a quiet time takes about a minute**. What people write there is erased regularly. Please do not enter real names, addresses or calls for help.

The eight workspaces are Overview, Hazards and weather, Maps and Earth observation, Preparedness, Response, Recovery, Research and AI, and Data and system health.

## Seven agents, one rule

```mermaid
flowchart LR
  Q([Question or incident]) --> W[Weather and water] & P[Place] & I[Infrastructure] & H[History] & R[Resources] & C[Citizen reports]
  W & P & I & H & R & C --> V{{Checking agent}}
  V -->|cited facts only| D([A person decides])
```

Six agents each read their own sources. The seventh removes whatever has no source, is too old, contradicts another record or makes a forbidden claim. No agent can issue an alert, approve data, call a road safe or send anyone anywhere. Without an AI model, fixed rules do the same work; that is how the live demonstration runs.

## How it is built

```mermaid
flowchart LR
  B["Browser<br/>React · Leaflet · MapLibre · three.js"] --> V["Vercel<br/>pages"]
  V -->|/api| A["Render<br/>Express API · agents · Valhalla routing"]
  A --> S[("Supabase<br/>PostgreSQL · PostGIS")]
  A --> F["Supabase Storage<br/>street map"]
  A --> O["Open sources<br/>weather · satellite · earthquakes"]
  B -->|temporary sign-in| U["Supabase Auth"]
```

| Part | Made with |
|---|---|
| Interface | React 19, TypeScript, Vite, Tailwind CSS, Leaflet, MapLibre, three.js; opens without a connection |
| Server | Node.js, Express, Zod, live updates by server-sent events |
| Data | PostgreSQL 17, PostGIS, row-level security, audit history |
| Maps | OpenStreetMap, Planetiler, PMTiles, Valhalla, Copernicus terrain |
| AI, optional | Ollama with `qwen3:8b` on your own computer |

Every request is checked for identity, role and area by the server, and once more by the database.

## Data sources

| Used for | Sources |
|---|---|
| Weather, sea and past weather | Open-Meteo (CC BY 4.0), NOAA GFS forecasts, airport reports, Copernicus ERA5 |
| Soil moisture | NASA POWER |
| Maps, places and routes | OpenStreetMap contributors (ODbL), OpenMapTiles |
| Satellite, terrain and fires | Copernicus, NASA |
| Earthquakes, cyclones, boundaries | USGS, GDACS, NOAA IBTrACS, Natural Earth |
| Flood history | INDOFLOODS 1.0 (CC BY 4.0), [cited in full](docs/EVALUATION.md#river-floods) |

The page *Data sources* keeps three lists apart: 15 connected sources with the time each last answered, 14 datasets of which the public server holds 13, and 44 sources that are not connected, each with the reason. Full terms are in [TECHNICAL.md](docs/TECHNICAL.md#data-sources-terms-and-permissions). Data keeps its own terms.

## Scientific evaluation

**No forecast is validated.** Results below are on past data kept out of the fitting.

| Hazard | Result | Standing |
|---|---|---|
| Highest temperature | Usual error 1.25 °C one day ahead, 1.41 °C seven days ahead; better than repeating the last reading or using the season average. Taking off each station's recent error brought 1.23 down to 1.10 °C on days from May 2026 on; the live site starts with it in January 2027. At three hill stations 1.5 to 2.1 °C; one day ahead, repeating the last reading did slightly better | Tested on past days |
| Heavy rain, one day ahead, 27 cases | Higher warning line: 8 caught, 19 missed, 7 false alarms. Lower line: 18, 9, 40 | Experimental |
| Thunderstorms, one day ahead, four airports | 198 caught, 100 missed, 285 false alarms | Experimental |
| Forest fires, same day | 193 caught, 104 missed, 188 false alarms | Experimental |
| River floods | 16 of 62 shown, 57 false alarms | No public forecast |
| Landslides, earthquakes | Rain amount or past events only | Not predicted |

**Forecast record.** Each day the live site stores its forecasts and compares them when measurements are published. A rain forecast saved after its rain day had begun is kept but not scored. By 31 December 2026 four days had been compared. None had a heavy-rain case, so the page says that heavy rain cannot be judged yet. It gives a score only after ten measured heavy-rain cases.

**Calls for help.** The last test used 108 new made-up messages in English, Tamil, Tamil in Latin letters and mixed, run once: 45 of 47 emergencies caught, 18 with a red alarm and 27 with the question whether someone is in danger. Of 61 other messages none raised the red alarm and 17 got the question. Precision 72.6%, F1 82.6%. Both misses were about suicide, so **a call can still be missed**; the mental health line 14416 is shown with every warning and behind the emergency button on every page. The developer wrote these messages; earlier sets by separate writers gave F1 89% to 93%. No other person reviewed the labels, and this does not show how it performs in a real emergency.

Every miss, table and script is in [EVALUATION.md](docs/EVALUATION.md).

## Software tests

| Check, 1 January 2027 | Result |
|---|---|
| Unit | 269 passed |
| Integration and database security, real PostgreSQL | 289 passed, 1 needs local government files |
| Browser, on the developer's computer: Chromium, Firefox, WebKit, phone widths, river study | 127 passed, 6 skipped |

Three tests failed on the first run and pass now: a new test asked for map pieces that the test folder does not hold, on two screen sizes, and the local AI model had not been started. An earlier version once stayed on "Loading…" in WebKit; the cause is not proven. GitHub skips the tests that need the local AI model.

```bash
npm run typecheck && npm run test:unit && npm run test:integration
npm run build && npm run test:e2e
```

[READINESS.md](docs/READINESS.md) records what was tested and [DEFECTS.md](docs/DEFECTS.md) every known defect.

## What it cannot do

- **It is not an emergency service** and is not connected to official warnings, river gauges or dam levels. An empty map does not mean that there is no danger.
- **It can miss a call for help**, and it also warns on some ordinary messages. Call 112 whether or not the warning appears.
- **It runs no language model online.** The public agents follow fixed rules.
- **Weather can be missing.** The free weather service sometimes refuses the shared server. The page then asks it from the browser, and the agents read the US weather service's own forecast for that place. A forecast for another town is never used instead. The refusals themselves are not resolved.
- **It does not predict which street will flood**, never calls a route safe, and no simulation is validated for real use.
- **It holds no verified list of relief centres or emergency hospitals**, no approved government dataset and no physical sensors.
- **The Tamil text has not been reviewed** by an independent native speaker, and accessibility has only been checked automatically.

Real use would need official data, an authority that adopts it, and independent security, accessibility and scientific reviews.

## Run it on your computer

You need Node.js 22 or newer and Docker.

```bash
cp .env.example .env
npm ci
export AUTH_AUTOCONFIRM=true      # this computer only: no mail is sent
docker compose --profile auth up -d db auth
npm run db:migrate
npm run registry:seed             # list of possible sources, all switched off
npm run dev                       # http://localhost:3000
```

Create an account in the app, sign in once, then make it the first administrator:

```bash
npm run admin:bootstrap -- --email you@example.org --note "how you verified this person"
```

[.env.example](.env.example) explains every setting. The ones you are most likely to change:

| Setting | What it switches on |
|---|---|
| `BASEMAP_DIR`, `SCIENCE_DIR` | Stored map, 3D view and satellite studies, built by [scripts/data](scripts/data) and [scripts/science](scripts/science) |
| `MAPS_DIR`, `ROUTING_VALHALLA_URL` | Street map, search and routing for all of Tamil Nadu, built by [street-map.sh](scripts/data/street-map.sh) |
| `OPEN_DATA_ENABLED=true` | Weather, satellite pictures and other open sources |
| `AI_PROVIDER=ollama`, `OLLAMA_MODEL` | The local AI model |

Without them the app still runs, and each page says what is missing.

## Folders

| Folder | Contents |
|---|---|
| `src/backend` | API, access checks, agents, imports |
| `src/dashboard`, `src/landing`, `src/components`, `src/lib` | Interface and translations |
| `src/shared`, `src/simulation` | Common rules; water, cascade and matching engines |
| `supabase/migrations` | Database tables and access rules |
| `infra`, `render.yaml`, `vercel.json` | [Hosting](docs/DEPLOYMENT.md) |
| `scripts`, `tests` | Setup and data tools; unit, integration and browser tests |

## Licence

Copyright (c) 2026 Divya Shree.S. All rights reserved. The code is proprietary: using, copying, changing or sharing it needs written permission. See [LICENSE](LICENSE), and [NOTICE](NOTICE) for third-party software.

