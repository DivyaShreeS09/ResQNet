# Original features: what happened to each one

Three versions are compared:

- **Original:** commit `7b6498e`, run locally beside the present version.
- **Release 1.0:** commit `1108aa8`. It removed or simplified many original features.
- **Now:** the restored version.

| Word used below | Meaning |
|---|---|
| **Improved** | The feature is back and does real work where the original used fixed or random values |
| **Kept** | Same purpose and controls |
| **Training** | Complete, but works on scenarios or made-up records, and says so on screen |
| **Partly** | Some of the original cannot be done honestly; the reason is given |
| **Blocked** | Needs a provider, permission or equipment. The place for it remains and shows "Off" or "Not connected" |

Original files are in `src/dashboard/components` unless another folder is named. Present files are in `src/dashboard/panels` unless named.

## Pages and identity

| Original | Release 1.0 | Now | Status |
|---|---|---|---|
| Landing page: story, workflow, two entry cards, map (`landing/LandingPage`) | Replaced by a plain page | Original story, layout and branding. The map is real and its incident is marked as an example. Claims that were not true were reworded. The present design adds a Chennai scene, hazard landscape, layer stack and page previews; both entry cards remain | Improved |
| Dark command-centre look, sidebar, name and logo | Replaced by a generic layout | Restored, with a matching light mode | Improved |
| Header: pilot region, role, connection light (`Header`) | Reduced | Restored. The role comes from the account and cannot be picked from a list | Improved |
| Critical-alert box and alert banner (`AlertNotificationBanner`) | Removed | Bell list and banner built from official alerts, critical incidents and staff notices on record | Improved |
| Dashboard, now labelled Command Centre: figures, AI summary, map, cascade card, agent feed (`DashboardOverview`) | Simplified | All sections restored; every figure comes from records. Rainfall shows "Not known" without a live gauge | Improved |
| Five roles: authority, fire and rescue, traffic, medical, citizen | Replaced by real roles | Roles for state, district and local authorities, emergency responders, medical staff, shelter managers, volunteers and NGOs, each given for an area. Staff can preview the citizen view | Improved; fire and traffic police share the responder role |
| Settings: radar sync, model temperature, database sync, update rate (`SettingsPanel`) | Removed | Language, colours, live updates, reload rate, AI on or off, and the true state of every service. Randomness is fixed on the server so that results can be repeated | Partly: radar sync is blocked |

## Map (`DigitalTwinMap`, `map/*`, `useMapControls`)

| Original | Release 1.0 | Now (`MapPanel`) | Status |
|---|---|---|---|
| Dark, satellite, streets and voyager styles | One style | Auto, dark, streets, terrain and 2019 satellite, all stored on the server | Improved |
| Risk zones, shelters, hospitals, citizen reports | Partly | All switchable. Risk zones are the areas named in official alerts, so none appear until alerts are connected | Improved |
| Flood inundation layer with now, +30 min, +1 h, +2 h | Removed | Same time buttons. Water comes from a terrain model and is marked as an exercise | Training |
| Fleet markers | Removed | Stock set aside, shown at its incident. Moving vehicles need trackers | Partly |
| Water sensors | Removed | Positions and last readings of government gauges, marked "Not live" | Improved |
| Sentinel radar layer | Separate page only | Measured 2015 water on the map | Improved |
| NASA fire layer | Separate page only | Heat detections on record, with dates | Improved |
| Distance ruler, quick layers, centre button | Removed | Restored | Kept |
| Route card on the map | Removed | Restored, with its own route engine | Improved |
| Point details | Kept | Adds ground height and nearest services | Improved |
| 3D view | Added in 1.0 | Kept | New |

## Evacuation routes (`useEvacuationRoute`, `CitizenPortal`)

| Original | Release 1.0 | Now (`components/RoutePlanner`) | Status |
|---|---|---|---|
| Start and destination, route on the map, turn-by-turn list | Switched off without a provider | Works on all mapped streets of Tamil Nadu, on the server itself | Improved |
| Alternative routes | Removed | Up to three, compared by time, low ground, and water seen in 2015 | Improved |
| Avoid hazards | Removed | Draw circles to avoid; the engine goes around them or says there is no way | Improved |
| Safety score, "safe route" label | Removed | **Not restored.** No data can support it. The facts above are shown instead | Partly |
| Open in Google Maps | Removed | Restored, with a note that it shares both places with Google | Kept |
| Traffic and road closures | Invented | No free authorised source | Blocked |

## Cascading impact (`CascadingImpactView`, `cascading/*`, `shared/cascadingData`)

