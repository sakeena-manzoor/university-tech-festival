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
  festivalClock: "2025-03-14T16:00:00.000Z"
});

const originalStartSession = mongoose.startSession;
const originalUserFindById = User.findById;
const originalEventFindOne = Event.findOne;
const originalEventFindOneAndUpdate = Event.findOneAndUpdate;
const originalRegistrationFindOne = Registration.findOne;
const originalRegistrationFind = Registration.find;
const originalRegistrationCreate = Registration.create;
const originalFestivalFindOne = Festival.findOne;

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  query.session = () => query;
  query.sort = () => query;
  query.populate = () => query;
  query.lean = async () => result;
  return query;
};

mongoose.startSession = async () => ({
  withTransaction: async (operation) => {
    const counterSnapshot = events.map((event) => [
      event,
      event.registrationCount
    ]);
    const registrationSnapshot = [...registrations];

    try {
      return await operation();
    } catch (error) {
      for (const [event, count] of counterSnapshot) {
        event.registrationCount = count;
      }
      registrations.splice(0, registrations.length, ...registrationSnapshot);
      throw error;
    }
  },
  endSession: async () => {}
});

User.findById = (id) => makeQuery(users.get(id) || null);
Event.findOne = (filter) =>
  makeQuery(
    events.find(
      (event) =>
        event.code === filter.code &&
        (filter.isPublished === undefined ||
          event.isPublished === filter.isPublished)
    ) || null
  );
Event.findOneAndUpdate = async (filter, update) => {
  const event = events.find(
    (record) =>
      record._id.toString() === filter._id.toString() &&
      record.isPublished === filter.isPublished
  );
  if (!event) return null;

  const currentCount = event.registrationCount || 0;
  if (currentCount >= event.capacity) return null;

  event.registrationCount = currentCount + update.$inc.registrationCount;
  return event;
};
Registration.findOne = (filter) =>
  makeQuery(
    registrations.find(
      (registration) =>
        registration.participant.toString() ===
          filter.participant.toString() &&
        registration.event.toString() === filter.event.toString()
    ) || null
  );
Registration.find = (filter) =>
  makeQuery(
    registrations
      .filter(
        (registration) =>
          registration.participant.toString() ===
          filter.participant.toString()
      )
      .map((registration) => ({
        ...registration,
        event: events.find(
          (event) =>
            event._id.toString() === registration.event.toString()
        )
      }))
  );
Registration.create = async (documents) => {
  const created = documents.map((document) => ({
    _id: new mongoose.Types.ObjectId(),
    ...document,
    createdAt: new Date("2025-03-14T16:00:00.000Z"),
    updatedAt: new Date("2025-03-14T16:00:00.000Z")
  }));
  registrations.push(...created);
  return created;
};
Festival.findOne = () => makeQuery(festival);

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
  [adminId, "admin"]
]) {
  users.set(id.toString(), { _id: id, role });
}

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256"
  });

