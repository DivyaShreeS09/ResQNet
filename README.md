<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-dark.png">
    <img src="public/brand/logo-light.png" alt="ResQNet" width="360">
  </picture>
</p>

# ResQNet

AI-assisted disaster command centre and citizen portal for Tamil Nadu, starting with Chennai. English and Tamil.

> **Research build, not an emergency service.** ResQNet is an independent project. No government body runs, endorses or authorises it. It issues no official alerts and cannot send help. **In an emergency in India, call 112.**

![Command Centre for a state officer](docs/screenshots/01-dashboard.jpg)

*All screenshots show a training copy. Its areas, people, incidents and stock are made up.*

## What it does

| Section | What a person can do |
|---|---|
| Command Centre | See incidents, stock, shelters and hospitals, with a summary from the agents |
| Cascading AI | Follow a disaster from power to hospitals, roads and shelters over 24 hours; compare responses |
| Incidents | Review citizen reports, open incidents, assign and close them; colleagues see changes at once |
| Map View | Switch layers and map styles, measure, plan a route, play a water scenario |
| Resources, Shelters, Hospitals | Keep stock, crews, beds, food and power up to date; set stock aside without promising it twice |
| Authority HQ | Let three agents rank records, plan and check; read why; approve by hand |
| Simulations | Change rain, dam release, drains, tide and bridges; match a situation to past disasters |
| Reports | Citizens find routes, see where ten minutes of travel could take them, and report without an account or a connection |
| 3D digital twin | Explore Chennai's terrain, roads, water and hospitals |
| Sensors, history, satellite, assistant | Study gauges, past disasters and radar maps; ask questions answered only from stored facts |
| Data and administration | See sources and data quality; import a publisher's file, which a second person must verify; roles that need two administrators; audit history |

| | |
|---|---|
| ![Cascading analysis](docs/screenshots/03-cascading.jpg) | ![Authority HQ](docs/screenshots/04-authority.jpg) |
| ![Simulation Studio](docs/screenshots/05-simulation.jpg) | ![Map in Tamil](docs/screenshots/02-map-tamil.jpg) |

Simulations, drills and cascading analysis are **for education and research only**. They run on real terrain and mapped places, but none has been validated for real emergencies, and one (the sea-level drill) showed no skill when tested. Every page, every answer of the server and every exported file says so.

[Every original feature and what happened to it](docs/FEATURE_PARITY.md), with pictures side by side.

## What it does not do

- **No official live feed.** Weather, river flow and pictures come from open models and satellites and are labelled so. No official alert or river gauge is connected. An empty map does not mean there is no hazard.
- **No predictions.** There is no flood forecast, damage estimate or count of people affected.
- **No dispatch.** A received report does not mean anyone has read it or that help is coming.
- **No safe-route advice.** Neither the route finder nor the 10-minute area knows about closures or flooding today. Nothing is ever labelled safe.
- **No connected sensors.** The [sensor design](docs/SENSORS.md) is included; no device exists.
- **No approved government dataset.** Files that were downloaded are held for checking, are visible only to authorised staff, and are not in this repository.
- **No Hindi.** The Tamil text has not been reviewed by an independent native speaker.

**[Readiness report](docs/READINESS.md):** what was tested against unseen questions and real events, and what is still missing. The full list is in [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md). The [final review](docs/FINAL_REVIEW.md) explains what each engine calculates, and [every page](docs/SCREENS.md) is shown in dark and light.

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
- AI drafts plans and text from cited records, and fixed rules check them. Without a model, the rules write the plan. It cannot alert, approve data, assign people or call a place safe.

| Folder | Contents |
|---|---|
| `src/backend` | API, access checks, data import, AI and scenario services |
| `src/dashboard`, `src/landing`, `src/components`, `src/lib` | Interface, translations, map and offline storage |
| `src/shared`, `src/simulation` | Rules used by both sides; simulation, cascading and matching engines |
| `supabase/migrations` | Database schema and access policies |
| `scripts` | Setup, data acquisition and analysis tools |
| `tests` | Unit, integration (real PostgreSQL) and browser tests |
| `docs` | [Technical notes](docs/TECHNICAL.md), [data and permissions](docs/DATA.md), [feature comparison](docs/FEATURE_PARITY.md), [sensor design](docs/SENSORS.md), [test record](docs/ACCEPTANCE.md), [demonstration setup](docs/DEPLOYMENT.md) |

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

**Street map, place search and road routing for all of Tamil Nadu** are built by [street-map.sh](scripts/acquire/street-map.sh) from one OpenStreetMap download. **Weather, satellite pictures and other open sources** start with `OPEN_DATA_ENABLED=true`; [docs/DATA.md](docs/DATA.md) lists them.

**Training copy.** With an imported `resqnet_validation` database, `npm run build && npm run training:setup && npm run training:start` starts a practice copy with made-up people and areas.

**Public demonstration.** It has its own database with made-up records and no accounts. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) explains it, `DEMO_MODE` and free hosting.

## Tests

```bash
npm run typecheck
npm run test:unit
npm run test:integration   # needs the db container; uses its own database
npm run build && BASEMAP_DIR=<folder> SCIENCE_DIR=<folder> npm run test:e2e
npm audit
node scripts/release-check.mjs   # before every push: no restricted names, phone numbers or passwords
```

Browser tests use throw-away databases, copied from `resqnet_validation` or the database named in `E2E_TEMPLATE`. Without the two folders or Ollama, the tests that need them are skipped, not passed.

## Licence and data

Copyright (c) 2026 Divya Shree.S. All rights reserved. The code is proprietary: using, copying, changing or sharing it needs written permission. See [LICENSE](LICENSE), and [NOTICE](NOTICE) for third-party software.

**The licence does not cover any dataset.** Government, map and satellite data keep their own terms, listed in [docs/DATA.md](docs/DATA.md).
