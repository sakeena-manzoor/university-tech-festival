# Festival API

Production base URL https://university-tech-festival-drlm.vercel.app/api

Use JSON over HTTPS. Paths below start at `/api`. Send the sign-in token as `Authorization: Bearer <token>` on protected calls. A successful read returns 200. Creation can return 201. Failures return `{message, errors?}`. Check input on 400, sign in on 401, check role on 403 and check the resource on 404. On 409, refresh state before making a new decision. A 503 may be retried with the same transaction ID.

## Task 3

| Method and path | Access | Response |
|---|---|---|
| GET /registrations/program | Public | days, time, venues, events |
| GET /registrations/workspace | Signed in | Same envelope, scoped to role, with private fields below |
| POST /registrations/operations | Role per operation | `{"success":true,"transactionId":"<same-id>"}` |

The React program filters events by day, slot venue ID and event code locally. All dates use the stored festival clock. Instants serialize as UTC ISO strings. Session day and times are Pakistan wall times. A program event carries code, title, description, format, fee, capacity, remaining, closingAt, version, optional slot or canceled record and results. Missing slot without cancellation means unscheduled. A slot has day, start, end, venue and name. Each results version has time, version and rows with id, team, rank, score and averages in Design, Execution, Impact order. Display values are strings with two decimals. The integer sums and total are retained for exact ordering.

- Organizers receive owned events, confirmed entries with member IDs, names, captain flags and settlement status, session judges, panel lock, attendance marks, exclusions and a judge directory. Refresh workspace to retrieve the current allocation and version.
- Participants receive their own entries, captain indicator, exclusions, invoice history, appeal window state and their appeals. Group by status and slot. Waiting entries have no invoice.
- Judges receive only assigned events and eligible entries with their own vote containing optional draft and history of submitted scores, author, version and time.
- Admins receive report, statements and audit. Query with `?organizer=<user-id>&event=<code>&entry=<entry-id>&reference=<payment-reference>&action=<action>`. All filters are optional. Organizer and event combine for report and statements. Entry and reference narrow statements. Event and action narrow audit. Report fields are counts, receipts, paid, outstanding and net. Statements include id, code, confirmed, fee, rate, discount, charge, verified, balance, voided, payments, entitlement, refunds, paid and due. Each audit row carries code, action, actor, time, before and after.

### Commands

Every operation sends action and a unique transactionId of 1–100 letters, digits, underscores or hyphens. Reuse the complete same body on a lost response. Include code for every command except venue operations. Send IDs with their returned types, including string IDs on imported entries. Amounts and scores are JSON numbers. Text fields accept up to 500 characters. Charges and refunds are whole PKR.

```json
{"action":"schedule","transactionId":"unique-id-001","code":"<event-code>","version":0,"venue":1,"day":"2027-01-10","start":"09:00","end":"10:30","judges":["<judge-1>","<judge-2>","<judge-3>"]}
```

| Action | Authorized actor | Additional fields and constraints |
|---|---|---|
| venue | Admin | key, name, seats, optional id to edit. Code and name unique ignoring case. Use positive integer seats. |
| removeVenue | Admin | id of unused venue |
| schedule | Owner | version (0 initially), venue ID, day YYYY-MM-DD, start and end HH:mm. Include judges array of three distinct IDs for competitions. Resend frozen session fields for panel-only changes. |
| pay | Recorded captain or individual entrant | id, amount equal to full balance, fresh reference |
| verify / reject | Admin | id, pending reference, reason mandatory for reject |
| refund | Admin | id, amount up to due. transactionId identifies the installment. |
| cancel | Admin | Optional public reason, before attendance opens |
| open | Owner | After closing, requires allocation |
| mark | Owner | id, member ID, present boolean |
| finalize | Owner | All members decided |
| draft / submitScores | Assigned judge | id and scores object with Design, Execution and Impact integers 0–100. Partial drafts allowed. Resubmission appends a version. |
| publish | Owner | All eligible teams scored, at least one eligible |
| appeal | Ranked captain | id, criterion (Design, Execution or Impact), reason |
| rule | Admin | id, version of current ranking, decision Accept or Reject, reason, certified integer for acceptance |

## Existing API used by React

| Path | Methods and access | Request and result |
|---|---|---|
| /health | GET public | status |
| /auth/register | POST public | name, email, password, university, division → user |
| /auth/signin | POST public | email, password → token, user |
| /auth/me | GET signed in, PATCH participant | user profile, PATCH name and university → user |
| /admin/users | GET and POST admin | GET search and role → users. POST name, email, password, role organizer or judge → user |
| /festival | GET public, POST admin | festival configuration. Initialize with title, firstDate, festivalClock |
| /festival/dates, /festival/clock | PATCH admin | firstDate YYYY-MM-DD or festivalClock YYYY-MM-DDTHH:mm in PKT → festival |
| /admin/dashboard, /organizer/dashboard | GET respective role | counts and festivalClock |
| /organizer/events | GET organizer | optional search → owned events |
| /events, /events/home, /events/:code | GET public | catalog filters search, format, state, sort, page → events and pagination. Home returns summary and deadlines. Code returns event |
| /events, /events/:code | POST organizer, PATCH owner | code, title, description, format, capacity, fee, openingAt, closingAt → event. Edit permitted subset only. Use timestamps with offset. |
| /events/:code/publish, /events/:code/unpublish | POST owner | no fields → event. Allocated or canceled events cannot be unpublished. |
| /registrations/stats, /registrations/desk | GET public stats, participant or organizer desk | events with occupancy, desk adds entries, teams, invites, notices, names, teamNames, time, me |
| /registrations/me, /registrations/:code | GET and POST participant respectively | registration list or new registration. POST supports transactionId |
| /registrations/actions/apply | POST participant, owner for withdrawal | action, code, optional transactionId. create uses value as team name, invite uses email, transfer uses member ID. accept, decline, revoke use invitation id. leave and submit use code. withdraw uses entry id and owner reason in value. read uses notice id. Returns success or registration. |

Legacy clients may omit transactionId on registration endpoints. Supply it for replay guarantees. No client should send a calculated discount, entitlement, rank, role override or another author's identity.
