import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import Registration from "../models/Registration.js";
import User from "../models/User.js";
import registrationRoutes from "../routes/registrationRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const users = new Map();
const events = [];
const registrations = [];
const festival = new Festival({
  title: "Test Festival",
  firstDate: "2025-03-15",
  festivalClock: "2025-03-14T16:00:00.000Z",
});

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  query.session = () => query;
  query.sort = () => query;
  query.populate = () => query;
  query.lean = async () => result;
  return query;
};

User.findById = (id) => makeQuery(users.get(String(id)));
User.find = () =>
  makeQuery(
    [...users.values()]
      .filter((u) => u.role === "participant")
      .map((u) => ({ ...u, division: "B" })),
  );
Event.find = () => makeQuery(events.filter((e) => e.isPublished));
Registration.find = () => makeQuery([]);
Festival.findOne = () => makeQuery(structuredClone(festival.toObject()));
Festival.updateOne = async (filter, update) => {
  if (filter.revision !== (festival.revision ?? null))
    return { matchedCount: 0 };
  festival.book = update.$set.book;
  festival.revision = (festival.revision ?? 0) + 1;
  return { matchedCount: 1 };
};
const occupancy = (e) =>
  festival.book?.entries.filter(
    (x) => x.code === e.code && x.status === "Confirmed",
  ).length ?? 0;
const participantOneId = new mongoose.Types.ObjectId();
const participantTwoId = new mongoose.Types.ObjectId();
const organizerId = new mongoose.Types.ObjectId();
const judgeId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();

for (const [id, role] of [
  [participantOneId, "participant"],
  [participantTwoId, "participant"],
  [organizerId, "organizer"],
  [judgeId, "judge"],
  [adminId, "admin"],
]) {
  users.set(id.toString(), { _id: id, role });
}

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256",
  });

