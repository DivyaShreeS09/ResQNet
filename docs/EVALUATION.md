# Evaluation of the forecasts

**No forecast of ResQNet is validated.** Everything below was measured on past days. The study had already looked at these test days when it was first made, so they are no longer a fresh test. Only the forecasts that the site stores every day before the event can give one (*Forecast and outcome* in the app). The first of them are for 27 December 2026.

| Hazard | Standing | Why |
|---|---|---|
| Highest temperature | Tested on past days | Beats the season average and the last reading at every lead. The live input is a different file of the same model |
| Heavy rain | Experimental | 27 cases on 12 dates in 9 rain spells. The ranges are very wide |
| Thunderstorms | Experimental | Four airports only. One day ahead not clearly better than the last report |
| Forest fires | Experimental | Counts satellite heat spots, not confirmed fires. Little better than yesterday's count |
| River floods | Research only, no public forecast | 16 of 62 floods, 57 false alarms; no better with measured rain |

**Data.** Rain: NOAA CPC daily gauge map (about 50 km squares). Temperature: NOAA GHCN-Daily stations and airport reports. Thunder: airport reports. Fires: NASA FIRMS, NOAA-20 satellite. Forecasts: ECMWF, NOAA GFS and DWD ICON as they were really issued, through Open-Meteo (CC BY 4.0). None of these is an observation published by the Government of India.

**Fitted** on February 2024 to September 2025, **tested** on October 2025 to December 2026. Fires: 2019 to 2023, then 2024 and 2025. Ranges in brackets hold 90% of 600 repeated draws of whole ten-day blocks, because neighbouring days and stations are not independent.

## Heavy rain: 64.5 mm or more in a day

| Days ahead | Chance from | Caught | Missed | False alarms | Right when it warns | Events caught | Rain spells caught |
|---|---|---|---|---|---|---|---|
| 1 | 20% (in use: high) | 8 | 19 | 7 | 53% (0% to 67%) | 30% (0% to 50%) | 4 of 9, 0 false |
| 1 | 10% | 12 | 15 | 15 | 44% (0% to 57%) | 44% (0% to 70%) | 4 of 9, 1 false |
| 1 | 5% (in use: watch) | 18 | 9 | 40 | 31% (9% to 42%) | 67% (25% to 87%) | 6 of 9, 4 false |
| 1 | 2% | 22 | 5 | 140 | 14% (4% to 20%) | 82% (50% to 94%) | 7 of 9, 7 false |
| 1 | best F1 when fitting (earlier line) | 19 | 8 | 53 | 26% (9% to 37%) | 70% (33% to 90%) | 7 of 9, 4 false |
| 2 | 20% (in use: high) | 9 | 18 | 5 | 64% (58% to 100%) | 33% (0% to 51%) | 2 of 9, 0 false |
| 2 | 10% | 9 | 18 | 25 | 27% (0% to 36%) | 33% (0% to 51%) | 5 of 9, 5 false |
| 2 | 5% (in use: watch) | 13 | 14 | 43 | 23% (6% to 33%) | 48% (13% to 67%) | 7 of 9, 6 false |
| 2 | 2% | 20 | 7 | 153 | 12% (3% to 19%) | 74% (36% to 91%) | 7 of 9, 10 false |
| 2 | best F1 when fitting (earlier line) | 9 | 18 | 24 | 27% (0% to 36%) | 33% (0% to 51%) | 5 of 9, 5 false |
| 3 | 20% (in use: high) | 8 | 19 | 12 | 40% (0% to 54%) | 30% (0% to 50%) | 4 of 9, 0 false |
| 3 | 10% | 11 | 16 | 28 | 28% (8% to 36%) | 41% (11% to 57%) | 5 of 9, 5 false |
| 3 | 5% (in use: watch) | 15 | 12 | 64 | 19% (4% to 31%) | 56% (13% to 79%) | 6 of 9, 6 false |
| 3 | 2% | 20 | 7 | 237 | 8% (2% to 15%) | 74% (30% to 95%) | 8 of 9, 8 false |
| 3 | best F1 when fitting (earlier line) | 10 | 17 | 26 | 28% (6% to 38%) | 37% (6% to 53%) | 5 of 9, 5 false |
| 5 | 20% (in use: high) | 3 | 24 | 3 | 50% (0% to 80%) | 11% (0% to 33%) | 2 of 9, 2 false |
| 5 | 10% | 9 | 18 | 26 | 26% (5% to 40%) | 33% (7% to 51%) | 5 of 9, 2 false |
| 5 | 5% (in use: watch) | 10 | 17 | 86 | 10% (1% to 22%) | 37% (7% to 56%) | 7 of 9, 6 false |
| 5 | 2% | 16 | 11 | 274 | 6% (1% to 12%) | 59% (13% to 85%) | 8 of 9, 8 false |
| 5 | best F1 when fitting (earlier line) | 7 | 20 | 19 | 27% (6% to 41%) | 26% (7% to 45%) | 5 of 9, 2 false |

