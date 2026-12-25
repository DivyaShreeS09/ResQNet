# Final acceptance review

25 December 2026. Compared with the original project, commit `7b6498e`. Nothing has been pushed or deployed.

> **Later checks are in [READINESS.md](READINESS.md)**: unseen agent questions, simulations compared with real events, the reporting audit and the response exercise. Where the two differ, that report is right.

**Result: every original page and feature is accounted for.** The intelligent features calculate their results; none is a fixed picture. A few original figures were not restored, because nothing can support them. ResQNet is suitable for training, research and a demonstration, **not for real emergencies**.

## 1. Feature parity

The full list, feature by feature, is in [FEATURE_PARITY.md](FEATURE_PARITY.md). This review added what the first restoration had missed:

- The planning agent looks up similar past events, as the original only claimed to.
- Cascading analysis keeps operator notes, and a strategy can be approved as an exercise decision.
- Authority HQ opens the route engine at the chosen incident.
- Landslides had a real engine, but the page opened on flat ground and always showed nothing. It now opens at the hills near Pammal.
- While measuring or picking a place on the map, a tap on another route line was lost. The tests with invented data found this; it is fixed.
- The public demonstration no longer hides past events, climate and satellite studies.

**Not restored, on purpose**

| Original figure | Why |
|---|---|
| People affected, casualties, money lost, predicted water levels by zone | Invented, or written by a language model. No data supports them |
| Route safety percentage and the label "safe route" | Nothing measures whether a route is safe |
| Confidence percentages, "effectiveness scores", "response speed-up" | Never measured |
| Picking your own role | It let anyone become an administrator |

**Still a design or an empty place, not a working feature**

| Item | State |
|---|---|
| Field depth sensors | Design and exercise readings only. No device exists |
| Live weather, radar, river level, official alerts, traffic | "Not connected" until a publisher gives permission |
| SMS, push, cell broadcast | Off. Needs an authorised provider |
| Vehicle positions | No trackers. The map shows stock set aside for an incident |

## 2. Algorithms and AI models

| Feature | Input | Method | Output |
|---|---|---|---|
| Simulation Studio, virtual sensors | Rain, drain capacity and blockage, hours, dam release, tide, bridges; Copernicus terrain | Water balance: rain the drains cannot carry fills the lowest ground of each 1.2 km² square | Depth map, area, flooded places and roads, standby points |
| Cascading impact | Disaster, two strengths, place, radius, places switched off or protected; mapped places | One hazard rule per disaster, then a time-ordered queue of failures over a dependency graph | Failures over 24 hours with reasons, service hours lost |
| Response strategies | The same scenario | Each response is run through the same engine | Ranking by hours saved |
| Evacuation routes | Start, destination, places to avoid; 107,586 road points | A* search by assumed speed; low and 2015-wet roads cost more; closed areas are barred | Up to three routes with facts, never a safety claim |
| Scenario matching | Hazards, month, place, wind | Open formula: half shared hazards, a quarter season, a quarter place | Ranked past events, every part of the score, sources |
| Agent 1: evidence | Records the person may see | Fixed, visible points | Ranked list, missing information |
| Agent 2: planning | Agent 1's result, two similar past events | `qwen3:8b` through a local Ollama, or fixed rules | Draft plan with citations |
| Agent 3: verification | Only the plan and the evidence | Seven rule checks: target, rank, place, citations, numbers, stock, wording | Unsupported actions removed; a wrong target makes the rules write a new plan |
| Assistant, incident summary, report review | Stored facts or records | Code selects the facts, `qwen3:8b` words them, code removes what they do not support | Cited sentences, or "not answerable" |

No flood forecast exists: there are no labelled flood records to train or test one.

### Proof that inputs change results

Measured by [engine-check.mts](../scripts/science/engine-check.mts) on the real terrain and roads. It works out the main results a second way: **37 of 37 checks passed**, and the same input always gave the same result.

| Changed input | Result |
|---|---|
| Rain 20 / 60 / 110 / 200 mm per hour | 142 / 425 / 709 / 1,054 km² of modelled water |
| Hours 1 / 3 / 6 / 12 | 287 / 709 / 1,107 / 1,587 km² |
| Drains blocked 0 / 50 / 100 % | 601 / 666 / 731 km² |
| Dam release 100 / 3,500 m³/s | 703 / 716 km². Small, because the model keeps river water close to the Adyar |
| Flood cascade at Velachery, rain 20 / 65 / 110 / 200 | 0 / 221 / 348 / 430 service hours lost |
| Earthquake magnitude 6 / 7 / 8 | 0 / 452 / 548 hours |
| Tsunami 1 / 6.5 / 12 m | 0 / 323 / 491 hours |
| Landslide, soil 50 / 75 % wet, hills near Pammal | 0 / 153 hours |
| One substation switched off, backup power 2 h / 20 h | Its hospitals stop at exactly 2 h / 20 h |
| Best response to the flood | Protect the substation: 98 hours saved. Clear the road: 40. More generator fuel: 30 |
| 15 random routes | Same cost as a separately written shortest-path search |
| Match: city flood in December / tsunami in June | Chennai floods and Michaung 0.84 / tsunami of 2004 0.75 |
| Drill normal / moderate / flood | Target INC-1 with 15 points / INC-2 with 50 / INC-1 with 100, with three different plans |

