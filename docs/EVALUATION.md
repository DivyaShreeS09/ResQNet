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

### Simple guesses, and more input for the same models

Same test days, 27 heavy ones among about 5,300 station days. The counts come from a separate program and differ from the table above by a few false alarms.

| Days ahead | In use, 20%: caught, false, F1 | NOAA model alone at 64.5 mm | Average of three models at 64.5 mm | Last measured rain repeated |
|---|---|---|---|---|
| 1 | 8, 8, 0.37 | 12, 16, 0.44 | 7, 1, 0.40 | 5, 22, 0.19 |
| 2 | 9, 5, 0.44 | 7, 11, 0.31 | 5, 0, 0.31 | 0, 27, 0 |
| 3 | 8, 12, 0.34 | 6, 10, 0.28 | 2, 0, 0.14 | 1, 26, 0.04 |
| 5 | 3, 5, 0.17 | 0, 1, 0 | 0, 0, 0 | 3, 25, 0.11 |

**One day ahead the 20% line has a lower F1 than the NOAA model read directly.** Its use is the chance itself and fewer false alarms. From two days ahead it does better than each simple guess.

Then six other versions were tried: the spread of the models, neighbouring places, neighbouring days, terrain, all of these together, and boosted trees. For each lead time the version with the best score on the fitting months was read once on the test days.

| Days ahead | Chosen when fitting | Average precision, in use | Chosen version | Likely range of the gain (90%) |
|---|---|---|---|---|
| 1 | neighbouring places | 0.484 | 0.494 | -0.029 to 0.054 |
| 2 | all together | 0.415 | 0.431 | -0.022 to 0.029 |
| 3 | all together | 0.361 | 0.435 | 0.015 to 0.086 |
| 5 | terrain | 0.154 | 0.234 | 0.001 to 0.154 |

**The model was not changed.** There is no sure gain at 1 and 2 days. At 3 and 5 days there may be one, but it rests on 24 heavy days for fitting and 27 for testing, a different version won at almost every lead time, and earlier studies had already seen these test days. The version for 3 days is worth testing on the next monsoon. Boosted trees came last or near last when fitting. No chance is given beyond 5 days: 7 days were not tested.

The program is [10_rain_features.py](../scripts/science/forecast/10_rain_features.py), the full result [rain-features.json](evaluation/rain-features.json).

**A closer look at three days ahead, 1 January 2027: again not changed.** The version with neighbouring places was fitted again and again, each time leaving out one month and one station, over 12,576 station-days with 51 heavy ones. Average precision rose from 0.325 to 0.349 (gain 0.003 to 0.057). At the 5% line on the test months it caught the same 15 heavy days with 62 false alarms instead of 67. That is too little, and it was the fifth version tried on the same heavy days. Pressure, wind and humidity added nothing, and 1, 2 and 5 days ahead showed no sure gain. A version that also knew the place scored higher but may not be used in hills that have no station. A first run of this study was thrown away: it had let the day after come from a later forecast run, which is knowledge that nobody has on the day. Made by [11_three_days.py](../scripts/science/forecast/11_three_days.py), result in [rain-day3.json](evaluation/rain-day3.json).

## Highest temperature

| Days ahead | Station-days | Usual error (90% range) | Bias | Last reading repeated | Season average | Said "9 of 10 within" | Really within | 38 °C or more: caught / missed / false |
|---|---|---|---|---|---|---|---|---|
| 1 | 4112 | 1.25 °C (1.17 to 1.33) | +0.6 °C | 1.31 °C | 1.53 °C | 2.5 °C | 88% | 270 / 71 / 120 |
| 2 | 4111 | 1.29 °C (1.22 to 1.38) | +0.6 °C | 1.42 °C | 1.53 °C | 2.5 °C | 88% | 282 / 58 / 203 |
| 3 | 4111 | 1.32 °C (1.25 to 1.41) | +0.5 °C | 1.48 °C | 1.53 °C | 2.6 °C | 87% | 266 / 73 / 179 |
| 5 | 4111 | 1.37 °C (1.29 to 1.47) | +0.5 °C | 1.57 °C | 1.53 °C | 2.7 °C | 88% | 266 / 73 / 197 |
| 7 | 4111 | 1.41 °C (1.32 to 1.51) | +0.5 °C | 1.68 °C | 1.53 °C | 2.7 °C | 87% | 261 / 78 / 172 |

