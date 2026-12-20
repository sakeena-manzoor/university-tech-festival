import { check, notice, settle, active, occupied } from "./entries.js";
import { allocation, clash, overlaps, audit, revoke } from "./ledger.js";
export const criteria = ["Design", "Execution", "Impact"];
const clean = (v) => (typeof v === "string" && v.length <= 500 ? v.trim() : "");
const ref = (v) => clean(v).toUpperCase();
const score = (v) => Number.isInteger(v) && v >= 0 && v <= 100;
const positive = (v) => Number.isSafeInteger(v) && v > 0;
const confirmed = (x) => x.status === "Confirmed";
export const seats = (e) => e.capacity * (e.format === "Competition" ? 5 : 1);
const days = (first) =>
  [0, 1, 2].map((n) =>
    new Date(Date.parse(first) + 86400000 * n).toISOString().slice(0, 10),
  );
const display = (n, d) => (Math.floor((n * 100 + d / 2) / d) / 100).toFixed(2);

// Integer sums keep both tie breakers exact until display.
export function ranking(p, entries, teams) {
  const rows = entries.map((x) => {
    const votes = p.votes.filter((v) => v.id === x.id && v.history.length);
    check(votes.length === 3, "Three submissions required for entry " + x.id);
    const sums = criteria.map((k) => {
      const ruling = p.appeals.find(
        (a) => a.id === x.id && a.criterion === k && a.decision === "Accept",
      );
      return ruling
        ? 3 * ruling.certified
        : votes.reduce((s, v) => s + v.history.at(-1).scores[k], 0);
    });
    const total = 45 * sums[0] + 20 * sums[1] + 35 * sums[2];
    return {
      id: x.id,
      team: teams.find((t) => t.id === x.team)?.name ?? String(x.id),
      sums,
      total,
      score: display(total, 300),
      averages: sums.map((n) => display(n, 3)),
    };
  });
  return rows
    .sort(
      (a, b) =>
        b.total - a.total ||
        b.sums[1] - a.sums[1] ||
        entries.findIndex((x) => x.id === a.id) -
          entries.findIndex((x) => x.id === b.id),
    )
    .map((r, i) => ({ ...r, rank: i + 1 }));
}
export function operate({ b, events, festival }, user, q, judges = []) {
  const me = String(user._id),
    time = festival.festivalClock;
  const { action, code, id, version, amount, transactionId } = q;
  const admin = user.role === "admin",
    participant = user.role === "participant";
  const allow = (ok) => check(ok, "Permission denied", 403);
  const reason = clean(q.reason);
  const venues = (b.venues ??= []);
  const programs = (b.program ??= []);
  if (["venue", "removeVenue"].includes(action)) {
    allow(admin);
    const v = venues.find((v) => v.id === id);
    check(id == null || v, "Venue unavailable");
    const linked = programs.filter((p) => v && p.slot?.venue === id);
    const before = structuredClone(v ?? null);
    if (action === "removeVenue") {
      check(v && !linked.length, "Choose an unused venue");
      venues.splice(venues.indexOf(v), 1);
    } else {
      const key = ref(q.key),
        name = clean(q.name);
      check(
        /^[A-Z0-9_-]{1,40}$/.test(key) && name && positive(q.seats),
        "Enter a valid venue code, name and positive seat count",
      );
      check(
        !venues.some(
          (z) => z !== v && (z.key === key || ref(z.name) === ref(name)),
        ),
        "Venue code or name already used",
      );
      check(
        linked.every(
          (p) => seats(events.find((e) => e.code === p.code)) <= q.seats,
        ),
        "Allocated event requires more seats",
      );
      const next = { key, name, seats: q.seats, id: v?.id ?? ++b.seq };
      if (v) Object.assign(v, next);
      else venues.push(next);
    }
    audit(
      b,
      null,
      action,
      me,
      time,
      before,
      action === "venue" ? (v ?? venues.at(-1)) : null,
    );
    return;
  }
  const e = events.find((e) => e.code === code);
  check(e, "Published event unavailable", 404);
  const owner = user.role === "organizer" && String(e.organizer) === me;
  const competition = e.format === "Competition";
  let p = allocation(b, code);
  if (!p) {
    p = { code, version: 0, votes: [], appeals: [], results: [] };
    programs.push(p);
  }
  const all = b.entries.filter((x) => x.code === code),
    roster = all.filter(confirmed),
    x = all.find((x) => x.id === id);
  const i = b.bills?.find((i) => i.code === code && i.id === id);
  if (["pay", "verify", "reject", "refund"].includes(action)) {
    allow(action === "pay" ? participant && x?.captain === me : admin);
    check(i, "Invoice unavailable");
    const before = structuredClone(i);
    const pending = i.payments.find((z) => z.status === "Pending");
    if (action === "refund") {
      check(
        positive(amount) && amount <= i.due,
        "Refund exceeds amount due or is invalid",
      );
      i.refunds.push({ amount, transactionId, time, actor: me });
      i.paid += amount;
      i.due -= amount;
    } else {
      check(!i.voided && i.balance > 0, "Invoice settled or void");
      const reference = ref(q.reference);
      if (action === "pay") {
        check(!pending && amount === i.balance, "Pay the full balance once");
        check(
          reference &&
            !b.bills.some((z) =>
              z.payments.some((y) => y.reference === reference),
            ),
          "Enter a fresh payment reference",
        );
        i.payments.push({
          amount,
          reference,
          time,
          status: "Pending",
          actor: me,
        });
      } else {
        check(
          pending && pending.reference === reference,
          "Refresh the pending payment",
        );
        check(action === "verify" || reason, "Explain the rejection");
        Object.assign(pending, {
          status: action === "verify" ? "Verified" : "Rejected",
          resolved: time,
          reviewer: me,
          reason,
        });
        if (action === "verify") {
          i.verified += pending.amount;
          i.balance = 0;
        }
      }
    }
    audit(b, code, action, me, time, before, i);
    notice(
      b,
      x,
      "Invoice #" + id + " · " + action + (reason ? " — " + reason : ""),
      time,
    );
    return;
  }
  check(!p.canceled, "Event canceled");
  if (action === "cancel") {
    allow(admin);
    check(!p.attendance, "Attendance has opened");
    const before = {
      slot: p.slot ?? null,
      entries: all.filter(active).map((y) => y.id),
    };
    p.canceled = {
      time,
      reason,
      venue: venues.find((v) => v.id === p.slot?.venue)?.name,
      day: p.slot?.day,
      start: p.slot?.start,
      end: p.slot?.end,
    };
    delete p.slot;
    p.version++;
    for (const y of all) {
      const old = b.bills?.find((z) => z.id === y.id);
      const notify = active(y) || old?.verified > old?.entitlement;
      if (active(y))
        Object.assign(y, {
          status: "Withdrawn",
          resolved: time,
          reason: "Event canceled",
        });
      revoke(b, y, true, time, me);
      if (notify) notice(b, y, "Event canceled · " + reason, time);
    }
    for (const a of b.invites)
      if (a.code === code && a.status === "Pending") {
        Object.assign(a, { status: "Canceled", resolved: time });
        notice(b, a, "Event canceled", time, [a.to]);
      }
    audit(b, code, action, me, time, before, p.canceled);
    settle(b, events, time);
    return;
  }
  if (action === "schedule") {
    allow(owner);
    check(
      version === p.version,
      "Stale session. Refresh the current allocation.",
    );
    const { venue, day, start, end } = q;
    const clock = (t) =>
      typeof t === "string" && /^(?:(?:09|1[0-7]):(?:00|30)|18:00)$/.test(t);
    check(
      days(festival.firstDate).includes(day) &&
        clock(start) &&
        clock(end) &&
        start < end,
      "Choose a festival day and positive half-hour range between 09:00 and 18:00 PKT",
    );
    check(
      venues.some((v) => v.id === venue && v.seats >= seats(e)),
      "Venue needs " + seats(e) + " seats",
    );
    const panel = competition ? q.judges : [];
    check(
      !competition ||
        (Array.isArray(panel) &&
          panel.length === 3 &&
          new Set(panel).size === 3 &&
          panel.every((j) => judges.some((u) => String(u._id) === j))),
      "Select three distinct judges",
    );
    const slot = { venue, day, start, end, judges: [...panel].sort() };
    const moved = ["venue", "day", "start", "end"].some(
      (k) => slot[k] !== p.slot?.[k],
    );
    check(!moved || !p.attendance, "Attendance froze this session");
    check(
      !p.votes.some((v) => v.history.length) ||
        String(slot.judges) === String(p.slot.judges),
      "Judge assignments locked",
    );
    check(
      moved || String(slot.judges) !== String(p.slot.judges),
      "Allocation unchanged",
    );
    for (const z of programs)
      if (z !== p && overlaps(slot, z.slot)) {
        const busyJudge = panel.find((j) => z.slot.judges.includes(j));
        const conflict =
          z.slot.venue === venue
            ? "Venue"
            : busyJudge
              ? "Judge " + (panel.indexOf(busyJudge) + 1)
              : "";
        check(
          !conflict,
          conflict +
            " conflict with " +
            z.code +
            " " +
            z.slot.start +
            "–" +
            z.slot.end,
        );
      }
    for (const y of roster) {
      const other = clash(b, y, slot);
      check(!other, "Entry #" + y.id + " conflicts with " + other?.code);
    }
    audit(b, code, action, me, time, p.slot ?? null, slot);
    p.slot = slot;
    p.version++;
    if (moved)
      for (const y of roster)
        notice(
          b,
          y,
          "Scheduled " +
            day +
            " " +
            start +
            "–" +
            end +
            " PKT · " +
            venues.find((v) => v.id === venue).name,
          time,
        );
    settle(b, events, time);
    return;
  }
  check(p.slot, "Schedule the event first");
  if (action === "open") {
    allow(owner);
    check(
      !p.attendance && time >= e.closingAt,
      "Registration must close before opening attendance once",
    );
    p.attendance = { marks: {}, excluded: {}, opened: time };
    return;
  }
  const a = p.attendance;
  check(a, "Attendance has not opened");
  if (["mark", "finalize"].includes(action)) {
    allow(owner);
    check(!a.final, "Attendance already finalized");
    if (action === "mark") {
      check(
        roster.includes(x) &&
          x.members.includes(q.member) &&
          typeof q.present === "boolean",
        "Invalid attendance decision",
      );
      check(!q.present || i?.balance === 0, "Settle the invoice first");
      a.marks[q.member] = q.present;
      return;
    }
    for (const y of roster) {
      check(
        y.members.every((m) => typeof a.marks[m] === "boolean"),
        "Decide attendance for every member",
      );
      const needed = Math.ceil((y.members.length * 3) / 4);
      if (competition) {
        const why = [
          !a.marks[y.captain] && "Captain absent",
          y.members.filter((m) => a.marks[m]).length < needed &&
            "Requires " + needed + " present",
        ]
          .filter(Boolean)
          .join(" · ");
        if (why) {
          a.excluded[y.id] = why;
          notice(b, y, "Excluded: " + why, time);
        }
      }
    }
    a.final = time;
    return;
  }
  check(competition && a.final, "Final competition attendance required");
  const eligible = roster.filter((y) => !a.excluded[y.id]);
  const last = p.results.at(-1);
  if (action === "draft" || action === "submitScores") {
    allow(user.role === "judge" && p.slot.judges.includes(me));
    check(!last && eligible.includes(x), "Team unavailable or results locked");
    const scores = q.scores;
    check(
      scores &&
        typeof scores === "object" &&
        !Array.isArray(scores) &&
        Object.keys(scores).every(
          (k) => criteria.includes(k) && score(scores[k]),
        ),
      "Use whole scores from 0 to 100",
    );
    let v = p.votes.find((z) => z.id === id && z.author === me);
    if (!v) {
      v = { id, author: me, history: [] };
      p.votes.push(v);
    }
    if (action === "draft") v.draft = scores;
    else {
      check(
        criteria.every((k) => score(scores[k])),
        "All criteria required",
      );
      v.history.push({
        author: me,
        time,
        scores,
        version: v.history.length + 1,
      });
      delete v.draft;
    }
    return;
  }
  if (action === "appeal") {
    allow(participant && x?.captain === me);
    const elapsed = time - p.results[0]?.time;
    check(
      last &&
        elapsed >= 0 &&
        elapsed < 43200000 &&
        last.rows.some((r) => r.id === id),
      "Appeal window closed or unranked",
    );
    check(
      reason &&
        criteria.includes(q.criterion) &&
        !p.appeals.some((z) => z.id === id || z.team === x.team),
      "One criterion and written grounds required once per team",
    );
    p.appeals.push({
      id,
      team: x.team,
      criterion: q.criterion,
      grounds: reason,
      time,
      appellant: me,
    });
    return;
  }
  let appeal;
  if (action === "rule") {
    allow(admin);
    appeal = p.appeals.find((z) => z.id === id);
    check(
      appeal &&
        !appeal.decision &&
        reason &&
        ["Accept", "Reject"].includes(q.decision),
      "Choose a pending appeal and give reasons",
    );
    check(
      last.version === version,
      "Ranking changed. Review the latest publication.",
    );
    const before = structuredClone(appeal);
    if (q.decision === "Accept") {
      check(
        score(q.certified) &&
          q.certified * 3 !==
            last.rows.find((r) => r.id === id).sums[
              criteria.indexOf(appeal.criterion)
            ],
        "Certify a different whole score from 0 to 100",
      );
      appeal.certified = q.certified;
    }
    Object.assign(appeal, {
      decision: q.decision,
      reason,
      version,
      actor: me,
      resolved: time,
    });
    audit(b, code, action, me, time, before, appeal);
    notice(b, x, "Appeal " + q.decision + " · " + reason, time, [x.captain]);
    if (q.decision === "Reject") return;
  } else {
    allow(owner && action === "publish");
    check(
      !last && eligible.length,
      "Need an unpublished competition with eligible teams",
    );
  }
  const rows = ranking(p, eligible, b.teams);
  p.results.push({ time, version: p.results.length + 1, rows });
  for (const row of rows) {
    const prev = last?.rows.find((r) => r.id === row.id);
    const y = eligible.find((z) => z.id === row.id);
    if (prev?.rank !== row.rank || prev?.score !== row.score)
      notice(
        b,
        y,
        "Results published · rank " + row.rank + " · " + row.score,
        time,
        y.members.filter((m) => m !== appeal?.appellant),
      );
  }
}

