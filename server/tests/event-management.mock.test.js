import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import User from "../models/User.js";
import { apiErrorHandler } from "../middleware/errorHandler.js";
import eventRoutes from "../routes/eventRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const originalStartSession = mongoose.startSession;
const users = new Map();
const storedEvents = [];
const festival = new Festival({
  title: "Test Festival",
  firstDate: "2027-03-15",
  festivalClock: "2027-03-14T15:00:00.000Z"
});

const originalUserFindById = User.findById;
const originalEventFind = Event.find;
const originalEventFindOne = Event.findOne;
const originalEventSave = Event.prototype.save;
const originalFestivalFindOne = Festival.findOne;
const originalUpdate = Festival.updateOne;
Festival.updateOne = async () => ({matchedCount:1});
const originalFestivalSave = Festival.prototype.save;

let eventSaveCount = 0;
let festivalSaveCount = 0;
let failFestivalSave = false;

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  query.populate = () => query;
  query.lean = async () => result;
  return query;
};

User.findById = (id) => makeQuery(users.get(id) || null);
mongoose.startSession = async () => ({
  withTransaction: async (operation) => {
    const eventStates = storedEvents.map((event) => [
      event,
      event.isPublished
    ]);
    const datesLocked = festival.datesLocked;
    const savedEvents = eventSaveCount;
    const savedFestivals = festivalSaveCount;

    try {
      return await operation();
    } catch (error) {
      for (const [event, isPublished] of eventStates) {
        event.isPublished = isPublished;
      }
      festival.datesLocked = datesLocked;
      eventSaveCount = savedEvents;
      festivalSaveCount = savedFestivals;
      throw error;
    }
  },
  endSession: async () => {}
});
Event.findOne = (filter) =>
  makeQuery(
    storedEvents.find(
      (event) =>
        event.code === filter.code &&
        (filter.isPublished === undefined ||
          event.isPublished === filter.isPublished)
    ) || null
  );
Event.find = (filter) => {
  const excludedId = filter._id?.$ne?.toString();
  const events = storedEvents.filter(
    (event) =>
      event.organizer.toString() === filter.organizer.toString() &&
      event.format === filter.format &&
      event.isPublished === filter.isPublished &&
      event._id.toString() !== excludedId
  );
  return makeQuery(events);
};
Event.prototype.save = async function () {
  await this.validate();

  if (
    storedEvents.some(
      (event) =>
        event.code === this.code &&
        event._id.toString() !== this._id.toString()
    )
  ) {
    const error = new Error("Duplicate event code");
    error.code = 11000;
    throw error;
  }

  const existingIndex = storedEvents.findIndex(
    (event) => event._id.toString() === this._id.toString()
  );
  if (existingIndex === -1) {
    storedEvents.push(this);
  } else {
    storedEvents[existingIndex] = this;
  }

  eventSaveCount += 1;
  return this;
};
Festival.findOne = () => makeQuery(festival);
Festival.prototype.save = async function () {
  if (failFestivalSave) {
    failFestivalSave = false;
    throw new Error("Simulated festival lock write failure");
  }
  await this.validate();
  festivalSaveCount += 1;
  return this;
};

const organizerId = new mongoose.Types.ObjectId();
const otherOrganizerId = new mongoose.Types.ObjectId();
const organizer = { _id: organizerId, role: "organizer" };
const otherOrganizer = { _id: otherOrganizerId, role: "organizer" };
users.set(organizerId.toString(), organizer);
users.set(otherOrganizerId.toString(), otherOrganizer);

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256"
  });

