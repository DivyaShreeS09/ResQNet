# Public demonstration: configuration and steps

This sets up a **demonstration with made-up data only**. It is not a way to run ResQNet for real emergencies: that needs the permissions in [DATA.md](DATA.md), a legal and privacy review, and an authority that adopts it.

Nothing has been deployed. Each step below is for the project owner.

## Proposed setup

| Part | Service | Free-plan limits that matter |
|---|---|---|
| Web app and API | Render, free web service, from the [Dockerfile](../Dockerfile) and [render.yaml](../render.yaml) | Sleeps after 15 minutes without visitors; the next visit takes about a minute. 750 hours a month |
| Database and sign-in | Supabase, free project | 500 MB database. Pauses after 7 days without use; restart it from the dashboard |
| Map layers and satellite studies | One archive (22 MB) in a public Supabase Storage bucket | 50 MB per file; 5 GB of downloads a month. It is downloaded once per build |

Checked on 24 and 25 December 2026 from [Render's documentation](https://render.com/docs/free), [Supabase's pricing page](https://supabase.com/pricing) and its [upload limits](https://supabase.com/docs/guides/storage/uploads/file-limits). Check again before you start. Render's own free database was not chosen because it is deleted after 30 days.

## What demonstration mode does

`DEMO_MODE=true` is enforced by the server, not only by the page.

- A banner that cannot be closed appears on every page: everything is made up, reports reach nobody, call 112.
- A report is refused unless the sender ticks that they understand this. Phone numbers and photos are refused. The page offers a fixed practice location instead of the visitor's own.
- People cannot create accounts on the page.
- Search engines are asked not to list the site.
- The server **refuses to start** if live sources, the ingestion login, an outside routing service or AI are configured with it, or if the analysis folder holds any file that is not on its list of publishable files.
- SMS, push and cell broadcast stay off.
- Pages that need restricted gauge readings or imported hazard records say that these are not included.

## What works on the hosted copy

| Works, with made-up people, incidents and stock | Not on the hosted copy, and why |
|---|---|
| Landing page, map, 3D view, Tamil and English, light and dark | AI writing: free questions, incident summary, report review, plans worded by the model. Needs a local Ollama |
| Cascading impact, all six disasters, compared responses, report | River and rain gauges. The files may not be republished |
| Simulation Studio and its virtual sensors | Hazard records (storm tracks, earthquakes, heat detections) and matching a storm by its wind. Not imported there |
| Routes on the stored road map | The river-gap model study. Made from the gauge files |
| Matching with past events, and the decision knowledge base | Weather, daily and Sentinel-2 pictures, street map, place search and road routing for all of Tamil Nadu. They need outside calls, about 1 GB of files and a routing program, so demonstration mode keeps them off. They work on the local copy |
| The three-agent plan, written by its fixed rules | SMS, push and cell broadcast. Off everywhere |
| Incidents, reports, fleet, inventory, shelters, hospitals, notifications in the app, roles, audit history | New accounts and photos. Closed on purpose in a public demonstration |
| Past events, satellite studies (2015 and 2019), heat and rain study, analytics | |

[demo-setup.ts](../scripts/demo-setup.ts) copies nothing from another database and stops if the target already holds people, reports or readings.

## AI on a hosted copy

The assistant uses `qwen3:8b` through Ollama, which needs several gigabytes of memory. A free web service has far less, so AI is off. The Gemini connector would send the text of records to an outside company and depends on that company's free limits, so demonstration mode refuses it too. Everything else works without AI.

## Steps

**0. Publish the code.** Push `main`; the Blueprint deploys from it.

**1. Supabase.** Create a free project, then:

- Authentication settings: turn off new sign-ups.
- **API settings: turn off the Data API.** ResQNet does not use it, and leaving it on gives the internet a second way in.
- Database settings: turn on "Enforce SSL" and download the CA certificate.
- Copy the *Session pooler* address (Render cannot reach the direct IPv6 address).

**2. Map archive.** In the same Supabase project, create a **public** Storage bucket and upload `ResQNet-data/release/resqnet-basemap-1.2.0.tar.gz`. Use its public address as `BASEMAP_URL`. SHA-256: `6e8b7344aae8ede6dbc13342e49ba0d3a0ae8099fd468afad8e363728163bb34`

It holds only redistributable layers and studies, with their credits, and was made by [publishable.mjs](../scripts/science/publishable.mjs). A file attached to a release of this repository would not work: the repository is private, so Render could not download it. Without the archive the server does not start, because `SCIENCE_DIR` in [render.yaml](../render.yaml) points into it.

**3. Prepare the database**, on your own computer. Do not write these values into a file in this repository.

```bash
export NODE_EXTRA_CA_CERTS=<path to the downloaded certificate>
export DATABASE_ADMIN_URL='postgres://postgres.<ref>:<database password>@<pooler host>:5432/postgres?sslmode=verify-full'
export DEMO_API_PASSWORD=<a new random value: 24 or more letters and digits>
export AUTH_ADMIN_URL=https://<ref>.supabase.co/auth/v1
export AUTH_SERVICE_KEY=<service key; never give this to the app>
export DEMO_ACCOUNTS_FILE=<a path outside this repository>
export ALLOW_REMOTE_MIGRATIONS=yes
npm run demo:setup
```

**4. Render.** Create a Blueprint from the repository. Add the certificate as a Secret File named `supabase-ca.crt`, and fill in:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `postgres://resqnet_api.<ref>:<DEMO_API_PASSWORD>@<pooler host>:5432/postgres?sslmode=verify-full` |
| `AUTH_ISSUER`, `AUTH_PUBLIC_URL` | `https://<ref>.supabase.co/auth/v1` |
| `AUTH_JWKS_URL` | `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` |
| `AUTH_PUBLIC_ANON_KEY` | The public key (safe to show) |
| `BASEMAP_URL`, `BASEMAP_SHA256` | The archive's public address and the checksum above |

**5. Check before sharing the address.**

- `/api/ready` answers `"ready": true`, and `/api/config/public` answers `"demo": true`.
- The banner shows on the first page, and a report without the tick is refused.
- A practice officer can sign in and sees only made-up areas.

**To undo:** suspend the Render service and delete the Supabase project. No real data is lost, because none was there.

## What was rehearsed, and what was not

On 24 December 2026, on one computer: `demo:setup` ran against Supabase's own PostgreSQL 17 image, and all table, column and function rights matched the tested local database. A wrong map checksum stopped the build.

On 25 December, for the restored version: the production container was built with the new archive and started in demonstration mode against a new, separate database and sign-in service. With 512 MB of memory it used about 58 MB. All pages opened without errors for a state officer and an administrator. Matching, the three agents, routing, cascades, Simulation Studio and the satellite studies answered. A report without the tick and a new sign-up were refused.

**Not rehearsed**, because it needs accounts: Supabase's hosted sign-in and key address, its connection pooler, its certificate, and Render itself.

## Before any real use

Legal and privacy review (Digital Personal Data Protection Act, Disaster Management Act, map publication rules), a security review by outsiders, paid hosting with backups and monitoring, and staff who always read reports.
