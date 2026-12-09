# BackupGuard AI

BackupGuard AI is a responsive backup-monitoring dashboard with job management, log ingestion, failure-risk assessment, recommendations, SHA-256 integrity checks, and safe sample recovery tests.

## Run the dashboard

Requirements: Node.js 18 or newer. Extract the ZIP, then open PowerShell **inside the inner `industy-project-master` folder** (the folder that contains `package.json`). Running npm from the outer extraction folder causes the missing-package.json error.

```powershell
npm ci
npm start
```

Open [http://localhost:3000](http://localhost:3000). The dashboard works immediately with clearly labelled demonstration records. Jobs and local interactions are saved in browser local storage.

## Deploy the frontend to GitHub Pages

The included `.github/workflows/deploy-pages.yml` builds and deploys the React frontend whenever `main` or `master` is updated (or when manually triggered). Push this project to the `industy-project` GitHub repository, then set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The first successful workflow run publishes the site at `https://OWNER.github.io/industy-project/`.

GitHub Pages hosts only the frontend. The FastAPI backend and PostgreSQL database need a separate service. Set the deployed dashboard's API base URL to the public HTTPS backend URL in **Settings**; configure the API's `CORS_ORIGINS` to allow the Pages origin. Do not expose credentials or secrets in frontend build settings.

## Run the API

Requirements: Python 3.10+.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The API is available at [http://localhost:8000](http://localhost:8000), with interactive documentation at [http://localhost:8000/docs](http://localhost:8000/docs). The default database is SQLite in `backend/backupguard.db`; set `DATABASE_URL` to a PostgreSQL SQLAlchemy URL to use PostgreSQL. Set `CORS_ORIGINS` to a comma-separated list of permitted frontend origins.

When the dashboard detects the API, it loads persisted jobs, logs, predictions, and recommendations and uses the backend for supported actions. The dashboard summary is calculated from database job records. The API includes health, dashboard, backup-job CRUD, log upload, Random Forest prediction and evaluation metrics, recommendation/history, integrity, recovery-test, report, and system-monitoring endpoints.

The **System Monitoring** view reports live CPU, memory, disk, and network statistics for the machine running the API; it does not monitor remote backup hosts or cloud destination capacity. Readings stream over an authenticated, short-lived WebSocket ticket. Alerts are raised when CPU, memory, or monitored disk usage reaches 90%. The network panel shows host-wide throughput, not per-backup transfer rates.

By default the backend inserts demonstration backup jobs and sample activity into an empty database. These are identified in the UI as demo records. To start with an empty database instead, set `DEMO_DATA=false` before starting the API and use a new/empty database. The health endpoint reports the configured mode. Changing this setting does not remove existing sample rows.

## RPO & RTO metrics

Open **Recovery → RPO & RTO Metrics**. Start the API and sign in as an administrator to save, edit, or delete per-job recovery targets (in whole minutes). Targets are stored in the database; existing databases automatically get the new table on API startup. Do not delete your existing database to apply the update.

Actual job values stay blank because this version does not collect production backup or restore execution data. The optional sample test accepts a non-sensitive file of up to 5 MB, copies it to a temporary backup, restores it, compares the restored bytes, and records the measured local restore-and-verify duration. It removes the temporary files and labels this result separately, not as actual job RTO. The test never accesses a backup job's configured source or destination.

## Local demo accounts

The API's local demo login endpoint is `POST /api/auth/login`:

| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `BackupGuard123!` |
| Viewer | `viewer` | `Viewer123!` |

These are development-only credentials. Authentication can be required for API routes by setting `AUTH_REQUIRED=true`; deploy only with a unique, secret `JWT_SECRET`, HTTPS, managed credentials, and a production security review. Admin-only API actions reject viewer tokens.

To sign in, select **Sign in** from the dashboard's account control or open **Settings → API account**. Select **Create an account** on the sign-in page to register a username, email, and password with the API. New registrations receive viewer permissions; only an administrator can create or delete backup jobs or run admin-only verification and recovery actions. Passwords are stored as salted PBKDF2 hashes. The local demonstration dashboard remains available without signing in. Access tokens are kept in browser local storage and attached to API requests; signing out removes them.

## Prediction and data notes

The API trains a seeded, reproducible scikit-learn Random Forest from a generated demonstration history (1,400 labelled records); it is not trained on real customer backups. `/api/predictions/metrics` reports accuracy, precision, recall, F1, confusion matrix, and sample counts. Predictions and root-cause factors are estimates, not confirmed causes. Collect and validate representative, consented historical data before using this for operational decisions.

Log uploads accept UTF-8 `.log`, `.txt`, or `.csv` files up to 5 MB. Integrity checks use SHA-256. Recovery tests use an isolated temporary directory and never overwrite production files. Frontend-only file checks remain in the browser.

## Main API routes

- `GET /api/health`, `GET /api/dashboard/summary`
- `GET /api/monitoring/system`, `POST /api/monitoring/ws-ticket`, `WS /api/monitoring/ws`
- `GET/POST /api/backups`, `PUT/DELETE /api/backups/{external_id}`
- `GET /api/logs`, `POST /api/logs/upload`
- `POST /api/predictions/predict`, `GET /api/predictions/history`, `GET /api/predictions/metrics`
- `GET /api/recommendations`, `PATCH /api/recommendations/{id}`
- `POST /api/integrity/verify`, `GET /api/integrity/history`
- `POST /api/recovery/test`
- `GET /api/reports/summary`, `GET /api/storage/history`

Cloud-provider connections, remote-host agents, real backup execution, and email/Telegram notifications are not configured by this local project and are not represented as live integrations.
