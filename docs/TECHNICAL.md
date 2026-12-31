# Technical notes

[Architecture](#architecture) · [Access control](#access-control) · [Imported data](#imported-data) · [Simulation, cascading and routes](#simulation-cascading-and-routes) · [Street map, search and routing](#street-map-search-and-routing) · [Agents](#agents) · [Planning scenarios](#planning-scenarios) · [Satellite pictures](#satellite-pictures) · [Satellite studies](#satellite-studies) · [Models](#models) · [Performance](#performance) · [When a page fails in the browser](#when-a-page-fails-in-the-browser) · [Data sources, terms and permissions](#data-sources-terms-and-permissions) · [Sensor design (not built)](#sensor-design-not-built)

## Architecture

```
Browser: React pages, Leaflet and MapLibre maps, three.js
  service worker    keeps the pages and saved map areas for use without a connection
  device storage    unsent reports, checklist, settings, fault record
      │  HTTPS; a signed token for people who sign in
Express API (one process)
  checks            request limits → token → role and area → input
  modules           reports and incidents · places, routes, reach · agents · simulations · imports · open sources
      │                          │                       │                        │
PostgreSQL 17 + PostGIS     Sign-in service         Optional, on the same       Optional, open sources
limited role, row-level     (Supabase Auth)         computer: Valhalla          by a fixed list of hosts:
security, audit chain                               (routes), Ollama (AI)       weather, satellite, quakes
```

- **Only the database and the sign-in service are required.** When an optional part is missing, the page says what is missing or uses a simpler stored source. Nothing is made up in its place.
- **Three kinds of record never mix:** official records (reviewed, licence checked), open sources (shown with name, time and kind) and simulations (own schema, own marking).
- **Three copies, three databases:** the full version on the owner's computer (it holds restricted gauge readings), the practice copy, and the public demonstration, which is built from nothing.

## Access control

- Every permission comes from a role held for an area. A role for a district also covers the areas inside it.
- A role takes effect only after a second administrator confirms it. Nobody can confirm a role they hold or created.
- The API checks token, permission and area on each request. PostgreSQL row-level security checks area again.
- A system administrator manages accounts, areas and sources, but has no authority over reports, incidents or stock.
- A record outside the caller's area returns 404, not 403, so its existence is not revealed.
- Public pages read only from views that hold verified, licence-cleared records. Public report positions are rounded to about 1 km and carry no text or phone number.
- What-if results are stored in a separate schema and cannot become operational records.

## Imported data

- Every record keeps its source, observation time, retrieval time, verification state and licence state. Rejected rows go to quarantine with a reason.
- Original readings cannot be changed or deleted through the application. Quality results are stored separately, and doubtful readings are flagged, not corrected.
- The gauge files contain no government station number. Stations get a provisional number, and each reading links to the version of the station in the file that supplied it. Possible duplicate stations are listed for review and never merged automatically.
- If the publisher changes or withdraws a reading, the earlier value is kept and the change is queued for review.
- Gauge files contain no zero-rainfall rows, so dry weather and a silent gauge look the same.
- **Importing a file** has a page of its own under *Data and administration*. It needs the right to import for that area. The file is first checked without storing anything; then the same file is stored as "unverified"; then a different person with the right to verify, for the same area, confirms it. An import can be withdrawn; nothing is deleted. Records whose licence is not confirmed stay off the public pages even after that. A public demonstration refuses every import.
- Refreshing uses strict TLS, conditional requests and the portal's requested 10-second delay. It runs by hand; no source is switched on.

## Simulation, cascading and routes

All of these run on the server from stored files: ground heights on a grid of about 100 m, OpenStreetMap places and roads, and the 2015 radar study. The heights include roofs and trees.

**For education and research only.** None of these models has been validated for real emergencies; [READINESS.md](READINESS.md#2-simulations-against-real-events) shows how each one did against real events. The server adds the restriction to every simulation answer (`use: education_and_research_only`), the pages show it above every result, exported files carry it, and only signed-in staff with the simulation right can run them. An agent never uses a simulation as evidence.

**Water scenario** (`src/simulation/water.ts`, `studio.ts`). Rain that the drains cannot carry fills the lowest ground first, in squares of about 1.1 km. River water above the channel's capacity spreads along the Adyar. A high tide reduces drainage. There is no flow between squares, soil, pumps or measured drain capacity. The drain and river capacities are assumptions, and staff can change them.

**Cascading analysis** (`cascade.ts`). It takes mapped places around a point and links each one to the nearest substation and main road. **These links are assumed from distance, not taken from network plans.** Telephone, water and drainage services are not mapped and are marked "assumed".

| Disaster | What is hit first |
|---|---|
| Flood | Places where the water scenario reaches them |
| Cyclone, tsunami | Low ground joined to the sea; for a cyclone, also substations at 120 km/h or more |
| Earthquake | Places above an intensity limit, from magnitude and distance with a general formula |
| Wildfire | Places within a reach that grows with wind |
| Landslide | Slopes steeper than a limit that falls as the soil gets wetter. Heights are averaged over 110 m, so short steep slopes are missed |

Failures then spread along the links after a delay, such as hospital generator hours. Responses are compared by hours of service lost in 24 hours; a disrupted place counts half, and every place counts the same.

**Scenario matching** (`match.ts`). Half the score is for shared hazards, a quarter for the time of year, a quarter for the place. Storms are compared by wind, season and distance.

**Three agents** (`src/backend/services/agents.ts`).
1. *Evidence* reads only what the signed-in person may see and ranks it with fixed, visible points.
2. *Planning* first finds the two past events most like the incident, using the matching formula above. The plan is then written by the local model, or by fixed rules.
3. *Verification* is separate code. It removes actions that cite nothing, rest only on a past event, exceed the free stock or make forbidden claims. If the chosen target is wrong, the rules write the plan again.

A person then sets stock aside. No agent can change a record.

**Routes** (`roadGraph.ts`). A* search over the main roads with assumed average speeds of 25 to 60 km/h. Small streets, one-way rules, traffic and closures are missing. Up to three ways are offered, with facts about low ground and 2015 water.

## Street map, search and routing

The street map is one PMTiles file built from OpenStreetMap with Planetiler and served by this server; no outside map service is called. Labels show English and Tamil. A browser without WebGL 2 gets the same pieces in the same style on ordinary canvases ([canvasMap.ts](../src/lib/canvasMap.ts)), and the 3D ground from [Relief.tsx](../src/dashboard/panels/Relief.tsx). Search uses trigram matching on `osm_places`; the nearest places and the street of a point are PostGIS queries. Searches and positions are not logged.

Valhalla works out up to three ways by car, two-wheeler or on foot and keeps out of places the person marks. It has no traffic, closure or flood data, so every answer says that and none is called safe. If Valhalla is off, the stored main-road graph is used.

**10-minute area.** On the citizen page and the map, a person can see where ten minutes by car, two-wheeler or on foot could take them if every road were open and empty. It is drawn as a dashed estimate, compared with known hazard boundaries, and never called safe. It needs Valhalla; without it the page says so.

## Agents

Before anything else, a check for a call for help runs in the browser and again on the server; its results are in [EVALUATION.md](EVALUATION.md). A question is then read twice: by word rules, and by the local model if it is loaded. The model first decides whether somebody is in trouble, then picks labels and subjects from closed lists; it can add a call for help but never remove one. If it is slow or absent, the rules decide alone. The question then goes to the agents it concerns; they run side by side and each has its own tools.

| Agent | Tools |
|---|---|
| Weather and water | Forecast model for the place, nearby airport, soil moisture, 30-day rain rank since 1991, GDACS, gauge records within 30 km (staff with access) |
| Place | Address, nearest help, ground height, 2015 radar water |
| Infrastructure | Mapped power, water, telephone and rail sites, road time to the nearest hospitals |
| History | Written-up events that name an area within 60 km (others only when asked for by name or year), storm tracks near the place, stored evidence |
| Resource | Checked relief centres, mapped halls, stock (staff) |
| Citizen report | Counts and groups of nearby reports in the person's own area (staff) |
| Checking | Source on every finding, age, more than one kind of source, sources that disagree, forbidden claims |

A tool that fails leaves a stated gap. Questions about safety, a coming flood, evacuation or dispatch get a fixed refusal and the known facts. For any other question the local model may word the answer for staff; a sentence without a valid citation, or with a number not in the cited finding, is removed. Without the model the findings are shown as they are.

## Planning scenarios

- **Shelters, rescue and supplies** counts people hour by hour from numbers the user enters. Needs per person follow the Sphere Handbook 2018.
- **Cyclone path** moves a recorded NOAA track. Wind follows a modified Rankine vortex (exponent 0.52, fitted on storms before 2018). It leaves out rain, surge and slowing over land.
- **Stock and needs** (`src/backend/services/allocate.ts`) serves the most urgent incidents first and covers as many needs as possible with the least total driving time. Valhalla gives the time for every usable pair; without it, or for a pair further than 150 km, the straight line is used and the page says so. Stock in use, under repair, without crew or with less than 15% fuel is left out. No more units are offered than there is crew. It lists what to check by phone: another area, no road found, too few crew, no life jackets, deep water, old record. It reserves nothing.

## Satellite pictures

Sentinel-2 bands are read in parts from public files. NDVI, NDWI and MNDWI use the published formulas. Cloud, shadow and haze are left out with the scene classification, and the share that could be seen is shown. Change compares only ground that was clear on both dates.

## Satellite studies

Scripts: `scripts/science`. The Python scripts run in the image built from `infra/science/Dockerfile` or the official GDAL image. Inputs come from the [Planetary Computer](https://planetarycomputer.microsoft.com/api/stac/v1) and the [Copernicus DEM](https://registry.opendata.aws/copernicus-dem/).

**Chennai floods, 2015.** New open water in Sentinel-1 radar images at 20 m, compared with 19 October 2015. "Agreement" is with a UNOSAT analysis of the same images, which is not ground truth.

| Date | New open water | Agreement |
|---|---|---|
| 12 November | 6,316 ha | Precision 0.71, recall 0.39 |
| 24 November | 13,328 ha | Precision 0.78, recall 0.63 |
| 6 December | 11,263 ha | No reference |
| 18 December | 9,819 ha | No reference |

These areas include lakes that fill normally and wet fields. Water between buildings is mostly missed, so they are not flooded area and must not be used to judge impact.

**Reservoirs.** Water area in hectares from Sentinel-2.

| Reservoir | 11 May 2018 | 11 May 2019 | 15 June 2019 |
|---|---|---|---|
| Red Hills | 1,556 | 412 | 9 |
| Cholavaram | 332 | 14 | 9 |
| Chembarambakkam | 1,518 | 531 | 316 |

The Red Hills figure for June 2019 may be too low: a dark area in the image was not counted. Poondi is missing because no outline was matched.

## Models

- **The 7-day outlook** (`src/shared/outlook.ts`, `src/components/Outlook.tsx`) reads open weather and sea models and applies published rain, wind and heat marks. `src/shared/chances.ts` adds what passed our own test: a corrected highest temperature and the chance of heavy rain, thunder and forest fires. The numbers and the test results are in `src/shared/forecast-skill.json` and are shown on the page. Results: [EVALUATION.md](EVALUATION.md).
- To repeat the test, run the files in `scripts/science/forecast` in the order of their numbers (the downloads take about 40 minutes because of the free limits).
- **Heavy rain uses three models** (ECMWF, GFS and ICON through Open-Meteo, `/api/open/rain`, `threeModelRain` in `src/shared/chances.ts`). A chance of 20% or more is called high, 5% or more watch.
- **Heat and thunder use NOAA's GFS forecast**, read once a day as 36 regional files of about 4 KB (`src/backend/open/gfs.ts`). This works on any server, without a key.
- **Stored forecasts:** `src/backend/open/record.ts` keeps one forecast a day and method in `forecast_records`. The database role may add rows and fill in the measured values, but not change a forecast.
- **When Open-Meteo refuses the server** (shared addresses of free hosts reach its limit), the server uses the last answer kept in `kept_answers`, marked old. Without one, the visitor's browser asks Open-Meteo itself. The place is rounded to about 5 km, and the page says that it happened.
- A test of filling gaps in river records gained only 1 to 3% over a straight line, so the model is not used.
- The assistant uses `qwen3:8b` through Ollama. The server rejects an answer if a citation does not exist or a number is not in the cited record. Every meaningful word, unit and "no" must also come from the record; a sentence that fails is replaced by the record. This compares words, not meaning, so the record is shown beside each sentence.

## Performance

Measured on 26 December 2026 with [load-test.mts](../scripts/evaluation/load-test.mts), with nothing else heavy running. Each row ran for 6 seconds: that many users ask again as soon as they get an answer, without pausing, so one of them does the work of many real visitors.

| Request | Users at once | Answers per second | Half within (ms) | 95% within (ms) | Slowest (ms) |
|---|---|---|---|---|---|
| Time series, daily | 20 | 358 | 50 | 89 | 258 |
| Level change over 1, 6, 24 h | 5 | 102 | 45 | 66 | 151 |
| Rain gauges on a day (spatial) | 10 | 493 | 12 | 56 | 142 |
| Quality dashboard | 10 | 385 | 21 | 58 | 143 |
| Workspace overview | 5 | 28 | 181 | 207 | 325 |
| Heat detections, 5,000 points | 5 | 46 | 101 | 186 | 263 |
| Event register | 10 | 424 | 18 | 58 | 198 |
| Chennai road layer (offline map) | 20 | 147 | 103 | 122 | 1,582 |
| Public map data | 50 | 2,780 | 18 | 22 | 30 |

**28,575 requests, 0 failed.** The test raises the request limits only inside its own process. With the limits as shipped, 10 of 70 quick requests were blocked, as they should be.

| Memory | At rest | Under this load |
|---|---|---|
| App | 44 MB | 305 MB, including the program that sends the requests |
| Database | 466 MB | up to 553 MB. On 25 December, after days of use, up to 1.4 GB |
| Route engine | 97 MB (limited to 1.5 GB) | not part of this test |
| Sign-in service | 17 MB | not part of this test |
| AI model on the graphics card | about 6 GB when loaded | not part of this test |

**Computer:** Intel Core i7-14650HX (16 cores, 24 threads), 16 GB of memory, NVIDIA GeForce RTX 5060 Laptop with 8 GB, NVMe disk, Windows 11, Node 26, PostgreSQL 17 in Docker with 7.6 GB for all containers. The database used up to about 7 processor threads.

**What this does not show:** the sender, app and database shared one laptop, so there was no network delay, and a small free host will be much slower. Six seconds a row is not hours of use. Sending photos, AI answers, map tiles and many open live connections were not measured. Repeat it with `BASEMAP_DIR=… npx tsx scripts/evaluation/load-test.mts <out.json>`.

## When a page fails in the browser

Two faults were seen once and never explained: a Firefox page that ended during the 3D test, and a phone page that stayed on "Loading…". To catch them if they come back:

- **In the app** (`src/lib/diagnostics.ts`): each tab keeps up to 40 fault notes: script errors, page files that did not arrive, pages still loading after ten seconds (and whether the browser was still drawing), and pages that ended without closing, which is what a crash leaves. Notes hold the page, time, memory and kind of fault. E-mail addresses, positions, long numbers and tokens are removed, and nothing is sent anywhere. A person can download the record under *Settings*.
- **For the person using it** (`src/components/Wait.tsx`): after ten seconds "Loading…" says that something is wrong, repeats 112 and offers to try again. A stored sign-in that does not answer no longer keeps the public pages closed.
- **In the tests** (`tests/e2e/helpers.ts`): every browser test keeps a diary with free memory, crashed pages and failed requests, and prints it on failure. One test opens the relief centre page 15 times in Tamil; another opens the heaviest pages 16 times in each of the three browsers.

## Data sources, terms and permissions

The software licence covers code and documentation only. Each dataset below keeps its own terms. No raw dataset is in this repository.

Two kinds of source are kept apart. **Official-record sources** feed reviewed records and alerts: each is switched on only when its licence is confirmed **and** its access is verified, the database enforces both, and today all are off. **Open sources** below are shown directly, always with their name, time and kind (model, satellite, instrument or estimate). They never become official records.

### Open sources read while the app runs

Switched on with `OPEN_DATA_ENABLED=true`. Only these hosts can be called. Answers are kept on disk; if a source fails, the last copy is shown with its time and marked old.

| Shown as | Source | Kind | Terms | Asked again after |
|---|---|---|---|---|
| Weather now, hours and week, 38 district towns | Open-Meteo forecast | Model, 9 to 25 km | CC BY 4.0; free for non-commercial use | 30 min |
| Past weather since 1950, usual rain since 1991 | Open-Meteo, ERA5 | Model rebuilt from observations | CC BY 4.0 | 1 day |
| Fine dust and gases | Open-Meteo, CAMS | Model, about 40 km | CC BY 4.0 | 1 hour |
| River flow at 9 points | Open-Meteo, GloFAS | Model, about 5 km; ignores reservoir releases | CC BY 4.0 | 6 hours |
| Waves and sea temperature | Open-Meteo marine | Model | CC BY 4.0 | 3 hours |
| Daily pictures, rain rate, unusual water, soil, greenness | NASA GIBS | Satellite (soil: model with satellite) | Open, with credit | 3 hours |
| 10 to 20 m pictures, water and plant maps, change maps | Copernicus Sentinel-2 through Earth Search | Satellite; indices worked out by this server | Free and open, with credit | 6 hours |
| Heat seen in the last 7 days | NASA FIRMS, NOAA-20 and NOAA-21 VIIRS | Satellite | Open, with credit | 1 hour |
| Forecast for the place itself when Open-Meteo does not answer; the site's own rain, heat and thunder forecasts | NOAA GFS, read from NOAA's server and corrected for the height of the place | Model, about 28 km | Public domain | Each new run of the model |
| Temperature measured now | Airport weather reports through NOAA, six airports, shown only near them | Instrument | Public domain | 20 min |
| Soil moisture against earlier years | NASA POWER | Model with satellite; whole settled months only | Open, with credit | 1 day |
| Earthquakes since 1960 | USGS | Instrument | Public domain | 15 min |
| International event list | GDACS | Automatic estimate, not an Indian warning | Free, with credit | 30 min |

IMD, SACHET, TNSDMA, INCOIS and CWC are linked, not copied. Their pages do not grant reuse.

### Map layers

These may be redistributed with attribution. They are context only and are never used to decide who receives a report.

| Layer | Source | Terms |
|---|---|---|
| Coast, rivers, towns, state outlines | Natural Earth | Public domain |
| Chennai roads, water, buildings, hospitals, unverified district outlines | OpenStreetMap contributors | ODbL 1.0: credit, and share changed data alike |
| Streets, buildings, 421,000 named places and road routing for all of Tamil Nadu, with Tamil names where volunteers added them | OpenStreetMap contributors, extract by Geofabrik; map schema © OpenMapTiles (CC BY 4.0) | ODbL 1.0 |
| Ground height and shading | Copernicus DEM GLO-30 (DLR, Airbus, EU, ESA) | Free, with the stated credit |

### What the public demonstration holds

| Held | Where it comes from | Terms |
|---|---|---|
| 3 areas, 3 incidents with 3 notes, 5 stock entries, 4 centres, 3 reports, one author label that cannot sign in | Written for ResQNet by [practice-data.mjs](../scripts/practice-data.mjs), marked "EXERCISE" or "made up" | Part of this project |
| 8 past disasters with 10 references | Facts typed from the public pages they cite, by [seed.ts](../scripts/seed.ts) | Facts with their source; no tables or pictures copied |
| 421,656 places of Tamil Nadu, without telephone numbers, and the street map and road file | OpenStreetMap contributors | ODbL 1.0 |
| 61,907 heat, earthquake, tsunami and cyclone records | NASA FIRMS, USGS, NOAA | Open, with credit |
| Names, addresses and licence notes of 50 possible sources | Their public pages | No data from them |
| Map layers, terrain and satellite studies | The archive described in [DEPLOYMENT.md](DEPLOYMENT.md): Natural Earth, OpenStreetMap, Copernicus | Listed above; the credit file is inside the archive |

It holds no Indian government readings, relief-centre lists, telephone numbers, e-mail addresses or keys. The only accounts are the temporary ones visitors make, which have no name or address. [demo-check.ts](../scripts/demo/check.ts) proves this each time: a table that is not on its list must be empty.

### Government of India and Tamil Nadu data held for checking

Not published, not approved, visible only to authorised staff.

| Data | Held | What blocks publication |
|---|---|---|
| River and rain gauges, Tamil Nadu Surface Water and Ground Water Department, from the National Water Data Portal | 328,377 readings, 286 station records | The label "Other (Open)" states no terms. The portal's general policy allows reproduction with credit; a reviewer must confirm it covers these files |
| Relief-centre list, Greater Chennai Corporation | 215 addresses | Reuse needs the Corporation's permission |
| Earthquake catalogue, National Centre for Seismology | 70 events | Terms allow reproduction with credit; review pending |

### Supplementary data that is not from the Indian government

The screens say so wherever it appears.

| Data | Source | Terms |
|---|---|---|
| Earthquakes | USGS | Public domain |
| Cyclone tracks, tsunami heights | NOAA | Open, citation requested |
| Heat detections, modelled heat and rain | NASA FIRMS and POWER | Open, citation requested |
| Weather station readings, to check forecasts | NOAA GHCN-Daily | Open, citation requested |
| Forecast for the chances; airport reports; daily rain map from gauges | NOAA GFS, Aviation Weather Center, CPC | Public domain |
| Flood dates at river gauges, to check the river model | [INDOFLOODS](https://doi.org/10.5281/zenodo.14584655) 1.0 (cited below) | CC BY 4.0. Counts, and warning lines worked out from it, are published here |
| Radar and optical images | Copernicus Sentinel-1 and Sentinel-2 | Open, with credit |

**Citations asked for by the authors of INDOFLOODS.** The interpretations and conclusions drawn from it here are this project's own.

- Kuntla, S. K. and Saharia, M. (2025). INDOFLOODS: A Comprehensive Database for Flood Events in India Enhanced with Catchment Attributes. *Bulletin of the American Meteorological Society*, 106(2), E333–E343. [doi:10.1175/BAMS-D-24-0008.1](https://doi.org/10.1175/BAMS-D-24-0008.1)
- Kuntla, S. K. and Saharia, M. (2025). INDOFLOODS: A Comprehensive Database for Flood Events in India Enhanced with Catchment Attributes [data set], version 1.0. Zenodo. [doi:10.5281/zenodo.14584655](https://doi.org/10.5281/zenodo.14584655). CC BY 4.0.

**Citations other providers ask for** (read at their pages on 27 December 2026).

- IBTrACS v04r01: Knapp, K. R. et al. (2010), *Bull. Amer. Meteor. Soc.*, 91, 363–376, [doi:10.1175/2009BAMS2755.1](https://doi.org/10.1175/2009BAMS2755.1); Gahtan, J. et al. (2024), IBTrACS Version 4r01, NOAA NCEI, [doi:10.25921/82ty-9e16](https://doi.org/10.25921/82ty-9e16).
- GHCN-Daily (NOAA asks for no wording; the overview paper is): Menne, M. J. et al. (2012), *J. Atmos. Oceanic Technol.*, 29, 897–910, [doi:10.1175/JTECH-D-11-00103.1](https://doi.org/10.1175/JTECH-D-11-00103.1).
- NASA POWER: "The data was obtained from National Aeronautics and Space Administration (NASA) Langley Research Center's Prediction Of Worldwide Energy Resources (POWER) project funded through the NASA Earth Science Division."
- NASA FIRMS (wording as a web search shows it from NASA's page, which refused automated reading): "We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS), part of NASA's Earth Science Data and Information System (ESDIS)."
- Tsunami records: NCEI/WDS Global Historical Tsunami Database, [doi:10.7289/V5PN93H7](https://doi.org/10.7289/V5PN93H7).
- ESA WorldCover 2021 v200 (CC BY 4.0): Zanaga, D. et al. (2022), [doi:10.5281/zenodo.7254221](https://doi.org/10.5281/zenodo.7254221). © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.
- JRC Global Surface Water: Pekel, J.-F. et al. (2016), *Nature*, 540, 418–422, [doi:10.1038/nature20584](https://doi.org/10.1038/nature20584). Source: EC JRC/Google.
- Copernicus DEM GLO-30: © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- Open-Meteo (CC BY 4.0): [Weather data by Open-Meteo.com](https://open-meteo.com/).

A UNOSAT flood map (CC BY-NC-SA) was used only to compare results. It is not shown or redistributed. Tables from the India Meteorological Department were not copied, because that needs permission.

### Permissions still needed

| Needed for | From |
|---|---|
| Official district and ward boundaries; without them reports cannot reach districts automatically | Survey of India, Local Government Directory, Greater Chennai Corporation |
| Publishing gauge readings and relief centres | Tamil Nadu Surface Water and Ground Water Department, National Water Informatics Centre, Greater Chennai Corporation |
| Live warnings and weather | National Disaster Management Authority (SACHET), India Meteorological Department |
| Live river levels | Central Water Commission, Tamil Nadu Water Resources Department |
| SMS or cell broadcast | An authorised provider and the responsible authority |

### Scientific checks still needed

| Question | Who can answer |
|---|---|
| Which time zone do gauge readings use? | Tamil Nadu water departments |
| What is the zero level of each river gauge? | Tamil Nadu water departments |
| Does a rainfall value cover the last hour, or a running total? | Tamil Nadu water departments |
| Are 643 hourly rainfall readings above 300 mm faults? | Tamil Nadu water departments |
| 73 station-identity findings and 1 withdrawn reading | A reviewer who did not prepare the data |
| Dated and located flood records, needed before any prediction model | An agency that holds them |
| Independent checks of the satellite water maps and AI answers | Qualified outside reviewers |

## Sensor design (not built)

**No device exists or is connected.** This is the hardware design of the original project, kept so it can be built and tested later. The readings under *Sensors and analytics* in the app come from the water model and are marked as an exercise.

### Parts for one node

| Part | Purpose |
|---|---|
| ESP32-WROOM-32 with a LoRaWAN radio | Reads the sensors and sends the message |
| JSN-SR04T ultrasonic sensor | Distance down to the water, about 25 to 450 cm |
| Tipping-bucket rain gauge | One pulse for each tip |
| YF-S201 flow sensor | Flow at a pump outlet. Not suitable for a river or canal |
| 5 V, 2 W solar panel and 18650 lithium battery | Power. Must be sized and tested for several days without sun |

| ESP32 pin | Connected to |
|---|---|
| 5 | JSN-SR04T trigger |
| 18 | JSN-SR04T echo, **through a voltage divider**: the sensor may return 5 V and the ESP32 accepts 3.3 V |
| 19 | Rain gauge pulse |
| 21, 22 | I²C data and clock for the small display |

The original design does not give a pin for the flow sensor.

### From sensor to screen

1. The node reads every 30 seconds. LoRaWAN airtime limits will not normally allow a message that often, so it should send a summary every 5 to 15 minutes, and sooner when the water rises quickly.
2. Water depth = height of the sensor above the bed − measured distance. That height must be measured at each site.
3. The gateway passes the message to ResQNet over HTTPS. It carries the device number, time, readings, battery level and a signature.
4. The server checks the signature, time and device number, then the quality: range, sudden jumps, stuck values and missing messages. A doubtful reading is marked, never deleted.
5. A named person approves the device before its readings appear on the operational map.

### Not built yet

- The address on the server that receives device messages. It should be built with the first real device, so that it can be tested.
- Device firmware.
- Automatic pump starts. The original planned to start pumps 30 minutes before a flood peak. ResQNet has no flood forecast and must not switch equipment. That needs a proven forecast, a safety review and the pump owner's approval.