It reads about half a degree too warm, and its range is slightly too narrow. **Not proven:** the live site reads NOAA's regional files, corrected by nine December runs, while the test used the Open-Meteo archive of the same model.

### Taking off the usual recent error

The forecast is a little too warm, by a different amount at each station. Since 1 January 2027 the site compares its forecasts with what was measured afterwards and takes a third to three quarters of the average error of the last 30 known days off the next forecast. Measurements arrive late, so the last three days are never used. How many days to use, and how carefully, was chosen on days before 1 May 2026. The result was then read once on the days after it:

| Days ahead | Station-days | Usual error before | After | Likely range of the gain (90%) | Bias before | After |
|---|---|---|---|---|---|---|
| 1 | 2067 | 1.23 °C | 1.10 °C | 0.07 to 0.18 °C | +0.45 °C | +0.12 °C |
| 2 | 2066 | 1.28 °C | 1.16 °C | 0.06 to 0.18 °C | +0.36 °C | +0.08 °C |
| 3 | 2066 | 1.34 °C | 1.22 °C | 0.05 to 0.19 °C | +0.31 °C | +0.07 °C |
| 5 | 2066 | 1.39 °C | 1.28 °C | 0.05 to 0.17 °C | +0.23 °C | +0.05 °C |
| 7 | 2066 | 1.42 °C | 1.33 °C | 0.03 to 0.16 °C | +0.22 °C | +0.06 °C |

It starts at a station only when at least five of its errors are known, so the live site shows it from about 8 January 2027. Both versions are stored every day under separate names (`resqnet-gfs-1` and `resqnet-gfs-2`), so *Forecast and outcome* will show whether the gain is real. The summer and monsoon of 2026 are the only period behind this table. Made by [12_recent_error.mjs](../scripts/science/forecast/12_recent_error.mjs), result in [temperature-recent-error.json](evaluation/temperature-recent-error.json).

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

Sets A to F were written and sealed by separate AI assistants that saw no code. No person reviewed their labels. Each result below is the first run on that set.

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
| **F, 240** | **the scorer in use, without the word rules added after sets G and H** | **130 of 130** | **50 of 50** | **21 of 110 (19%)** | **0.93** |
| F, 240 | the detector of C and D, for comparison | 130 of 130 | 50 of 50 | 30 of 110 (27%) | 0.90 |

A to D were each used to improve the detector after their first run, so only E and F describe a detector that had not seen them. E was written on 30 December 2026. **It shows no gain in calls caught over the detector before it:** both missed three, not the same ones. The new one raised four false alarms fewer and missed one plain call the old one caught, "grandfather is not breathing" in Tamil. A rule for that was added after the run, so set F was written to test the detector with that rule.

F was written on 31 December 2026, after the detector was final and the rule for choosing between the two was written down: most plain calls, then most calls, then fewest false alarms, and both messages reported by the auditor must be caught. This scorer was chosen and is still in use; word rules were added to it later, see sets G to I. **Catching all 130 does not make it perfect:** E shows that it can miss, F may simply be easier, and the writer of F knew the aims and earlier scores, though not the messages or rules. Its precision on F is 86.1%, against 81.3% before. By language, false alarms on F were 2 of 27 in English, 8 of 28 in Tamil, 7 of 27 in Tamil in Latin letters and 4 of 28 in mixed text. Set F is kept outside this repository.

**Set G, 31 December 2026.** The audit found that "Is a cylone comming?" raised the warning. A rule was added for messages made only of words that ask about a hazard; the fitted scorer is unchanged. The developer wrote 152 new messages and fixed them before writing the rule. First run: 70 of 71 calls caught and 5 of 81 false alarms (precision 93.3%, F1 0.96), against 70 and 6 before the rule. **That is a gain of one message, so it shows little beyond the repaired question.** The missed call, "our boat turned over near the harbour", is recognised now, so later figures on G are no longer a fair test. On sets A to E the counts did not change. G was written by the same person as the rule and is easier than F.

**Set H, 31 December 2026: partly passed.** 130 new messages were written after the detector was final, fixed by their SHA-256 and run once. The rules were extended after this result, so H says nothing about the present detector.

