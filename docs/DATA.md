# Data sources, terms and permissions

The software licence covers code and documentation only. Each dataset below keeps its own terms. No raw dataset is in this repository.

Two kinds of source are kept apart. **Official-record sources** feed reviewed records and alerts: each is switched on only when its licence is confirmed **and** its access is verified, the database enforces both, and today all are off. **Open sources** below are shown directly, always with their name, time and kind (model, satellite, instrument or estimate). They never become official records.

## Open sources read while the app runs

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
| Earthquakes since 1960 | USGS | Instrument | Public domain | 15 min |
| International event list | GDACS | Automatic estimate, not an Indian warning | Free, with credit | 30 min |

IMD, SACHET, TNSDMA, INCOIS and CWC are linked, not copied. Their pages do not grant reuse.

## Map layers

These may be redistributed with attribution. They are context only and are never used to decide who receives a report.

| Layer | Source | Terms |
|---|---|---|
| Coast, rivers, towns, state outlines | Natural Earth | Public domain |
| Chennai roads, water, buildings, hospitals, unverified district outlines | OpenStreetMap contributors | ODbL 1.0: credit, and share changed data alike |
| Streets, buildings, 421,000 named places and road routing for all of Tamil Nadu, with Tamil names where volunteers added them | OpenStreetMap contributors, extract by Geofabrik; map schema © OpenMapTiles (CC BY 4.0) | ODbL 1.0 |
| Ground height and shading | Copernicus DEM GLO-30 (DLR, Airbus, EU, ESA) | Free, with the stated credit |

## What the public demonstration holds

| Held | Where it comes from | Terms |
|---|---|---|
| 3 areas, 3 incidents with 3 notes, 5 stock entries, 4 centres, 3 reports, one author label that cannot sign in | Written for ResQNet by [practice-data.mjs](../scripts/practice-data.mjs), marked "EXERCISE" or "made up" | Part of this project |
| 8 past disasters with 10 references | Facts typed from the public pages they cite, by [seed-events.ts](../scripts/seed-events.ts) | Facts with their source; no tables or pictures copied |
| Map layers, terrain and satellite studies | The archive described in [DEPLOYMENT.md](DEPLOYMENT.md): Natural Earth, OpenStreetMap, Copernicus | Listed above; the credit file is inside the archive |

It holds no government readings, relief-centre lists, accounts, telephone numbers, e-mail addresses or keys. [demo-check.ts](../scripts/demo-check.ts) proves this each time: a table that is not on its list must be empty.

## Government of India and Tamil Nadu data held for checking

Not published, not approved, visible only to authorised staff.

| Data | Held | What blocks publication |
|---|---|---|
| River and rain gauges, Tamil Nadu Surface Water and Ground Water Department, from the National Water Data Portal | 328,377 readings, 286 station records | The label "Other (Open)" states no terms. The portal's general policy allows reproduction with credit; a reviewer must confirm it covers these files |
| Relief-centre list, Greater Chennai Corporation | 215 addresses | Reuse needs the Corporation's permission |
| Earthquake catalogue, National Centre for Seismology | 70 events | Terms allow reproduction with credit; review pending |

## Supplementary data that is not from the Indian government

The screens say so wherever it appears.

| Data | Source | Terms |
|---|---|---|
| Earthquakes | USGS | Public domain |
| Cyclone tracks, tsunami heights | NOAA | Open, citation requested |
| Heat detections, modelled heat and rain | NASA FIRMS and POWER | Open, citation requested |
| Radar and optical images | Copernicus Sentinel-1 and Sentinel-2 | Open, with credit |

A UNOSAT flood map (CC BY-NC-SA) was used only to compare results. It is not shown or redistributed. Tables from the India Meteorological Department were not copied, because that needs permission.

## Permissions still needed

| Needed for | From |
|---|---|
| Official district and ward boundaries; without them reports cannot reach districts automatically | Survey of India, Local Government Directory, Greater Chennai Corporation |
| Publishing gauge readings and relief centres | Tamil Nadu Surface Water and Ground Water Department, National Water Informatics Centre, Greater Chennai Corporation |
| Live warnings and weather | National Disaster Management Authority (SACHET), India Meteorological Department |
| Live river levels | Central Water Commission, Tamil Nadu Water Resources Department |
| SMS or cell broadcast | An authorised provider and the responsible authority |

## Scientific checks still needed

| Question | Who can answer |
|---|---|
| Which time zone do gauge readings use? | Tamil Nadu water departments |
| What is the zero level of each river gauge? | Tamil Nadu water departments |
| Does a rainfall value cover the last hour, or a running total? | Tamil Nadu water departments |
| Are 643 hourly rainfall readings above 300 mm faults? | Tamil Nadu water departments |
| 73 station-identity findings and 1 withdrawn reading | A reviewer who did not prepare the data |
| Dated and located flood records, needed before any prediction model | An agency that holds them |
| Independent checks of the satellite water maps and AI answers | Qualified outside reviewers |
