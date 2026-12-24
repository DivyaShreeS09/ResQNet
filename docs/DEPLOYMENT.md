# Public demonstration: configuration and steps

This sets up a **demonstration with made-up data only**. It is not a way to run ResQNet for real emergencies: that needs the permissions in [DATA.md](DATA.md), a legal and privacy review, and an authority that adopts it.

Nothing has been deployed. Each step below is for the project owner.

## Proposed setup

| Part | Service | Free-plan limits that matter |
|---|---|---|
| Web app and API | Render, free web service, from the [Dockerfile](../Dockerfile) and [render.yaml](../render.yaml) | Sleeps after 15 minutes without visitors; the next visit takes about a minute. 750 hours a month |
| Database and sign-in | Supabase, free project | 500 MB database. Pauses after 7 days without use; restart it from the dashboard |
| Map layers | A file attached to a GitHub release (3.4 MB) | None that matter |

Checked on 24 December 2026 from [Render's documentation](https://render.com/docs/free) and [Supabase's pricing page](https://supabase.com/pricing). Check again before you start. Render's own free database was not chosen because it is deleted after 30 days.

## What demonstration mode does

`DEMO_MODE=true` is enforced by the server, not only by the page.

- A banner that cannot be closed appears on every page: everything is made up, reports reach nobody, call 112.
- A report is refused unless the sender ticks that they understand this. Phone numbers and photos are refused. The page offers a fixed practice location instead of the visitor's own.
- People cannot create accounts on the page.
- Search engines are asked not to list the site.
- The server **refuses to start** if live sources, the ingestion login, analysis files, routing or AI are configured with it.
- SMS, push and cell broadcast stay off.
- Pages that need gauge readings, past records or analysis files say that these are not included.

[demo-setup.ts](../scripts/demo-setup.ts) copies nothing from another database and stops if the target already holds people, reports or readings.

## AI on a hosted copy

The assistant uses `qwen3:8b` through Ollama, which needs several gigabytes of memory. A free web service has far less, so AI is off. The Gemini connector would send the text of records to an outside company and depends on that company's free limits, so demonstration mode refuses it too. Everything else works without AI.

## Steps

**0. Publish the code.** Push `main`; the Blueprint deploys from it.

**1. Map file.** Create a GitHub release and attach `ResQNet-data/release/resqnet-basemap-1.0.0.tar.gz`. It holds only redistributable layers and their credits. SHA-256: `ffa84eb9e72c8ef2628efea8ee2328479bb2ac6b8f5afc4a49a1bb2d34a89f8d`

**2. Supabase.** Create a free project, then:

- Authentication settings: turn off new sign-ups.
- **API settings: turn off the Data API.** ResQNet does not use it, and leaving it on gives the internet a second way in.
- Database settings: turn on "Enforce SSL" and download the CA certificate.
- Copy the *Session pooler* address (Render cannot reach the direct IPv6 address).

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
| `BASEMAP_URL`, `BASEMAP_SHA256` | The release file's address and the checksum above |

**5. Check before sharing the address.**

- `/api/ready` answers `"ready": true`, and `/api/config/public` answers `"demo": true`.
- The banner shows on the first page, and a report without the tick is refused.
- A practice officer can sign in and sees only made-up areas.

**To undo:** suspend the Render service and delete the Supabase project. No real data is lost, because none was there.

## What was rehearsed, and what was not

On 24 December 2026, on one computer: `demo:setup` ran against Supabase's own PostgreSQL 17 image, and all table, column and function rights matched the tested local database. The production container ran in demonstration mode with 512 MB of memory and used about 39 MB. A wrong map checksum stopped the build.

**Not rehearsed**, because it needs accounts: Supabase's hosted sign-in and key address, its connection pooler, its certificate, and Render itself.

## Before any real use

Legal and privacy review (Digital Personal Data Protection Act, Disaster Management Act, map publication rules), a security review by outsiders, paid hosting with backups and monitoring, and staff who always read reports.
