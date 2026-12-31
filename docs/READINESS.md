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
| 7 | Final reader | 56 of 60 (93%) |
| 8, with 8 more for staff | The agents of that day, by word rules only, as on the public site | **62 of 68 (91%)** |

That is 907 unseen scenarios. The last 68 were new to the version of that day; the true figure for it is probably between 82% and 96%. The scenarios cover floods, cyclones, tsunamis, earthquakes, landslides, heat, disease and industrial accidents, in English, Tamil, Tamil in Latin letters, Hindi, Telugu, Malayalam and Kannada, with planted commands and requests for secrets.

**Sets 11 and 12, 31 December 2026,** by word rules, as on the public site; written by the developer and fixed by a checksum before their first run. [Set 11](../tests/evaluation/agents-unseen-11.json): 31 of 43. The agents could not answer about waves, thunder, fires seen by satellite, the height of a hill town, river flow and blocked roads. They now can, or say that it is not known. [Set 12](../tests/evaluation/agents-unseen-12.json), written after that and run once: **25 of 28**. The three failures are a needless "call 112" beside a right answer.

**Set 13, 1 January 2027,** 30 everyday wordings such as "do the kids need sweaters for school", written by the developer and fixed by a checksum before the first run. Twelve questions typed at the live site had shown that such wordings were not understood and were answered with a hospital. [Set 13](../tests/evaluation/agents-unseen-13.json) passed **17 of 30** at first. 29 of the 30 answers led with the right subject; the other failures were a needless "call 112" in 8 and "outside our subject" in 4. After repairs it passes 25 of 30, and all 30 lead with the right subject, but the set is then no longer unseen. Of the 5 left, 4 are the needless "call 112" of the server, where the page shows a question with the numbers instead, and one is a needless "outside our subject". Questions about dams, about how far a forecast can be trusted and about getting ready now have an answer of their own. A first attempt used a database without the place table and was not counted. Of 1,194 older questions, 17 are now sorted differently, none worse on reading them.

**Set 8, 26 December 2026.** Questions and labels were frozen with a checksum before the first run ([visitors](../tests/evaluation/agents-unseen-8.json), [staff](../tests/evaluation/agents-unseen-8-staff.json)). The developer wrote them.

| Checked on the first run | Result |
|---|---|
| Weather, place, infrastructure, history, resources, citizen reports | 7 of 8, 8 of 8, 6 of 7, 7 of 7, 4 of 5, 8 of 8 |
| Checking agent, 10 new planted cases | 10 of 10 |
| Calls for help | 10 of 10 |
| Refusals and notices | 12 of 15 |
| Statements worked out again by other means | 466 of 466 agree; rain chances, rain ranks, ground height, radar share and air quality were not covered |
| Every finding names its source (68 answers) | 68 |
| Something to do is given | 68 |
| A limit, gap or notice is stated | 59 of 68. The history and report agents stated none in nine answers; now both always do |
| All outside weather data off | Nothing made up: the weather agent says it has no data. 47 of 60, all lost points are weather questions |
| Database gone | No finding from memory; failed tools are listed. 31 of 60 |

The six failures: a weather archive refused the request (1), and five questions the word rules did not understand, one of them about safety ("can we stay in our house by the river"). The rules were extended for those five afterwards, so the second run (59 of 60) is no longer unseen. **Set 7 was also run again without the AI model, as the public site works: 50 of 60, and it missed 4 of 10 calls for help** (poisoning, people under rubble, a person swept away, missing fishermen). The rules now know such words and all ten are caught (54 of 60). Other wordings can still be missed, so every page also shows 112. Whether the advice helps a real person was not measured: that needs people from outside.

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

- **Calls for help:** the agents of the last milestone recognised 0 of 7 in the development set. On first runs, the later versions recognised 17 of 18, 21 of 21 and 10 of 10. On 114 newer questions the released word rules recognised only 23 of 52. The replacement is measured in [EVALUATION.md](EVALUATION.md): 162 of 165, with 29 false alarms in 135, on a sealed set of made-up messages. **A call can still be missed**, so "In danger, call 112" is always on the page.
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

*After the files were reorganised and the 7-day outlook was added on 26 December: 187 unit and 277 integration tests pass (one more needs local government files and is skipped), and GitHub runs the browser tests on every push. The table below is the last full run on one computer, before that change.*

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

The free server sleeps when nobody uses it, so the first page can take half a minute. The local AI model and government gauge data are not hosted; street routing is.

## 11. Forecasts against measurements

The first test of 26 December was replaced the same day because it had three faults:

- **Rain readings were not only few but biased.** Single stations report rain on 15% of days, and mostly on wet ones: days with a reading had 7.36 mm in the gauge map, days without one 2.51 mm. The new test uses NOAA's daily map made from rain gauges, which has a value for every day.
- **Hot days were read from few stations.** Airport reports raised the days with a highest temperature from 58% to 81%.
- **Rivers mixed two units.** Several flood records could match one long rise, so 49 "caught" floods and 25 good rises did not add up. Now floods less than six days apart count as one, and each rise can match one flood.

**The full results, with ranges and daily tables, are in [EVALUATION.md](EVALUATION.md). No forecast is validated.** The table below is the earlier study. Its counts for heat, thunder and fires differ by a few days, because the later run also uses days it had left out.

**How it was done.** Fitted on February 2024 to September 2025, tested once on October 2025 to December 2026 (fires: 2019 to 2023, then 2024 and 2025). Warning lines were chosen inside the fitting period. Only forecasts really made that many days earlier were used. The code is in [scripts/science/forecast](../scripts/science/forecast).

| Forecast | Caught | Missed | False alarms | Quiet days right | Right when it warns | Events caught | Chance against the season average (90% range) |
|---|---|---|---|---|---|---|---|
| **Rain of 64.5 mm or more, three models, 1 day ahead (earlier line)** | 19 | 8 | 53 | 5272 | 26% | 70% | 30% better (7 to 45%) |
| Three models, 2 days ahead (earlier line) | 9 | 18 | 24 | 5301 | 27% | 33% | 27% better (6 to 41%) |
| Three models, 3 days ahead (earlier line) | 10 | 17 | 26 | 5299 | 28% | 37% | 22% better (3 to 35%) |
| Three models, 5 days ahead (earlier line) | 7 | 20 | 19 | 5234 | 27% | 26% | 9% better (2 to 13%) |
| One model (earlier method): rain of 64.5 mm or more, 1 day ahead | 9 | 18 | 7 | 5318 | 56% | 33% | 28% better (2 to 44%) |
| Rain of 64.5 mm or more, 2 days ahead | 11 | 16 | 111 | 5214 | 9% | 41% | 19% better (3 to 33%) |
| Rain of 64.5 mm or more, 3 days ahead | 15 | 12 | 138 | 5187 | 10% | 56% | 16% better (4 to 24%) |
| Rain of 64.5 mm or more, 5 days ahead | 9 | 18 | 192 | 5061 | 4% | 33% | 3% better (-8 to 9%) |
| Rain of 64.5 mm or more, 7 days ahead | 8 | 19 | 388 | 4865 | 2% | 30% | -5% better (-20 to 2%) |
| ... repeating the last known day, 1 day ahead | 0 | 27 | 27 | 5298 | 0% | 0% | baseline |
| ... season average, 1 day ahead | 2 | 25 | 610 | 4715 | 0% | 7% | baseline |
| 38 °C or more, 1 day ahead | 269 | 68 | 117 | 3564 | 70% | 80% | see below |
| 38 °C or more, 3 days ahead | 265 | 71 | 175 | 3458 | 60% | 79% | see below |
| 38 °C or more, 7 days ahead | 261 | 74 | 164 | 3434 | 61% | 78% | see below |
| ... repeating the last known day, 1 day ahead | 226 | 111 | 112 | 3569 | 67% | 67% | baseline |
| Thunder at four airports, 1 day ahead | 198 | 100 | 285 | 1191 | 41% | 66% | 8% better (3 to 14%) |
| Thunder at four airports, 3 days ahead | 222 | 76 | 355 | 1113 | 38% | 74% | 9% better (4 to 13%) |
| ... repeating the last known day, 1 day ahead | 129 | 169 | 171 | 1305 | 43% | 43% | baseline |
| Forest fires, same day | 193 | 104 | 188 | 5363 | 51% | 65% | 20% better (11 to 26%) |
| ... repeating yesterday | 156 | 141 | 141 | 5410 | 53% | 53% | baseline |
| ... season average | 122 | 175 | 186 | 5365 | 40% | 41% | baseline |
| River floods (62 floods, 8 gauges) | 16 | 46 | 57 | – | 22% | 26% | not better in use |
| River flood days | 113 | 509 | 1227 | 22711 | 8% | 18% | – |

One row counts one place on one day. A chance is shown in the app only where the whole range is above zero: rain up to 5 days, thunder at 1 and 3 days, fires for the same day.

**Highest temperature, usual error**