Release 1.0 removed all of it. It is now in `CascadePanel`, with the engine in `src/simulation/cascade.ts`.

| Original | Now | Status |
|---|---|---|
| Six disaster types, each with a fixed story | Six types, computed for any place in Chennai from mapped substations, bridges, roads, hospitals, police, fire stations and shelters | Training |
| Dependency graph | Drawn from the computed links; select a place to see what it relies on | Improved |
| Time line, start to 24 h, with play | Restored | Kept |
| Node status: failed, disrupted, critical, at risk | Restored; each status gives its reason | Improved |
| Three to four response strategies with fixed scores | Each response is run through the same engine and compared by service hours saved | Improved |
| What-if controls | Restored, plus switching a place off or protecting it | Improved |
| Explainable report, export, print | Restored; it lists every assumption | Improved |
| Operator notes sent with a scenario | Restored: kept with the report and with a recorded decision. They do not change the calculation, and the page says so | Improved |
| Approve a strategy | Restored as a decision recorded in the exercise. It contacts nobody | Training |
| Landslide and debris flow | Restored. Starts at the hills near Pammal, because the four original places are flat and no slope there can move | Training |
| Infographic architecture | Restored | Kept |
| People affected, casualties, money lost, confidence | **Not restored.** These figures were invented | Partly |

## Agents and Authority HQ (`AuthorityDashboard`, `authority/*`, `useAgentPipeline`, `ExplainabilityModal`)

| Original | Release 1.0 | Now (`AuthorityPanel`) | Status |
|---|---|---|---|
| Three agents, activity stream, Sync Agents | One text assistant | Three separate steps: evidence, planning, verification. The local AI model plans; fixed rules check it and remove what fails. Rules plan alone if the model is off | Improved |
| Past events recalled by the agents (one prompt that was only told to "recall") | Removed | The planning step finds the two most similar past events by an open formula and passes them on with sources. The verifier refuses any action based only on a past event | Improved |
| Water levels and risk scores per zone, written by the model | Removed | **Not restored.** A language model cannot know them | Partly |
| Detour written by the agents | Removed | "Plan a route" opens the route engine at the chosen incident | Improved |
| Presets: normal, moderate, severe | Removed | Live records, or three drills with made-up records | Training |
| Master recommendation and incident picker | Removed | Restored; every point in the ranking is shown | Improved |
| Explainability window | Removed | Factors, what would change the result, uncertainties, evidence, export | Improved |
| Confidence percentage | Removed | **Not restored.** Shows evidence strength in words instead | Partly |
| Approve and dispatch fleet (`ResourceDispatchModal`) | Separate stock page | A person approves and stock is set aside, safely when two people act at once. The screen says nobody has been contacted | Improved |
| Manual override | Removed | "Show another report"; units and amounts can be changed by hand | Kept |
| Broadcast SMS | Switched off | Notices reach staff inside ResQNet | Blocked: SMS and cell broadcast |

## Simulation Studio (`SimulationStudio`)

| Original | Release 1.0 | Now (`SimulationPanel`) | Status |
|---|---|---|---|
| Rain, dam release, silt, duration, tide, bridges | Sea-level drill only | All controls restored, with the drain and river assumptions open to change | Training |
| Flooded sectors and area | Removed | Computed from terrain and drawn on the map with a time line | Training |
| Where to place boats, crews and pumps | Removed | Suggested standby points with nearest dry fire station and hospital | Training |
| People affected, and the hidden "population surge" factor (no control in the original) | Removed | **Not restored**: no usable population data | Partly |
| Knowledge base and scenario matcher with invented scores | Question box only | Matches hazards, month, place and wind against recorded disasters. Each part of the score is shown with sources and facts | Improved |
| Saved scenarios | Kept | Runs and exercise decisions are saved and listed | Improved |
| "Effectiveness scores" and "lessons" | Removed | **Not restored** as scores. Recorded facts are shown and a person draws the lesson | Partly |

## Resources, shelters, hospitals, incidents, citizens

| Original | Release 1.0 | Now | Status |
|---|---|---|---|
| Fleet list, status, crew, equipment, supply meter, use and refill (`ResourcesPanel`) | Stock table only | `FleetPanel`: all controls, saved with time and person | Improved |
| Shelter cards: places, food, medical help, power, contact (`SheltersPanel`) | Places only | `CarePanel`: all fields, "Not reported" when nobody has entered them | Improved |
| Hospital cards: beds, ICU, trauma (`HospitalsPanel`) | Names only | `CarePanel`: all fields, plus mapped hospitals to search by name | Improved |
| Live hospital bed feed | None | Staff type figures in | Blocked: no hospital feed |
| Incident list, severity, status, assignment (`IncidentsPanel`) | Improved | Kept, with history, photos and linked reports | Improved |
| AI verification of reports | Not reachable in the interface | AI suggests a type, a summary and questions to ask. It cannot mark a report as verified | Partly, by choice |
| Citizen portal: route finder, report form, pin on map, helplines (`CitizenPortal`) | Report form only | Restored. Works without an account or connection, with photos and a private follow-up code | Improved |