export function view({ festival, b, events }, user, query = {}, people = []) {
  const me = String(user?._id),
    role = user?.role,
    admin = role === "admin",
    owner = role === "organizer",
    judge = role === "judge",
    participant = role === "participant";
  const names = new Map(people.map((u) => [String(u._id), u.name]));
  const venues = b.venues ?? [];
  const list = [];
  for (const e of events) {
    const code = e.code,
      p = allocation(b, code) ?? {},
      s = p.slot;
    if (
      (owner && String(e.organizer) !== me) ||
      (judge && !s?.judges.includes(me))
    )
      continue;
    const slot = s && {
      ...s,
      judges: owner || admin ? s.judges : undefined,
      name: venues.find((v) => v.id === s.venue)?.name,
    };
    const item = {
      code,
      title: e.title,
      description: e.description,
      format: e.format,
      capacity: e.capacity,
      remaining: p.canceled ? 0 : e.capacity - occupied(b, e),
      fee: e.fee,
      slot,
      canceled: p.canceled,
      version: p.version ?? 0,
      results: p.results ?? [],
      closingAt: e.closingAt,
    };
    if (admin)
      Object.assign(item, {
        organizer: String(e.organizer),
        owner: names.get(String(e.organizer)),
      });
    if (participant && p.results?.length) {
      const elapsed = festival.festivalClock - p.results[0].time;
      item.appealOpen = elapsed >= 0 && elapsed < 43200000;
    }
    if (owner && s) item.panelNames = s.judges.map((id) => names.get(id));
    if (owner || admin) item.attendance = p.attendance;
    if (owner) item.panelLocked = !!p.votes?.some((v) => v.history.length);
    if (admin || participant)
      item.appeals =
        p.appeals?.filter((z) => admin || z.appellant === me) ?? [];
    if (user) {
      item.entries = [];
      for (const x of b.entries.filter((x) => x.code === code)) {
        if (
          (participant && !x.members.includes(me)) ||
          (owner && !confirmed(x))
        )
          continue;
        const excluded = p.attendance?.excluded[x.id];
        if (judge && (!p.attendance?.final || excluded || !confirmed(x)))
          continue;
        const row = {
          id: x.id,
          team: b.teams.find((t) => t.id === x.team)?.name,
          status: x.status,
          excluded,
          captain: x.captain === me,
        };
        if (owner)
          row.settled = b.bills?.find((i) => i.id === x.id)?.balance === 0;
        if (owner)
          row.members = x.members.map((id) => ({
            id,
            name: names.get(id),
            captain: id === x.captain,
          }));
        if (judge)
          row.vote = p.votes.find((v) => v.id === x.id && v.author === me);
        if (admin || participant)
          row.invoice = b.bills?.find((i) => i.id === x.id);
        item.entries.push(row);
      }
    }
    list.push(item);
  }
  const data = {
    days: days(festival.firstDate),
    time: festival.festivalClock,
    events: list,
    venues: judge ? undefined : venues,
  };
  if (owner) data.judges = people.filter((u) => u.role === "judge");
  if (admin) {
    const selected = list.filter(
      (e) =>
        (!query.organizer || query.organizer === e.organizer) &&
        (!query.event || query.event === e.code),
    );
    const entries = selected.flatMap((e) => e.entries);
    const sum = (k) => entries.reduce((n, x) => n + (x.invoice?.[k] ?? 0), 0);
    data.report = {
      counts: Object.fromEntries(
        ["Confirmed", "Waiting", "Withdrawn", "Expired"].map((k) => [
          k,
          entries.filter((x) => x.status === k).length,
        ]),
      ),
      receipts: sum("verified"),
      paid: sum("paid"),
      outstanding: sum("due"),
      net: sum("verified") - sum("paid"),
    };
    data.statements = entries
      .map((x) => x.invoice)
      .filter(
        (i) =>
          i &&
          (!query.entry || String(i.id) === query.entry) &&
          (!query.reference ||
            i.payments.some((y) => y.reference === ref(query.reference))),
      );
    data.audit = (b.audit ?? [])
      .filter(
        (z) =>
          (!query.event || query.event === z.code) &&
          (!query.action || query.action === z.action),
      )
      .reverse();
  }
  return data;
}