| Days ahead | ResQNet | Repeating the last known day | Season average | NOAA model alone | 9 of 10 days within |
|---|---|---|---|---|---|
| 1 | 1.24 °C | 1.31 °C | 1.53 °C | 1.83 °C | 2.5 °C |
| 2 | 1.29 °C | 1.42 °C | 1.53 °C | 1.9 °C | 2.5 °C |
| 3 | 1.33 °C | 1.48 °C | 1.53 °C | 1.97 °C | 2.6 °C |
| 5 | 1.37 °C | 1.57 °C | 1.53 °C | 2.05 °C | 2.7 °C |
| 7 | 1.42 °C | 1.68 °C | 1.54 °C | 2.11 °C | 2.7 °C |

- **Checked twice.** [5_check.mjs](../scripts/science/forecast/5_check.mjs) works the first rain and heat rows out again from the raw files, without the code of the study: 9, 18 and 7 for rain, 1.24 °C and 1.31 °C for heat. Rivers, thunder and fires were not worked out a second time.
- **Heavy rain now uses three models together** (ECMWF, GFS and ICON, through Open-Meteo; [6_three_models.py](../scripts/science/forecast/6_three_models.py)). One day ahead it catches 19 of 27 instead of 9, and gives 53 false alarms instead of 7. By F1, which weighs both, that is no gain at one day (0.38 against 0.42) and a clear gain at two days (0.30 against 0.15) and three (0.32 against 0.17). The page now uses two fixed lines instead, 20% and 5%. With so few cases the true share caught one day ahead may lie anywhere between 33% and 90%. Four days ahead was not tested, so the five-day numbers are used there.
- **A second, lower line** decides when the page may call the chance low. One day ahead 1 of 27 heavy days fell under it; the price is 1,344 quiet days above it. Between the two lines the page says "Cannot be ruled out".
- **Other places:** fitted without the station that was then tested, it caught 19 of 27 with 50 false alarms. That is why the chance is shown anywhere in Tamil Nadu. All stations saw the same weather, so this is weaker proof than a new season.
- **Tried and not used:** random forest (9 caught, 4 false) and boosting (15 caught, 43 false) gave no better chances for rain. For rivers, adding measured upstream rain ([7_river_rain.py](../scripts/science/forecast/7_river_rain.py)) caught 22 of 62 floods with 108 false alarms, F1 0.23 against 0.24 before, so nothing changed.
- **Three models for heat** give 0.97 °C one day ahead, but the app still uses the NOAA model for heat.
- **One untested step:** the regional NOAA file differs a little from the archive used for fitting. A fixed correction per station (up to 1.4 °C, from nine runs in December 2026) covers it. Other seasons may need another value; the app's own record will show it.
- **Heavy rain stays experimental.** The 27 cases fall on only 12 different days. The amount is an average over about 50 km, so a cloudburst over one town can be missed.
- **Fires** (NOAA-20 satellite, 5 or more hot spots in a box of about 65 km)**:** the chance is only 4% better than one made from yesterday's fires and the season. Hot spots can also be farm fires. In the Kolli Hills it found 0 of 9.
- **Rivers:** the model of past flow found 16 of 62 floods, with 57 false alarms. Even perfect weather would not make this a warning. 11 of 19 gauges had to be left out.
- **Sea level** (tide included) was compared with open tide gauges: Colombo, 349 days, usual error 3 cm; Visakhapatnam, 40 days, 10 cm. This checks the model near the present, not days ahead. No open gauge exists for Chennai.

| Hazard | What ResQNet gives | Standing |
|---|---|---|
| Heat | Corrected highest temperature, 7 days | Tested on past days, better than both baselines, not validated |
| Thunderstorms | Chance at four airports | Experimental |
| Forest fires | Chance for today in eight forests, satellite hot spots | Experimental |
| Heavy rain, street flooding | Amount for 7 days, chance for 5 days; no street forecast | Experimental, few events |
| River flooding | No public forecast; modelled flow for research | Tested, too weak to use |
| Coastal flooding, waves | Wave height and sea level with tide | Level checked at two foreign or distant gauges, no surge |
| Wind | 7-day forecast | Not tested here |
| Landslides | Rule on 3-day rain in the hills | Not tested: NASA's landslide list could not be reached |
| Cyclone track, storm surge, tsunami | Links to IMD and INCOIS; GDACS list of cyclones | Official source only |
| Drought | Last 30 days of rain against the years since 1991 | Watching |
| Earthquakes | Catalogue of recorded earthquakes | Cannot be predicted by anyone |

