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

![Command Centre with the 7-day outlook](docs/screenshots/01-dashboard.jpg)

## The problem

When Chennai floods, the facts exist but they are scattered. Rain is in one place, shelters in another, and calls for help in a third. Officers piece them together by phone while roads, power and hospitals fail one after another.

## What ResQNet does

It puts reports, places, stock, weather and satellite pictures on one map, and shows where every fact came from and how old it is. Seven agents gather the evidence and draft a plan. **A person makes every decision.**

Choose any town, village, street or PIN code in Tamil Nadu once, and every page speaks about that place. The pages are grouped by what you want to do:

| Workspace | What you find there |
|---|---|
| Overview | What is expected, what is known and what to do for your place |
| Hazard intelligence | Weather and 7-day outlook, what can be forecast, past disasters |
| Maps and Earth observation | Map and routes, satellite pictures, terrain in 3D |
| Preparedness | Who to call, relief centres, hospitals |
| Response | Reports, incidents, teams and supplies, Authority HQ |
| Recovery | Going home safely, needs and repairs, forecast against outcome |
| Research and AI | Agents, past records, simulations |
| Data and system health | Which sources work, and which are missing |

| For citizens | For response teams |
|---|---|
| Report a problem without an account, even with no connection | Review reports, open incidents, set stock aside without promising it twice |
| Find the nearest hospital or centre, and routes on every mapped street | See live changes from colleagues, each limited to their own area |
| See how far ten minutes of travel could reach | Follow a failure from power to hospitals to roads over 24 hours |
| Ask a question in English or Tamil and see the source of each answer | Try rain, tides and dam releases, or replay past cyclones |

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-cascading.jpg" alt="Cascading failures over 24 hours"><br><sub><b>Cascading failures.</b> What stops working next, and which response saves the most hours</sub></td>
    <td width="50%"><img src="docs/screenshots/05-simulation.jpg" alt="Simulation Studio"><br><sub><b>Simulation Studio.</b> Rain, tide, drains and dam release over real terrain</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/02-map-tamil.jpg" alt="The map in Tamil"><br><sub><b>The map, in Tamil.</b> Every page works in both languages</sub></td>
    <td><img src="docs/screenshots/06-digital-twin.jpg" alt="Chennai in 3D"><br><sub><b>Chennai in 3D.</b> Ground height, roads, water and hospitals</sub></td>
  </tr>
</table>

<sub>The people, incidents and stock in these pictures are made up.</sub>

## Try it

Open **[resqnet-tn.vercel.app](https://resqnet-tn.vercel.app)**. The map, reports and questions need no account. To see the staff side, choose **Sign in** and pick a role: state officer, district officer, responder, researcher or administrator. You get a temporary identity for four hours. There is nothing to type, and no password.

It runs on free hosting, so **the first visit after a quiet time takes about a minute**. Everything people write there is erased regularly. Please do not enter real names, addresses or calls for help.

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

## Tests

| Check | Result on 28 December 2026 |
|---|---|
| Unit | 232 passed |
| Integration, on real PostgreSQL | 281 passed, 1 needs local government files |
| Browser: Chromium, Firefox, WebKit and phone profiles | GitHub runs Chromium and a phone profile on every push; Firefox, WebKit and hydrology were run on the developer's computer |
| Calls for help, on 200 new made-up messages | 107 of 110 caught, 24 of 90 false alarms |
| Two browser tests that use the local AI model, 28 December | Failed on the developer's computer: the server stopped waiting for the model after 2 minutes. The release before fails them too. GitHub does not run them |
| Flood-night exercise with citizens and staff | 30 of 30 steps |
| Agents on 60 new questions | 56 correct on the first run |

```bash
npm run typecheck && npm run test:unit && npm run test:integration
npm run build && npm run test:e2e
```

The scenarios for the agents were written by the developer, not by an outside tester. [The readiness report](docs/READINESS.md) also lists what failed. [Audit findings](docs/DEFECTS.md) shows every known defect, what was changed and what is still open.

## What it cannot do

- **It can miss a call for help.** A check on the device shows the 112 warning, but it was measured only on made-up messages and also warns on ordinary ones. Call 112 whether or not the warning appears.
- **The public site runs no language model.** Its agents follow fixed rules. AI drafts work only where a local model is set up.
- **Weather can be missing.** The free weather service sometimes refuses the shared server, mostly just after it restarts. The page then asks the service from the browser, and the agents say they have no weather.
- **No forecast is validated.** Every place gets a 7-day outlook. On past days kept out of the fitting, the corrected highest temperature did better than simple guesses. Heavy rain, thunder and forest fires are experimental: one day ahead, 18 of 27 heavy-rain cases reached a chance of 5% or more, with 40 false alarms. There is no public river forecast, because the free model showed only 16 of 62 real floods. None of this is an official warning. [EVALUATION.md](docs/EVALUATION.md) has every result, with the misses, the daily tables and the code.
- **It follows a disaster to the end.** Staff record what people still need, what was delivered and what must be repaired. It estimates no damage and no percentage of recovery.
- **It does not predict which street will flood.** No simulation is validated for real use, and the sea-level drill showed no skill when tested against the 2004 tsunami.
- **It is not connected to official warnings or river gauges.** Weather comes from open models and are labelled so. An empty map does not mean that there is no danger.
- **It never calls a route safe.** It does not know today's closures or flooding.
- **It holds no approved government dataset, and has no physical sensors.** The [sensor design](docs/TECHNICAL.md#sensor-design-not-built) is only a design.
- **The Tamil text has not been reviewed** by an independent native speaker.

Real use would need official data, an authority that adopts it, and independent security, accessibility and scientific reviews.

## Folders

| Folder | Contents |
|---|---|
| `src/backend` | API, access checks, agents, imports |
| `src/dashboard`, `src/landing`, `src/components`, `src/lib` | Interface and translations |
| `src/shared`, `src/simulation` | Common rules; water, cascade and matching engines |
| `supabase/migrations` | Database tables and access rules |
| `infra`, `render.yaml`, `vercel.json` | [Hosting](docs/DEPLOYMENT.md) |
| `scripts`, `tests` | Setup and data tools; unit, integration and browser tests |

## Licence and data

Copyright (c) 2026 Divya Shree.S. All rights reserved. The code is proprietary: using, copying, changing or sharing it needs written permission. See [LICENSE](LICENSE), and [NOTICE](NOTICE) for third-party software.

Data keeps its own terms: © OpenStreetMap contributors (ODbL), © OpenMapTiles, Open-Meteo (CC BY 4.0), Copernicus, NASA, NOAA, USGS, GDACS and Natural Earth. [docs/TECHNICAL.md](docs/TECHNICAL.md#data-sources-terms-and-permissions) has the full list.