- **Why 19 caught with 53 false alarms was not a real gain.** The earlier line lay at a chance of only 4.4%. With the same number of warnings (43), the three models catch 16 cases and the NOAA model alone 15. Most of the higher catch came from warning more often. The gain in ranking days (average precision 0.481 against 0.424) may be zero one day ahead (-0.006 to 0.12). It is real two days ahead (0.414 against 0.297, 0.021 to 0.185).
- **The lines now follow from costs.** From 20% it pays to prepare if a missed heavy day costs 5 times as much as a false alarm. From 5% it pays to watch if it costs 20 times as much. These are round numbers, not fitted ones. The test results were known when the two were picked, so they still need the live record as proof.
- **The chances are honest in size.** One day ahead they add up to 25.4 cases, and 27 came. High chances are a little too low (slope 1.352, 1.104 to 1.61; 1 is perfect).
- **What the false alarms were.** Of the 53 at the earlier line, 10 days had 35 to 64 mm and 18 had 15.6 to 35 mm. In 37 cases heavy rain fell at some station within a day. They are still counted as false.
- **The trade-off cannot be tuned away.** With these models, fewer false alarms always mean more missed days. More heavy days, station rain or radar would be needed.

## Highest temperature

| Days ahead | Station-days | Usual error (90% range) | Bias | Last reading repeated | Season average | Said "9 of 10 within" | Really within | 38 °C or more: caught / missed / false |
|---|---|---|---|---|---|---|---|---|
| 1 | 4112 | 1.25 °C (1.17 to 1.33) | +0.6 °C | 1.31 °C | 1.53 °C | 2.5 °C | 88% | 270 / 71 / 120 |
| 2 | 4111 | 1.29 °C (1.22 to 1.38) | +0.6 °C | 1.42 °C | 1.53 °C | 2.5 °C | 88% | 282 / 58 / 203 |
| 3 | 4111 | 1.32 °C (1.25 to 1.41) | +0.5 °C | 1.48 °C | 1.53 °C | 2.6 °C | 87% | 266 / 73 / 179 |
| 5 | 4111 | 1.37 °C (1.29 to 1.47) | +0.5 °C | 1.57 °C | 1.53 °C | 2.7 °C | 88% | 266 / 73 / 197 |
| 7 | 4111 | 1.41 °C (1.32 to 1.51) | +0.5 °C | 1.68 °C | 1.53 °C | 2.7 °C | 87% | 261 / 78 / 172 |

It reads about half a degree too warm, and its range is slightly too narrow. **Not proven:** the live site reads NOAA's regional files, corrected by nine December runs, while the test used the Open-Meteo archive of the same model.

### Hill towns

The usual forecast is made for a square of about 28 km, whose average height can be far from that of a hill town. When Open-Meteo does not answer, the site reads NOAA's model for the place itself and corrects it for height by 6.5 °C per kilometre. Usual error of the day's highest temperature, on past days:

| Place | Days ahead | Madurai's forecast used instead | Model, not corrected | Corrected | Last reading repeated |
|---|---|---|---|---|---|
| Kodaikanal | 1 | 14.48 °C | 6.66 °C | 1.49 °C | 1.26 °C |
| Kodaikanal | 3 | 14.84 °C | 7.08 °C | 1.71 °C | 1.78 °C |
| Udhagamandalam (Ooty) | 1 | 13.30 °C | 3.32 °C | 2.05 °C | 1.35 °C |
| Udhagamandalam (Ooty) | 3 | 13.65 °C | 3.59 °C | 2.00 °C | 1.89 °C |
| Coonoor | 1 | 11.24 °C | 2.57 °C | 1.49 °C | 1.13 °C |
| Coonoor | 3 | 11.57 °C | 2.84 °C | 1.62 °C | 1.44 °C |

