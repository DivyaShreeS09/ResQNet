# Technical notes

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
- Refreshing uses strict TLS, conditional requests and the portal's requested 10-second delay. It runs by hand; no source is switched on.

## Simulation, cascading and routes

All of these run on the server from stored files: ground heights on a grid of about 100 m, OpenStreetMap places and roads, and the 2015 radar study. The heights include roofs and trees. Results are exercises.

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

The street map is one PMTiles file built from OpenStreetMap with Planetiler and served by this server; no outside map service is called. Labels show English and Tamil. Search uses trigram matching on `osm_places`; the nearest places and the street of a point are PostGIS queries. Searches and positions are not logged.

Valhalla works out up to three ways by car, two-wheeler or on foot and keeps out of places the person marks. It has no traffic, closure or flood data, so every answer says that and none is called safe. If Valhalla is off, the stored main-road graph is used.

## Agents

A question goes to the agents it concerns; they run side by side and each has its own tools.

| Agent | Tools |
|---|---|
| Weather and water | Forecast model, 30-day rain rank since 1991, modelled river flow, GDACS, gauge records (staff with access) |
| Place | Address, nearest help, ground height, 2015 radar water |
| Infrastructure | Mapped power, water, telephone and rail sites, road time to the nearest hospitals |
| History | Written-up events, storm tracks near the place, stored evidence |
| Resource | Checked relief centres, mapped halls, stock (staff) |
| Citizen report | Counts and groups of nearby reports in the person's own area (staff) |
| Checking | Source on every finding, age, more than one kind of source, sources that disagree, forbidden claims |

A tool that fails leaves a stated gap. Questions about safety, a coming flood, evacuation or dispatch get a fixed refusal and the known facts. The local model may word the answer for staff; a sentence without a valid citation, or with a number not in the cited finding, is removed. Without the model the findings are shown as they are.

## Planning scenarios

- **Shelters, rescue and supplies** counts people hour by hour from numbers the user enters. Needs per person follow the Sphere Handbook 2018.
- **Cyclone path** moves a recorded NOAA track. Wind follows a modified Rankine vortex (exponent 0.6). It leaves out rain, surge and slowing over land.
- **Stock and needs** gives the most urgent incident the nearest matching free stock. It reserves nothing.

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

- **No flood prediction model exists.** No dated, located flood records with suitable terms were found.
- A test of filling gaps in river records gained only 1 to 3% over a straight line, so the model is not used.
- The assistant uses `qwen3:8b` through Ollama. The server rejects an answer if a citation does not exist or a number is not in the cited record. It cannot check that the wording follows from the record, so the record is shown beside each sentence.

## Load test

`scripts/load-test.mts` runs a private copy of the API against a local database. Previous result on one laptop, up to 50 users: no failures, slowest 95th percentile 323 ms.
