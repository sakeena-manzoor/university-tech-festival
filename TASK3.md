# P28 verification ledger
Source checked against pages 1–3 of the local CSC336_Task_3_P28.pdf.
- [x] Read specification and deployment manifests, remove assessment section
- [x] p1 program, sessions, clashes, queue, invoicing
- [x] p2 payments, withdrawals, cancellation, attendance, judges, retries
- [x] p3 evaluation history, reports, publication, appeals, audit
- [x] Role screens and API documentation
- [x] Automated checks and isolated database races
- [ ] Manual browser review and private access provisioning
- [ ] Approved commit, deployment and submission

## PDF cross-check

The table follows the requirements in the three pages in reading order. U denotes server/tests/program.test.js or entries.test.js, D denotes the isolated MongoDB/HTTP suite in server/tests/isolated-mongo.js, B denotes its Edge flows and R denotes implementation review. A row can have several checks. The final column identifies limits of those checks.

| Page | Requirement checked | Evidence and limits |
|---|---|---|
| 1 | Three public days, day and venue selection, open event, remaining places, unscheduled registration | B opens program and filters events, D registers without a slot, R day and venue combinations and detail link |
| 1 | Confirmed timetable in order, waiting and unscheduled sections | B participant workspace, R mixed-day sort and grouping |
| 1 | One invoice including earlier confirmations, strict midpoint, 25%, confirmation rather than queue time, whole rupee half-up | U midpoint, half, promotion, immutable amount. D legacy collection import and repeated operation. No production data used |
| 1 | Unique venue code and name, positive seats, workshop x1, competition x5, safe reduction | B creation, U validation and linked capacity, D unused removal. R editing an allocated event before opening |
| 1 | Owned event, one venue/day, PKT 09:00–18:00 half hours, positive duration, moves only, adjacent allowed | U invalid times, endpoints, owner, move and adjacency. B save. R old unpublish guard |
| 1 | Venue, confirmed member and judge exclusivity, useful conflict identifiers and privacy, failed moves keep original, first and moved notices, competing reservations and obsolete versions | U all resource types and notices. D two different organizers and stale move. B current allocation refresh |
| 1 | Individual or recorded captain pays full amount, free settlement, all submitted members retain access, simulated only | U amount, noncaptain, free and withdrawn. D captain. B individual |
| 1 | Conflict blocks confirmation, full queue permits conflict, settle on moves and withdrawals, descending fee then code, B/C/A FIFO, three per person, skipped claims retained | U entries and program, D allowance races |
| 2 | Admin verification/rejection, reason, one pending, normalized global references including rejection, fresh replacements, no payment after settlement | U financial lifecycle, D decision race and replay, B verification |
| 2 | Owner opens scheduled attendance only from closing, freezes slot, venue and roster, all members decided, only settled present, final immutable | U workshop and team boundaries, D mark and finalize. R all attendance button states |
| 2 | Voluntary 60% half-up or organizer 100%, void pending and balance, distinct subsequent statement | U withdrawal, replacement and pending cases. B earlier team withdrawal flow |
| 2 | Exactly three distinct organizer-selected judges, judge scope and progress, assignments frozen by first submission, workshop attendance only | U panel, reassignment and lock, D authenticated scope, B judge submission |
| 2 | Cancel published until attendance, release slot and judges, withdraw active entries, end invitations, public record, settle elsewhere, never reopen | U release, queue and invite, D public record, B cancellation. R old catalog and organizer paths |
| 2 | Full replacement entitlement for all verified including previously withdrawn, deduct installments, distinct transaction IDs, no overpayment | U top-up and limit, D concurrent refunds, B installment |
| 2 | Captain and ceiling of 75%, captain once, reasons, excluded unranked, eligible-only drafts and scores after final | U 3, 4 and 5 members, D five-person submission |
| 2 | Void outstanding and pending, distinguish verified vs pending, notify affected and changed earlier withdrawals | U both financial states. U changed entitlement recipients |
| 2 | Simultaneous capacity and balances, no repeated effects, reject mismatched transaction reuse, replay recorded response | D parallel registration, scheduling, decisions, same-key payment, refund race. No live multi-region load test |
| 3 | Whole 0–100 across three criteria, require all, own revisions, versions with author/time, drafts never displace submitted | U validation and history, B judge submits, D revisions and private draft |
| 3 | Member statement fee/discount/charge/verified/balance/entitlement/installments/due, admin ID/reference, organizer and event together, counts, receipts, paid, outstanding, net | U calculations, D scoped filters, B statement and reports |
| 3 | Three current averages, weights 45/20/35, exact total then Execution then submission order, consecutive ranks, half-up two decimals | U ties and rounding, D published values |
| 3 | Only owner publishes, all eligible fully judged, at least one, private before publication, lock first version, notify eligible, visitor version and member averages/rank/score | U incomplete and locked, D privacy, B owner publishes and visitor compares versions. U zero eligible guard |
| 3 | One ranked captain appeal per team for one criterion with grounds, first publication starts 12 festival hours exclusive end, no restart, late ruling allowed | U duplicate, noncaptain, deadline and late ruling, B captain filing |
| 3 | Admin reasons, single ruling, superseded version fails, different certified whole 0–100, preserve history, new full ranking on acceptance only, appellant and changed displays notified | U stale, unchanged, accept and reject. B certified revision. U successive acceptances and notification targeting |
| 3 | Trace allocations, payments, cancellations, rulings, event/action filter, actor or System, festival timestamp and before/after | D refund audit query and single automated invoice, R remaining event types |
| 3 | React, Express, MongoDB, backend permissions, independent refresh, API documentation, credentials kept out of repository | D and B isolated replica set, role tests, [API reference](API.md). Historical credential exposure remains |
| 3 | Deploy final commit and privately submit site, API, GitHub, commit and access including three judges | Pending approval. Existing HTTPS host checked only |

