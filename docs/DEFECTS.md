# Audit findings and what was done

Every finding of the platform audit of 26 December 2026, with the change, the proof and the honest state.

**Fixed**: the fault is gone and a test or a live check shows it. **Improved**: better, but a limit remains and is named. **Open**: needs data, a permission or a person that this project does not have.

## Reliability

| Finding | Cause and change | Proof | State |
|---|---|---|---|
| 502 on cyclones, events, place names, alerts, gauge stations, source health and report figures | Simulations and radar masks kept the small free server busy until its health check failed and it was restarted. They now run in a separate worker, slow database rules were rewritten, and answers are cached | Live check below; no restart since | Fixed |
| No retry, and the same question asked many times | A read is tried again after 1 and 3 seconds, at most twice, and only for 502 and 504. Writing is never repeated. Two parts of a page that ask the same thing share one request | `tests/unit/api.test.ts` | Fixed |
| Pages that wait for ever | Reads end after 60 seconds, the agents after 45 seconds without a word, each with a message. Older copies are shown with their time | Unit and browser tests | Fixed |
| First visit after a quiet time is slow | The free server sleeps. It needs about half a minute to start | Measured live | Open: needs paid hosting |

## Truthful numbers and wording

| Finding | Change | Proof | State |
|---|---|---|---|
| "0 official alerts" although no feed is connected | The server says whether any official feed is connected. Without one, pages show "Not connected" and never a zero | `ingest.test.ts`, `app.spec.ts` | Fixed |
| Zero reports, shelters or beds read like a result | "None yet", "No verified data" and "Not known" replace zeros that nobody measured | Browser tests | Fixed |
| "Nothing unusual" and "below the warning mark" | "No signal in the forecast" and "Cannot be ruled out". The headline names the share of heavy-rain cases the forecast missed | `outlook.test.ts` | Fixed |
| "Nothing is predicted" beside a forecast | One table of hazards says for each what is forecast, only watched or unknown. Every page reads it | `restructure.test.ts` | Fixed |
| Made-up districts counted as verified boundaries | They are never counted, and the map calls them practice areas | Live check | Fixed |
| "Nearest dry hospital" | "Nearest mapped hospital outside the modelled water" | Text check | Fixed |
| Authority HQ: 16 records in one place, 14 in another | 14 were records of the area and 2 were similar past events. They are now counted apart, and the points behind the order are listed | Browser test | Fixed |
| Resources: counts disagree; food has fuel and crew | Records, items set aside and items deployed are three numbers. Boats, pumps, vehicles, teams, food and medicine each have their own facts | `restructure.test.ts`, `workspace.spec.ts` | Fixed |

## Places and navigation

| Finding | Cause and change | Proof | State |
|---|---|---|---|
| Only four places in several tools | A fixed list of four was built into routing, cascades and the simulation. All pages now share one place, found by town, village, street, PIN code, coordinates, district or position, in English or Tamil | `workspace.spec.ts`, live searches | Fixed |
| Terrain models offer places they do not cover | They say that they cover the Chennai area only, and refuse places outside it | Unit and browser tests | Improved: detailed heights are stored for Chennai alone |
| Too many overlapping sections | Eight workspaces, with administration apart. Every old address leads to the new page | `restructure.test.ts` | Fixed |
| Landing page: long, promotional start | Smaller picture; the place, its outlook and the warnings come first | Screens at seven widths | Fixed |

## Data sources

| Finding | Change | Proof | State |
|---|---|---|---|
| Two lists that contradict each other | One page, *Data sources*: provider, use, area, period, last answer, licence and limits, with a plain summary on top | `app.spec.ts` | Fixed |
| Registered was mistaken for working | Each source has one of eight states, from "Working" to "No data feed found" | `app.spec.ts` | Fixed |
| About 50 blocked or unapproved sources | Checked one by one. 17 hold files whose licence is unconfirmed, 16 are only a website, 9 refuse automatic access, 5 need permission, 1 needs a key and 2 could not be confirmed. Refusals are respected | Source list | Open: owners must agree |
| No official warnings, river gauges or dam levels | Shown as the most important gap | – | Open: needs IMD, CWC, NDMA or TNSDMA |

## Forecasts

| Finding | Change | Proof | State |
|---|---|---|---|
| Are the published results right? | Recalculated from the raw files by a second program that shares no code with the study: heavy rain 9 caught, 18 missed, 7 false; heat 1.24 °C against 1.31 °C. Same numbers | [5_check.mjs](../scripts/science/forecast/5_check.mjs) | Confirmed for rain and heat |
| Heavy rain is weak (9 of 27) | A version with three models finds 23 of 27, with 88 false alarms. The free server cannot rely on that service, so it is not in use. The page says that rain is experimental | [READINESS.md](READINESS.md#11-forecasts-against-measurements) | Open: needs a dependable source |
| Rivers (16 of 62 floods, 57 false alarms) | Marked "Too weak to rely on" | Same | Open: needs gauges and dam releases |
| Stored forecasts were never compared | *Forecast and outcome* compares them by itself when measurements are published, misses included. Until then it says "Not assessed" | `score()` and its page | Improved: the first days are still waiting for measurements |

## Pages

| Finding | Change | Proof | State |
|---|---|---|---|
| 3D view fails without WebGL | The same heights are drawn as a flat map that answers which mapped places stand on low ground. It says that it is not a flood map | `workspace.spec.ts` | Fixed |
| Hospitals: type and ability unclear | Five groups, from "marked for emergencies" to "special care". Beds are shown only where staff entered them | `workspace.spec.ts` | Improved: nobody has confirmed the volunteer map |
| Assistant stops without an answer | It says so and keeps what was found. It names the steps done by rules and by an AI model | Browser test, live check | Fixed |
| Cascades: blank after a failure | A button runs it again. The page is marked experimental | Browser test | Fixed |
| Sensors: real and invented mixed | Measurements by others, the design and the exercise are separate, and the page says that ResQNet has no sensor | `workspace.spec.ts` | Fixed |
| Satellite changes read like damage | Date and time, cloud share, compared share and limits stand beside each picture | Page text | Fixed |
| Recovery is thin | A guide for going home, needs and repairs, and the forecast record | Browser test | Improved: no damage estimate, because no data supports one |

## Roles and security

| Finding | Cause and change | Proof | State |
|---|---|---|---|
| A researcher still saw the critical incident of an earlier role | The screen kept a list after the right to read it had ended. The server had refused all along. The whole workspace is now rebuilt when the role changes, and late answers are dropped | `workspace.spec.ts`, live role change | Fixed |
| Practice and real records | Practice records are marked in the database, the server and on every page | Integration tests | Fixed |
| Access rules | Unchanged: checked by the server and again by the database | 277 integration tests | Kept |

## Access for everyone

| Finding | Change | Proof | State |
|---|---|---|---|
| Widths from 320 to 1920 pixels, light and dark | Every page of all six views (visitor and five roles, 197 page openings) measured on the public site at seven widths. The check found five pages too wide on phones, and they were corrected. Each role was measured in one language and one colour mode | Live check, 26 December 2026 | Fixed |
| Automatic accessibility check | No violation on the checked pages, light and dark | `app.spec.ts`, `workspace.spec.ts` | Improved: no person with a disability has tested it |
| Tamil | Every text is translated, and a test finds missing ones | `i18n.test.ts` | Open: no independent native speaker has reviewed it |
