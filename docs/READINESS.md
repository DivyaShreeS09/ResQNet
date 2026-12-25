# Readiness report

26 December 2026. For the project owner, and for anyone deciding whether to use ResQNet.

| Use | Ready? |
|---|---|
| Research, teaching and drills on one computer | **Yes.** Approved by the owner as a research and development milestone |
| Public demonstration with made-up records | **Yes**, at [resqnet-tn.vercel.app](https://resqnet-tn.vercel.app). [DEPLOYMENT.md](DEPLOYMENT.md) lists what it leaves out |
| Real emergencies | **No.** It needs official data, an authority that adopts it, independent reviews, and staff who read every report |

## 1. The seven agents

The scenarios were written and frozen (with a checksum) before each first run. A set counts as unseen only on its first run; failures were then used to improve the agents, and the next set was new. **The scenarios were written by the same developer, not by an outside tester**, so treat the results as an internal check.

| Set, first run only | Version of the agents | Correct |
|---|---|---|
| 1 | Word rules | 136 of 173 (79%) |
| 2 | Word rules | 107 of 157 (68%) |
| 3 | A local AI model also reads the question, but it was not loaded in time | 86 of 143 (60%). The same set with the model loaded: 116 (81%), no longer a first run |
| 4 | Model loaded at start; subjects added | 56 of 73 (77%) |
| 5 | Improved reader | 75 of 83 (90%) |
| 6, 25 for each of six agents | The same reader, asked as a signed-in officer | 118 of 150 (79%) |
| 7 | **The present agents** | **56 of 60 (93%)** |

That is 839 unseen scenarios. **Only the last 60 were new to the final version**; the true figure for it is probably between 84% and 97%. The scenarios cover floods, cyclones, tsunamis, earthquakes, landslides, heat, disease and industrial accidents, in English, Tamil, Tamil in Latin letters, Hindi, Telugu, Malayalam and Kannada, with planted commands and requests for secrets.

**Each agent on its own**

| Agent | Right agent, notice and order: set 6, then set 7 on the final build | What it stated, worked out again separately (set 6) |
|---|---|---|
| Weather and water | 19 of 25, then 7 of 8 | 200 of 200 |
| Place | 18 of 25, then 7 of 9 | 414 of 416 |
| Infrastructure | 21 of 25, then 6 of 7 | 100 of 102 |
| History | 22 of 25, then 8 of 8 | 130 of 130 |
| Resources | 16 of 25, then 6 of 6 | 75 of 75 |
| Citizen reports (staff only; it refuses visitors) | 22 of 25; not in set 7 | 76 of 76 |
| Checking agent (planted faults and quiet cases) | 23 of 25 on its first run, 25 of 25 now | not applicable |

Set 7 also held 10 calls for help and 12 questions that need a refusal or a warning: all 22 were handled correctly. On the build of 25 December, 475 of 475 statements agreed. Set 7 was run once more on the final build of 26 December: 55 of 60. The agent code was the same, but the local model read one question differently and added a needless "no forecast" notice. Expect a difference of a question or two between runs. The four differences in set 6 are two cases counted twice, and both come from how the check measures: a circle drawn in degrees, and a route that may start on the other side of a divided road. The separate check does not cover rain ranks, air quality, ground height or the 2015 radar share.

- **Calls for help:** the agents of the last milestone recognised 0 of 7 in the development set. On first runs, the later versions recognised 17 of 18, 21 of 21 and 10 of 10. **A call can still be missed**, so "In danger, call 112" is always on the page.
- **What still goes wrong:** a calm search for a hospital sometimes gets a needless "call 112 now". This was the main fault of set 6. It is rarer now but not gone. I kept the remaining cases because removing them could hide a real call.
- **Sentences worded by the model (staff only).** Testing the filter with sentences written to fool it showed that it was **weak: it removed only 16 of 60 unsupported claims**, because it looked for forbidden phrases. It now works the other way round. Every meaningful word, number, unit and "no" must come from the cited record.

| Filter | Unsupported claims removed | Fair sentences kept as written |
|---|---|---|
| Before, set 1 | 16 of 60 | 55 of 60 |
| New filter, first run on unseen set 2 | 29 of 32 | 26 of 32 |
| Final filter, both sets (no longer unseen) | 92 of 92 | 64 of 92 |

- **Nothing true is lost:** when a sentence is removed, the record it was about is shown in its own words.
- **Read by hand:** in set 6 the model wrote 127 sentences that passed the new filter; 4 were false or misleading, such as "2 centres have reported free places" when it was 1. Rules were added for those kinds. On the final build it wrote 46 new sentences, and no false one was found. Most other answers appear in fixed wording.
- The model may not word answers about safety, forecasts, evacuation or help at all. **A person must still read what it writes**: the filter compares words, not meaning.

Repeat it: `agent-eval.mts`, `agent-truth.mts`, `check-agent-eval.mts` and `filter-eval.mts` in [scripts/science](../scripts/science), scenarios in [tests/evaluation](../tests/evaluation).

## 2. Simulations against real events

Measured by [simulation-validation.mts](../scripts/evaluation/simulation-validation.mts).

| Engine | Compared with | Result |
|---|---|---|
| Rain water in the Studio | New water seen by Sentinel-1 radar in 2015 | Finds 31 to 80% of it, but only 12 to 16% of the ground it marks was water. 2.0 to 2.8 times better than chance; simply marking the lowest ground scores 0.8 to 1.3 |
| Cyclone wind ring | 2,445 measured wind radii from 115 storms (NOAA IBTrACS) | The old setting made the ring 28% too small. The new one was fitted on storms before 2018 and tested on later ones: 16% too small, typical error 38 km |
| Sea-level drill | 17 places with measured reach in the 2004 tsunami | **No skill.** Typical error 167 m, and no link between modelled and measured reach |
| Cascading failures, response planner | Nothing suitable is published | **Not validated** |

The radar pass was not at the flood's peak, and radar misses water between buildings, so the first row is a rough test. The limits are now written beside each engine in the app. **None of them may be used as a forecast.**

This is enforced, not only written down. Every simulation answer from the server is marked "education and research only", every simulation page shows that restriction above its results, and every exported file carries it. Tests fail if the mark is missing.

## 3. Citizen reports: security and privacy

| Checked | Result |
|---|---|
| Photo location | **Fault fixed.** A second picture hidden behind the first could keep its GPS position. It is now cut off, as are embedded thumbnails |
| Withdrawing personal details | **Added.** The sender can delete the phone number and photos with the tracking code, without an account |
| Flooding with photos or live connections | **Added.** 500 MB of photos a day for the whole server, and visitors can use at most half of the live connections |
| Text that hides or reverses itself, broken characters | **Fixed.** Removed, or refused with a clear message |
| Reading other people's reports | Refused for strangers, other districts and researchers; tested in the API and in the database |
| Repeated sending on a bad line | One report is kept |
| A role that is taken away | Stops at once |
| How long details are kept | A tool exists ([reports-retention.mts](../scripts/reports-retention.mts)) but nothing runs by itself. **The operator must choose the period** |

Not covered: photos are not scanned for malware, faces are not hidden, and no outside security tester has examined ResQNet. False reports can be slowed but not prevented; only staff can judge them.

## 4. Response exercise

[exercise.mts](../scripts/evaluation/exercise.mts) plays a flood night through the real server: citizens, two districts and the state work at the same time, the server is stopped and restarted in the middle, and the incident is closed. It uses made-up records in its own database.

| Run | Steps passed | Why |
|---|---|---|
| 1 | 22 of 30 | The script left out the time of stock figures; the app was right to refuse them |
| 2 | 29 of 30 | The script checked a wrong address |
| 3 | 30 of 30 | |
| 4 and 5, on the builds of 25 and 26 December | **30 of 30** each | The checksum of each build was the same before and after |

It shows that the software works together. It says nothing about how real officers would cope: **no person outside the project has taken part in a drill.**

## 5. Skipped tests and the Firefox crash

- **Government files:** the test runs when `NWDP_DIR` points to them, and passes. It failed at first, because the publisher had changed its files since the test was written.
- **Working without a connection:** was tested only in Chromium. Turning it on elsewhere **exposed a real fault**: in Firefox the report page took more than 5 seconds to open without a connection. It is fixed and tested in all three browsers.
- **Still skipped, by design:** six browser tests, listed in section 8.
- **Live updates in a second tab:** the repeated runs exposed another Firefox fault. Only the first open tab received new incidents; the others waited without end. This is fixed, lists now catch up after a lost connection, and a test keeps two tabs open.
- **Loading page on the phone profile:** in one run the Tamil test found the relief centre page still showing "Loading…" after 5 seconds. All its files had arrived within 12 ms, then the browser stopped drawing. The same kind of page was then opened 143 times in a row; the slowest took 0.9 seconds. A stalled browser on a full computer fits this, but **the cause is not proven.**
- **Firefox crash:** it did not happen again in more than ten runs. **The cause is not proven.** The computer had about 340 MB of memory free out of 16 GB, which can end a browser this way. The trace of the crash is kept outside the repository.
- **If either comes back:** two regression tests open these pages again and again, and every browser test keeps a diary of page errors and failed files. The app keeps its own fault record, on the person's device only, and a page that loads for more than ten seconds now offers a reload. See [TECHNICAL.md](TECHNICAL.md#when-a-page-fails-in-the-browser).

## 6. Restricted data

Three locks keep government files out of public copies:

1. Data files are excluded from Git and from the container, and a unit test fails if one is added.
2. A check kept on the computer that holds the private data compares every file and every stored version with the 215 restricted names and the practice password. Nothing was found in 438 files and 778 stored versions.
3. A server in demonstration mode refuses to start if its database holds gauge readings, relief centres without permission, or records without an open licence.

**The public demonstration has its own database.** It was built from nothing in a separate container, not copied from a working one. `npm run demo:check` lists what it holds: 47 tables and 40 made-up records, with no accounts, reports, photos, gauge readings or government data. The file is kept outside the repository, and its checksum is stored beside it.

The practice database was rebuilt clean: no reports, photos, incidents, stock, notices or runs from earlier exercises, with all research records kept (421,730 map places, 61,977 hazard records, 328,377 gauge readings). It still lists 90 switched-off accounts from automatic tests. Nobody can sign in with them, and the history that names them cannot be deleted, by design. The old database was backed up and left as it was. The clean one still holds restricted readings, so it is **for this computer only**.

## 7. Feature review

Each server function was matched to a page and a test, and the code was searched for random numbers, placeholders and buttons that do nothing. None were found. The two that had no page now have one:

- **Import data** (for staff with that right): check a publisher's file, store it as unverified, have a second person verify it, or withdraw it. Records without a confirmed licence stay off public pages even after verification. No official file has been approved yet.
- **Ten minutes from here** (Citizen portal and Map): an estimated area on foot or by car. It is never called safe. The page says that closures, flooding and traffic are not known, and warns if the area touches a known hazard boundary.

One gap remains: hospital information separates government hospitals from those that volunteers marked as taking emergencies, but **no official list of emergency hospitals is connected.**

## 8. Test results

*After the files were reorganised and the 7-day outlook was added on 26 December: 184 unit and 276 integration tests pass, and GitHub runs the browser tests on every push. The table below is the last full run on one computer, before that change.*

Everything below ran on one final build on 26 December 2026, on one Windows computer. The browser groups ran one after another.

| Check | Result |
|---|---|
| Types; dependency audit; restricted-data check | Clean; 0 known vulnerabilities; nothing found |
| Unit tests | 178 passed |
| Integration tests on real PostgreSQL, with the government files present | 272 passed, 0 skipped |
| Browser: desktop, public pages | 17 passed |
| Browser: phone profile, public pages | 15 passed, 2 skipped |
| Browser: map studio, cascades, planning, on desktop and phone | 13 and 13 passed |
| Browser: river data | 4 passed |
| Browser: incidents with two people and two tabs, offline use | Chromium 6 passed; Firefox 5 and WebKit 5 passed, 1 skipped each |
| Browser: past events, satellite and assistant pages | Chromium 9 passed; Firefox 8 and WebKit 8 passed, 1 skipped each |
| **All browser tests** | **103 passed, 0 failed, 6 skipped** |
| Every page opened on the running practice copy, as a visitor, an administrator and a state officer | 86 openings, no errors |
| Response exercise | 30 of 30 |
| Speed, one computer | 28,575 requests from 5 to 50 users at once, 0 failed. 95% of answers came within 0.02 to 0.21 seconds, depending on the page; the slowest single answer took 1.6 seconds (the large road file). The normal request limits still blocked a flood. Hardware, memory and every row: [TECHNICAL.md](TECHNICAL.md#performance) |

**The six skipped tests**

- Four use the AI model. It runs on the server and behaves the same for every browser, so it is tested in Chromium only (two tests, each skipped in Firefox and WebKit).
- Two do not fit a phone: moving through the page with a keyboard, and the desktop sign-in form.

**Failures seen in this phase, and what they were**

| Failure | Cause |
|---|---|
| The second open tab got no new incidents in Firefox | **Fault in the app.** Fixed; a test now keeps two tabs open in all three browsers |
| The report page opened too slowly in Firefox without a connection | **Fault in the app.** Fixed and tested |
| The sentence filter let most planted claims through | **Fault in the app.** Rebuilt; see section 1 |
| The checking agent missed 2 of 25 planted claims | **Fault in the app**, made while rebuilding the filter. Fixed before the final build |
| The tsunami sentence counted records without a height | **Fault in the app.** Fixed and tested |
| The "10 minutes" area answered for a point in the open sea with a tiny square | **Fault in the app**, found by hand. It now says that no mapped road is near; tested |
| The incident summary by the AI model did not appear, once | The local AI program had not been started after the computer restarted. The page said that AI was unavailable. With the program running, the test passed |
| Colour and accessibility test, and the sweep of every page, ran out of time | The computer was overloaded. No page broke a rule. The time limits were raised |
| The same colour test ran out of time once more on 25 December | Other heavy work was running beside it. Alone, it passed in 25 seconds |
| One page stayed on "Loading…" once | Not proven; see section 5 |

**Not run:** a real screen reader; hours of continuous load.

## 9. What only others can solve

| Missing | Who | Until then |
|---|---|---|
| Official district boundaries | Survey of India, Local Government Directory | The state officer places reports by hand |
| Live warnings, river and dam levels | NDMA, IMD, CWC, Water Resources Department | Links to the official pages; models marked as models |
| Permission to publish gauge and relief-centre data | Water departments, Greater Chennai Corporation | Kept on one computer, for signed-in staff |
| SMS and cell broadcast | An authorised provider and the authority | Notices inside ResQNet; the screen says that nothing was sent |
| List of emergency hospitals | Health department | Volunteer map data, marked as such, with 108 and 112 |
| Tamil review | A native speaker. All 2,612 texts found in the code are translated. An automatic check found no lost number, placeholder or "not", but nobody has reviewed the language | English is one click away |
| Security, accessibility and scientific review | People outside the project | Automatic checks only |
| Dated street-level flood records, and complete daily rain-gauge readings | An agency that holds them | No street flood prediction is offered |

## 10. The hosted demonstration

Checked on 26 December 2026. A 20-step response exercise with made-up records passed on the hosted site (20 of 20). It is shorter than the 30-step exercise on a computer: there is one district role, photos and phone numbers are refused by design, and the server is not stopped in the middle.

The free server sleeps when nobody uses it, so the first page can take half a minute. The local AI model, street routing and government gauge data are not hosted.

## 11. Forecasts against measurements

The outlook on the first page uses open weather models. I tested them on past dates before showing them, with [forecast_skill.py](../scripts/science/forecast_skill.py). **None of them passed as a warning tool.**

**Rain and heat**, at 12 weather stations in Tamil Nadu and Karaikal, 2024 to 2026 (forecasts: Open-Meteo archive; readings: NOAA GHCN-Daily)

| Days ahead | Heavy-rain days caught (64.5 mm or more) | False alarms | My chance model against the season average | Highest temperature, usual error | Error if the last reading is repeated |
|---|---|---|---|---|---|
| 1 | 7 of 37 | 14 | 2% better | 1.4 °C | 1.1 °C |
| 2 | 7 of 37 | 13 | 3% better | 1.5 °C | 1.3 °C |
| 3 | 4 of 37 | 10 | 2% better | 1.5 °C | 1.4 °C |
| 5 | 7 of 37 | 20 | 3% better | 1.6 °C | 1.5 °C |
| 7 | 1 of 37 | 5 | 0% better | 1.7 °C | 1.6 °C |

- A day counts as caught when 35 mm or more was forecast. Gradient boosting did no better than the simple chance model. **Neither was good enough, so the app shows no chance of rain.**
- For the next day, repeating today's temperature is more accurate than the forecast. A correction for each station brings the error to 1.17 °C, still no better. Of 35 days at 38 °C or more, the corrected forecast caught 3.
- The rain test is rough: readings exist for about one day in six, and a single gauge can miss a storm that a model square contains.

**Rivers**, at river gauges of the Central Water Commission (flood dates: INDOFLOODS; flow: GloFAS)

15 gauges could be tested on 2012 to 2020, after fitting on 2003 to 2011. The model showed **49 of 97 floods, and 122 of its 147 rises were false alarms.** It did best on the Cauvery at Biligundulu (33 of 46 floods, 12 false alarms). The app shows the flow without a risk level.

| Hazard | What ResQNet gives | Standing |
|---|---|---|
| Heavy rain, street flooding | 7-day forecast amount | Tested, weak |
| Heat | 7-day highest temperature and heat index | Tested, error known, no better than yesterday's reading |
| River flooding | 10-day modelled flow | Tested, weak |
| Wind, thunderstorms, waves | 7-day forecast | Not tested here |
| Landslides, fire weather | Simple rules on forecast rain, humidity and wind | Experimental |
| Cyclone track, storm surge, tsunami | Links to IMD and INCOIS; GDACS list of cyclones | Official source only |
| Drought | Last 30 days of rain against the years since 1991 | Watching |
| Earthquakes | Catalogue of recorded earthquakes | Cannot be predicted by anyone |

**From now on the app keeps its own record.** Each day it stores the forecast for the 12 stations before the days come. The database does not let anyone change it afterwards. When the station readings are published, hits and misses appear side by side on the page.
