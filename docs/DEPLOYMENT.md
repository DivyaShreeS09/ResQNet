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
- The server **refuses to start** if live sources, the ingestion login, an outside routing service or AI are configured with it, if the analysis folder holds any file that is not on its list of publishable files, or if the database holds gauge readings, relief centres without permission or records without an open licence.
- SMS, push and cell broadcast stay off.
- Importing datasets is refused.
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

The staff pages in this table need a sign-in. **The demonstration database holds no accounts.** As it stands, visitors can use the public pages: landing page, map, 3D view, routes, reporting (with the tick), centres, settings, both languages. To show the staff pages to people you invite, add practice accounts in step 3.

## The demonstration database

It is separate from every other copy and was built from an empty database in its own container. [demo-setup.ts](../scripts/demo-setup.ts) copies nothing from another database and stops if the target already holds people, reports or readings. At the end [demo-check.ts](../scripts/demo-check.ts) reads every table and every text, and fails if it finds a table that is not on its list, a record not marked as made up, an account, an e-mail address, a telephone number, a password or a key.

| Result on 26 December 2026 | |
|---|---|
| Tables checked | 47 |
| Holds | 40 made-up or publicly cited records, and the role rules of the app ([list](DATA.md#what-the-public-demonstration-holds)) |
| Accounts, contact details, government readings, keys | None |
| Copy ready to load | `ResQNet-data/public-demo/resqnet-public-demo.dump` (0.3 MB, outside this repository), with its checksum and contents beside it |

The app was started against it in demonstration mode: it answered, showed only the made-up areas, and refused reports without the tick.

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
export ALLOW_REMOTE_MIGRATIONS=yes
npm run demo:setup
```

This makes no accounts. Only if you want invited people to see the staff pages, also set these three before `demo:setup`; the password is written to the file you name and nowhere else:

```bash
export AUTH_ADMIN_URL=https://<ref>.supabase.co/auth/v1
export AUTH_SERVICE_KEY=<service key; never give this to the app>
export DEMO_ACCOUNTS_FILE=<a path outside this repository>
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
- `DATABASE_ADMIN_URL=… npm run demo:check` passes (add `-- --accounts` if you made practice accounts).
- If you made practice accounts, an officer can sign in and sees only made-up areas.

**To undo:** suspend the Render service and delete the Supabase project. No real data is lost, because none was there.

## What was rehearsed, and what was not

On 24 December 2026, on one computer: `demo:setup` ran against Supabase's own PostgreSQL 17 image, and all table, column and function rights matched the tested local database. A wrong map checksum stopped the build.

On 25 December, for the restored version: the production container was built with the new archive and started in demonstration mode against a new, separate database and sign-in service. With 512 MB of memory it used about 58 MB. All pages opened without errors for a state officer and an administrator. Matching, the three agents, routing, cascades, Simulation Studio and the satellite studies answered. A report without the tick and a new sign-up were refused.

**Not rehearsed**, because it needs accounts: Supabase's hosted sign-in and key address, its connection pooler, its certificate, and Render itself.

## The full version, without paying

The full version adds the street map of Tamil Nadu, address search, routes on all streets, weather, satellite pictures and the AI reader. Measured on the practice copy:

| Part | Size on disk | Memory in use |
|---|---|---|
| App | small | about 0.1 GB, up to 0.3 GB with 50 users at once |
| Database (map places 140 MB, hazard records 23 MB, gauge readings 63 MB) | 0.3 GB | up to 1.4 GB |
| Street map file | 0.44 GB | read in pieces |
| Route engine and its road file | 0.76 GB | 0.1 GB, limited to 1.5 GB |
| AI model, `qwen3:8b` | about 5 GB | a graphics card with 8 GB |

| Where | What works | What to watch |
|---|---|---|
| **1. A computer you control** (recommended first) | Everything, including the AI. Government readings may stay here for signed-in staff | You look after power, updates and backups. This is how it runs today |
| **2. One free Oracle Cloud machine** (2 processors, 12 GB, Arm) | Everything except the AI model, which is too slow without a graphics card | Oracle halved this free plan in 2026 and may take back idle machines. The route engine has not been tried on Arm |
| **3. Render, Supabase and Cloudflare R2** | The app, sign-in, address search and the street map; routes on main roads around Chennai only | Render has 512 MB of memory and sleeps after 15 minutes. Supabase holds 500 MB and pauses after a week without use. R2 is needed for the street map because Supabase accepts files up to 50 MB only, and the build needs one more step to fetch it |

Checked in December 2026: [Oracle](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm) and [the cut in 2026](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/), [Cloudflare R2](https://developers.cloudflare.com/r2/pricing) (10 GB, no charge for downloads), [Render](https://render.com/docs/free), [Supabase](https://supabase.com/pricing.md). Free plans change; none of them promises to stay up during a disaster.

**What it needs and what it costs each month.** Prices were looked up on 25 December 2026; check them again before deciding.

| Setup | Needs | Money | Is free realistic? |
|---|---|---|---|
| Demonstration with made-up records | 0.5 GB memory, database under 0.1 GB | 0 | **Yes.** Rehearsed in a container with the same 512 MB limit, where it used 58 MB. The first visitor after a pause waits while it wakes up |
| Full version on your own computer, reached only from your network | 16 GB memory, 10 GB disk, a graphics card with 8 GB for the AI | Electricity only. A computer drawing 100 W all day uses about 73 units a month | **Yes.** This is how it runs now |
| Full version without the AI, one free Oracle machine | 4 GB memory, 5 GB disk | 0 | **Perhaps.** It fits on paper, but nobody has tried it, and free machines are often unavailable |
| Full version without the AI, one small rented server with 8 GB | the same | About €9 to 10.50 before tax, by [one price comparison](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/); not confirmed on the provider's own page | No, but this is the cheapest setup without sleeping or pausing |
| Full version without the AI, managed services | 2 GB for the app, the same for the route engine, database with backups | About $75: [Render Standard](https://render.com/pricing) $25 for the app and $25 for the route engine, and [Supabase Pro](https://supabase.com/pricing) $25 | No |
| AI on a rented graphics card | 8 GB graphics memory all day | Not priced. It costs far more than everything above | No. Keep it on your own computer or use the fixed rules |

A web address of your own costs extra each year and is optional. **Nothing has been bought, and no account has been created.**

**If a part is missing, the app still works:**

| Missing | What happens |
|---|---|
| Street map file | The simpler stored map of Chennai is shown |
| Route engine | The built-in engine uses main roads around Chennai |
| AI model | Fixed rules read the question and write the answer. They miss more indirect calls for help, so the 112 line always stays on the page |
| Weather and satellite sources | The last copy is shown with its time, marked old |
| Internet on the phone | Pages, saved map areas and the checklist open; reports are kept and sent later |
| Database | Nothing is saved, and the page says so. **Free plans have no backups you can rely on:** run `pg_dump` every night to another computer |

**Three rules for any of them**

- Never send a visitor's question to an AI company. Questions can hold names, addresses and calls for help. The question reader works only with a model on the same computer.
- Never copy `resqnet_training` or `resqnet_clean_training` to a host. They hold government readings that may not be published. Start from an empty database.
- Open-Meteo is free for non-commercial use only. An official service needs an agreement or its own copy.

**Order of work, each step only after the owner approves it**

1. Push the code and wait for the checks on GitHub.
2. Publish the demonstration with the steps above. Run `node scripts/release-check.mjs` first.
3. Test sign-in, reports and the banner on the real address before sharing it.
4. Let a Tamil speaker, a screen-reader user and a security tester try it.
5. Only then plan a full version with an authority, on option 1 or on paid hosting with backups.

## Before any real use

Legal and privacy review (Digital Personal Data Protection Act, Disaster Management Act, map publication rules), a security review by outsiders, paid hosting with backups and monitoring, and staff who always read reports.
