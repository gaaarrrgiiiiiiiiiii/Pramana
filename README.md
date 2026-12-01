# Pramana

Pramana explores historical FIR totals in Kannada or English, maps aggregate hotspots, and shows crime totals by reporting area. PostgreSQL holds the aggregate dataset and session history. Gemini is optional for voice transcription.

## Local setup

Use Python 3.10, Node.js 22, and a dedicated PostgreSQL database. Create a database named `pramana_demo` and three PostgreSQL identities. The migration identity owns the database and creates the schema. The writer and reader identities are separate, unprivileged login roles with distinct passwords. The migration grants them the required schema and object privileges.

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

## Zoho staging and release

1. Provision a fresh, empty PostgreSQL database for staging and create separate migration, writer and reader credentials. Run the migrations and FIR aggregate import against that database from a controlled host. The serving instance needs only the writer and reader URLs and the signing key.
2. Build the AppSail Python package for the target runtime. Install dependencies during the build using `python -m pip install -r requirements.txt --target lib`. Start the packaged API with `python startup.py`. Configure the runtime database URLs, signing key, exact Slate origin in `PRAMANA_ALLOWED_ORIGINS`, and commit SHA as `PRAMANA_REVISION`. Check AppSail logs if the DB is unreachable. Enable Gemini voice only after confirming that the provider account is ready and approved for demo audio.
3. Build Slate with Node.js 22, `npm ci`, `npm run build`, output `out`, and `NEXT_PUBLIC_API_URL` set to the AppSail staging URL. Verify an authorized browser request across the two origins.
4. Verify `/health/live` and `/health/ready`, compare the returned revision to the release commit, then smoke-test sign-in, query, citations, map, graph, history and feedback. Test voice if enabled. Promote the approved build after the staging smoke passes.
5. Retain the last verified build and database snapshot. If the new release fails, route users back to that build or take the demo offline while restoring. Schedule `python retention.py` daily with a maintenance credential and monitor its exit status.

See the [demo data policy](DATA_POLICY.md), [AppSail configuration](https://docs.catalyst.zoho.com/en/serverless/help/appsail/appsail-configurations/), and [Slate Git deployment guide](https://docs.catalyst.zoho.com/en/slate/help/git-integration/deploy-from-public-repository/).
