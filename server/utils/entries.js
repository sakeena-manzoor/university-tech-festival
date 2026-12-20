import { allocation, clash, bill, revoke, audit } from "./ledger.js";
export const emptyBook = () => ({
  seq: 0,
  entries: [],
  teams: [],
  invites: [],
  notices: [],
});
export const active = (x) => ["Confirmed", "Waiting"].includes(x.status);
export const open = (e, time) =>
  e.isPublished && e.openingAt <= time && time < e.closingAt;
export const count = (b, id) =>
  b.entries.filter((x) => x.status === "Confirmed" && x.members.includes(id))
    .length;
export const blockers = (b, x) => x.members.filter((id) => count(b, id) >= 3);
export const occupied = (b, e) =>
  b.entries.filter((x) => x.code === e.code && x.status === "Confirmed").length;
const rank = (x) => "BCA".indexOf(x.division);
export const queue = (b, e) =>
  b.entries
    .filter((x) => x.code === e.code && x.status === "Waiting")
    .sort((a, z) => rank(a) - rank(z) || a.id - z.id);

export function notice(b, x, action, time, recipients = x.members) {
  for (const recipient of recipients)
    b.notices.push({
      id: ++b.seq,
      recipient,
      code: x.code,
      team: x.team,
      reference: x.id,
      action,
      time,
      read: false,
    });
}
function finish(i, status, time) {
  i.status = status;
  i.resolved = time;
}
export function expire(b, events, next) {
  for (const e of events
    .filter((e) => e.closingAt <= next)
    .sort((a, z) => a.closingAt - z.closingAt)) {
    for (const i of b.invites)
      if (i.code === e.code && i.status === "Pending")
        finish(i, "Expired", e.closingAt);
    for (const x of queue(b, e)) {
      finish(x, "Expired", e.closingAt);
      notice(b, x, "Waiting entry expired", e.closingAt);
    }
  }
}

