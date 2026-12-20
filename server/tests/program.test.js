import test from "node:test";
import assert from "node:assert/strict";
import { emptyBook, act, settle } from "../utils/entries.js";
import { bill, allocation, overlaps } from "../utils/ledger.js";
import { operate, view, ranking } from "../utils/program.js";
const day = "2027-05-01";
const user = (id) => ({
  _id: id,
  role:
    { o: "organizer", a: "admin", other: "organizer" }[id] ??
    (id.startsWith("j") ? "judge" : "participant"),
});
const judges = ["j1", "j2", "j3"];
const slot = {
  day,
  start: "09:00",
  end: "10:00",
  venue: 1,
  version: 0,
  judges,
};
const scores = { Design: 90, Execution: 80, Impact: 70 };
function fixture() {
  const b = emptyBook(),
    festival = { firstDate: day, festivalClock: 10 },
    events = ["C", "D", "W", "Z"].map((code, j) => ({
      code,
      capacity: 4,
      format: j < 2 ? "Competition" : "Workshop",
      fee: j < 2 ? 0 : 102,
      isPublished: true,
      openingAt: 0,
      closingAt: 100,
      organizer: "o",
    }));
  const ctx = { b, festival, events };
  const run = (who, action, fields = {}) =>
    operate(
      ctx,
      user(who),
      { action, code: "C", transactionId: "test", ...fields },
      [...judges, "j4"].map(user),
    );
  const add = (
    id,
    code = "C",
    members = ["m" + id, "n" + id, "p" + id],
    confirmed = 10,
  ) => {
    const x = {
      id,
      code,
      team: id,
      captain: members[0],
      members,
      status: "Confirmed",
      confirmed,
    };
    b.entries.push(x);
    bill(
      b,
      x,
      events.find((e) => e.code === code),
      festival.festivalClock,
    );
    return x;
  };
  run("a", "venue", { name: "Hall", key: "A", seats: 20 });
  run("a", "venue", { name: "Room", key: "B", seats: 20 });
  const read = (id) => view(ctx, id && user(id));
  return { b, run, add, read, festival, events, ctx };
}
test("early discount uses confirmation, midpoint excluded, halves up and no repricing", () => {
  const { b, add, events } = fixture();
  const x = add(3, "W", ["m"], 49);
  x.time = 1;
  add(4, "W", ["n"], 50);
  events[2].fee = 1;
  bill(b, x, events[2], 60);
  assert.deepEqual(
    b.bills.map((i) => i.charge),
    [77, 102],
  );
});
test("venues, ownership, time, version and conflicts", () => {
  const { run, b, add, read } = fixture();
  assert.throws(() => run("a", "venue", { key: " a ", name: "R", seats: 20 }));
  assert.throws(() => run("a", "venue", { key: "Q", name: "R", seats: 0 }));
  assert.throws(() => run("other", "schedule", slot));
  for (const patch of [
    { start: "08:30" },
    { end: "18:30" },
    { start: "09:15" },
    { end: "09:00" },
    { day: "2027-05-04" },
    { judges: ["j1", "j1", "j3"] },
  ]) {
    assert.throws(() => run("o", "schedule", { ...slot, ...patch }));
  }
  add(5);
  run("o", "schedule", slot);
  assert.equal(b.notices.length, 3);
  assert.throws(() => run("a", "removeVenue", { id: 1 }));
  assert.throws(() =>
    run("a", "venue", { key: "A", id: 1, name: "Hall", seats: 19 }),
  );
  assert.throws(() => run("o", "schedule", { ...slot, venue: 2 }), /Stale/);
  assert.throws(() => run("o", "schedule", { ...slot, code: "W" }), /Venue/);
  assert.throws(
    () => run("o", "schedule", { ...slot, code: "D", venue: 2 }),
    /Judge/,
  );
  add(6, "W", ["n5"]);
  run("o", "schedule", {
    ...slot,
    code: "W",
    venue: 2,
    start: "10:00",
    end: "18:00",
  });
  assert.throws(
    () => run("o", "schedule", { ...slot, version: 1, end: "10:30" }),
    /Entry #5/,
  );
  assert.equal(read("o").events[0].slot.end, "10:00");
  run("o", "schedule", {
    ...slot,
    version: 1,
    day: "2027-05-03",
    end: "18:00",
  });
  assert.equal(b.notices.length, 7);
  assert.equal(read().events[0].slot.judges, undefined);
  assert.equal(read("j4").events.length, 0);
  assert.equal(overlaps(slot, { ...slot, start: "10:00" }), false);
});
test("clash blocks immediate entry but a full queue keeps the claim until a move", () => {
  const { events, b, run, add } = fixture();
  run("o", "schedule", slot);
  run("o", "schedule", { ...slot, code: "W", venue: 2 });
  add(8);
  const submit = () =>
    act(b, events, 11, [{ id: "m8", division: "B" }], user("m8"), {
      action: "submit",
      code: "W",
    });
  assert.throws(submit, /overlapping/);
  events[2].capacity = 1;
  const y = add(9, "W", ["z"]);
  const claim = submit();
  assert.equal(claim.status, "Waiting");
  y.status = "Withdrawn";
  settle(b, events, 35);
  assert.equal(claim.status, "Waiting");
  b.seq = 20;
  run("o", "schedule", { ...slot, version: 1, day: "2027-05-02" });
  assert.equal(claim.status, "Confirmed");
});
test("rejected references, pending void, verified withdrawal and cancellation top-up", () => {
  const { run, add, events, b, read } = fixture();
  const x = add(7, "W", ["m", "n"]);
  const data = { code: "W", id: 7, amount: 77, reference: " ab " };
  assert.throws(() => run("n", "pay", data));
  assert.throws(() => run("m", "pay", { ...data, amount: 1 }));
  run("m", "pay", data);
  assert.throws(() => run("m", "pay", { ...data, reference: "12" }));
  assert.throws(() => run("a", "reject", data));
  run("a", "reject", { ...data, reason: "wrong" });
  assert.throws(() => run("m", "pay", { ...data, reference: "AB" }));
  data.reference = "new";
  run("m", "pay", data);
  run("a", "verify", data);
  assert.throws(() => run("m", "pay", data));
  act(b, events, 15, [], user("m"), { ...data, action: "withdraw" });
  assert.equal(read("n").events[2].entries[0].invoice.due, 46);
  run("a", "refund", { ...data, amount: 30 });
  assert.throws(() => run("a", "refund", { ...data, amount: 17 }));
  add(8, "W", ["m"]);
  run("m", "pay", { ...data, id: 8, reference: "later" });
  b.invites.push({ code: "W", status: "Pending", to: "r" });
  run("a", "cancel", data);
  assert.equal(b.invites[0].status, "Canceled");
  assert.equal(x.status, "Withdrawn");
  assert.ok(
    b.notices.some(
      (n) =>
        n.reference === 7 &&
        n.recipient === "n" &&
        n.action.startsWith("Event canceled"),
    ),
  );
  assert.equal(b.bills[0].due, 47);
  assert.equal(b.bills[1].payments[0].status, "Void");
  assert.equal(b.bills[1].balance, 0);
  assert.throws(() => run("o", "schedule", { ...slot, code: "W" }));
  assert.throws(() =>
    run("a", "verify", { ...data, id: 8, reference: "later" }),
  );
  assert.equal(read("a").report.net, 47);
  assert.equal(read("n").events[2].entries.length, 1);
});
test("workshop settlement and attendance freeze", () => {
  const { run, festival, add } = fixture();
  add(6, "W", ["p"]);
  run("o", "schedule", { ...slot, code: "W" });
  const data = { code: "W", id: 6, member: "p", present: true };
  assert.throws(() => run("o", "open", data));
  festival.festivalClock = 100;
  run("o", "open", data);
  assert.throws(() => run("o", "mark", data), /Settle/);
  assert.throws(() => run("o", "finalize", data));
  assert.throws(() => run("a", "cancel", data));
  assert.throws(() =>
    run("o", "schedule", { ...slot, version: 1, day: "2027-05-02", code: "W" }),
  );
  run("o", "mark", { ...data, present: false });
  run("o", "finalize", data);
  assert.throws(() => run("o", "mark", data));
  assert.throws(() => run("o", "publish", data));
});
test("organizer withdrawal returns the full verified fee and voids pending payments", () => {
  const { b, run, add, events } = fixture();
  for (const id of [21, 22]) {
    const fields = { code: "W", id, amount: 77, reference: "owner" + id };
    add(id, "W", ["m" + id]);
    run("m" + id, "pay", fields);
    if (id === 21) run("a", "verify", fields);
    act(b, events, 12, [], user("o"), {
      ...fields,
      action: "withdraw",
      value: "unavailable",
    });
  }
  assert.equal(b.bills[0].due, 77);
  assert.equal(b.bills[1].payments[0].status, "Void");
  assert.equal(b.bills[1].due, 0);
});
test("cancellation releases the complete slot, promotes elsewhere and closes its own queue", () => {
  const { run, b, add, events, read } = fixture();
  events[0].capacity = 1;
  add(12);
  run("o", "schedule", slot);
  run("o", "schedule", { ...slot, code: "W", venue: 2 });
  b.entries.push(
    {
      code: "W",
      members: ["m12"],
      captain: "m12",
      id: 70,
      status: "Waiting",
      division: "B",
    },
    {
      code: "C",
      members: ["s"],
      captain: "s",
      id: 71,
      status: "Waiting",
      division: "B",
    },
  );
  settle(b, events, 11);
  assert.equal(b.entries[1].status, "Waiting");
  run("a", "cancel");
  assert.deepEqual(
    b.entries.map((x) => x.status),
    ["Withdrawn", "Confirmed", "Withdrawn"],
  );
  assert.ok(!allocation(b, "C").slot);
  assert.equal(read("j1").events.length, 0);
  run("o", "schedule", { ...slot, code: "D" });
  assert.equal(read("j1").events[0].code, "D");
  assert.equal(b.notices.filter((n) => n.action === "Promoted").length, 1);
});
test("verified references stay unique across events, settled bills reject payments", () => {
  const { run, add } = fixture();
  add(31, "W", ["r"]);
  add(32, "Z", ["s"]);
  add(33);
  const payment = { id: 31, code: "W", amount: 77, reference: " ref " };
  run("r", "pay", payment);
  run("a", "verify", payment);
  assert.throws(() =>
    run("s", "pay", { ...payment, id: 32, code: "Z", reference: "REF" }),
  );
  assert.throws(() =>
    run("m33", "pay", { id: 33, reference: "free", amount: 0 }),
  );
});
test("a panel can change after drafts, never after submission", () => {
  const { run, read, add, festival } = fixture();
  add(23);
  run("o", "schedule", slot);
  festival.festivalClock = 100;
  run("o", "open");
  assert.throws(() => run("j1", "draft", { id: 23, scores }));
  for (const m of ["m23", "n23", "p23"])
    run("o", "mark", { id: 23, member: m, present: true });
  run("o", "finalize");
  run("j1", "draft", { id: 23, scores });
  run("o", "schedule", { ...slot, version: 1, judges: ["j2", "j3", "j4"] });
  assert.equal(read("j1").events.length, 0);
  assert.equal(read("j4").events[0].entries[0].vote, undefined);
  assert.throws(() => run("j1", "submitScores", { id: 23, scores }));
});
test("four-person threshold includes the captain exactly once and requires eligible teams", () => {
  for (const absences of [["d"], ["c", "d"], ["a"]]) {
    const { run, festival, add, b } = fixture();
    const team = add(17, "C", ["a", "b", "c", "d"]);
    run("o", "schedule", slot);
    festival.festivalClock = 100;
    run("o", "open");
    for (const member of team.members)
      run("o", "mark", { id: 17, member, present: !absences.includes(member) });
    run("o", "finalize");
    const excluded = allocation(b, "C").attendance.excluded[17];
    if (absences.length === 1 && absences[0] === "d")
      assert.equal(excluded, undefined);
    else {
      assert.ok(excluded);
      assert.throws(() => run("o", "publish"), /eligible teams/);
    }
  }
});
test("two acceptances keep earlier certifications, notify exact recipients and retain the original deadline", () => {
  const { run, read, festival, b } = contest();
  for (const id of [8, 9])
    for (const j of judges) run(j, "submitScores", { id, scores });
  const start = b.notices.length;
  run("o", "publish");
  const recipients = () =>
    b.notices
      .slice(start)
      .map((n) => n.recipient)
      .sort();
  const both = ["m8", "m9", "n8", "n9", "p8", "p9"];
  assert.deepEqual(recipients(), both);
  const original = festival.festivalClock;
  festival.festivalClock += 1000;
  for (const id of [8, 9])
    run("m" + id, "appeal", { id, criterion: "Execution", reason: "review" });
  const first = {
    id: 8,
    decision: "Accept",
    version: 1,
    reason: "changed",
    certified: 1,
  };
  const offset = b.notices.length;
  run("a", "rule", first);
  assert.deepEqual(
    b.notices
      .slice(offset)
      .map((n) => n.recipient)
      .sort(),
    both,
  );
  assert.throws(() => run("a", "rule", first));
  festival.festivalClock = original + 43200000;
  assert.equal(read("m8").events[0].appealOpen, false);
  const second = { ...first, id: 9, version: 2, certified: 99 };
  assert.throws(() => run("a", "rule", { ...second, reason: " " }));
  assert.throws(() => run("a", "rule", { ...second, certified: 99.5 }));
  const next = b.notices.length;
  run("a", "rule", second);
  assert.deepEqual(
    b.notices
      .slice(next)
      .map((n) => n.recipient)
      .sort(),
    ["m9", "n9", "p9"],
  );
  const published = read().events[0].results;
  assert.equal(published.length, 3);
  assert.deepEqual(
    published.map((v) => v.rows.find((r) => r.id === 8).averages[1]),
    ["80.00", "1.00", "1.00"],
  );
  assert.equal(b.audit.filter((z) => z.action === "rule").length, 2);
});
function contest() {
  const f = fixture(),
    { run, festival, add } = f;
  const teams = [
    add(8),
    add(9),
    add(10),
    add(11, "C", ["k", "l", "m", "n", "p"]),
  ];
  run("o", "schedule", slot);
  festival.festivalClock = 100;
  run("o", "open");
  for (const t of teams)
    for (const member of t.members)
      run("o", "mark", {
        id: t.id,
        member,
        present: !["m10", "n", "p"].includes(member),
      });
  run("o", "finalize");
  return f;
}
test("eligibility, privacy, panel freeze, incomplete drafts, submission revisions and immutable results", () => {
  const { run, read, b } = contest();
  const p = allocation(b, "C");
  assert.match(p.attendance.excluded[10], /Captain/);
  assert.match(p.attendance.excluded[11], /4 present/);
  assert.equal(read("j2").events[0].entries.length, 2);
  assert.throws(() => run("j1", "draft", { id: 10, scores }));
  for (const Design of [-1, 101, 0.5, "1"])
    assert.throws(() => run("j1", "draft", { id: 8, scores: { Design } }));
  assert.throws(() =>
    run("j1", "submitScores", { id: 8, scores: { Design: 10 } }),
  );
  run("j1", "submitScores", { id: 8, scores: { ...scores, Design: 0 } });
  assert.throws(() =>
    run("o", "schedule", { ...slot, version: 1, judges: ["j2", "j3", "j4"] }),
  );
  assert.equal(read("j2").events[0].entries[0].vote, undefined);
  assert.equal(read("o").events[0].entries[0].vote, undefined);
  assert.throws(() => run("o", "publish"));
  for (const id of [8, 9])
    for (const j of judges) run(j, "submitScores", { id, scores });
  run("j1", "draft", { id: 8, scores: { Design: 1 } });
  assert.equal(p.votes[0].history.length, 2);
  assert.throws(() => run("other", "publish"));
  run("o", "publish");
  assert.equal(p.results[0].rows[0].score, "81.00");
  assert.equal(p.results[0].rows[0].id, 8);
  assert.throws(() => run("j1", "submitScores", { id: 8, scores }));
  assert.throws(() => run("o", "publish"));
});
test("appeal deadline, stale review, certified replacement and rejection", () => {
  const { run, festival, b } = contest();
  for (const id of [8, 9])
    for (const j of judges) run(j, "submitScores", { id, scores });
  run("o", "publish");
  const p = allocation(b, "C"),
    first = structuredClone(p.results[0]);
  const data = { criterion: "Impact", reason: "check", id: 8 };
  assert.throws(() => run("n8", "appeal", data));
  run("m8", "appeal", data);
  assert.throws(() => run("m8", "appeal", data));
  festival.festivalClock += 43200000;
  assert.throws(() => run("m9", "appeal", { ...data, id: 9 }));
  festival.festivalClock--;
  run("m9", "appeal", { ...data, id: 9 });
  festival.festivalClock += 100;
  const ruling = { ...data, version: 1, decision: "Accept", certified: 70 };
  assert.throws(() => run("a", "rule", ruling));
  run("a", "rule", { ...ruling, certified: 0 });
  assert.equal(p.results[1].rows[0].id, 9);
  assert.deepEqual(p.results[0], first);
  assert.throws(
    () => run("a", "rule", { ...ruling, id: 9, decision: "Reject" }),
    /Ranking changed/,
  );
  run("a", "rule", { ...ruling, id: 9, version: 2, decision: "Reject" });
  assert.equal(p.results.length, 2);
  assert.equal(p.votes[0].history[0].scores.Impact, 70);
});
test("rank on exact sums then Execution and entry order", () => {
  const votes = [1, 2, 3].flatMap((id) =>
    judges.map((j, n) => ({
      id,
      history: [
        {
          scores: {
            Design: id === 1 ? 4 : 0,
            Execution: id === 1 ? 0 : 9,
            Impact: n === 1 ? 1 : 0,
          },
        },
      ],
    })),
  );
  const rows = ranking(
    { votes, appeals: [] },
    [{ id: 1 }, { id: 2 }, { id: 3 }],
    [],
  );
  assert.deepEqual(
    rows.map((x) => x.id),
    [2, 3, 1],
  );
  assert.equal(rows[0].score, "1.92");
});