## Sensors, satellite, analytics and live updates

| Original | Release 1.0 | Now | Status |
|---|---|---|---|
| Live updates by event stream (`useSSEStream`) | Partly | Incidents, figures and notices update by themselves; access is checked | Improved |
| Analytics hub (`AnalyticsHub`, written but never shown in the original) | Removed | `SensorsPanel`: the state of every feed, and gauge records | Improved |
| ESP32 and LoRaWAN sensor design | Removed | Shown in the app and in [SENSORS.md](SENSORS.md), with an exercise that produces readings | Training; devices are blocked |
| Weather radar | Invented | **Not restored.** No free authorised source | Blocked |
| Live river level | Invented | Past government readings, and modelled flow marked as a model | Partly |
| Sentinel and NASA images (`backend/satelliteService`) | Separate studies | NASA pictures for every day, Sentinel-2 pictures by place and date with water and plant maps, and a comparison of two dates | Improved |
| Traffic card in the analytics hub | Removed | **Not restored.** Its figures were invented and there is no free authorised source | Blocked |
| Weather: OpenWeatherMap with a key, otherwise a fixed 85 mm/h | Removed | Forecast for any place, state maps, 35 years of modelled rain and modelled river flow, from Open-Meteo without a key. Marked as a model, never as a measurement or an official forecast | Improved |
| "Average response speed-up" | Removed | **Not restored.** Nobody measured it | Partly |

## Server functions

| Original address | Now |
|---|---|
| `GET /api/health`, `/events` | Kept; the staff event stream needs sign-in |
| `GET /api/hospitals`, `/shelters` | `/api/facilities` and `/api/facility-admin` |
| `GET /api/resources`, `GET` and `POST /api/reports` | Kept, with access checks |
| `GET /api/risk`, `/gis/satellite/*` | `/api/alerts/active` for risk zones; `/api/open/satellite` for pictures; `/api/intel` for stored studies |
| `GET /api/weather` | `/api/open/weather` for model forecasts; `/api/observations` for approved measurements, empty until a source is approved |
| `POST /api/ai/evacuation-route`, `GET /api/evacuation` | `POST /api/routing/route` |
| `POST /api/ai/cascading-impact`, `/ai/simulate`, `GET /api/simulations` | `POST /api/simulation/run`, `GET /api/simulation/runs` |
| `POST /api/ai/scenario-match`, `GET /api/decision-knowledge` | `POST /api/simulation/match` |
| `POST /api/ai/multiagent-run`, `/ai/explain-decision`, `GET /api/recommendations` | `POST /api/ai/command`; the answer includes its explanation |
| `POST /api/ai/validate-report` | `POST /api/ai/report-assist/:id` |
| `POST /api/notifications/sms/send`, `/fcm/*` | Off. Staff notices: `/api/notifications` |
| `POST /api/auth/login`, `/auth/switch-role` | Real sign-in service. **Role switching is not restored**: it let anyone become an administrator |

## Unavailable before, and now

"Before" is the version of 24 December 2026. The open sources can be switched off with `OPEN_DATA_ENABLED`; each page then says so.

