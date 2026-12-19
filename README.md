# University Technology Festival · CSC336 P28

React and Vite serve a three-day festival with Express, Mongoose and JWT authentication. Public visitors can browse deadlines and filter the catalog. Participants can edit their profile, register individually for workshops and form teams of three to five for competitions. Organizers publish and manage their own events. Administrators manage users and advance the stored Pakistan clock.

## Live Demo

[Open the deployed website](https://university-tech-festival-drlm.vercel.app/)

## GitHub Repository

[ university-tech-festival ](https://github.com/sakeena-manzoor/university-tech-festival)

## Technologies Used

- **Frontend:** React.js, Vite
- **Backend:** Node.js, Express.js
- **Database:** MongoDB
- **Authentication:** JSON Web Tokens (JWT)

## Main Features

- User registration and login
- Role-based access for participants, organizers, and administrators
- Festival and event management
- Event browsing and participant registration
- Admin dashboard and user management
- Festival schedule and timing management

## Registration

Use My dashboard to find open events and check the three-entry allowance. My teams shows accepted members and pending invitations. Captains invite participants by registered email and submit the entire accepted roster. Waiting and confirmed rosters are locked. Withdraw before closing to unlock a team. Organizers must supply a reason.

My entries retains submitted rosters, captains and timestamps. Inbox records notices and read status. Organizer Entries shows queue positions and members who have reached their allowance.

A workshop participant or team uses one place. Every confirmed member uses one personal allowance, including after closing. Full events accept waiting claims. Withdrawal settles open vacancies by descending fee and ascending textual event code. Each queue follows B, C, A and then submission sequence. Blocked claims keep their position. Closing expires invitations and waiting claims at their own event boundary.

## Local development

Use Node 24, npm and a MongoDB replica set such as Atlas. Use a separate development database. From the repository root run `npm ci`. Set MONGO_URI and JWT_SECRET privately in server/.env. PORT defaults to 5000. The local Vite origin defaults to http://localhost:5173. CLIENT_ORIGIN can allow another frontend origin. Set VITE_API_BASE_URL only for a separate API host. Keep credentials and account access outside Git.

Run `npm run dev --workspace=server` and `npm run dev --workspace=client` in separate terminals. Use an authorized existing administrator account to initialize the clock and create organizers. Register participants through the public form. Publish events before opening and keep closing times before the first festival day. The clock cannot be reversed.

## Checks

Run from the repository root.

- `node --test server/tests/*.test.js` runs isolated mocks and registration rules.
- `npm run lint --workspace=client`
- `npm run build`
- `git diff --check`

For the optional real database and browser tests, build first. In PowerShell run the following commands. The test creates a temporary local replica set and never uses the application database. The first run downloads a MongoDB binary. On Windows it requires the x64 Visual C++ runtime. Omit BROWSER_TEST to skip Edge.

```powershell
$env:TESTDIR = Join-Path $env:TEMP 'utf-p28-isolated'
npm.cmd install --prefix $env:TESTDIR mongodb-memory-server playwright-core --ignore-scripts
$env:BROWSER_TEST = '1'
node --test server/tests/isolated-mongo.js
```

## Persistence and deployment

The festival document gains a private registration book and revision automatically. Each successful action conditionally replaces the book and increments the revision. Conflicts reload and retry. Clock expiry and notices share that write. Event changes use a transaction with the same revision. Old registrations are read as confirmed using their original IDs and timestamps and incorporated on the first successful registration write. Existing collections and indexes stay intact. Review any legacy individual competition registrations before rollout. The old event counter is no longer authoritative. Avoid concurrent writes from older deployments.

This design suits a small single festival. Monitor document growth against MongoDB's 16 MiB limit. Move history to transactional collections before scaling beyond that limit.

Vercel uses index.js, the existing workspace build and vercel.json SPA rewrites. Configure secrets in Vercel and use same-origin API calls. Before submitting, verify HTTPS, direct links, role access, and both event formats open on the stored clock. Submit the deployment commit and dedicated credentials privately.

## Project Purpose

This project was developed as part of the University Technology Festival coursework. It provides a web-based platform for organizing festival events and managing participant activities.
