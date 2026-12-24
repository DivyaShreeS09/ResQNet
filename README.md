# ResQNet

Disaster information and incident coordination for Tamil Nadu, starting with Chennai. English and Tamil.

> **Research build, not an emergency service.** ResQNet is an independent project. No government body runs, endorses or authorises it. It issues no official alerts and cannot send help. **In an emergency in India, call 112.**

![Overview for a state officer](docs/screenshots/01-overview.png)

*All screenshots show a training copy. Its areas, people, incidents and stock are made up.*

## What it does

| Workspace | What a person can do |
|---|---|
| Overview | See figures for their own role and area, and what awaits a decision |
| Map | Search places, switch layers, see ground height and nearest services, save the map for offline use |
| Report an incident | Report without an account or a connection, add photos, follow progress with a private code |
| Operations | Review reports, open incidents, assign, prioritise and close them; colleagues see changes at once |
| Resources and relief | Keep stock and relief-centre occupancy; set stock aside without promising it twice |
| Digital twin | Explore Chennai's terrain, roads, water and hospitals in 3D; staff can run what-if drills |
| Hydrology and history | Study river and rain gauge readings, past disasters, earthquakes, cyclones and fires |
| Satellite | Compare radar water maps of the 2015 floods and reservoir areas from 2018 and 2019 |
| Assistant | Ask questions answered only from stored facts; draft an incident summary (optional, runs locally) |
| Data and administration | See sources and licences, data quality, roles that need two administrators, and the audit history |

| | |
|---|---|
| ![Incident](docs/screenshots/04-operations.png) | ![Digital twin](docs/screenshots/06-digital-twin.png) |
| ![Radar study in dark mode](docs/screenshots/08-satellite.png) | ![Map in Tamil](docs/screenshots/02-map-tamil.png) |

## What it does not do

- **No live data.** No official alert, weather or river feed is connected. An empty map does not mean there is no hazard.
- **No predictions.** There is no flood forecast, risk score or damage estimate.
- **No dispatch.** A received report does not mean anyone has read it or that help is coming.
- **No safe-route advice.** No route is ever labelled safe.
- **No approved government dataset.** Files that were downloaded are held for checking, are visible only to authorised staff, and are not in this repository.
- **No Hindi.** The Tamil text has not been reviewed by an independent native speaker.

The full list, with test results, is in [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md).

## How it is built

```
Browser (React 19, Leaflet, three.js)
   │  signed token from the sign-in service
Express API ── checks token, role and area on every request
   │  limited database role; row-level security applies per person
PostgreSQL 17 + PostGIS          Supabase Auth (sign-in)          Ollama (optional, local AI)
```

- Roles come only from the database, and need a second administrator to confirm them. They are never read from the token.
- What-if scenarios live in a separate schema and are labelled as simulation.
- AI only drafts text from cited records. It cannot alert, approve data, assign people or call a place safe.

| Folder | Contents |
|---|---|
| `src/backend` | API, access checks, data import, AI and scenario services |
| `src/dashboard`, `src/landing`, `src/components`, `src/lib` | Interface, translations, map and offline storage |
| `src/shared`, `src/simulation` | Rules used by both sides; what-if engine |
| `supabase/migrations` | Database schema and access policies |
| `scripts` | Setup, data acquisition and analysis tools |
| `tests` | Unit, integration (real PostgreSQL) and browser tests |
| `docs` | [Technical notes](docs/TECHNICAL.md), [data and permissions](docs/DATA.md), [test record](docs/ACCEPTANCE.md), [demonstration setup](docs/DEPLOYMENT.md) |

## Run it on your computer

You need Node.js 22 or newer and Docker. Nothing here costs money.

```bash
cp .env.example .env
npm ci
export AUTH_AUTOCONFIRM=true     # this computer only: no mail is sent, so skip the email check
docker compose --profile auth up -d db auth
npm run db:migrate
npm run registry:seed      # list of possible sources; all switched off
npm run dev                # http://localhost:3000
```

There is no default administrator. Create your own account in the app, sign in once, then run:

```bash
npm run admin:bootstrap -- --email you@example.org --note "how you verified this person"
```

Maps, satellite studies and the 3D view need two folders that are not in the repository. The scripts in `scripts/acquire` and `scripts/science` build them; set `BASEMAP_DIR` and `SCIENCE_DIR`. Without them the pages say what is missing.

**Training copy.** With an imported `resqnet_validation` database, `npm run build && npm run training:setup && npm run training:start` starts a practice copy with made-up people and areas.

**Public demonstration.** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) explains `DEMO_MODE` and free hosting.

## Tests

```bash
npm run typecheck
npm run test:unit
npm run test:integration   # needs the db container; uses its own database
npm run build && BASEMAP_DIR=<folder> SCIENCE_DIR=<folder> npm run test:e2e
npm audit
```

Browser tests use throw-away databases, copied from `resqnet_validation` or the database named in `E2E_TEMPLATE`. Without the two folders or Ollama, the tests that need them are skipped, not passed.

## Licence and data

Copyright (c) 2026 Divya Shree.S. All rights reserved. The code is proprietary: using, copying, changing or sharing it needs written permission. See [LICENSE](LICENSE), and [NOTICE](NOTICE) for third-party software.

**The licence does not cover any dataset.** Government, map and satellite data keep their own terms, listed in [docs/DATA.md](docs/DATA.md).