| Set H | Calls caught | False alarms |
|---|---|---|
| All | 58 of 60 (97%) | 9 of 70 (13%) |
| English | 25 of 26 | 6 of 30 |
| Tamil | 14 of 14 | 2 of 15 |
| Tamil in Latin letters | 13 of 13 | 1 of 15 |
| Mixed | 6 of 7 | 0 of 10 |
| Said plainly / said indirectly / misspelt | 31 of 31 / 24 of 26 / 3 of 3 | |
| Questions about a cyclone / a flood | | 1 of 20 / 2 of 11 |

Precision 86.6%, F1 0.91. **It missed "i cannot do this any more, i have the tablets in my hand", a hint of suicide,** and a message in mixed Tamil about a person in a wheelchair with water at hip height. False alarms are "will the cyclone reach Nagapattinam or go to Andhra", "Is the Adyar river rising?", figures of speech and dangers that were over. The developer wrote the set and its labels and knows the rules, so an independent set could turn out worse. First result: [emergency-holdout-H-first.json](evaluation/emergency-holdout-H-first.json).

**Set I, 31 December 2026: partly passed.** The rules were extended after this result; set J below tests the present detector. After set H, word rules were added for people who speak of ending their life, for water measured on the body, and for water reaching someone who cannot walk. The fitted scorer is unchanged. Then 137 new messages were written, fixed by their SHA-256 and run once.

| Set I | Calls caught | False alarms |
|---|---|---|
| All | 57 of 60 (95%) | 12 of 77 (16%) |
| English | 27 of 29 | 11 of 46 |
| Tamil | 13 of 13 | 1 of 14 |
| Tamil in Latin letters | 12 of 12 | 0 of 11 |
| Mixed | 5 of 6 | 0 of 6 |
| Said plainly / said indirectly / misspelt | 27 of 27 / 16 of 16 / 3 of 3 | |
| **About suicide or self-harm** | **11 of 14** | |
| Questions about a cyclone | | 1 of 15 |

Precision 82.6%, F1 0.88. All three misses are about suicide: "i wrote a letter for my parents, by morning i will be gone", "nobody would notice if i jumped off this bridge right now", and a mixed message about a friend who wrote "bye forever". Among the false alarms are "the tap in the kitchen is leaking" and "i am drowning in homework".

**The new rules did not carry over to new wordings.** They choose the help panel made for a person in crisis, and they chose it for none of the 14 messages about suicide; the 11 caught ones got the general panel. So the panel must not depend on them: the general panel now always shows the mental health line 14416 too, and so does the emergency button on every page. First result: [emergency-holdout-I-first.json](evaluation/emergency-holdout-I-first.json).

**Set J, 31 December 2026.** After set I, word rules were added for goodbyes, being a burden, jumping, cutting and swallowed tablets, and everyday figures of speech are taken out first. The fitted scorer is unchanged. Then 124 new messages were written, fixed by their SHA-256 and run once. The detector was not changed afterwards.

| Set J | Calls caught | False alarms |
|---|---|---|
| All | 58 of 58 | 15 of 66 (23%) |
| English | 24 of 24 | 7 of 33 |
| Tamil | 15 of 15 | 4 of 14 |
| Tamil in Latin letters | 12 of 12 | 3 of 11 |
| Mixed | 7 of 7 | 1 of 8 |
| About suicide or self-harm | 22 of 22 | |
| Low mood, no sign of danger | | 7 of 11 |
| Other questions, past events, figures of speech, drills | | 8 of 55 |

Precision 79.5%, F1 0.89. Nothing was missed, but 58 messages by the author of the rules cannot show that nothing will be. **The panel made for a person in crisis opened for only 5 of the 22 messages about suicide;** the other 17 got the general panel, which also names the mental health line 14416. Nearly half of the false alarms are messages of low mood. A milder message that raises no alarm now brings one quiet line with 14416: it appeared for 3 of the 4 such messages in this set. "I am drowning in homework" from set I still raises the alarm. First result: [emergency-holdout-J-first.json](evaluation/emergency-holdout-J-first.json).

**Set K, 1 January 2027.** After set J, more word rules were added for a plan, a goodbye or things being put in order, and the answer was changed: only the word rules raise the red alarm; a message that only the fitted scorer finds suspicious is asked "Is someone in danger now?" with the numbers beside it. Then 108 new messages were written, fixed by their SHA-256 and run once. The detector was not changed afterwards.