const request = (method, path, participantId, body) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(participantId
        ? { authorization: `Bearer ${tokenFor(participantId)}` }
        : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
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
    ...options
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
  const capacityEvent = saveEvent(
    makeEvent("CAP1", { capacity: 1 })
  );
  const competitionEvent = saveEvent(
    makeEvent("COMP1", { format: "Competition" })
  );
  const privateEvent = saveEvent(makeEvent("PRIVATE1"));
  const beforeEvent = saveEvent(
    makeEvent("BEFORE1", {
      openingAt: "2025-03-14T17:00:00.000Z",
      closingAt: "2025-03-14T18:00:00.000Z"
    })
  );
  const closedEvent = saveEvent(
    makeEvent("CLOSED1", {
      openingAt: "2025-03-14T15:00:00.000Z",
      closingAt: "2025-03-14T16:00:00.000Z"
    })
  );
  saveEvent(makeEvent("DRAFT1", { isPublished: false }));

  const unauthenticated = await request("POST", "/OPEN1");
  assert.equal(unauthenticated.status, 401);
  console.log("PASS: registration requires authentication");

  for (const [role, id] of [
    ["organizer", organizerId],
    ["judge", judgeId],
    ["admin", adminId]
  ]) {
    const response = await request("POST", "/OPEN1", id);
    assert.equal(response.status, 403);
    console.log(`PASS: ${role} cannot register as a participant`);
  }

  const unpublished = await request(
    "POST",
    "/DRAFT1",
    participantOneId
  );
  assert.equal(unpublished.status, 404);
  console.log("PASS: unpublished events cannot be registered for");

  festival.festivalClock = new Date("2025-03-14T15:59:00.000Z");
  const beforeOpening = await request(
    "POST",
    "/BEFORE1",
    participantOneId
  );
  assert.equal(beforeOpening.status, 409);
  assert.equal(beforeEvent.registrationCount, 0);
  console.log("PASS: registration before opening is rejected using the stored clock");

  festival.festivalClock = new Date("2025-03-14T16:00:00.000Z");
  const atOpening = await request("POST", "/OPEN1", participantOneId);
  assert.equal(atOpening.status, 201);
  const atOpeningBody = await atOpening.json();
  assert.equal(atOpeningBody.registration.event.code, "OPEN1");
  assert.equal(openEvent.registrationCount, 1);
  console.log("PASS: registration is allowed at the opening instant");

  const duplicate = await request("POST", "/OPEN1", participantOneId);
  assert.equal(duplicate.status, 409);
  assert.equal(openEvent.registrationCount, 1);
  console.log("PASS: duplicate registration is rejected without incrementing capacity");

  const competitionRegistration = await request(
    "POST",
    "/COMP1",
    participantOneId
  );
  assert.equal(competitionRegistration.status, 201);
  assert.equal(competitionEvent.registrationCount, 1);
  assert.equal(
    registrations.filter(
      (registration) =>
        registration.event.toString() === competitionEvent._id.toString()
    ).length,
    1
  );
  console.log("PASS: a Competition registration counts as one entry");

  const firstCapacityEntry = await request(
    "POST",
    "/CAP1",
    participantOneId
  );
  assert.equal(firstCapacityEntry.status, 201);
  const fullCapacity = await request(
    "POST",
    "/CAP1",
    participantTwoId
  );
  assert.equal(fullCapacity.status, 409);
  assert.equal(capacityEvent.registrationCount, 1);
  console.log("PASS: event capacity is enforced");

  festival.festivalClock = new Date("2025-03-14T16:00:00.000Z");
  const atClosing = await request("POST", "/CLOSED1", participantOneId);
  assert.equal(atClosing.status, 409);
  assert.equal(closedEvent.registrationCount, 0);
  console.log("PASS: registration at or after closing is rejected");

  const privateRegistration = await request(
    "POST",
    "/PRIVATE1",
    participantTwoId
  );
  assert.equal(privateRegistration.status, 201);

  const participantOneList = await request(
    "GET",
    "/me?participant=" + participantTwoId.toString(),
    participantOneId
  );
  assert.equal(participantOneList.status, 200);
  const participantOneBody = await participantOneList.json();
  assert.ok(
    participantOneBody.registrations.every(
      (registration) => registration.event.code !== "PRIVATE1"
    )
  );

  const participantTwoList = await request(
    "GET",
    "/me",
    participantTwoId
  );
  assert.equal(participantTwoList.status, 200);
  const participantTwoBody = await participantTwoList.json();
  assert.deepEqual(
    participantTwoBody.registrations.map(
      (registration) => registration.event.code
    ),
    ["PRIVATE1"]
  );
  console.log("PASS: participants can view only their own registrations");

  const organizerList = await request("GET", "/me", organizerId);
  assert.equal(organizerList.status, 403);
  console.log("PASS: non-participants cannot view participant registrations");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  mongoose.startSession = originalStartSession;
  User.findById = originalUserFindById;
  Event.findOne = originalEventFindOne;
  Event.findOneAndUpdate = originalEventFindOneAndUpdate;
  Registration.findOne = originalRegistrationFindOne;
  Registration.find = originalRegistrationFind;
  Registration.create = originalRegistrationCreate;
  Festival.findOne = originalFestivalFindOne;

  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
