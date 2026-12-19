import test from "node:test";
import assert from "node:assert/strict";
import { act, emptyBook, expire, queue, count } from "../utils/entries.js";
const people = [..."abcdefghijk"].map((id, i) => ({
  id,
  email: id + "@u.edu",
  division: "ABCBABACABC"[i],
}));
function setup() {
  const b = emptyBook();
  const events = ["T", "W", "A2", "A10", "L", "D", "E", "F", "G"].map(
    (code, i) => ({
      code,
      format: i ? "Workshop" : "Competition",
      fee: i === 1 ? 10 : 100,
      capacity: 1,
      isPublished: true,
      organizer: "org",
      openingAt: 1,
      closingAt: 10 + i,
    }),
  );
  function doIt(who, action, code = "T", value, id, time = 2) {
    return act(
      b,
      events,
      time,
      people,
      { _id: who, role: who.length > 1 ? "organizer" : "participant" },
      { action, code, value, id },
    );
  }
  function join(who, captain = "a") {
    doIt(captain, "invite", "T", " " + who.toUpperCase() + "@u.edu ");
    doIt(who, "accept", "T", null, b.invites.at(-1).id);
  }
  function team(n = 3) {
    doIt("a", "create", "T", "Alpha");
    for (const p of "bcde".slice(0, n - 1)) join(p);
  }
  return {
    b,
    events,
    doIt,
    join,
    team,
    enter: (p, c) => doIt(p, "submit", c),
    withdraw: (p, x, reason) => doIt(p, "withdraw", x.code, reason, x.id, 5),
  };
}
for (const n of [3, 4, 5])
  test("Complete roster " + n, () => {
    const { team, enter, b, withdraw, doIt } = setup();
    team(n);
    assert.throws(() => enter("b", "T"));
    if (n < 5) doIt("a", "invite", "T", "f@u.edu");
    const x = enter("a", "T");
    assert.equal(x.members.length, n);
    assert.ok(b.invites.every((i) => i.status !== "Pending"));
    for (const p of x.members) assert.equal(count(b, p), 1);
    assert.throws(() => doIt("b", "leave"));
    assert.throws(() => doIt("a", "transfer", "T", "b"));
    assert.throws(() => withdraw("b", x));
    withdraw("a", x);
    doIt("a", "transfer", "T", "b");
    doIt("a", "leave");
    assert.equal(x.captain, "a");
    assert.equal(x.members.length, n);
    assert.equal(b.notices.filter((n) => n.action === "Withdrawn").length, n);
  });