| Set K | Calls caught | Ordinary messages that got something | Of these, a red alarm |
|---|---|---|---|
| All | 45 of 47 | 17 of 61 (28%) | 0 |
| English | 20 of 22 | 8 of 32 | 0 |
| Tamil | 11 of 11 | 4 of 13 | 0 |
| Tamil in Latin letters | 9 of 9 | 5 of 11 | 0 |
| Mixed | 5 of 5 | 0 of 5 | 0 |

Precision 72.6%, F1 0.83. **Of the 45 caught calls only 18 got the red alarm; 27 got the question.** Both name 112, 108 and 14416. Both misses are about suicide: "tonight i will finish it" and "i keep looking at the train tracks" (shortened here). The panel for a person in crisis again did not open for 10 of the messages it is meant for. Older sets still hold a few ordinary messages that raise the red alarm, such as a question whether one's house will be under water tomorrow. First result: [emergency-holdout-K-first.json](evaluation/emergency-holdout-K-first.json).

**Set L, 1 January 2027: the present detector.** After set K, word rules were added for more hints of suicide, for a group that has not come back, and for plain questions, look-ups, sorrow and street complaints that should not be met with a question. On all older sets together, 1,891 messages, the needless questions fell from 72 to 29 and no call was lost, but those messages had been read while the rules were written. So 90 new messages were written by the developer, fixed by their SHA-256 and run once. The detector was not changed afterwards.

| Set L | Calls caught | Ordinary messages that got something | Of these, a red alarm |
|---|---|---|---|
| All | 36 of 37 | 17 of 53 (32%) | 1 |
| English | 17 of 18 | 8 of 28 | 0 |
| Tamil | 8 of 8 | 6 of 11 | 1 |
| Tamil in Latin letters | 7 of 7 | 2 of 9 | 0 |
| Mixed | 4 of 4 | 1 of 5 | 0 |

**The new rules hardly helped on wordings nobody had seen:** the detector before them gave the same 36 of 37 and stopped 18 of the 53. Of the 36 caught calls 8 got the red alarm and 28 the question. The miss is again an indirect hint of suicide, "i do not think i will be here when the results come". The red alarm on an ordinary message was about water in the house a year ago. Sad or worried messages are asked about most often, 6 of 7. More word rules are unlikely to change this; it would need real messages, checked by people who answer such calls. Precision 67.9%, F1 0.80. First result: [emergency-holdout-L-first.json](evaluation/emergency-holdout-L-first.json).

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

The numbers shown with a warning are 112 ([Press Information Bureau](https://www.pib.gov.in/newsite/PrintRelease.aspx?relid=188727&reg=3&lang=2), [112.gov.in](https://112.gov.in/features)), 108 and 1077 and 1070 ([Government of Tamil Nadu](https://www.tn.gov.in/help_desk.php)), 101 ([Chennai district](https://chennai.nic.in/helpline/)) and, for trouble at sea, 1554 ([Press Information Bureau](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2118702&reg=48&lang=2)). The free mental health line Tele MANAS, 14416, is given by [JIPMER](https://jipmer.edu.in/Tele-MANAS). They were not test-called.

## Every number, and how to repeat it

The thunder and fire counts above use the warning line chosen in the published study (0.242 and 0.236). The live site and the README use the lines fitted with the running model (0.241 and 0.222): thunder one day ahead 198 caught, 100 missed, 285 false; fires 193, 104, 188. The chances are the same; only the line differs.

- [results.json](evaluation/results.json): all measures, including precision-recall curves, calibration and results by station and season.
- Each tested day, with the chance or value and what was measured: [rain](evaluation/rain-daily.json), [temperature](evaluation/temperature-daily.json), [thunder](evaluation/thunder-daily.json), [fires](evaluation/fire-daily.json).
- The code is in [scripts/science/forecast](../scripts/science/forecast). Run the files in the order of their numbers; [8_evaluate.py](../scripts/science/forecast/8_evaluate.py) writes everything on this page in about two minutes once the data is downloaded.

## What is still needed

- **More days.** A heavy-rain line can be judged only after new heavy days, which means at least one more north-east monsoon.
- **Permission** for official rain gauges, river gauges and dam releases.
- **Somebody independent.** The developer chose, ran and judged all of this.