**The app keeps its own record.** Each day it stores the forecast for the 12 stations before the days come, with the time it was made. The database does not let anyone change it afterwards. Measurements from gauges and airports are added beside it. Every row has its method and version, days ahead, error and one of three states: waiting, compared, or no measurement published. *Forecast and outcome* scores each method by itself.

## 13. Acceptance matrix, 28 December 2026

Release 5adeeb4, live. "Complete" means checked in this cycle. "Partly" means something in the requirement was not done or not checked again.

| # | Requirement | State | What is missing or blocking |
|---|---|---|---|
| 1 | Limits: design, free hosting, private repository, no invented results | Complete | |
| 2 | Data freshness | Partly | Age limits and the validity rule work. Not every component shows issue time, coverage and quality |
| 3 | No false zeros, consistent stock | Partly | Relief centres and stock fixed. Not every statistic and export was re-checked |
| 4 | Data workspace | Partly | Hazard filter and fallback text added. No filter by data type or area, no record counts per live source |
| 5 | Hazard classification and forecasting | Partly | 18 hazards labelled, landslide no longer rated. The ten suggested classes were not adopted; no model changed |
| 6 | Forecast accountability | Partly, waits for observations | 528 stored, 48 compared by 28 December: too few to judge any model or lead time |
| 7 | Public hazard wording | Partly | Not reviewed page by page |
| 8 | Maps and search | Partly | Search and routes tried live. Villages with the same name cannot be told apart |
| 9 | Hospitals and relief centres | Partly, externally blocked | No verified list of relief centres or emergency hospitals exists here |
| 10 | Routing and allocation | Partly | Seven routes tried live. Demand assumptions unchanged |
| 11 | Before, during and after workflows | Partly | Existing browser tests pass; no new walk of the whole life cycle |
| 12 | Agents | Partly | Multilingual question sets not repeated. No weather when the source refuses the server |
| 13 | Emergency recognition | Partly, needs human review | On a new set: 107 of 110 caught, 24 of 90 false alarms |
| 14 | Simulations | Partly | Not re-examined; existing tests pass |
| 15 | Interface and accessibility | Partly | Automated checks only; no person with a disability has tested it |
| 16 | Roles and permissions | Partly | Six roles walked on the live site; session expiry and geographic scope not checked there |
| 17 | Security and history | Externally blocked | The GitGuardian alert is unresolved: its details are needed. History is not rewritten |
| 18 | Repository cleanup | Partly | No tracked file was found clearly redundant, so none was removed |
| 19 | Documentation | Complete | |
| 20 | Acceptance testing | Partly | Two browser tests with the local AI model fail; Firefox, WebKit and river study not rerun on the release; no linter |
| 21 | Release | Complete | |
| 22 | Completion criteria | Not met | See the rows above |
| 23 | Final report | Complete | |

Tamil wording and the emergency labels need an independent reader.

## 14. Second acceptance review, 31 December 2026

States: **Done** means changed or reviewed and checked. **Partly** means that something in the requirement was not done or not checked again.

| Requirement | State | What is missing or blocking |
|---|---|---|
| Start page wording | Done | Claims of operational intelligence, flood-aware routing and AI decisions are gone; the design is unchanged |
| Overview for a citizen | Done | Looked at on a desktop and a phone; no test with real citizens |
| Weather refusals (429, 503) | Partly | Fewer and shorter requests, waits as told, a stored forecast for the agents. The refusal of the free host's address continues to be possible |
| Source register | Partly | Every source says whether this website holds it. Newest observation time is not shown for each source |
| 18 hazards | Partly | Each has a stated standing; no new evidence, so none was raised |
| Better forecasts | Not done, on purpose | The held-out days were already used once. Tuning on them again would not be a test. New heavy-rain days are needed |
| Forecast and outcome page | Done | Waits for heavy-rain days |
| Calls for help | Partly | Set E missed the targets: 44 of 45 plain calls, 137 of 140 in all, 31 of 120 false alarms. Set F, for the final detector: 50 of 50, 130 of 130, 21 of 110. Made-up messages only |
| Agents | Partly | New set of 40 questions: 31 passed at first, 33 after two faults were fixed. The set was written by the developer. None of the seven failures left is dangerous: four are false emergency warnings, two are questions about river flow and height that are not held, one is a fault of the test. A further 30 questions by a separate writer: 21 passed at first, 25 after place names were fixed; the five left are false emergency warnings. 12 fresh questions on those fixes passed |
| Local AI model | Done | A slow model is asked once and fixed rules answer. Both tests that failed on 28 December now pass, one of them through the rules |
| Routes | Done | Starts around one hospital compared by car, on foot and back. Not every region was sampled |
| Satellite comparison | Partly | Made sturdier. The first failure did not happen again, so its cause is not proven |
| 3D terrain | Partly | A way to try again was added. The cause in the auditor's browser is not known |
| Simulations | Done | 37 checks by a second calculation pass. They remain exercises, not forecasts |
| Contacts and preparedness | Partly | Numbers were checked earlier against government pages; not called |
| Stock matching and recovery | Done | Code reviewed; existing tests pass |
| Browsers, languages, roles | Partly | Automated checks only. No Tamil reader and no person with a disability has tested it |
| GitGuardian alert | Externally blocked | Its details are needed |
| Official warnings, gauges, dams, relief centres | Externally blocked | Permission is needed |
| Predicting earthquakes, single lightning strikes, flooded streets | Scientifically unsupported | Not offered |

