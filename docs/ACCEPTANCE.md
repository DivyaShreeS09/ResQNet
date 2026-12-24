# Release 1.0.0: acceptance record

24 December 2026. **Accepted as a research and training release. Not accepted for real emergencies**, because of the permissions and checks listed in [DATA.md](DATA.md).

## Acceptance matrix

| Area | Status | Evidence or gap |
|---|---|---|
| Ten workspaces open for the roles allowed to see them | Met | Browser tests for five roles; screenshots below |
| Sign-in, roles, area limits | Met | Tests against the real sign-in service and real row-level security |
| Reporting without an account; offline report kept and sent later | Met | Sent only while the page is open; not encrypted on the device |
| Incident assignment and closure, stock set aside, relief-centre occupancy | Met | Two-person browser test; 12 simultaneous requests for 5 boats give exactly 5 |
| Past disasters, gauges, hazard maps, satellite studies | Met | Readings are unapproved and shown only to authorised staff |
| 3D terrain and what-if drills | Met | Chennai only; models no depth, damage or safety |
| Assistant | Partly met | First run on 30 fixed questions: 27 passed. No independent check |
| Data administration | Met | Two administrators needed for roles |
| Light and dark modes; phone, tablet and desktop | Met | No sideways scrolling on the pages tested |
| Tamil | Partly met | Every interface text has a translation, checked by a test. No native speaker has reviewed it. Names, records, sources and AI answers stay in their original language |
| Hindi | Not done | It could not be completed and checked properly in this release |
| Accessibility | Partly met | Automated checks (axe) find no violations; keyboard use tested. No test with a screen-reader user |
| Public demonstration setup | Prepared, not deployed | Rehearsed locally; hosted parts not tried. See [DEPLOYMENT.md](DEPLOYMENT.md) |
| Live alerts, weather, river levels, SMS, routing | Switched off | Need agreements and providers |
| Predictions | None | No labelled flood records exist to train or test a model |

## Test results on the release code

| Check | Result |
|---|---|
| Type check and lint (one command), production build | Pass |
| Unit tests | 124 passed |
| Integration tests, real PostgreSQL | 232 passed, 1 skipped |
| Browser tests: Chromium, Firefox, WebKit, phone profile | 68 passed, 10 skipped, 0 failed |
| Accessibility, public pages in both colour modes | 0 violations (part of the browser tests) |
| Dependency audit | 0 known vulnerabilities |
| Secret scan, release files and full history | None found |
| Production container in demonstration mode, 512 MB | Healthy; about 39 MB used |

Tests are never retried automatically. On the last full run, one WebKit step timed out while the test computer was short of memory; another did so when that group was repeated. The whole WebKit group passed once memory was freed.

**Skipped, not passed**

- One integration test needs the raw government files, which are not in the repository.
- Offline reload and the AI model are tested only in Chromium, so those tests are skipped in Firefox and WebKit.
- Two desktop-only checks are skipped on the phone profile.

**Not repeated for this release:** the load test and the 30-question assistant evaluation. The code they measure did not change.

## Known limits

- Photos are checked and stripped of location data, but not scanned for malware, and faces are not hidden.
- Seven of 16 hazards have no data: coastal flooding, storm surge, lightning, landslides, urban fires, industrial emergencies and coastal erosion.
- Not tested: hours of continuous load, recovery from an outage, and a security review by outsiders. The automated checks on GitHub have never run.
- The audit history shows tampering but cannot prevent it by someone with full database access.

## Screenshots

All show the training copy, with made-up areas, people, incidents and stock.

| | |
|---|---|
| ![1. Overview](screenshots/01-overview.png) | ![2. Map](screenshots/02-map.png) |
| ![3. Report an incident](screenshots/03-report.png) | ![4. Operations](screenshots/04-operations.png) |
| ![5. Resources and relief](screenshots/05-resources.png) | ![6. Digital twin](screenshots/06-digital-twin.png) |
| ![7. Hydrology and history](screenshots/07-history.png) | ![8. Satellite](screenshots/08-satellite.png) |
| ![9. Assistant](screenshots/09-assistant.png) | ![10. Data and administration](screenshots/10-data.png) |
