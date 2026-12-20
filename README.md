# University Technology Festival

**CSC336 — Web Technologies Terminal Exam | Profile P28 | Tasks 1 & 2**

A full-stack MERN application for managing a university technology festival, its events, participants, competition teams and registrations.

## Live Application

- [Production website](https://university-tech-festival-drlm.vercel.app/)
- [GitHub repository](https://github.com/sakeena-manzoor/university-tech-festival)
- Branch: `main`

## Technology Stack

- Frontend: React and Vite
- Backend: Node.js and Express
- Database: MongoDB Atlas and Mongoose
- Authentication: JSON Web Tokens (JWT)
- Deployment: Vercel (HTTPS)

## Task 1 — Festival Management

- Public home page, event catalog and event details.
- Role-based authentication with dashboards for participants, organizers and administrators, plus a judge account page.
- Administrative user management and a stored festival clock (Asia/Karachi).
- Organizer-owned event creation, editing and publication.
- Upcoming, Open and Closed registration states calculated using festival time.
- Event search, combined filters, sorting and pagination.

## Task 2 — Registration and Team Management

- Individual workshop registration and team-based competition registration.
- Competition teams, captaincy transfer, email-address-based invitations and roster management.
- Capacity, vacancies, confirmed entries, waiting-list size and personal registration allowance.
- Automatic eligible waiting-list promotion after withdrawals.
- Persistent entry and invitation history, including original team rosters and outcomes.
- In-app notifications with persistent read/unread status.
- Owner-only organizer entry management with withdrawal reasons.
- Expiration of pending invitations and waiting entries when registration closes.
- Database-backed concurrency safeguards and responsive, refresh-safe views.

### Assigned P28 Rules

| Rule | P28 configuration |
| --- | --- |
| Festival duration | 3 days |
| Workshop entry | Individual participant |
| Competition entry | Team of 3–5 accepted members, including captain |
| Event occupancy | One place per entry |
| Personal allowance | Up to 3 confirmed entries, including closed events |
| Waiting entries | Do not consume allowance |
| Division priority | B → C → A |
| Equal division | Earlier submission first, including submissions within the same minute |
| Cross-event promotion | Higher entry fee first; ties by ascending textual event code |
| Roster and captaincy | Locked while an entry is confirmed or waiting |
| Time source | Stored administrator-controlled festival clock |

Blocked waiting entries retain their original queue position. Eligible entries can be promoted without displacing existing confirmations.

## Task 3 ? Program, finance and results

Visit /program for the three-day program and publication history. Sign in and open /workspace for the participant timetable and statements, organizer sessions and attendance, judging desk or administrator operations. Judge accounts are managed under Users. Notifications remain in the participant Inbox.

See [API operations](API.md) and the [P28 verification and submission checklist](TASK3.md). Existing assessment credentials previously in documentation should be considered exposed and rotated by the account owner. Store replacement credentials outside the repository.

### Assessment and API

- Website https://university-tech-festival-drlm.vercel.app/
- API https://university-tech-festival-drlm.vercel.app/api
- Repository https://github.com/sakeena-manzoor/university-tech-festival

Use the private assessment handoff for the admin, organizer, participant and three distinct judge logins. Never paste credentials into an issue or commit. Run the disposable demo below for workflows that would otherwise require advancing the live clock.

| P28 rule | Applied behavior |
| --- | --- |
| Sessions | Three days, 09:00 to 18:00 PKT, half-hour boundaries. Adjacent sessions allowed. Reserve one seat per workshop place or five per team capacity. |
| Invoices | 25% off strictly before the registration midpoint at confirmation. Whole PKR half-up. One pending payment, globally unique references. |
| Refunds | 60% voluntary or 100% organizer withdrawal. Cancellation replaces entitlement with 100% of verified receipts less installments already paid. |
| Competition | Three distinct judges. Captain and at least 75% present rounded upward. Design 45%, Execution 20%, Impact 35%. Exact totals, then Execution, then entry order. |
| Appeals | One criterion per ranked team by its captain within 12 festival hours of first publication, exclusive end. Accepted decisions publish a complete new version. |

### Disposable instructor demo

Build the client and install the isolated test dependencies as described under Testing. In PowerShell set TESTDIR as shown there. Set P28_DEMO_PASSWORD to a fresh local-only 16 to 72 byte password via a private environment manager. Run `node server/scripts/demo.js` and open its loopback URL. The demo starts a temporary MongoDB replica set with a random JWT signing key. It ignores the configured application database. Stop with Ctrl+C. Use `node server/scripts/demo.js --check` for an automated setup check.

The local-only identifiers are admin, organizer, judge1 through judge3 and p1 through p6 followed by the domain demo.example.edu. Use the temporary local password only in this isolated process. Sign in as p1 to pay for PAY or p2 to inspect a pending payment. As organizer finalize CHECK attendance. Judges can evaluate BUILD and its owner can publish it. As admin decide the pending DESIGN appeal and compare both publications on /program. The clock starts at 11:00 PKT on January 4, 2027. Production records are never needed for this demo.

## Local Development

### 1. Clone the repository

```bash
git clone https://github.com/sakeena-manzoor/university-tech-festival.git
cd university-tech-festival
```

### 2. Install dependencies

Use Node.js 24 and npm. From the repository root, install the root, client and server dependencies using the workspace lockfile.

```bash
npm ci
```

### 3. Configure the environment

Set `MONGO_URI` and `JWT_SECRET` in `server/.env`. Use a separate development database on a MongoDB replica set such as Atlas so event transactions work. The API defaults to port 5000 and allows the local Vite origin at `http://localhost:5173`. Override `PORT` or `CLIENT_ORIGIN` if needed.

The client defaults to `http://localhost:5000` in development and the same origin in production. Set `VITE_API_BASE_URL` only when using a different API host. Never commit environment files, passwords or tokens.

### 4. Start the application

Run each command in a separate terminal from the repository root.

```bash
npm run dev --workspace=server
```

```bash
npm run dev --workspace=client
```

Open the frontend URL displayed by Vite.

## Testing

From the project root, use the existing backend test suite and frontend checks:

```bash
node --test server/tests/*.test.js
npm run lint --workspace=client
npm run build
```

For optional integration tests, run the following in PowerShell after building the client. The test starts a temporary local MongoDB replica set and downloads a MongoDB binary on first use. On Windows, the binary requires the x64 Visual C++ runtime. Omit the `BROWSER_TEST` line to skip the Edge checks.

```powershell
$env:TESTDIR = Join-Path $env:TEMP 'utf-p28-isolated'
npm.cmd install --prefix $env:TESTDIR mongodb-memory-server playwright-core --ignore-scripts
$env:BROWSER_TEST = '1'
node --test server/tests/isolated-mongo.js
```

Task 2 implementation verification included Task 1 regressions, focused registration tests, isolated database concurrency and browser integration checks. Production verification covered participant sign-in, workshop and team entries, invitations, withdrawal, notifications, and direct-link refresh.

## Security and Deployment

Vercel uses `index.js` as the Express entry point. The build in `vercel.json` writes the Vite frontend to `public/` and rewrites direct page requests to `index.html` while preserving API and asset routes.

The application uses role-based authorization and authenticated database access. Credentials and environment secrets must remain outside the repository. The production deployment must retain database connectivity during the instructor's evaluation.

## Project Purpose

Developed as part of the CSC336 Web Technologies terminal exam, profile P28. Tasks 1 and 2 are implemented in the same application and deployed through the existing Vercel project.