// Each promotion only reduces eligibility, so skipped claims stay blocked throughout this pass.
export function settle(b, events, time) {
  const ordered = events
    .filter((e) => open(e, time) && !allocation(b, e.code)?.canceled)
    .sort((a, z) => z.fee - a.fee || (a.code < z.code ? -1 : 1));
  for (const e of ordered) {
    let seats = e.capacity - occupied(b, e);
    for (const x of queue(b, e)) {
      if (seats <= 0) break;
      if (blockers(b, x).length || clash(b, x)) continue;
      x.status = "Confirmed";
      x.confirmed = time;
      bill(b, x, e, time);
      audit(
        b,
        x.code,
        "promotion",
        "System",
        time,
        { id: x.id, status: "Waiting" },
        { id: x.id, status: x.status },
      );
      notice(b, x, "Promoted", time);
      seats--;
    }
  }
}
export function check(ok, message, status = 409) {
  if (!ok) throw Object.assign(new Error(message), { httpStatus: status });
}
const clean = (value) => (typeof value === "string" ? value.trim() : "");
export function act(
  b,
  events,
  time,
  people,
  user,
  { action, code, id, value },
) {
  check(
    value == null || (typeof value === "string" && value.length <= 250),
    "Use at most 250 characters.",
    400,
  );
  const me = String(user._id);
  const participant = user.role === "participant";
  check(
    participant || (action === "withdraw" && user.role === "organizer"),
    "Access denied",
    403,
  );
  if (action === "read") {
    const n = b.notices.find((n) => n.id === id && n.recipient === me);
    check(n, "Notice unavailable", 403);
    if (n.read) return false;
    n.read = true;
    return;
  }
  const e = events.find((e) => e.code === code && e.isPublished);
  check(e, "Published event not found", 404);
  check(
    !allocation(b, code)?.canceled &&
      !allocation(b, code)?.attendance &&
      open(e, time),
    "Registration is not open",
  );
  const entries = b.entries.filter((x) => x.code === code && active(x));
  if (action === "withdraw") {
    const x = entries.find((x) => x.id === id);
    check(x, "Entry is no longer active");
    check(
      participant ? x.captain === me : String(e.organizer) === me,
      "Withdrawal denied",
      403,
    );
    const reason = participant ? "" : clean(value);
    check(participant || reason, "Provide a withdrawal reason");
    finish(x, "Withdrawn", time);
    x.reason = reason;
    revoke(b, x, !participant, time, me);
    notice(b, x, reason ? "Withdrawn - " + reason : "Withdrawn", time);
    settle(b, events, time);
    return;
  }
  const teamOf = (p) =>
    b.teams.find((t) => t.code === code && t.members.includes(p));
  const pending = b.invites.filter(
    (i) => i.code === code && i.status === "Pending",
  );
  const joined = () =>
    pending
      .filter((i) => i.to === me && i.status === "Pending")
      .forEach((i) => finish(i, "Expired", time));
  const competition = e.format === "Competition";
  check(competition || action === "submit", "Workshops are individual");
  if (action === "create") {
    check(!teamOf(me), "Already on a team");
    check(clean(value), "Enter a team name");
    b.teams.push({
      id: ++b.seq,
      code,
      name: clean(value),
      captain: me,
      members: [me],
    });
    joined();
    return;
  }
  const responding = ["accept", "decline", "revoke"].includes(action);
  const invite = responding && pending.find((i) => i.id === id);
  check(!responding || invite, "Invitation unavailable");
  const t = invite ? b.teams.find((t) => t.id === invite.team) : teamOf(me);
  if (competition) {
    check(t, "Join or create a team first");
    check(
      !entries.some((x) => x.team === t.id),
      "Roster locked by active entry",
    );
    if (action === "accept" || action === "decline") {
      check(invite.to === me, "Recipient only", 403);
      if (action === "accept") {
        check(
          !teamOf(me) && t.members.length < 5,
          "Team full or already a member",
        );
        t.members.push(me);
        finish(invite, "Accepted", time);
        joined();
      } else finish(invite, "Declined", time);
      notice(b, invite, "Invitation " + invite.status, time, [t.captain]);
      return;
    }
    if (action === "leave") {
      check(t.captain !== me, "Transfer captaincy first");
      t.members = t.members.filter((p) => p !== me);
      return;
    }
    check(t.captain === me, "Captain only", 403);
    if (action === "transfer") {
      check(
        value !== me && t.members.includes(value),
        "Choose another accepted member",
      );
      t.captain = value;
      return;
    }
    if (action === "revoke") {
      finish(invite, "Revoked", time);
      notice(b, invite, "Invitation revoked", time, [invite.to]);
      return;
    }
    if (action === "invite") {
      const to = people.find((p) => p.email === clean(value).toLowerCase())?.id;
      check(
        to && !teamOf(to) && t.members.length < 5,
        "Participant unavailable or team full",
      );
      check(
        !pending.some((i) => i.team === t.id && i.to === to),
        "Already invited",
      );
      const i = {
        id: ++b.seq,
        code,
        team: t.id,
        from: me,
        to,
        time,
        status: "Pending",
      };
      b.invites.push(i);
      notice(b, i, "Invitation received", time, [to]);
      return;
    }
    check(
      t.members.length >= 3 && t.members.length <= 5,
      "Submit 3 to 5 accepted members",
    );
  }
  check(action === "submit", "Unknown action", 400);
  const members = t ? [...t.members] : [me];
  const person = (p) => people.find((u) => u.id === p);
  check(
    members.every(person) &&
      !entries.some((x) => x.members.some((p) => members.includes(p))),
    "Invalid or duplicate entry",
  );
  settle(b, events, time);
  const full = occupied(b, e) >= e.capacity;
  check(
    full || !blockers(b, { members }).length,
    "A member already holds three confirmed entries",
  );
  const x = {
    id: ++b.seq,
    code,
    members,
    captain: me,
    team: t?.id,
    division: person(me).division,
    time,
    status: full ? "Waiting" : "Confirmed",
    confirmed: full ? null : time,
  };
  check(full || !clash(b, x), "A member has an overlapping session");
  b.entries.push(x);
  audit(b, code, "entry", me, time, null, { id: x.id, status: x.status });
  bill(b, x, e, time);
  pending
    .filter((i) => i.team === t?.id)
    .forEach((i) => finish(i, "Expired", time));
  notice(b, x, x.status, time);
  return x;
}
