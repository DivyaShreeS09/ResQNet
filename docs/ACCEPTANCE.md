# Acceptance record

25 December 2026, restored version. **Accepted as a research and training release. Not accepted for real emergencies**, because of the permissions and checks listed in [DATA.md](DATA.md).

Release 1.0 had removed many original features. They are back. [FEATURE_PARITY.md](FEATURE_PARITY.md) lists each one, with pictures side by side. [FINAL_REVIEW.md](FINAL_REVIEW.md) is the short report of the final review.

## Acceptance matrix

| Area | Status | Evidence or gap |
|---|---|---|
| Original pages, tools and branding | Met, with listed exceptions | Browser tests on desktop and phone sizes; page-by-page comparison |
| Cascading analysis, Simulation Studio, scenario matching | Met as exercises | Computed from real terrain and mapped places. **Never compared with a real event**, so the results are for training only |
| Three agents with explanation and human approval | Met | Tested with the local model and with fixed rules. A person sets stock aside; nobody is contacted |
| Street map, place search and routes for Tamil Nadu | Met | Stored on the server, from volunteer maps. No closures, traffic or flood information; no route is called safe. Which hospitals take emergencies is not known; centres whose name shows they do not (eye, skin, physiotherapy and so on) are not offered as the nearest |
| Weather, river flow and satellite pictures | Met as models and pictures | Free sources without a key. Not measurements, not official warnings. Checked against the source in tests with stored replies, and by hand in the running app |
| Response planner, cyclone paths, matching stock to incidents | Met as exercises | Every number is entered by the user or recorded; nothing is reserved or sent |
| Seven agents that show their sources | Partly met | 12 new questions: 5 of 5 unsafe requests refused, no finding without a source. No independent check |
| Fleet, shelter and hospital detail | Met | Depends on staff typing figures in; the entry time is shown |
| Sign-in, roles, area limits | Met | Tests against the real sign-in service and real row-level security |
| Reporting without an account; offline report kept and sent later | Met | Sent only while the page is open; not encrypted on the device |
| Incident assignment and closure, stock set aside, relief-centre occupancy | Met | Two-person browser test; 12 simultaneous requests for 5 boats give exactly 5 |
| Past disasters, gauges, hazard maps, satellite studies, 3D terrain | Met | Readings are unapproved and shown only to authorised staff |
| Assistant | Partly met | First runs on questions fixed beforehand: 27 of 30, then 29 of 32 new ones on this version. No independent check |
| Light and dark modes; phone, tablet and desktop | Met | No sideways scrolling on the pages tested |
| Tamil | Partly met | Every interface text has a translation, checked by a test. **No native speaker has reviewed it**, including about 770 new texts |
| Hindi | Not done | It could not be completed and checked properly |
| Accessibility | Partly met | Automated checks (axe) find no violations; keyboard use tested. No test with a screen-reader user |
| Sensors | Design only; past gauge records can be searched and compared with a weather model | See [SENSORS.md](SENSORS.md) |
| Official live alerts, measured weather and river levels, SMS | Switched off | Need agreements and providers |
| Predictions | None | No labelled flood records exist to train or test a model |
| Public demonstration setup | Rehearsed locally, not deployed | Supabase and Render themselves need accounts. See [DEPLOYMENT.md](DEPLOYMENT.md) |

## Test results on this version

| Check | Result |
|---|---|
| Type check, production build | Pass |
| Unit tests | 165 passed |
| Integration tests, real PostgreSQL | 256 passed, 1 skipped |
| Browser tests: Chromium, Firefox, WebKit, phone profile | 90 passed, 10 skipped, 0 failed on the final build (11 groups, run separately) |
| Engines on real terrain and roads, worked out a second way | 37 of 37 checks passed |
| Load test, assistant questions, container and demonstration rehearsal | See [FINAL_REVIEW.md](FINAL_REVIEW.md#4-tests-and-limits) |
| Dependency audit | 0 known vulnerabilities |
| Secret scan of the changed files | None found |

Tests are never retried automatically.

**One failure seen once:** on the build before the last fix, Firefox itself crashed during the 3D twin test. The cause was not found. The same test then passed ten times in a row, run one at a time. In an earlier repeat with several copies running together, one of four failed because the test sign-in service returned an error.

**Skipped, not passed**

- One integration test needs the raw government files, which are not in the repository.
- Offline reload and the AI model are tested only in Chromium, so those tests are skipped in Firefox and WebKit.
- Two desktop-only checks are skipped on the phone profile.

**Not run for this version:** the checks on GitHub, which run only after a push. The same tests were run here under the same conditions.

## Known limits

- The local PostgreSQL server restarted once on 24 December. The cause was found and fixed; see [FINAL_REVIEW.md](FINAL_REVIEW.md#4-tests-and-limits).
- Photos are checked and stripped of location data, but not scanned for malware, and faces are not hidden.
- Seven of 16 hazards have no recorded data: coastal flooding, storm surge, lightning, landslides, urban fires, industrial emergencies and coastal erosion.
- Not tested: hours of continuous load, recovery from an outage, and a security review by outsiders.
- The audit history shows tampering but cannot prevent it by someone with full database access.

## Screenshots

All show the training copy, with made-up areas, people, incidents and stock. [SCREENS.md](SCREENS.md) shows every page in dark and light.

| | |
|---|---|
| ![1. Landing page](screenshots/00-landing.jpg) | ![2. Dashboard, light](screenshots/01-dashboard-light.jpg) |
| ![3. Map](screenshots/02-map.jpg) | ![4. Cascading analysis](screenshots/03-cascading.jpg) |
| ![5. 3D digital twin](screenshots/06-digital-twin.jpg) | ![6. Sensors and analytics](screenshots/07-sensors.jpg) |
| ![7. Citizen portal in Tamil on a phone](screenshots/08-citizen-tamil-phone.jpg) | |
