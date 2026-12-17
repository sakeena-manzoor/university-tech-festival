import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import User from "../models/User.js";
import eventRoutes from "../routes/eventRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const organizers = new Map();
const storedEvents = [];
const publishedEvents = [];
const festivalRecord = {
  firstDate: "2027-03-15",
  festivalClock: new Date("2027-03-14T16:00:00.000Z")
};

const originalUserFindById = User.findById;
const originalEventFind = Event.find;
const originalEventFindOne = Event.findOne;
const originalEventSave = Event.prototype.save;
const originalFestivalFindOne = Festival.findOne;

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  query.populate = () => query;
  query.lean = async () => result;
  return query;
};

User.findById = (id) => makeQuery(organizers.get(id) || null);
Event.find = (filter) => {
  assert.deepEqual(filter, { isPublished: true });
  return makeQuery(publishedEvents.filter((event) => event.isPublished));
};
Event.findOne = (filter) =>
  makeQuery(
    publishedEvents.find(
      (event) => event.code === filter.code && event.isPublished === true
    ) || null
  );
Event.prototype.save = async function () {
  await this.validate();

  if (storedEvents.some((event) => event.code === this.code)) {
    const error = new Error("Duplicate event code");
    error.code = 11000;
    throw error;
  }

  storedEvents.push(this);
  return this;
};
Festival.findOne = () => makeQuery(festivalRecord);

const app = express();
app.use(express.json());
app.use("/api/events", eventRoutes);

const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/events`;
const organizerId = new mongoose.Types.ObjectId();
const participantId = new mongoose.Types.ObjectId();
const judgeId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const organizer = { _id: organizerId, name: "Organizer", role: "organizer" };
organizers.set(organizerId.toString(), organizer);
organizers.set(participantId.toString(), {
  _id: participantId,
  role: "participant"
});
organizers.set(judgeId.toString(), { _id: judgeId, role: "judge" });
organizers.set(adminId.toString(), { _id: adminId, role: "admin" });

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256"
  });

const postEvent = (body, token) =>
  fetch(baseUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  });

const readJson = (response) => response.json();

const validEventBody = (overrides = {}) => ({
  code: "TECH101",
  title: "Technology Workshop",
  description: "An introduction to technology.",
  format: "Workshop",
  capacity: 26,
  fee: 6000,
  openingAt: "2027-03-14T17:00:00.000Z",
  closingAt: "2027-03-14T18:00:00.000Z",
  ...overrides
});

try {
  const publishedEvent = {
    code: "PUBLIC1",
    title: "Published Workshop",
    description: "A public event.",
    format: "Workshop",
    capacity: 10,
    fee: 100,
    openingAt: new Date("2027-03-14T17:00:00.000Z"),
    closingAt: new Date("2027-03-14T18:00:00.000Z"),
    organizer,
    isPublished: true
  };
  publishedEvents.push(publishedEvent);
  publishedEvents.push({ code: "DRAFT1", isPublished: false });

  const listResponse = await fetch(baseUrl);
  assert.equal(listResponse.status, 200);
  const listBody = await readJson(listResponse);
  assert.deepEqual(
    listBody.events.map((event) => event.code),
    ["PUBLIC1"]
  );
  assert.equal(listBody.events[0].openingAt, "2027-03-14T17:00:00.000Z");
  assert.equal(listBody.events[0].organizer.name, "Organizer");
  console.log("PASS: public event list returns published events only");

  const detailResponse = await fetch(`${baseUrl}/public1`);
  assert.equal(detailResponse.status, 200);
  const detailBody = await readJson(detailResponse);
  assert.equal(detailBody.event.code, "PUBLIC1");
  assert.equal(detailBody.event.organizer.name, "Organizer");
  console.log("PASS: public event details resolve by code and include organizer name");

  const missingDetail = await fetch(`${baseUrl}/draft1`);
  assert.equal(missingDetail.status, 404);
  console.log("PASS: unpublished event details are not public");

  const noToken = await postEvent(validEventBody());
  assert.equal(noToken.status, 401);
  console.log("PASS: event creation requires authentication");

  const organizerToken = tokenFor(organizerId);
  const createResponse = await postEvent(
    validEventBody({ organizer: participantId.toString(), isPublished: true }),
    organizerToken
  );
  assert.equal(createResponse.status, 201);
  const createBody = await readJson(createResponse);
  assert.equal(createBody.event.organizer.toString(), organizerId.toString());
  assert.equal(createBody.event.isPublished, false);
  assert.equal(storedEvents[0].organizer.toString(), organizerId.toString());
  assert.equal(storedEvents[0].isPublished, false);
  console.log("PASS: organizer creates a draft owned by the signed-in organizer");

  for (const [role, id] of [
    ["participant", participantId],
    ["judge", judgeId],
    ["admin", adminId]
  ]) {
    const response = await postEvent(validEventBody(), tokenFor(id));
    assert.equal(response.status, 403);
    console.log(`PASS: ${role} cannot create events`);
  }

  const invalidEvent = await postEvent(
    validEventBody({ title: "   " }),
    organizerToken
  );
  assert.equal(invalidEvent.status, 400);
  console.log("PASS: invalid event fields are rejected");

  const invalidMinute = await postEvent(
    validEventBody({ openingAt: "2027-03-14T17:00:30.000Z" }),
    organizerToken
  );
  assert.equal(invalidMinute.status, 400);
  console.log("PASS: event times with seconds are rejected");

  const invalidDate = await postEvent(
    validEventBody({ openingAt: "2027-02-31T17:00:00.000Z" }),
    organizerToken
  );
  assert.equal(invalidDate.status, 400);
  console.log("PASS: impossible event calendar dates are rejected");

  const invalidClosing = await postEvent(
    validEventBody({
      code: "TECH102",
      closingAt: "2027-03-14T19:00:00.000Z"
    }),
    organizerToken
  );
  assert.equal(invalidClosing.status, 400);
  console.log("PASS: closing at the first festival date midnight is rejected");

  const duplicateCode = await postEvent(validEventBody(), organizerToken);
  assert.equal(duplicateCode.status, 409);
  console.log("PASS: duplicate event code is rejected");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  User.findById = originalUserFindById;
  Event.find = originalEventFind;
  Event.findOne = originalEventFindOne;
  Event.prototype.save = originalEventSave;
  Festival.findOne = originalFestivalFindOne;

  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