const app = express();
app.use(express.json());
app.use("/api/events", eventRoutes);
app.use(apiErrorHandler);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/events`;
const request = (method, path, body, token = tokenFor(organizerId)) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

const time = (value) => new Date(`2027-03-14T${value}:00.000Z`);
const makeEvent = (code, options = {}) =>
  new Event({
    code,
    title: `Event ${code}`,
    description: "Test event",
    format: "Workshop",
    capacity: 10,
    fee: 100,
    openingAt: time("17:00"),
    closingAt: time("18:00"),
    organizer: organizerId,
    isPublished: false,
    ...options
  });
const saveSeed = (event) => {
  storedEvents.push(event);
  return event;
};
const snapshot = (event) => JSON.stringify(event.toObject());
const responseBody = (response) => response.json();

try {
  const ownedDraft = saveSeed(makeEvent("DRAFT1"));
  const originalDraft = snapshot(ownedDraft);
  const outsiderEdit = await request(
    "PATCH",
    "/DRAFT1",
    { title: "Not your event" },
    tokenFor(otherOrganizerId)
  );
  assert.equal(outsiderEdit.status, 403);
  assert.equal(snapshot(ownedDraft), originalDraft);
  console.log("PASS: only the owning organizer can edit an event");

  const draftEdit = await request("PATCH", "/DRAFT1", {
    title: "Updated Draft",
    description: "Updated description",
    format: "Competition",
    capacity: 20,
    fee: 500,
    openingAt: "2027-03-14T17:10:00.000Z",
    closingAt: "2027-03-14T18:10:00.000Z"
  });
  assert.equal(draftEdit.status, 200);
  assert.equal(ownedDraft.title, "Updated Draft");
  assert.equal(ownedDraft.format, "Competition");
  assert.equal(ownedDraft.capacity, 20);
  assert.equal(ownedDraft.isPublished, false);
  console.log("PASS: draft event editable fields can be changed");

  const publishedBeforeOpen = saveSeed(
    makeEvent("PREOPEN1", {
      openingAt: time("17:00"),
      closingAt: time("18:00"),
      isPublished: true
    })
  );
  const preOpenEdit = await request("PATCH", "/PREOPEN1", {
    fee: 700,
    openingAt: "2027-03-14T17:05:00.000Z"
  });
  assert.equal(preOpenEdit.status, 200);
  assert.equal(publishedBeforeOpen.fee, 700);
  assert.equal(publishedBeforeOpen.openingAt.toISOString(), "2027-03-14T17:05:00.000Z");
  console.log("PASS: published event can be fully edited before opening");

  const openedEvent = saveSeed(
    makeEvent("OPENED1", {
      openingAt: time("14:00"),
      closingAt: time("18:00"),
      isPublished: true
    })
  );
  const titleEdit = await request("PATCH", "/OPENED1", {
    title: "Opened title",
    description: "Opened description"
  });
  assert.equal(titleEdit.status, 200);
  assert.equal(openedEvent.title, "Opened title");

  const openedSnapshot = snapshot(openedEvent);
  const restrictedEdit = await request("PATCH", "/OPENED1", { fee: 200 });
  assert.equal(restrictedEdit.status, 409);
  assert.equal(snapshot(openedEvent), openedSnapshot);
  console.log("PASS: opened published event permits only title and description edits");

  const immutableCodeSnapshot = snapshot(ownedDraft);
  const changeCode = await request("PATCH", "/DRAFT1", { code: "CHANGED1" });
  assert.equal(changeCode.status, 400);
  assert.equal(snapshot(ownedDraft), immutableCodeSnapshot);
  console.log("PASS: event code cannot be changed");

  const lockFailureDraft = saveSeed(makeEvent("LOCKFAIL1"));
  const eventSavesBeforeLockFailure = eventSaveCount;
  const festivalSavesBeforeLockFailure = festivalSaveCount;
  failFestivalSave = true;
  const lockFailureResponse = await request(
    "POST",
    "/LOCKFAIL1/publish"
  );
  assert.equal(lockFailureResponse.status, 500);
  assert.match(
    lockFailureResponse.headers.get("content-type"),
    /application\/json/
  );
  assert.deepEqual(await lockFailureResponse.json(), {
    message: "Internal server error."
  });
  assert.equal(lockFailureDraft.isPublished, false);
  assert.equal(festival.datesLocked, false);
  assert.equal(eventSaveCount, eventSavesBeforeLockFailure);
  assert.equal(festivalSaveCount, festivalSavesBeforeLockFailure);
  console.log("PASS: failed festival lock save rolls back event publication");

  const readyDraft = saveSeed(makeEvent("READY1"));
  const publishBeforeOpening = await request("POST", "/READY1/publish");
  assert.equal(publishBeforeOpening.status, 200);
  assert.equal(readyDraft.isPublished, true);
  assert.equal(festival.datesLocked, true);
  assert.equal(festivalSaveCount, 1);
  console.log("PASS: owner can publish a valid event before opening and festival dates lock");

  const startedDraft = saveSeed(
    makeEvent("STARTED1", {
      openingAt: time("14:00"),
      closingAt: time("14:30")
    })
  );
  const startedSnapshot = snapshot(startedDraft);
  const publishAfterOpening = await request("POST", "/STARTED1/publish");
  assert.equal(publishAfterOpening.status, 409);
  assert.equal(snapshot(startedDraft), startedSnapshot);
  console.log("PASS: event cannot be published at or after its opening time");

  const unpublishOwnerCheck = await request(
    "POST",
    "/PREOPEN1/unpublish",
    undefined,
    tokenFor(otherOrganizerId)
  );
  assert.equal(unpublishOwnerCheck.status, 403);
  assert.equal(publishedBeforeOpen.isPublished, true);
  console.log("PASS: only the owning organizer can unpublish an event");

  const publishDraftOwnerCheck = await request(
    "POST",
    "/DRAFT1/publish",
    undefined,
    tokenFor(otherOrganizerId)
  );
  assert.equal(publishDraftOwnerCheck.status, 403);
  console.log("PASS: only the owning organizer can publish an event");

  const openedUnpublish = await request("POST", "/OPENED1/unpublish");
  assert.equal(openedUnpublish.status, 409);
  assert.equal(openedEvent.isPublished, true);
  console.log("PASS: opened event cannot be unpublished");

  const overlapA = saveSeed(
    makeEvent("OVERA1", {
      organizer: otherOrganizerId,
      format: "Competition",
      openingAt: time("16:00"),
      closingAt: time("17:30"),
      isPublished: true
    })
  );
  const overlapB = saveSeed(
    makeEvent("OVERB1", {
      organizer: otherOrganizerId,
      format: "Competition",
      openingAt: time("16:30"),
      closingAt: time("18:30"),
      isPublished: true
    })
  );
  const overlapCandidate = saveSeed(
    makeEvent("OVERC1", {
      organizer: otherOrganizerId,
      format: "Competition",
      openingAt: time("17:00"),
      closingAt: time("18:45")
    })
  );
  const overlapSnapshot = snapshot(overlapCandidate);
  const savesBeforeOverlapReject = eventSaveCount;
  const festivalSavesBeforeOverlapReject = festivalSaveCount;
  const overlapResponse = await request(
    "POST",
    "/OVERC1/publish",
    undefined,
    tokenFor(otherOrganizerId)
  );
  assert.equal(overlapResponse.status, 409);
  assert.equal(overlapCandidate.isPublished, false);
  assert.equal(snapshot(overlapCandidate), overlapSnapshot);
  assert.equal(eventSaveCount, savesBeforeOverlapReject);
  assert.equal(festivalSaveCount, festivalSavesBeforeOverlapReject);
  console.log("PASS: future competition windows count and rejected publish changes nothing");

  const unpublishCompetition = await request(
    "POST",
    "/OVERA1/unpublish",
    undefined,
    tokenFor(otherOrganizerId)
  );
  assert.equal(unpublishCompetition.status, 200);
  assert.equal(overlapA.isPublished, false);
  const publishAfterSlotRelease = await request(
    "POST",
    "/OVERC1/publish",
    undefined,
    tokenFor(otherOrganizerId)
  );
  assert.equal(publishAfterSlotRelease.status, 200);
  assert.equal(overlapCandidate.isPublished, true);
  console.log("PASS: unpublishing a competition immediately releases its overlap slot");

  const touchingOrganizerId = new mongoose.Types.ObjectId();
  users.set(touchingOrganizerId.toString(), {
    _id: touchingOrganizerId,
    role: "organizer"
  });
  saveSeed(
    makeEvent("TOUCH1", {
      organizer: touchingOrganizerId,
      format: "Competition",
      openingAt: time("16:00"),
      closingAt: time("17:00"),
      isPublished: true
    })
  );
  saveSeed(
    makeEvent("TOUCH2", {
      organizer: touchingOrganizerId,
      format: "Competition",
      openingAt: time("16:30"),
      closingAt: time("18:00"),
      isPublished: true
    })
  );
  const touchingCandidate = saveSeed(
    makeEvent("TOUCH3", {
      organizer: touchingOrganizerId,
      format: "Competition",
      openingAt: time("17:00"),
      closingAt: time("18:30")
    })
  );
  const touchingPublish = await request(
    "POST",
    "/TOUCH3/publish",
    undefined,
    tokenFor(touchingOrganizerId)
  );
  assert.equal(touchingPublish.status, 200);
  assert.equal(touchingCandidate.isPublished, true);
  console.log("PASS: competition windows touching at a closing instant do not overlap");

  const editOrganizerId = new mongoose.Types.ObjectId();
  users.set(editOrganizerId.toString(), {
    _id: editOrganizerId,
    role: "organizer"
  });
  saveSeed(
    makeEvent("EDITA1", {
      organizer: editOrganizerId,
      format: "Competition",
      openingAt: time("16:00"),
      closingAt: time("17:30"),
      isPublished: true
    })
  );
  saveSeed(
    makeEvent("EDITB1", {
      organizer: editOrganizerId,
      format: "Competition",
      openingAt: time("17:00"),
      closingAt: time("18:30"),
      isPublished: true
    })
  );
  const editedCompetition = saveSeed(
    makeEvent("EDITC1", {
      organizer: editOrganizerId,
      format: "Competition",
      openingAt: time("15:30"),
      closingAt: time("16:30"),
      isPublished: true
    })
  );
  const editSnapshot = snapshot(editedCompetition);
  const editSaveCount = eventSaveCount;
  const overlappingEdit = await request(
    "PATCH",
    "/EDITC1",
    { closingAt: "2027-03-14T17:45:00.000Z" },
    tokenFor(editOrganizerId)
  );
  assert.equal(overlappingEdit.status, 409);
  assert.equal(snapshot(editedCompetition), editSnapshot);
  assert.equal(eventSaveCount, editSaveCount);
  console.log("PASS: rejected competition edit preserves its published record");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  User.findById = originalUserFindById;
  mongoose.startSession = originalStartSession;
  Event.find = originalEventFind;
  Event.findOne = originalEventFindOne;
  Event.prototype.save = originalEventSave;
  Festival.findOne = originalFestivalFindOne;
  Festival.updateOne = originalUpdate;
  Festival.prototype.save = originalFestivalSave;

  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
