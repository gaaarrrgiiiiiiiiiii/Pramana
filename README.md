# Pramana

Pramana explores historical FIR totals in Kannada or English, maps aggregate hotspots, and shows crime totals by reporting area. PostgreSQL holds the aggregate dataset and session history. Gemini is optional for voice transcription.

[Open the live Pramana demo](https://pramana-ui.onrender.com/)

## Screenshots

![Pramana landing page](docs/screenshots/landing.png)

The Inspector dashboard shows a Bengaluru theft query, its aggregate hotspots, and the reporting-area graph.

![Pramana Inspector dashboard with case search, Bengaluru hotspots, and reporting-area graph](docs/screenshots/dashboard.png)

## Local setup

Use Python 3.12, Node.js 22, and a dedicated PostgreSQL database. Create a database named `pramana_demo` and three PostgreSQL identities. The migration identity owns the database and creates the schema. The writer and reader identities are separate, unprivileged login roles with distinct passwords. The migration grants them the required schema and object privileges.

In `backend`, copy `.env.example` to `.env`. Fill the three database URLs and assign a random signing key of at least 32 bytes. Set passwords of at least 12 characters for whichever demo accounts you want to seed. Leaving a password blank skips that account. The seed is repeatable and preserves existing passwords.

```sh
cd backend
python -m pip install -r requirements.txt
python migrations.py
python import_fir_counts.py "/path/to/FIR_Details_Data.csv"
python startup.py
```

In `frontend`, copy `.env.example` to `.env.local`, then run:

```sh
cd frontend
npm ci
npm run dev
```

Open the local site and sign in using a seeded account and the password you configured.

To offer one-click demo access, set `PRAMANA_ENABLE_DEMO_LOGIN=true` on the backend and build the frontend with `NEXT_PUBLIC_DEMO_LOGIN=true`. Use this with the isolated demo database. Visitors can select Inspector (Bengaluru), Superintendent (Bengaluru and Mysuru), or DGP (all reporting areas in the CSV). Each selection creates a one-hour account with separate chat history. Run the maintenance command to clear expired guest data.

| Account | FIR and audit scope |
| --- | --- |
| `demo_officer` | Station-only account. Area aggregates are unavailable. |
| `demo_inspector` | Bengaluru district |
| `demo_analyst` | All reporting areas in the dataset |
| `demo_dgp` | All reporting areas in the dataset and statewide audit history |

Set `PRAMANA_DEMO_DGP_PASSWORD` before running migrations to create an assigned DGP account. **Audit history** is available only to DGP accounts. One-click DGP guests see events from their own account. Assigned DGP accounts can review statewide activity and sessions, including Inspector and Superintendent sign-ins. Audit entries remain after a guest account expires and are subject to the 90-day maintenance policy. **My chats** shows only personal sessions for every role.

## Historical FIR trends

**FIR map** is the default investigation view for district-level and statewide roles. Filter by crime group, reporting area, and year, or open **Trends** for annual counts. The crime group menu comes from the CSV. To load the historical data, apply the migrations and run the importer from the backend directory with the migration connection configured.

Each supported chat search updates the hotspot map and network graph together. Historical graph edges show aggregate report totals by reporting area, including reports without map markers. Map filters update both views within the signed-in role's scope.

Ask “Show murder hotspots in 2024” or “Show all crime hotspots in 2024” in chat to apply the corresponding map filters. Asking for years outside the CSV’s coverage produces a coverage message. The map plots one-eighth-degree cells with at least ten reports with usable coordinates in the same reporting area and year. Category totals below ten per reporting area and year are omitted.

```sh
python migrations.py
python import_fir_counts.py "/path/to/FIR_Details_Data.csv"
```

The importer reads `District_Name`, `FIR_YEAR`, `CrimeGroup_Name`, and usable coordinate pairs, then replaces the summaries in one transaction. It combines City and Dist entries for Bengaluru, Mysuru, and Belagavi and keeps the other reporting-area labels from the file. The original CSV stays on the import host. Station-only accounts cannot access reporting-area totals. Keep the same PostgreSQL database across deployments to retain the imported summaries.

## Testing

```sh
cd backend
python -m pip install -r requirements-test.txt
python -m unittest discover -s tests -v
```

Set `PRAMANA_RUN_DB_TESTS=1` and use disposable database credentials and fixture passwords to run the full backend suite. The workflow provisions its own PostgreSQL instance, checks access boundaries and readiness, builds the static frontend, and runs a Chromium smoke test.

```sh
cd frontend
npm run lint
npm run build
npm run typecheck
npm run test:unit
```

To run the browser suite locally, start the FIR API with one-click demo access enabled and build the frontend with the API URL and `NEXT_PUBLIC_DEMO_LOGIN=true`. The backend integration suite seeds a disposable PostgreSQL database. Use the same test database and the configured Field Officer, Analyst and DGP fixture passwords for the browser suite. Run `npx playwright install chromium` and `npm run test:e2e`.

## Deploy on Render with Neon PostgreSQL

The [Render Blueprint](render.yaml) defines a free FastAPI web service and a static Next.js site. Use a separate Neon PostgreSQL project for the demo. A connected GitHub repository enables deployments after CI passes. If you added the Blueprint using its public repository URL, deploy the latest commit manually from each service's Render dashboard after CI passes. The free API can take about a minute to wake after inactivity.

1. Create a Neon Free project. From a trusted machine, connect as the database owner through the direct TLS endpoint. Create two ordinary login roles and set their passwords interactively with psql.

   ```sql
   CREATE ROLE pramana_writer LOGIN;
   CREATE ROLE pramana_reader LOGIN;
   \password pramana_writer
   \password pramana_reader
   ```

   Configure the connection variables in [backend/.env.example](backend/.env.example) on the import machine. Use the owner connection for `PRAMANA_DEMO_MIGRATION_URL` and the other two roles for the API DSNs. Set assigned demo passwords locally before running the migration. Use Neon TLS connection settings for all three URLs.

   ```sh
   cd backend
   python migrations.py
   python import_fir_counts.py "/path/to/FIR_Details_Data.csv"
   ```

2. Connect this repository to Render as a Blueprint. Set `PRAMANA_DEMO_DATABASE_URL` and `PRAMANA_DEMO_READER_URL` on the API. Set `PRAMANA_ALLOWED_ORIGINS` to the exact static site's HTTPS origin, with no trailing slash. Set `NEXT_PUBLIC_API_URL` on the static site to the API's HTTPS origin and rebuild after any change to it. If Render assigns different hostnames, use the assigned hosts in both variables. Render generates the signing secret. Keep the migration credential and raw CSV on the import machine.

3. Verify the API revision, database readiness, frontend routes, and CORS.

   ```sh
   python scripts/check_release.py --frontend https://FRONTEND.onrender.com --api https://API.onrender.com --revision FULL_GIT_SHA
   ```

   Sign in and confirm historical FIR search, the hotspot map and graph, saved chats, and DGP-only audit access. The Blueprint starts with guest sign-in and voice disabled. To offer public one-click access on the isolated demo, set both `PRAMANA_ENABLE_DEMO_LOGIN` and `NEXT_PUBLIC_DEMO_LOGIN` to `true` in the Blueprint and redeploy.

Use `python retention.py` from a trusted maintenance environment with the migration connection for the data-retention schedule. See the [data policy](DATA_POLICY.md), [Render Blueprint reference](https://render.com/docs/blueprint-spec), and [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app).