| Before | Now | Source and what it cannot tell |
|---|---|---|
| Map stopped at main roads around Chennai | Streets, buildings, shops and names in English and Tamil for all of Tamil Nadu | OpenStreetMap, stored here. Made by volunteers; places can be missing |
| No place search | Streets, places, hospitals, shops and coordinates; address of any point; what is near | OpenStreetMap, about 421,000 names |
| Routes on Chennai main roads | Routes on all streets of Tamil Nadu by car, two-wheeler or on foot, with other ways and turns | Valhalla, run here. No traffic, closures or flooding; never called safe |
| No way to see how far one can get | "Ten minutes from here" on foot or by car, in the Citizen portal and on the map | Valhalla, run here. An estimate; never called safe; warns if it touches a known hazard boundary |
| Official files could be imported only through the API | "Import data" page: check, store as unverified, second person verifies, withdraw | The publisher's own file. None has been approved yet |
| Weather "Not known" | Now, 48 hours, 7 days, heat, wind, air quality; past days since 1991 | Open-Meteo models and ERA5. Not measurements |
| River flow blocked | Modelled flow for a week | GloFAS. No danger level is given |
| One stored satellite photo | A picture for each day; Sentinel-2 by place and date; change in water between two dates | NASA GIBS, Copernicus. Cloud hides the ground |
| Heat detections from a stored file | The last 7 days, plus the stored records | NASA FIRMS. May be crop burning or industry |
| Gauge records in lists | Station search, missing days, comparison with a weather model | 328,377 government readings, not approved; authorised accounts only |
| Assistant needs an account and a model | Seven agents for everyone, with sources, checks and gaps; the model only words the answer for staff | All of the above |
| What-if tools on rain only | Also a response planner and a cyclone path from recorded storms | Your own numbers; not forecasts |
| Stock chosen by hand | Free stock matched to open incidents by priority and distance | Suggests only; nothing is reserved or sent |
| 3D terrain only | Also streets and buildings in 3D | Most building heights are not mapped and are drawn 5 m high |
| Preparing for a disaster: phone numbers | Also a kept checklist and nearby places, without an account or connection | District numbers from government pages |

| | |
|---|---|
| ![Street search in Chennai](screenshots/new/map-streets.jpg) | ![Madurai in Tamil](screenshots/new/map-madurai-tamil.jpg) |
| ![Weather for Coimbatore](screenshots/new/weather.jpg) | ![Satellite picture of 24 December 2026](screenshots/new/satellite.jpg) |
| ![Agents answering with their sources](screenshots/new/agents.jpg) | ![Timeline of past events](screenshots/new/timeline.jpg) |

## What cannot be completed without someone else

| Capability | What is missing |
|---|---|
| SMS, push messages, cell broadcast | An authorised provider and government approval |
| Official live alerts, weather radar, measured river and dam levels | Written permission from the publishers |
| Automatic flood detection from satellites | Checking against ground truth. Water maps are drawn, but never called a flood |
| Physical sensors | Devices, sites, calibration and an owner |
| Moving vehicle positions, traffic, road closures | Trackers or an authorised feed |
| People affected, damage, casualties, confidence | Population data and events with known outcomes |
| Official district boundaries | A verified government file |
| Starting pumps automatically | Safety approval. ResQNet does not switch any equipment |
| Green traffic signals, drones, automatic flood outlines from radar | Listed by the original as future work; still future work |

## Side by side

Left: original. Right: now. **The original's figures were invented. The present version shows a training copy with made-up areas, people, incidents and stock.**

| Original | Now |
|---|---|
| ![Original landing page](comparison/old-landing.jpg) | ![Landing page now](comparison/new-landing.jpg) |
| ![Original dashboard](comparison/old-home.jpg) | ![Command Centre now](comparison/new-home.jpg) |
| ![Original map](comparison/old-map.jpg) | ![Map now](comparison/new-map.jpg) |
| ![Original cascading analysis](comparison/old-cascading.jpg) | ![Cascading analysis now](comparison/new-cascading.jpg) |
| ![Original Authority HQ](comparison/old-authority.jpg) | ![Authority HQ now](comparison/new-authority.jpg) |
| ![Original Simulation Studio](comparison/old-simulation.jpg) | ![Simulation Studio now](comparison/new-simulation.jpg) |
| ![Original knowledge base](comparison/old-knowledge.jpg) | ![Knowledge base now](comparison/new-knowledge.jpg) |
| ![Original resources](comparison/old-resources.jpg) | ![Fleet now](comparison/new-resources.jpg) |
| ![Original shelters](comparison/old-shelters.jpg) | ![Shelters now](comparison/new-shelters.jpg) |
| ![Original hospitals](comparison/old-hospitals.jpg) | ![Hospitals now](comparison/new-hospitals.jpg) |
| ![Original incidents](comparison/old-incidents.jpg) | ![Incidents now](comparison/new-incidents.jpg) |
| ![Original citizen portal](comparison/old-report.jpg) | ![Citizen portal now](comparison/new-report.jpg) |
| ![Original settings](comparison/old-settings.jpg) | ![Settings now](comparison/new-settings.jpg) |

## How it was checked

- Each restored page is exercised in a real browser by [restored.spec.ts](../tests/e2e/restored.spec.ts) on desktop and phone sizes.
- The server side is checked against a real database by [restored.test.ts](../tests/integration/restored.test.ts), and the engines by [restored-engines.test.ts](../tests/unit/restored-engines.test.ts).
- Both versions were opened and compared page by page. Results and gaps are in [ACCEPTANCE.md](ACCEPTANCE.md).