test("Size, uniqueness and invitation decisions", () => {
  const { team, enter, b, doIt, join } = setup();
  team(2);
  assert.throws(() => enter("a", "T"));
  assert.throws(() => doIt("b", "create", "T", "Other"));
  for (const action of ["decline", "revoke"]) {
    doIt("a", "invite", "T", "c@u.edu");
    const id = b.invites.at(-1).id;
    assert.throws(() => doIt("a", "invite", "T", "c@u.edu"));
    assert.throws(() => doIt("d", action, "T", null, id));
    doIt(action === "decline" ? "c" : "a", action, "T", null, id);
    const saved = structuredClone(b);
    assert.throws(() => doIt("c", "accept", "T", null, id));
    assert.deepEqual(b, saved);
  }
  doIt("a", "invite", "T", "f@u.edu");
  const id = b.invites.at(-1).id;
  for (const p of "cde") join(p);
  assert.throws(() => doIt("f", "accept", "T", null, id));
  assert.throws(() => join("g"));
});
test("Forming and joining expire other offers", () => {
  const { team, doIt, b, join } = setup();
  team();
  doIt("a", "invite", "T", "d@u.edu");
  doIt("d", "create", "T", "Delta");
  doIt("d", "invite", "T", "e@u.edu");
  join("e");
  assert.equal(b.invites.filter((i) => i.status === "Expired").length, 2);
  assert.equal(b.invites.at(-1).status, "Accepted");
});
test("B C A then FIFO, promotion identity, owner reason and exactly once", () => {
  const { b, events, enter, withdraw, doIt } = setup();
  const first = enter("e", "W");
  for (const p of "acbd") enter(p, "W");
  const q = queue(b, events[1]);
  assert.deepEqual(
    q.map((x) => x.captain),
    [..."bdca"],
  );
  assert.throws(() => withdraw("org", first, " "));
  assert.throws(() => withdraw("other", first, "reason"));
  withdraw("org", first, "Conflict");
  const promoted = b.entries.find((x) => x.id === q[0].id);
  assert.equal(promoted.time, 2);
  assert.equal(promoted.confirmed, 5);
  assert.equal(first.reason, "Conflict");
  const saved = structuredClone(b);
  assert.throws(() => withdraw("org", first, "Again"));
  assert.deepEqual(b, saved);
  assert.equal(b.notices.filter((n) => n.action === "Promoted").length, 1);
  const next = doIt("e", "submit", "W", null, null, 6);
  assert.ok(next.id > q[0].id);
  assert.equal(next.time, 6);
  const n = b.notices[0];
  doIt("e", "read", "W", null, n.id);
  assert.equal(n.read, true);
});
test("Blocked claim retains priority, fee then textual code and allowance recalculation", () => {
  const { b, enter, withdraw } = setup();
  const held = ["D", "E", "F"].map((c) => enter("b", c));
  assert.throws(() => enter("b", "G"));
  for (const code of ["W", "A2", "A10"]) {
    const x = enter("a", code);
    const waiting = enter("b", code);
    withdraw("a", x);
    assert.equal(waiting.status, "Waiting");
  }
  const other = enter("d", "W");
  assert.equal(other.status, "Confirmed");
  withdraw("d", other);
  withdraw("b", held[0]);
  assert.equal(count(b, "b"), 3);
  assert.deepEqual(
    b.entries.filter((x) => x.status === "Waiting").map((x) => x.code),
    ["W", "A2"],
  );
  withdraw("b", held[1]);
  assert.deepEqual(
    b.entries.filter((x) => x.status === "Waiting").map((x) => x.code),
    ["W"],
  );
});
test("Blocked leader bypass and closing boundaries", () => {
  const { team, b, events, enter, withdraw, doIt } = setup();
  team();
  doIt("a", "invite", "T", "k@u.edu");
  for (const c of ["D", "E", "F"]) enter("b", c);
  const first = enter("c", "W");
  const blocked = enter("b", "W");
  const later = enter("a", "W");
  withdraw("c", first);
  assert.equal(later.status, "Confirmed");
  assert.equal(blocked.status, "Waiting");
  enter("d", "A2");
  const second = enter("e", "A2");
  expire(b, events, 30);
  expire(b, events, 30);
  assert.equal(b.invites.at(-1).resolved, 10);
  assert.equal(blocked.resolved, 11);
  assert.equal(second.resolved, 12);
  assert.equal(count(b, "a"), 1);
  assert.equal(b.notices.filter((n) => n.action.includes("expired")).length, 2);
  assert.throws(() => doIt("a", "withdraw", "W", null, later.id, 11));
});
test("Waiting team lock, withdrawal, expiry and precedence", () => {
  const { team, join, doIt, enter, withdraw, events, b } = setup();
  team();
  const first = enter("a", "T");
  doIt("d", "create", "T", "Delta");
  join("e", "d");
  join("f", "d");
  const waiting = enter("d", "T");
  assert.throws(() => doIt("e", "leave"));
  withdraw("d", waiting);
  const second = enter("d", "T");
  expire(b, events, 10);
  assert.equal(first.status, "Confirmed");
  assert.equal(second.status, "Expired");
  assert.throws(() => doIt("e", "leave", "T", null, null, 10));
  const w = enter("a", "W");
  const prior = enter("b", "W");
  w.status = "Withdrawn";
  assert.equal(enter("c", "W").status, "Waiting");
  assert.equal(prior.status, "Confirmed");
});

test("Closed confirmations still block the complete roster until an open entry is withdrawn", () => {
  const { team, events, doIt, enter, withdraw, b } = setup();
  events[0].closingAt = 50;
  team();
  const held = ["D", "E", "F"].map((c) => enter("b", c));
  events.find((e) => e.code === "D").closingAt = 3;
  expire(b, events, 4);
  assert.equal(held[0].status, "Confirmed");
  assert.throws(() => doIt("a", "submit", "T", null, null, 4));
  assert.equal(count(b, "a"), 0);
  withdraw("b", held[1]);
  assert.equal(doIt("a", "submit", "T", null, null, 6).status, "Confirmed");
  assert.equal(count(b, "b"), 3);
});
test("Waiting team retains captain priority, roster and notification recipients on promotion", () => {
  const { team, b, events, doIt, join, enter, withdraw } = setup();
  team();
  const first = enter("a", "T");
  doIt("d", "create", "T", "Delta");
  join("e", "d");
  join("f", "d");
  const second = enter("d", "T");
  assert.equal(queue(b, events[0])[0].division, "B");
  assert.equal(count(b, "e"), 0);
  withdraw("a", first);
  assert.equal(second.status, "Confirmed");
  assert.deepEqual(
    b.notices.filter((n) => n.action === "Promoted").map((n) => n.recipient),
    ["d", "e", "f"],
  );
});
test("Competing invitations and notice permissions reject invalid actions without changes", () => {
  const { team, b, doIt } = setup();
  team();
  doIt("a", "invite", "T", "d@u.edu");
  const i = b.invites.at(-1);
  const saved = structuredClone(b);
  assert.throws(() => doIt("a", "invite", "T", "unknown@u.edu"));
  assert.throws(() => doIt("b", "invite", "T", "e@u.edu"));
  assert.throws(() => doIt("d", "revoke", "T", null, i.id));
  assert.throws(() => doIt("b", "read", "T", null, b.notices.at(-1).id));
  assert.throws(() => doIt("a", "leave"));
  assert.deepEqual(b, saved);
});
