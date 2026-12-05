# Dream Catcher

An Express and vanilla JavaScript dream journal using OpenAI for interpretations and MongoDB via Mongoose for persistence. Node.js **24.11.1** is required. The browser never connects directly to MongoDB.

## Local setup

1. Run `npm install`.
2. If you do not already have an environment file, run `cp .env.example .env`. Do not overwrite existing credentials.
3. Set `MONGODB_URI` and `OPENAI_API_KEY` in `.env`. Optional settings are documented in `.env.example`.
4. Run `npm run dev`, then open `http://localhost:3001` (or your configured `PORT`).

The server connects to MongoDB and creates indexes before listening. Missing variables and connection failures stop startup. Production uses `npm start`; its `--env-file-if-exists` flag allows Render environment variables without a physical `.env` file.

## MongoDB Atlas setup

1. Create an Atlas project and cluster.
2. Under Database & Network Access, create a **database user** with `readWrite` permission on `dream_catcher`. This is separate from your Atlas login.
3. Add your local public IP to the project's network access list for development and importing data.
4. Choose **Connect → Drivers → Node.js** and copy the connection URI. Substitute your database username and password; percent-encode reserved characters in credentials. Include `/dream_catcher` before the URI's query string so the application uses that database.
5. Store the complete URI only in `.env` locally and Render's environment configuration in production. Do not put it in frontend code or Git.
6. For Render, add all outbound IP ranges shown under the service's **Connect → Outbound** tab to the Atlas network access list. Avoid opening access to all IPs when these ranges suffice.

References: [Atlas driver connections](https://www.mongodb.com/docs/atlas/driver-connection/), [Render outbound IP ranges](https://render.com/docs/outbound-ip-addresses).

## Render configuration

After reviewing and pushing the changes yourself, configure the existing web service:

- Node version: `24.11.1` (preserved in `package.json`; keep any dashboard override consistent).
- Build command: `npm ci --omit=dev`.
- Start command: `npm start`.
- Environment: `MONGODB_URI`, `OPENAI_API_KEY`, `NODE_ENV=production`, and your existing optional `OPENAI_MODEL`.
- Allow Render to supply `PORT`. The server binds to `0.0.0.0`.
- Remove an obsolete `DATABASE_PATH` setting if it exists in Render. No database disk or native database build steps are needed.

Use Atlas network access as described above. Deploy manually when ready. Verify loading the journal, adding a dream, opening `GET /api/dreams/:id`, and deleting a test dream. Restart the service and confirm saved records remain. No deployment is performed by this migration.

## API and data model

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/dreams` | List dreams newest first |
| GET | `/api/dreams/:id` | Return one dream, or 404 |
| POST | `/api/dreams` | Accept `{ "dream_text": "..." }`, interpret and save; return 201 |
| DELETE | `/api/dreams/:id` | Delete one dream, or return 404 |

Responses retain `id`, `dream_text`, `interpretation`, and `created_at`. Invalid text returns 400, AI failures 503, and database failures generic 500 responses. Input must be a string containing 1–5000 characters after trimming. Request objects never become database filters.

The `Dream` model uses MongoDB's `dreams` collection. It stores text, a nullable interpretation, and a creation date. An index on `created_at` supports newest-first queries. Imported records carry a unique, sparse `legacy_id` so existing numeric public IDs remain valid. New records expose a 24-character ObjectId string as `id`; MongoDB's internal field names are omitted from API responses. Dates now serialize as explicit UTC ISO strings, which the existing frontend can parse. External clients must treat new IDs as opaque strings.

The app has no authentication or per-user isolation, as before: callers of these endpoints share the journal. This migration does not add accounts or access controls.

## Preserved data and one-time import

The original `dreams.db` remains untouched pending verification and explicit removal approval. It is no longer used by the app. A consistent backup and JSON export of its **two records** are saved locally:

- `backups/dreams-before-mongodb.db`
- `backups/dreams-before-mongodb.json`

The backup passed `PRAGMA integrity_check`. These files are excluded from Git; keep a private copy outside this working directory as well. Ignore rules do not untrack previously committed files or remove them from history.

After configuring Atlas, stop the old application from accepting writes. If records have changed since the backup, make a fresh snapshot and export using the operating system's SQLite CLI (no SQLite npm package is needed):

```sh
sqlite3 -readonly dreams.db ".backup 'backups/dreams-final.db'"
sqlite3 -readonly -json backups/dreams-final.db 'SELECT id, dream_text, interpretation, created_at FROM dreams ORDER BY id' > backups/dreams-final.json
```

Import the selected export, for example:

```sh
npm run import:dreams -- backups/dreams-before-mongodb.json
```

The importer validates the whole export before connecting, preserves text, interpretations, numeric IDs and UTC timestamps, inserts only missing legacy IDs, and compares each stored record against the export. It never overwrites conflicting records. A partial import can be rerun: already imported records are checked again. Use one source database; unrelated exports may reuse legacy IDs and conflict. Resolve conflicts manually rather than deleting records blindly.

Review imported records in Atlas and the journal, check original numeric IDs through the API, and confirm the record count before switching traffic. Do not remove the original database or backups until the migration is verified and you approve removal. The importer can restore deleted imported rows if rerun later, so use it only during migration.

## Verification

```sh
npm test
npm ci --omit=dev
npm audit --omit=dev
npm install
```

Tests use Node's built-in runner and its experimental module-mocking flag. They test model validation, public JSON, ID filters, import safety, connection error redaction, and HTTP route behavior. AI/model mocks in unit tests do **not** constitute a live Atlas integration test. No paid AI requests occur during these tests.

To rerun the opt-in live database check with your configured Atlas URI:

```sh
RUN_MONGODB_TESTS=1 node --env-file-if-exists=.env --experimental-test-module-mocks --test test/live-database.test.js
```

It creates one temporary record through the HTTP API, reconnects to confirm persistence, reads/lists/deletes that record, and cleans up. Only the AI response is stubbed; the database is real. Do not set this flag for ordinary offline unit tests.

### Migration verification results

- All 14 offline unit tests passed on Node 24.11.1.
- Clean production installation (`npm ci --omit=dev`) passed; development dependencies were restored afterward.
- Production audit: zero vulnerabilities. Full audit: two moderate development-only findings (`nodemon` and its `minimatch` dependency). No forced dependency changes were made.
- Live Atlas connection, index initialization, HTTP CRUD, and persistence after reconnect passed with a temporary record and a stubbed AI response.
- Both original dreams were imported and compared field-by-field. A second import passed without duplicating records. Originals and backups remain preserved.
- A real paid OpenAI interpretation and a Render deployment have not been tested as part of this migration.

The original database is already tracked by Git. The new ignore rules prevent adding new database files but do not remove that existing file from tracking or history. Review its removal from version control after verifying the migration; no commit or push was performed.