const request = (method, path, participantId, body) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(participantId
        ? { authorization: `Bearer ${tokenFor(participantId)}` }
        : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const makeEvent = (code, options = {}) =>
  new Event({
    code,
    title: `Event ${code}`,
    description: "Test registration event",
    format: "Workshop",
    capacity: 2,
    fee: 100,
    openingAt: "2025-03-14T16:00:00.000Z",
    closingAt: "2025-03-14T18:00:00.000Z",
    organizer: organizerId,
    isPublished: true,
    ...options,
  });

const saveEvent = (event) => {
  events.push(event);
  return event;
};

const app = express();
app.use(express.json());
app.use("/api/registrations", registrationRoutes);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const baseUrl = `http://127.0.0.1:${server.address().port}/api/registrations`;

try {
  const openEvent = saveEvent(makeEvent("OPEN1"));
  const capacityEvent = saveEvent(makeEvent("CAP1", { capacity: 1 }));
  const competitionEvent = saveEvent(
    makeEvent("COMP1", { format: "Competition" }),
  );
  const privateEvent = saveEvent(makeEvent("PRIVATE1"));
  const beforeEvent = saveEvent(
    makeEvent("BEFORE1", {
      openingAt: "2025-03-14T17:00:00.000Z",
      closingAt: "2025-03-14T18:00:00.000Z",
    }),
  );
  const closedEvent = saveEvent(
    makeEvent("CLOSED1", {
      openingAt: "2025-03-14T15:00:00.000Z",
      closingAt: "2025-03-14T16:00:00.000Z",
    }),
  );
  saveEvent(makeEvent("DRAFT1", { isPublished: false }));

  const unauthenticated = await request("POST", "/OPEN1");
  assert.equal(unauthenticated.status, 401);
  console.log("PASS: registration requires authentication");

  for (const [role, id] of [
    ["organizer", organizerId],
    ["judge", judgeId],
    ["admin", adminId],
  ]) {
    const response = await request("POST", "/OPEN1", id);
    assert.equal(response.status, 403);
    console.log(`PASS: ${role} cannot register as a participant`);
  }

  const unpublished = await request("POST", "/DRAFT1", participantOneId);
  assert.equal(unpublished.status, 404);
  console.log("PASS: unpublished events cannot be registered for");

  festival.festivalClock = new Date("2025-03-14T15:59:00.000Z");
  const beforeOpening = await request("POST", "/BEFORE1", participantOneId);
  assert.equal(beforeOpening.status, 409);
  assert.equal(occupancy(beforeEvent), 0);
  console.log(
    "PASS: registration before opening is rejected using the stored clock",
  );

  festival.festivalClock = new Date("2025-03-14T16:00:00.000Z");
  const atOpening = await request("POST", "/OPEN1", participantOneId);
  assert.equal(atOpening.status, 201);
  const atOpeningBody = await atOpening.json();
  assert.equal(atOpeningBody.registration.event.code, "OPEN1");
  assert.equal(occupancy(openEvent), 1);
  console.log("PASS: registration is allowed at the opening instant");

  const duplicate = await request("POST", "/OPEN1", participantOneId);
  assert.equal(duplicate.status, 409);
  assert.equal(occupancy(openEvent), 1);
  console.log(
    "PASS: duplicate registration is rejected without incrementing capacity",
  );

  const competitionRegistration = await request(
    "POST",
    "/COMP1",
    participantOneId,
  );
  assert.equal(competitionRegistration.status, 409);
  assert.equal(occupancy(competitionEvent), 0);
  const firstCapacityEntry = await request("POST", "/CAP1", participantOneId);
  assert.equal(firstCapacityEntry.status, 201);
  const fullCapacity = await request("POST", "/CAP1", participantTwoId);
  assert.equal(fullCapacity.status, 201);
  assert.equal(occupancy(capacityEvent), 1);
  console.log("PASS: event capacity is enforced");

  festival.festivalClock = new Date("2025-03-14T16:00:00.000Z");
  const atClosing = await request("POST", "/CLOSED1", participantOneId);
  assert.equal(atClosing.status, 409);
  assert.equal(occupancy(closedEvent), 0);
  console.log("PASS: registration at or after closing is rejected");

  const privateRegistration = await request(
    "POST",
    "/PRIVATE1",
    participantTwoId,
  );
  assert.equal(privateRegistration.status, 201);

  const participantOneList = await request(
    "GET",
    "/me?participant=" + participantTwoId.toString(),
    participantOneId,
  );
  assert.equal(participantOneList.status, 200);
  const participantOneBody = await participantOneList.json();
  assert.ok(
    participantOneBody.registrations.every(
      (registration) => registration.event.code !== "PRIVATE1",
    ),
  );

  const participantTwoList = await request("GET", "/me", participantTwoId);
  assert.equal(participantTwoList.status, 200);
  const participantTwoBody = await participantTwoList.json();
  assert.deepEqual(
    participantTwoBody.registrations.map(
      (registration) => registration.event.code,
    ),
    ["PRIVATE1", "CAP1"],
  );
  console.log("PASS: participants can view only their own registrations");

  const organizerList = await request("GET", "/me", organizerId);
  assert.equal(organizerList.status, 403);
  console.log("PASS: non-participants cannot view participant registrations");

  const concurrent = saveEvent(makeEvent("RACE", { capacity: 1 }));
  const responses = await Promise.all(
    [participantOneId, participantTwoId].map((id) =>
      request("POST", "/RACE", id),
    ),
  );
  assert.deepEqual(
    responses.map((r) => r.status),
    [201, 201],
  );
  assert.equal(occupancy(concurrent), 1);
  assert.equal(
    festival.book.entries.filter(
      (x) => x.code === "RACE" && x.status === "Waiting",
    ).length,
    1,
  );
  const contenders = ["X1", "X2", "X3", "X4"].map((c) =>
    saveEvent(makeEvent(c)),
  );
  await Promise.all(
    contenders.map((e) => request("POST", "/" + e.code, participantTwoId)),
  );
  assert.equal(
    festival.book.entries.filter(
      (x) => x.captain === String(participantTwoId) && x.status === "Confirmed",
    ).length,
    3,
  );
  console.log("PASS: simultaneous capacity and allowance requests");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