The correction removes most of the error. It does **not** beat the last reading, except at Kodaikanal three days ahead. Every day is in [hill-temperature.json](evaluation/hill-temperature.json), made by [9_hills.mjs](../scripts/science/forecast/9_hills.mjs).

## Thunderstorms at four airports

| Days ahead | Days | With thunder | Caught | Missed | False alarms | Better than season average | Better than last report |
|---|---|---|---|---|---|---|---|
| 1 | 1774 | 298 | 197 | 101 | 280 | 8% (3% to 14%) | 4% (-1% to 10%) |
| 3 | 1766 | 298 | 222 | 76 | 355 | 9% (4% to 13%) | 11% (6% to 15%) |

## Forest fires, same day

5848 forest-days, 297 with five or more heat spots: 183 caught, 114 missed, 169 false alarms. Better than the season average by 20% (12% to 26%), better than a chance made from yesterday by 4% (1% to 7%). Expected 265, seen 297.

## River floods

The flood dates come from INDOFLOODS 1.0 (CC BY 4.0): Kuntla and Saharia (2025), *Bull. Amer. Meteor. Soc.*, 106(2), E333–E343, [doi:10.1175/BAMS-D-24-0008.1](https://doi.org/10.1175/BAMS-D-24-0008.1), and the [data set](https://doi.org/10.5281/zenodo.14584655). The counts and conclusions are this project's own.

The free GloFAS model was held against 62 floods at 8 gauges: 16 shown, 46 missed, 57 false alarms. Adding measured rain upstream gave 22, 40 and 108, F1 0.23 against 0.24. Dam releases, live gauges and official danger levels are not open. So visitors get no river forecast and a link to the Central Water Commission instead. The curves stay on the *Model study* page for staff. The daily gauge table is not published here, because its reuse is not cleared.

## Calls for help typed by a person

The check runs in the browser and on the server, without the AI model, weather data or a network. It is word rules plus a small scorer of word fragments ([emergency.ts](../src/shared/emergency.ts)). It is used on the agents page, the report form and the question boxes for staff; search boxes use the word rules alone. **It can miss a call, and this is not a measure of real emergencies:** every message was made up.

Six sets were written and sealed by separate AI assistants that saw no code. No person reviewed their labels. Each result below is the first run on that set.

| Set, first run | Detector | Calls caught | Plainly stated calls | False alarms among other messages | F1 |
|---|---|---|---|---|---|
| A, 240 | before this work | 46 of 130 (35%) | 41 of 80 | 15 of 110 | 0.48 |
| A, 240 | word rules only | 65 of 130 (50%) | 55 of 80 | 9 of 110 | 0.64 |
| B, 240 | before this work | 33 of 130 (25%) | 27 of 75 | 14 of 110 | 0.37 |
| B, 240 | with the scorer | 124 of 130 (95%) | 73 of 75 | 18 of 110 | 0.91 |
| C, 300 | released | 162 of 165 (98%) | 101 of 102 | 29 of 135 (21%) | 0.91 |
| D, 200 | the same, unchanged | 107 of 110 (97%) | 32 of 32 | 24 of 90 (27%) | 0.89 |
| **E, 260** | **refitted on A to D, with new word rules** | **137 of 140 (98%)** | **44 of 45** | **31 of 120 (26%)** | **0.89** |
| E, 260 | the detector of C and D, for comparison | 137 of 140 (98%) | 45 of 45 | 35 of 120 (29%) | 0.88 |
| **F, 240** | **the present detector** | **130 of 130** | **50 of 50** | **21 of 110 (19%)** | **0.93** |
| F, 240 | the detector of C and D, for comparison | 130 of 130 | 50 of 50 | 30 of 110 (27%) | 0.90 |

A to D were each used to improve the detector after their first run, so only E and F describe a detector that had not seen them. E was written on 30 December 2026. **It shows no gain in calls caught over the detector before it:** both missed three, not the same ones. The new one raised four false alarms fewer and missed one plain call the old one caught, "grandfather is not breathing" in Tamil. A rule for that was added after the run, so set F was written to test the detector with that rule.

F was written on 31 December 2026, after the detector was final and the rule for choosing between the two was written down: most plain calls, then most calls, then fewest false alarms, and both messages reported by the auditor must be caught. The present detector was chosen. It was not changed afterwards. **Catching all 130 does not make it perfect:** E shows that it can miss, F may simply be easier, and the writer of F knew the aims and earlier scores, though not the messages or rules. Its precision on F is 86.1%, against 81.3% before. By language, false alarms on F were 2 of 27 in English, 8 of 28 in Tamil, 7 of 27 in Tamil in Latin letters and 4 of 28 in mixed text. Set F is kept outside this repository.

The targets set for E were every plain call and 98% of all calls. It reached 97.8% and 97.9%, so both were missed narrowly.

| Set E by language | Calls caught | False alarms |
|---|---|---|
| English | 34 of 35 | 6 of 30 |
| Tamil | 34 of 35 | 8 of 30 |
| Tamil in Latin letters | 35 of 35 | 12 of 30 |
| Mixed | 34 of 35 | 5 of 30 |

The false alarms are mostly figures of speech, jokes, sport and complaints. D was written and first run on 28 December 2026 with no change to the detector. It missed a woman starting labour during a river flood, a message about suicide in mixed Tamil and English, and a pack of dogs cornering a child. More than one in four ordinary messages raised the warning.

| Set C by language | Calls caught | False alarms |
|---|---|---|
| English | 52 of 55 | 6 of 45 |
| Tamil | 47 of 47 | 7 of 38 |
| Tamil in Latin letters | 41 of 41 | 12 of 34 |
| Mixed | 22 of 22 | 4 of 18 |

Missed on C, and caught now: "roof gone rain pouring baby", "I don't know how much longer we can stay up here", and "people are getting crushed at the relief distribution gate". False alarms include film and cricket talk and calm complaints about potholes and drains. The sets share a style: 44 of C's 300 messages are fairly close in wording to one in A or B.

A check takes under 0.1 ms in the middle case and under 50 ms at worst on a laptop. Repeat with `npx tsx scripts/evaluation/emergency-eval.mts tests/evaluation/emergency-holdout-C.json out.json`; first results are kept in [evaluation](evaluation). The scorer is fitted by [train.mts](../scripts/science/emergency/train.mts), given sets A to D.

The numbers shown with a warning are 112 ([Press Information Bureau](https://www.pib.gov.in/newsite/PrintRelease.aspx?relid=188727&reg=3&lang=2), [112.gov.in](https://112.gov.in/features)), 108 and 1077 and 1070 ([Government of Tamil Nadu](https://www.tn.gov.in/help_desk.php)), 101 ([Chennai district](https://chennai.nic.in/helpline/)) and, for trouble at sea, 1554 ([Press Information Bureau](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2118702&reg=48&lang=2)). They were not test-called.

## Every number, and how to repeat it

The thunder and fire counts above use the warning line chosen in the published study (0.242 and 0.236). The live site and the README use the lines fitted with the running model (0.241 and 0.222): thunder one day ahead 198 caught, 100 missed, 285 false; fires 193, 104, 188. The chances are the same; only the line differs.

- [results.json](evaluation/results.json): all measures, including precision-recall curves, calibration and results by station and season.
- Each tested day, with the chance or value and what was measured: [rain](evaluation/rain-daily.json), [temperature](evaluation/temperature-daily.json), [thunder](evaluation/thunder-daily.json), [fires](evaluation/fire-daily.json).
- The code is in [scripts/science/forecast](../scripts/science/forecast). Run the files in the order of their numbers; [8_evaluate.py](../scripts/science/forecast/8_evaluate.py) writes everything on this page in about two minutes once the data is downloaded.

## What is still needed

- **More days.** A heavy-rain line can be judged only after new heavy days, which means at least one more north-east monsoon.
- **Permission** for official rain gauges, river gauges and dam releases.
- **Somebody independent.** The developer chose, ran and judged all of this.