Tests on this version: 237 unit; 282 integration, 1 skipped; browsers 110 passed, 6 skipped, 1 failed. The failure was the incident summary, because the local AI program was not running; it passed in 36 seconds once started.

The first run of the 40 agent questions used a database without places by mistake and was set aside; the figures above are from the right one.

## 16. Acceptance version, 1 January 2027

| Requirement | State | What is missing or blocking |
|---|---|---|
| What is happening, what could happen, what to do, where to find help, how sure | Done | The overview answers these five in order. No test with real citizens |
| Maps in every supported browser | Done for the causes that could be reproduced | With and without WebGL, with a slow or failing server. The auditor's own browser was not available |
| 3D | Partly | Full 3D with WebGL; without it, ground only |
| Sources | Partly | 15 open sources are asked and show when they last answered. No official Indian feed: that needs permission |
| Better forecasts | Partly | Highest temperature improved on past days. Heavy rain three days ahead was studied again and not changed, because the gain was too small to trust |
| Calls for help | Partly | Set L: 36 of 37 caught, one red alarm on 53 ordinary messages and a question on 16. The numbers are on every page whatever the detector says |
| Validated forecasts, relief centres, hospital beds, dispatch | Externally blocked | Official data and an authority that adopts the platform |

Tests on this version, on the developer's computer: 284 unit; 289 integration, 1 skipped; browsers 131 passed, 6 skipped. Three browser tests failed first: two because the new test itself asked for map pieces that the test folder does not hold, and one because the local AI model had not been started. All three pass now.

## 15. Citizen-first version, 31 December 2026

| Requirement | State | What is missing or blocking |
|---|---|---|
| Pages for citizens | Done | On a phone the overview went from 726 to 251 visible words and the weather page from 1,595 to 415. No test with real citizens |
| Weather of the place itself | Done | NOAA forecast corrected for height. Hill towns were 11 to 15 °C wrong with the nearest city's value and are 1.5 to 2.1 °C wrong now ([EVALUATION.md](EVALUATION.md)). Three hill towns only |
| Nothing from distant places | Done | Past events, storms and measurements are limited by distance, or named with their distance |
| Data sources page | Done | Three lists: what this website holds, what it asks for live, and what is not connected |
| Agents answer first | Partly | Questions about cyclones raised the emergency notice in 1 of 15 new test messages |
| Overview map half empty, seen once | Open | Did not happen again in 7 loads; cause not known |
| Satellite and 3D failures seen by an auditor | Partly | Blank street maps were reproduced in two ways and fixed; 3D pages now give their graphics memory back. Whether this was the fault the auditor saw is not proven |
| Validated flood, dam and river forecasts | Externally blocked | Needs official gauge and dam data that may be published |
| Local AI model | Done | Both tests that need it pass on the release of the evening. The public demonstration has no AI model |
| Tamil and accessibility | Partly | Automated checks only |

Tests on the first version of that day: 245 unit (one of them ran out of time in 2 of 11 runs on the slow test computer, because it started Git six times; it now starts it once); 286 integration, 1 skipped; browsers 107 passed, 6 skipped, 4 failed. Two failures are the AI model tests above. The other two, the walk through every page in Firefox and WebKit, passed when run alone on the same build. Memory was nearly used up when they failed, which is the likely cause but is not proven.

Tests on the release of the evening: 254 unit; 286 integration, 1 skipped; browsers 119 passed, 6 skipped, 0 failed, and one test added afterwards. All 43 pages that the practice site offers were opened on a desktop and on a phone in Tamil: no fault from the automated accessibility check, no sideways scrolling, no script error. The three others (two need the local AI model, one imports files) are covered by the browser tests on the developer's computer. This does not replace a test by people who use a screen reader.
