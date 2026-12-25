# Hosting

The public site at [resqnet-tn.vercel.app](https://resqnet-tn.vercel.app) is a **demonstration for research and teaching**. Its people, incidents and stock are made up. Real use needs the permissions in [TECHNICAL.md](TECHNICAL.md#data-sources-terms-and-permissions), a legal and privacy review, and an authority that adopts it.

## What runs where

| Part | Service | Settings |
|---|---|---|
| Pages | Vercel, Hobby plan | [vercel.json](../vercel.json): build, security headers, and `/api` passed on to Render |
| API, agents, simulations, street routing | Render, free web service in Singapore | [render.yaml](../render.yaml), [infra/render](../infra/render): the app and Valhalla in one container |
| Database | Supabase, free project in Singapore | PostgreSQL 17 with PostGIS; the app signs in as the limited role `resqnet_api` |
| Temporary sign-in | Supabase Auth | [supabase/config.toml](../supabase/config.toml): anonymous sign-in on, e-mail sign-up off |
| Street map, road file, map archive | Supabase Storage, one public folder | Cut into parts below 50 MB by [split-file.mjs](../scripts/demo/split-file.mjs) |

**Cost: 0 a month.** No paid plan or payment card is used.

## Limits of the free plans

| Limit | What a visitor notices |
|---|---|
| Render sleeps after 15 minutes without visitors | The first page waits about a minute; it says so and opens by itself |
| Render gives 512 MB of memory and a small share of a processor | Satellite pictures and long simulations are slow |
| Render's 750 hours a month are shared by all services of the account | If they run out, the API stops until the next month; the pages still open |
| Supabase pauses a project after 7 days without use | A [check on GitHub](../.github/workflows/live-check.yml) visits twice a week |
| Supabase: 500 MB database, 1 GB files, 5 GB of downloads a month | About 200 MB and 600 MB are used. Each new build downloads about 310 MB |
| Vercel ends a long connection after a time | Live updates reconnect by themselves |

Checked in December 2026: [Render](https://render.com/docs/free), [Supabase](https://supabase.com/pricing), [Vercel](https://vercel.com/docs/limits). Free plans change, and none is meant for a disaster.

## Demonstration mode

`DEMO_MODE=true` is enforced by the server, not only by the page.

- **Roles without passwords.** A visitor picks state officer, district officer, responder, researcher or administrator. Supabase creates an anonymous identity, and the server gives it that one role, over made-up areas, for four hours.
- **Administration can only be looked at.** Every change under `/api/admin` is refused, imports included.
- **Nothing stays.** The made-up records are put back at every start, and each hour when nobody has been active for 30 minutes.
- **No personal details.** Phone numbers and photos are refused. A report is accepted only after the sender ticks that it reaches nobody.
- **It refuses to start** with gauge readings, relief centres without permission, records without an open licence, live official sources, AI, or a routing service outside its own container.
- A banner on every page says that all of this is made up and to call 112. Search engines are asked not to list the site.

## What works only on your own computer

| Not on the hosted site | Why |
|---|---|
| Wording and reading by the AI model; free questions to the study assistant | The model needs about 6 GB on a graphics card. Fixed rules answer instead and miss more indirect calls for help |
| River and rain gauges, and the river-gap study | The files may not be republished |
| Photos and phone numbers in reports | Closed on purpose in a public demonstration |
| Importing files, changing roles | Read-only there |
| Accounts with an e-mail address | Replaced by the temporary roles |

SMS, push messages and cell broadcast are off everywhere.

## Set it up again

You need the Supabase and Vercel command-line tools, and an account at each service.

**1. Supabase.** Create a project, then apply the sign-in settings. This also closes the automatic data API, which ResQNet does not use.

```bash
npx supabase config push --remote=<ref>
npx supabase ssl-enforcement update --enable-db-ssl-enforcement --remote=<ref> --experimental
```

**2. Database.** Use the *Session pooler* address. Keep passwords out of this folder.

```bash
export NODE_EXTRA_CA_CERTS=infra/render/supabase-ca.crt
export DATABASE_ADMIN_URL='postgresql://postgres.<ref>:<password>@<pooler host>:5432/postgres?sslmode=verify-full'
export DEMO_API_PASSWORD=<a new random value of 24 or more letters and digits>
export ALLOW_REMOTE_MIGRATIONS=yes ALLOW_REMOTE_SEED=yes
npm run demo:setup          # tables, limited role, made-up records; stops if the database is not empty
npm run demo:check          # fails if anything restricted or personal is there
npm run registry:seed       # names of the sources
SOURCE_URL=<your full local database> node scripts/demo/open-data.mjs   # open places and hazard records only
```

**3. Files.** Create a public Storage bucket. Upload the map archive made by [publishable.mjs](../scripts/science/publishable.mjs), and the parts made by `split-file.mjs` from the street map and the Valhalla tiles. Put the address and the two checksums into `render.yaml`; a build with a wrong file stops.

**4. Render.** Create the service from `render.yaml` and enter two values in its dashboard: `AUTH_PUBLIC_ANON_KEY` (public) and `DATABASE_URL` (secret, for the role `resqnet_api`). The service key of Supabase is never given to the app.

**5. Vercel.** Put the Render address into `vercel.json`, then run `npx vercel deploy --prod`.

**6. Check.** `/api/ready` answers `"ready":true`, the banner shows, each role opens only its own pages, and a report without the tick is refused.

## Looking after it

| Task | How |
|---|---|
| Health | `/api/health` (the server runs) and `/api/ready` (database and sign-in answer) |
| Backup | Not needed for the demonstration: steps 2 and 3 rebuild it, and it holds nothing real. For your own copy run `pg_dump` every night to another computer; `npm run db:backup-drill` proves that a copy can be restored |
| Go back to an earlier version | Render: *Rollback* on an earlier deploy. Vercel: *Promote* an earlier deployment |
| Change the database password | `ALTER ROLE resqnet_api PASSWORD '…'`, then update `DATABASE_URL` in Render |
| Take it down | Suspend the Render service and delete the Supabase project. No real data is lost |

## The full version

It runs on a computer you control: 16 GB of memory, 10 GB of disk, and a graphics card with 8 GB for the AI model. This is how it is used today. Without the AI it needs about 4 GB of memory.

- Never copy the full local database to a host. It holds government readings that may not be published.
- Never send visitors' questions to an AI company. They can hold names, addresses and calls for help.
- Open-Meteo is free for non-commercial use only.

## Before any real use

Legal and privacy review (Digital Personal Data Protection Act, Disaster Management Act, map publication rules), an outside security review, paid hosting with backups and monitoring, and staff who always read reports.
