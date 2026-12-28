# FreelanceFlow

FreelanceFlow is a full-stack project, time-tracking, and invoicing app I built for solo freelancers. It handles client management, project budgets and tasks, a live stopwatch + manual time logs, and invoice generation with printable HTML and Pro-gated PDF exports.

## Tech Stack

- **Backend:** Node.js (v22+), Express, Prisma ORM (SQLite locally via `file:./dev.db`, switchable to PostgreSQL), Zod, `bcryptjs`, `jsonwebtoken`, `pdfkit`, `helmet`, `express-rate-limit`
- **Frontend:** React 19, Vite, Tailwind CSS, React Router, Recharts, Lucide icons
- **Shared Starter Modules:** `core.cjs` (integer minor-unit half-up math), `data/seed.json` (two-tenant sample data), `templates/invoice-layout.html`

## Folder Structure

```text
freelanceflow-project-management-tool/
├── core.cjs                  # Integer half-up billing helper: (seconds * rate + 1800) / 3600
├── data/seed.json            # Sample two-tenant dataset
├── server/
│   ├── prisma/schema.prisma  # User, Client, Project, Task, TimeLog, Invoice, InvoiceLine
│   ├── prisma/seed.js        # Idempotent DB seeder (generates random one-time passwords)
│   ├── src/
│   │   ├── app.js            # Express middleware and route mounting
│   │   ├── middleware/       # JWT cookie auth and JSON error handler
│   │   ├── lib/              # Prisma client, burn-rate math, overlap checks, HTML/PDF renderers
│   │   └── routes/           # auth, clients, projects, tasks, timer, timeLogs, invoices, analytics, dashboard, demo
│   ├── tests/                # API integration tests (crm-auth, time-tracking, invoicing)
└── client/
    ├── vite.config.js        # Proxies /api to http://localhost:4000 in dev
    └── src/
        ├── components/       # Sidebar layout and GlobalTimerBar
        ├── context/          # Auth state, Free/Pro demo toggle, sample-data loader
        └── pages/            # AuthPage, DashboardPage, ClientsPage, ProjectsPage, TimeLogsPage, InvoicesPage
```

## How Key Parts Work

### Auth & Tenant Isolation
- Login and registration issue a signed JWT inside an `httpOnly`, `SameSite=Lax` cookie.
- `requireAuth` reads the token from the cookie, verifies it, and loads the user from the database on each request so plan changes take effect right away.
- Every query and mutation scopes by `ownerId: req.user.id` and checks parent ownership before creating or updating child records.
- Free accounts are capped at 2 clients inside a Prisma transaction (`POST /api/clients`). You can toggle between `FREE` and `PRO` in the UI (`POST /api/auth/upgrade-demo`) to test both the 2-client limit and Pro PDF export.

### Stopwatch Persistence & Time Logs
- Starting the timer (`POST /api/timer/start`) stores `startedAt` on the server, snapshots the client's `defaultRateMinor` and `currency`, and rejects a second concurrent timer with `409 Conflict`.
- `localStorage` (`ff_timer_cache_<userId>`) is only used as a UI fallback while syncing; on page load or tab focus, `GlobalTimerBar` fetches `GET /api/timer/active` and calculates elapsed `HH:MM:SS` from the server's `startedAt`.
- Stopping the timer (`POST /api/timer/stop`) calculates `durationSeconds` on the server from `endedAt - startedAt`.
- Manual time logs (`POST /api/time-logs`) accept either a date + duration or start/end timestamps, reject future times beyond a 5-minute clock buffer, and reject overlaps (`409`) using half-open `[startedAt, endedAt)` checks. Once billed or active, logs cannot be edited or deleted (`409`).

### Invoice Math & Idempotency
- Line totals and project burn rates call `lineAmountMinor(seconds, rateMinor)` from `core.cjs` using `BigInt` half-up arithmetic so cents never drift from floating-point rounding.
- `POST /api/invoices` requires an `idempotencyKey` (in the body or `Idempotency-Key` header). Replaying the same key returns the existing invoice instead of double-billing.
- Inside `prisma.$transaction`, the server creates the `Invoice` + immutable `InvoiceLine` rows and locks the selected logs via `updateMany` with `invoiceId: null`. Changing a client's hourly rate later does not change past logs or issued invoices.
- `GET /api/invoices/:id/html` escapes all user-entered text and prints `$0.00` demo tax. `GET /api/invoices/:id/pdf` re-checks `user.plan === 'PRO'` in the database and streams a PDF via `pdfkit`.
- `GET /api/analytics/financials` tracks `ISSUED` (outstanding) totals separately from `PAID` receipts.

## Local Setup

1. Install dependencies for both `server/` and `client/`:
   ```bash
   cd server && npm install
   cd ../client && npm install
   ```

2. Create `server/.env` (see `.env.example` at the repo root):
   ```env
   PORT=4000
   DATABASE_URL="file:./dev.db"
   JWT_SECRET="replace-with-a-local-dev-secret-at-least-16-chars"
   CLIENT_ORIGIN="http://localhost:5173"
   ```

3. Run database migrations and seed sample data:
   ```bash
   cd server
   npx prisma migrate dev
   npx prisma db seed
   ```
   You can also click **Quick Start + Load Sample Data** on the login page or **Load Sample Data** in the header once signed in to populate sample clients, projects, tasks, and an unbilled time log for your account.

4. Start the API and Vite dev server from the repo root:
   ```bash
   # Terminal 1 (API on http://localhost:4000)
   npm run dev:server

   # Terminal 2 (Frontend on http://localhost:5173)
   npm run dev:client
   ```

## Tests & Build

Run these from the repo root (`freelanceflow-project-management-tool/`):

```bash
npm test            # Starter math tests (core.cjs)
npm run validate:seed
npm run test:server # Backend integration suites (crm-auth, time-tracking, invoicing)
npm run build:client
```

## Deployment Notes

- **Database:** Change `provider` in `server/prisma/schema.prisma` to `"postgresql"`, point `DATABASE_URL` to your Postgres instance (Neon/Supabase), and run `npx prisma migrate deploy`.
- **Server:** Deploy `server/` with `PORT`, `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGIN`, and `NODE_ENV=production` (so cookies set `Secure` over HTTPS).
- **Client:** Deploy `client/` (`npm run build` -> `dist/`) with `VITE_API_URL` pointing to your backend URL and SPA fallback rewrites to `index.html`.