## Test and release notes

- Backend passed 37 Node test entries (including mock suites) and 13 isolated tests with BROWSER_TEST=1. Client lint and production build passed. See README for commands. The isolated runner requires mongodb-memory-server and playwright-core in TESTDIR, a working MongoDB binary and Edge for browser tests. The Windows run used a process-local runtime DLL path. It made no system installation.
- No reset or manual data rewrite. Keep MONGO_URI on a replica set and JWT_SECRET private. CLIENT_ORIGIN and PORT are optional. For Vercel or Render serving both halves, leave VITE_API_BASE_URL unset. For split hosting use the HTTPS API origin without /api and restrict CLIENT_ORIGIN to the UI origin. Vercel and Render manifests already support the existing Express app and Vite output.
- Published event metadata stays in Event. The existing Festival.book holds program, bills, notices, receipts and audit together. Every successful command compares revision and festival clock and increments revision in the same MongoDB write. A failed comparison reloads and revalidates the command. Event edits use the existing multi-document transactions. The existing singleton index and document ID address these writes. New nonunique Event and User indexes support listing. Verify index creation if autoIndex is disabled.
- Old confirmations are projected on reads and persisted on the next successful book write. The legacy collection is retained. Original Registration.createdAt is the fallback confirmation instant for pre-book entries. Verify migrated counts in staging before release.
- The singleton design serializes mutations and is bounded by MongoDB's 16 MiB document limit. Monitor BSON size and contention. Move unbounded history to transactional collections before approaching the limit. No production volume or latency benchmark was run.
- Interpretations: schedule published events only. A panel-only edit is allowed after attendance opens until a judge submits. Attendance opening is allowed at closing. Codes normalize to uppercase and venue names compare case-insensitively. Cancellation reason is optional and public. Closed dashboard totals include canceled events with distinct catalog labels. Unpaid canceled invoices remain void. Refund installments represent simulated administrative payouts.
- The existing program and workspace share the React API client. Public and personal day, venue and event selectors filter the returned lists. Use Refresh after stale review or another browser's changes.

## Safe production evaluation

Read-only preflight found six published events, two open windows and three historical confirmations across one active and two withdrawn entries. All three qualify for the original PKR 500 fee discounted to PKR 375. The withdrawn statements have no outstanding balance. The original Registration collection is empty. No clock change, existing session assignment or registration is required for release. The first successful book write materializes the projected invoices. Keep live checks read-only except separately approved account or venue provisioning. Inspect the real catalog and dashboards on HTTPS and demonstrate the full lifecycle with the disposable README demo. Its two competitions, three workshops, six participants and three judges use production application logic against a temporary replica set.

## Manual acceptance in a disposable environment

1. Set the festival date and clock. Create a workshop and a competition with an open registration window. Register individuals and teams before and at the midpoint. Inspect statements from a teammate account.
2. Add two venues. Assign three judges and schedule events. Race two organizer windows for one room. Refresh the losing window, try a participant conflict and then an adjacent slot. Check the public day and venue selectors and Inbox.
3. Reject a payment, try a case variant of its reference, then verify a new one. Withdraw, pay a partial refund, register again and cancel. Compare both statements, the public record, waiting promotions and filtered audit.
4. Advance to closing on a different competition. Mark all members and finalize. Confirm excluded teams have explanations. Save drafts, submit and revise from three separate judge logins. Publish as owner.
5. File two appeals from different captains. Accept one while another admin has the earlier ranking open. Confirm stale review fails. Refresh, decide the remaining appeal and compare all versions and notifications. Avoid moving the live festival clock for testing.

## Private submission checklist

- [x] Existing website https://university-tech-festival-drlm.vercel.app/ returned HTTP 200
- [x] Existing API base https://university-tech-festival-drlm.vercel.app/api with GET /health returning HTTP 200 and ok
- [x] Repository https://github.com/sakeena-manzoor/university-tech-festival
- [ ] Rotate previously exposed assessment credentials with owner approval. Historical Git objects remain unchanged.
- [ ] After approval, provision a new admin, organizer, participant, judge 1, judge 2 and judge 3. Keep all six logins in a private password manager. Test each sign-in on the approved build.
- [ ] Record the final commit ID after approval and commit. Use the SHA from GitHub main and compare it with the Vercel production alias after deployment.
- [ ] Confirm the exact deployment commit, deep links, health and all six accounts on HTTPS. Deliver access privately through the authorized assessment channel.

### Provisioning

Run server/scripts/provision-assessment.js with Node 24 only against the intended replica set. Set MONGO_URI in the private process environment. Pipe a JSON array from a secret manager into standard input, never through command-line arguments or a tracked file. Each object needs role, name, email and a distinct randomly generated password of at least 16 characters and at most 72 UTF-8 bytes. The participant also needs university and division A, B or C. Use exactly the six roles listed above with role strings admin, organizer, participant and judge three times. The script creates all six through the existing hashing model in one transaction, rolls back on duplicate email and prints no credentials. Only the isolated database was provisioned during development.