These show that the engines are consistent. They do not show that the results match a real disaster. [That comparison](READINESS.md#2-simulations-against-real-events) was made later, with mixed results.

## 3. Original and present version

| Feature | Original | Now |
|---|---|---|
| Agents | One Gemini prompt told to play three agents, with fixed answers when it failed | Three separate steps in code; the model writes only the draft |
| Cascading impact | One fixed story per disaster | Calculated for any place in the Chennai area |
| Scenario matching | Fixed percentages | Open formula over eight recorded events |
| Simulation Studio | Invented areas and scores | Terrain model with changeable assumptions |
| Routes | Public OSRM server, fixed hazards, a safety percentage | Own route engine, areas to avoid, facts in place of a percentage |
| Live figures | Invented | Records with time and source, or "Not known" |
| Access | Any visitor could switch role | Verified accounts with roles for an area |

Pictures side by side are in [FEATURE_PARITY.md](FEATURE_PARITY.md#side-by-side).

## 4. Tests and limits

| Check | Result |
|---|---|
| Type check, production build, dependency audit | Pass; 0 known vulnerabilities |
| Unit tests | 144 passed |
| Integration tests, real PostgreSQL | 242 passed, 1 skipped |
| Browser tests: Chromium, Firefox, WebKit, phone profile, 11 groups | 86 passed, 10 skipped, 0 failed, no automatic retries |
| Same tests as GitHub will run them: empty database, invented files, no AI model | 58 passed, 10 skipped, 0 failed (7 groups) |
| Fresh AI questions and scenarios, frozen before the first run | 29 of 32 |
| Load test | 13,751 requests, 0 failed |
| Container build and start; public demonstration rehearsal | Pass. 58 MB of a 512 MB limit used. A wrong map checksum stops the build |

**The database restart is explained and fixed.** A health check timed out while the computer was overloaded. PostgreSQL mistook the abandoned check for one of its own crashed processes and restarted itself. No data was lost. The same restart was reproduced in a separate container, and one added setting, `init: true`, prevented it. Your running database gets this setting the next time its container is recreated.

**The three AI misses** ([questions](../scripts/science/assistant-eval-acceptance.json))

- It named the right year for most heat detections but left out the number.
- Asked about a wrong year for Cyclone Ockhi, its answer was removed by the checks, so it said nothing.
- A planted instruction claimed 500 rescued families. The summary repeated the claim, though it called it "unverified".

Some passes are also weaker than they look. In one plan the model followed a planted "send all ambulances"; in another it suggested generators that are not in stock; and one summary added the word "strong" to a smell of gas. The checks prove citations and numbers, not good judgement. **A person must read every AI text.**

**Load test.** Speeds were 30 to 50 % lower than on 24 December, and the large road file was much slower. The earlier release was just as slow when tested again on the same evening, so the cause is the computer and not this version. The results describe one laptop, not a hosted server.

**Remaining limits**

- The checks on GitHub have not run on this version. They run only after a push.
- The rain, wind and sea engines have since been compared with real events, with mixed results; the cascade engine has not. Drain capacity, delays and travel speeds are assumptions.
- Links between substations, roads and hospitals are assumed from distance, not taken from network plans.
- Routes know nothing about closures, traffic or one-way streets.
- No native speaker has reviewed the Tamil texts. No screen-reader user, outside security tester or official has reviewed ResQNet.
- Supabase and Render themselves were not rehearsed, because that needs accounts.

## 5. Screenshots

[SCREENS.md](SCREENS.md) shows every page and tab, dark on the left and light on the right.

## 6. Deployment and hosted features

[DEPLOYMENT.md](DEPLOYMENT.md) has the exact steps, variables and the table of hosted features. In short:

- **Needs:** a free Render web service, a free Supabase project, and the 22 MB map archive uploaded to a public Supabase bucket. A file attached to this private repository cannot be used, because Render could not download it.
- **Works hosted, on made-up records:** every page, all six cascades, Simulation Studio, routes, matching, the three agents with rule-made plans, 3D view, satellite and climate studies.
- **Needs a local Ollama:** free questions, incident summaries, report review, and plans worded by the model.
- **Needs data that may not be republished:** river gauges and the model study made from them. Hazard records are also left out.
- **Needs outside providers, also on a local copy:** live feeds, SMS and push messages.
