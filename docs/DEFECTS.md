# Audit findings and what was done

Every finding of the platform audit of 26 December 2026, with the change, the proof and the honest state.

**Fixed**: the fault is gone and a test or a live check shows it. **Improved**: better, but a limit remains and is named. **Open**: needs data, a permission or a person that this project does not have.

## Fourth audit, 1 January 2027

| Finding | Cause and change | Proof | State |
|---|---|---|---|
| The map behind a Kodaikanal route was blank again | Two more causes were found and caused on purpose. A browser without WebGL 2 got no street map at all outside Chennai, and a map whose description did not arrive in time gave up. The same map pieces are now drawn on ordinary canvases when there is no WebGL, and drawing starts after five seconds without the description | `workspace.spec.ts`; the real statewide map drawn with WebGL switched off | Fixed for these causes. Which of them the auditor's browser had is not known |
| 3D view without WebGL fell back to a flat map | The hills are drawn in 3D by the processor and can be turned and zoomed; the flat map stands below | `workspace.spec.ts` | Improved: ground only, no buildings |
| Every page stayed on "Loading…" for up to a minute while the free server woke up | All pages waited for one answer. They now open after 2.5 seconds, the browser asks Open-Meteo itself for the weather, and a line says that the server is starting | `workspace.spec.ts`; a server asleep for 45 seconds | Fixed; maps and places still wait for the server |
| Pages jumped while loading | Parts appeared without space kept for them. Layout shift was up to 1.0 on a phone and 0.5 on a desktop | Below 0.1 on every citizen page | Fixed |
| Sources stood as "No answer yet" after each restart | Only small answers were kept, so the time of the last large one was lost. The time is now kept, and soil and satellite sources are asked at the start | `open.test.ts` | Fixed |
| Ordinary questions brought a red alarm | A message that only the scorer finds suspicious is now met with a question and the numbers | [Set K](EVALUATION.md#calls-for-help-typed-by-a-person): no red alarm on 61 ordinary messages | Improved: 17 of the 61 still got the question, and 2 of 47 calls were missed |
| Everyday messages are still asked whether someone is in danger, and hints of suicide can be missed | More word rules for both | [Set L](EVALUATION.md#calls-for-help-typed-by-a-person), new messages: 17 of 53 stopped (18 before the change), 36 of 37 calls caught (the same) | Open: better on known wordings only. The numbers stay on every page |
| The start page and the first map fetched a sharp satellite photo of 1.6 MB that is not drawn at that zoom | It is fetched when somebody zooms in to where it is drawn | `app.spec.ts`; looked at with and without WebGL | Fixed |
| Own temperature forecast too warm | The usual recent error of each station is taken off | [Evaluation](EVALUATION.md#taking-off-the-usual-recent-error), `open.test.ts` | Improved on past days; not yet seen on the live record |
| A place in Chennai was shown with a PIN code of another region | Wrong entries of the volunteer map. A PIN code that does not fit those around it is left out | `acceptance.test.ts` | Fixed on the pages; the volunteer map is unchanged |
| A far village came before a quarter of a town with the same name | Quarters of towns come first | `acceptance.test.ts` | Fixed |
| "Is it going to pour?" was answered with the nearest hospital | Everyday wordings were not known, and a question without a known word got hospitals first. The wordings were added, and such a question now gets the weather of the place first | `acceptance.test.ts`, [set 13](READINESS.md) | Improved: word rules, so new wordings can still be missed |
| Nothing was said about dams when somebody asked | The answer now says that levels and gates are not known, and whom to ask | `acceptance.test.ts` | Fixed |
| "Satellite photo" could be switched on where there is none | The button now says that it is a photo of Chennai | Looked at | Fixed |
| Five pages explained in long text what a picture shows faster | What can be forecast is a table with bars for each day, past tests are bars, missing sources are counted by reason, the overview answers five questions in order, and the report form comes first | Looked at on desktop, phone, dark and Tamil | Improved: not tested with real users |

## Third audit, 31 December 2026

| Finding | Cause and change | Proof | State |
|---|---|---|---|
| Kodaikanal was given Madurai's weather | The stored fallback forecast covered ten stations and the nearest one was used, whatever its distance and height. The site now reads NOAA's model for the place itself, corrects it for height, and otherwise says that nothing is known | `local.test.ts`, `open.test.ts`, [hill test](EVALUATION.md#hill-towns) | Improved: the correction is usually wrong by 1.5 to 2 °C |
| Chennai floods shown for Kodaikanal and Salem | Past events were chosen by hazard and month, not by place. An event now counts only when it names an area within 60 km, or is asked for by name or year | `engines.test.ts`, `open.test.ts` | Fixed |
| Past disasters measured every storm from Chennai | Distances now start at the chosen place | Checked by hand | Fixed |
| "How hot tomorrow?" and "Is a cyclone coming?" were not answered first | A sentence for today or tomorrow, and one saying whether the international list holds a cyclone | `open.test.ts` | Fixed |
| The map opened on Chennai whatever place was chosen | It opens on the chosen place | Checked by hand | Fixed |
| "61 providers" sounded like 61 connected sources | Three separate lists: in use, stored, not connected with the reason | `app.spec.ts` | Fixed |
| Pages full of text | Answer first, details behind one tap. On a phone the overview fell from 726 to 251 words, weather from 1595 to 415, data sources from 1170 to 299 | Counted before and after on the same data | Improved: not tested with real users |
| Volunteers saw the staff overview, researchers and administrators the citizen one | Each role has its own first screen | `operations.spec.ts` | Fixed |
| Maps kept their old size when the menu was narrowed | Every map now follows the size of its box | Checked by hand | Fixed |
| An overview map was once drawn half empty | Seen once in the practice copy, not in seven more tries | None | Open: cause not known |
| "The source code is in a private repository" on the first page, old pictures below it | Text corrected, all 22 pictures taken again | Checked by hand | Fixed |
| Script error when a page was left while its street map was being resized or zoomed | The map plugin finishes one frame later without checking that the map still exists. It now checks | Leaving the page in that frame 20 times: 20 errors before, none after | Fixed |
| Two new security notices for the `ws` package, published during the release | Updated to 8.23.4 | `npm audit`: 0 | Fixed |
| "Is a cylone comming?" also brought the emergency warning | A question made only of hazard words, also misspelt, is no longer taken for a call | `release-regressions.test.ts`, [set G](EVALUATION.md#calls-for-help-typed-by-a-person) | Fixed for such questions |
| The street map behind a route stayed blank | Two causes were reproduced. Map pictures that failed for some seconds were never asked for again, and a map whose graphics the browser had taken back stayed white. Failed pictures are now asked for again, and the map is rebuilt | `workspace.spec.ts`: both faults are caused on purpose | Fixed for these two causes |
| The 3D page kept its graphics memory after it was left | Nine visits left nine contexts alive, which can blank another map. They are now given back | `workspace.spec.ts` | Fixed |
| Sources counted as delivering data although they had never answered this server | A source now counts only when it answered recently. Stored copies, old answers and sources without an answer are counted apart | `release-regressions.test.ts` | Fixed |
| 14 datasets were listed although the server held 13 | The page counts what is held, by kind | Looked at | Fixed |
| "Every forecast is stored before its day" stood beside late forecasts | Late rain forecasts are kept and not scored, and the page says so | `release-regressions.test.ts` | Fixed |
| A satellite comparison with 24% in common looked like a finding | Below half of the area the page says that it cannot tell, and folds the figures away | `workspace.spec.ts`, with 24% and 80% in common | Fixed |
| Agents added facts about other subjects | When something was found on the subject, only that is shown after the first finding | `open.test.ts` | Improved: word rules, so a question can still be misread |
| Five pages repeated their title, and two staff pages ran to about 3,400 words | The second title is kept for screen readers only; the audit list shows 30 entries and the source lists are folded until asked for | All pages counted on desktop and phone | Fixed |
| Searching a town led to a shop, a power station or a village of its name; a PIN code found nothing | Spelling alone decided the order. A town now outweighs them, everyday names such as Ooty and Trichy are known, each result says which head town it is near, and a PIN code leads to the middle of its mapped addresses | `open.test.ts`, 40 searches in English and Tamil | Fixed for the names tried |
| The overview said "no strong sign of a hazard" for all hazards | It had looked at rain, heat and wind only. It now names these three and lists what is not assessed | Looked at | Fixed |
| Two rain sources were shown as never having answered after a restart | Their measurements were stored, but the time of the last answer was not. It is now read from the record, with the newest day held | `open.test.ts` | Fixed |
| Agents did not answer about waves, thunder, satellite fires, ground height, river flow or blocked roads | The sources existed but were not asked. Blocked roads are now called unknown | [Sets 11 and 12](READINESS.md), `release-regressions.test.ts` | Fixed |
| Two hospitals without a name looked the same in the list of destinations | They now show their distance; places mapped twice are merged on the server | `release-regressions.test.ts` | Fixed |
| On a phone 320 wide the header took half of the screen | Search and language share one line, and the sign-in button stays in the menu only | `workspace.spec.ts` | Improved |
| Indirect hints of suicide are missed | Rules were added after set H missed one. Set I: 11 of 14 caught. Set J, after more rules: 22 of 22 caught, 5 of them recognised as being about suicide; the others get the general panel, which also names 14416 | [Set J](EVALUATION.md#calls-for-help-typed-by-a-person) | Improved; more false alarms |
| People in crisis were shown help for floods and fires only | A panel of its own with the mental health line 14416 and short steps. Because the wording is often missed, the general panel and the emergency button on every page show 14416 too | `app.spec.ts`, `release-regressions.test.ts` | Improved |
| On a phone in Tamil the words of the access bar lay over each other for everyone signed in | Two texts shared one narrow line. The first now has its own line. No automated accessibility check had reported it | `workspace.spec.ts` fails on the old version | Fixed |
| A page stayed on "Loading…" in WebKit, once in a walk of every page | The server had answered within milliseconds; the browser then stopped asking for files while free memory fell from 842 to 181 MB. That is not a proof of the cause | The same walk passed four times afterwards. Since 1 January 2027 a page file that has not come after 40 seconds is fetched again by one reload, besides the button that appears after ten; `app.spec.ts` causes this on purpose | Improved: the page recovers by itself; the cause is not known |
| Some hospitals were listed twice, some without a name | The same name within 250 m is shown once; a nameless one is called that | `release-regressions.test.ts` | Fixed on the hospital page; the volunteer map itself is unchanged |

## Second audit

| Finding | Cause and change | Proof | State |
|---|---|---|---|
| Reassuring hazard statement | The outlook starts with what the models point to, what cannot be known, how reliable they are, that no official warning or gauge is connected, and what to do. Every card names one of six kinds of evidence | `app.spec.ts` | Fixed |
| Opening a page stored a scenario | Every calculation was written to the database. Now only an explicit Save stores it, and the same scenario only once | `api.test.ts` | Fixed |
| A researcher or administrator briefly looked like a citizen, with an internal number | The page loaded the account before its role was set, and took a server fault for a visitor. It now waits and says "Checking your sign-in" | Live check | Fixed |
| Read-only administrator saw forms | Forms and buttons the demonstration refuses are left out, with a note | Live check | Fixed |
| Zeros while loading | Figures show a grey bar until their list has come, and "Not known" if it failed | Browser tests | Fixed |
| Made-up records beside real weather | "Records of your area" stands apart from the chosen place, and each made-up record has its own label | Live check | Fixed |
| Source health contradicts failed requests | Shows the newest request, last answer, coverage and gaps of each source. Counts wait for both lists. Forecasts stored before a restart count as the last answer | `app.spec.ts` | Fixed |
| 3D fails on weak graphics | Lighter drawing, and a flat map if the graphics card gives up, in both 3D views. The page explains 30 m source heights and 110 m cells | Live check | Fixed |
| Rescue scenario wording | People who need a centre, who need transport and who go by themselves are counted apart | `workspace.spec.ts` | Fixed |
| Simple stock matching | Covers the most needs with the least driving time on real streets, leaves out stock in use, broken, without crew or fuel, and lists what to check by phone. In 300 random cases it was never worse than taking the nearest | `open-data.test.ts` | Improved: nobody records how many people an incident affects, and distances are straight lines |
| Agents list facts without meaning | Answers now say what is known, what it means here, what is not known and what to do. Fixed rules write this and name the finding behind it | `open-data.test.ts` | Improved |
| Recovery incomplete | Table by event: finished, needs met, longest open, most behind, and lessons. The demonstration now holds made-up recovery records, so the page is no longer empty there | Live check, `demo.test.ts` | Improved |
| Unavailable features filled nearly empty pages | "Ask past records" and "Model study" need files the demonstration does not hold, so they are left out of its menu | Live check | Fixed |
| Landing page contradicts the outlook | Five lines say what it does, for whom, and what is tested, experimental or missing | `app.spec.ts` | Fixed |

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
| Heavy rain: 19 of 27 caught, but 53 false alarms | Most of that catch came from a very low line (4.4%), not from better models. The page now says high from 20% (8 caught, 7 false) and watch from 5% (18 caught, 40 false), and gives the chance itself | [EVALUATION.md](EVALUATION.md) | Improved: still experimental, 27 cases only |
| Forecasts were called tested although live forecasts had not been compared | No hazard is called validated. Thunder and fires went down to experimental | Same | Fixed |
| Rivers (16 of 62 floods, 57 false alarms) | Measured upstream rain was added and tested: 22 of 62 with 108 false alarms, which is no better. Not used. Visitors get no river forecast any more; the curves are on a research page for staff | Same | Open: needs gauges and dam releases |
| Stored forecasts were never compared | *Forecast and outcome* compares them by itself when measurements are published, misses included. Until then it says "Not assessed" | `score()` and its page | Improved: the first days are still waiting for measurements |
| A rain-only forecast counted as compared when only a temperature had arrived | A row counts only when something it forecast was measured. A daily check on GitHub fails if a row waits longer than a week | `open.test.ts`, `live-check.yml` | Fixed |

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

## Audit of 27 December 2026

| Finding | Cause | Change | Proof | Checked | State |
|---|---|---|---|---|---|
| Day-old weather shown as current, labelled "Today" | A saved copy was served with no age limit; dates came from the forecast's own old time | Each changing source has an oldest usable age; a forecast must also still cover the present; dates follow the Indian clock | `outlook.test.ts`, `open-data.test.ts`, `open.test.ts` | Live | Fixed |
| The statewide map could still show old "now" values | The new rule covered single places only | Same six-hour rule for the 38 towns | Integration suite | Local | Fixed, live in 5adeeb4 |
| Agents reported 0 relief centres and 0 places | A missing list was counted as zero | Says it is not known | `open.test.ts` | Live | Fixed |
| Deployed pumps shown as free | Stock ignored its status | Deployed, en route and maintenance stock is not available | `open-data.test.ts`, `open.test.ts` | Live | Fixed |
| A police office listed as a hospital | The volunteer map tags it so | Offices and stations are left out of hospital results | `open.test.ts` | Live | Fixed |
| A disabled Incident summary page | Shown with no language model | Hidden without one | Live menu check | Live | Fixed |
| A landslide rating from an untested rain rule | The rule fed the headline like a forecast | No rating; the rain amount is shown as a mark only | Unit tests | Local | Fixed, live in 5adeeb4 |
| Rain forecasts scored although saved after their rain day began | The score ignored the time of saving | Kept in the record, left out of the rain score | `outlook.test.ts` | Local | Fixed, live in 5adeeb4 |
| The map asked OpenStreetMap for tiles after a lost connection | Any failure to load local layers used online tiles | Only when the server answers that it has none | Firefox offline test | Local | Fixed, live in 5adeeb4 |
| Agents have no weather when Open-Meteo refuses the server | The free host's address is refused (429), mostly just after a restart | None found that is free and needs no account or contact details; the browser asks itself, the agents say it is missing | Server logs | Live | **Open** |
| Two browser tests with the local AI model fail | The server stops waiting after 2 minutes; slow inference is likely, not proven. The release before fails them too | The model is asked once, then fixed rules answer | Both pass on 31 December, one of them through the rules | Local | Fixed |

## Audit of 30 December 2026

| Finding | Cause | Change | Proof | Checked | State |
|---|---|---|---|---|---|
| Two calls for help not recognised (roof gone, crowd crush) | No rule or example for them | Word rules and refitted scorer | `emergency.test.ts`; set E in [EVALUATION.md](EVALUATION.md) | Local | Fixed for these; others can still be missed |
| No emergency panel on the two question boxes for staff | Added to public pages only | Same panel on both | Type check, browser suite | Local | Fixed |
| A heavy-rain error of 0.000 looked like a perfect forecast | A small error on dry days was shown with no count of heavy days | "Cannot be judged yet" until 10 heavy days are measured; counts, baseline and days ahead are shown | `open-data.test.ts` | Local | Fixed |
| Agents had no weather when Open-Meteo refused the server | They had one source | They use the stored daily NOAA forecast, dated and named as a forecast | `open.test.ts` | Local | Reduced; the refusal itself is not in our control |
| Requests continued into a refusal | The wait did not follow the stated limit | The server waits until the stated hour or day has passed and logs the reason | `open-data.test.ts` | Local | Fixed |
| 35 years of past weather timed out | Four variables were asked for in one call with a 20 s limit | One variable, 60 s, kept for a day | Live timing | Local | Fixed |
| A satellite comparison failed as a whole | Three large reads ran at once and one failure dropped all | One after another, three bands at a time, one retry; pictures already read stay | Same dates and place read again | Local | Cause of the first failure not proven: it did not happen again |
| Hospital 0.2 km away but 3.6 km by road | Not a fault: one-way and divided roads. The same trip is 0.8 km on foot and on the way back | The page shows the straight line and says why the road is longer | Eight starts around the hospital | Local | Explained |
| The 3D view fell back to the flat map | It starts only if the browser offers WebGL; the browser of the audit was not available to test | A button to try again; a missing map file is no longer blamed on the browser | Browser suite | Local | Reduced |
| A slow local AI model was asked twice | A timeout was retried like any error | No second try after a timeout; fixed rules answer | `ai-notifications-config.test.ts` | Local | Fixed |
| Files kept on one computer looked like data of the site | The list did not say where a file is | Each source says whether this website holds it | Data page | Local | Fixed |
| Agents led with hospitals when they had nothing on the subject | No check that an answer speaks of the question | The answer first says that nothing was found | `emergency.test.ts` | Local | Fixed |
| A reply that broke half way left the visitor waiting for ever | The error handler did nothing once a reply had begun | The reply is ended and the fault is logged | `open.test.ts` found it during this work | Local | Fixed |
| A long value squeezed the labels of a forecast card to one letter a line | The value column could take all the width | Fixed share for each column | Looked at with live data | Local | Fixed |
| A stored rain forecast could be used after its period had ended | A rain day ends at 08:30, but it counted until midnight | It stops at 08:30, and the sentence names the 24 hours it covers | `open.test.ts` | Local | Fixed |
| A question about Kodaikanal, Mettur, Coonoor or Tambaram was answered for the visitor's own town | Tamil endings change the last letter; towns that are not district capitals were not listed | 26 more towns, in English and Tamil | `open-data.test.ts`, fresh questions | Local | Fixed for these towns |
| A clinic or nursing home was offered as the nearest hospital | The agents did not use the map's class for small centres | Such places are left out of the hospital answers | `open.test.ts` | Local | Fixed where the map says so |
| Questions about traffic, free beds, dam levels or the road to another town got other facts without a word | Not known as subjects that are not held | The answer first says that nothing was found | `open-data.test.ts` | Local | Fixed |
