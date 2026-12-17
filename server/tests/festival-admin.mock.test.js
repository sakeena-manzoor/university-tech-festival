import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import User from "../models/User.js";
import festivalRoutes from "../routes/festivalRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const users = new Map();
const festivals = [];
const events = [];
const originalUserFindById = User.findById;
const originalEventFind = Event.find;
const originalFestivalFindOne = Festival.findOne;
const originalFestivalFindOneAndUpdate = Festival.findOneAndUpdate;
const originalFestivalSave = Festival.prototype.save;

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  return query;
};

User.findById = (id) => makeQuery(users.get(id.toString()) || null);
Event.find = () => makeQuery(events);
Festival.findOne = () => makeQuery(festivals[0] || null);
Festival.findOneAndUpdate = async (filter, update) => {
  const festival = festivals.find(
    (entry) =>
      entry._id.toString() === filter._id.toString() &&
      (filter.datesLocked !== false || !entry.datesLocked) &&
      (!filter.festivalClock ||
        entry.festivalClock < filter.festivalClock.$lt)
  );
  if (!festival) return null;

  Object.assign(festival, update.$set);
  await festival.validate();
  return festival;
};
Festival.prototype.save = async function () {
  await this.validate();
  if (festivals.length > 0) {
    const error = new Error("Duplicate festival singleton");
    error.code = 11000;
    throw error;
  }

  festivals.push(this);
  return this;
};

const userIds = {
  admin: new mongoose.Types.ObjectId(),
  participant: new mongoose.Types.ObjectId(),
  organizer: new mongoose.Types.ObjectId(),
  judge: new mongoose.Types.ObjectId()
};
for (const [role, id] of Object.entries(userIds)) {
  users.set(id.toString(), { _id: id, role });
}

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256"
  });

const app = express();
app.use(express.json());
app.use("/api/festival", festivalRoutes);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/festival`;
const request = (method, path, body, token = tokenFor(userIds.admin)) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
const responseBody = (response) => response.json();
const validConfiguration = {
  title: "University Technology Festival",
  firstDate: "2028-02-28",
  festivalClock: "2028-02-27T09:30"
};

try {
  assert.equal(Festival.schema.path("singletonKey").options.unique, true);

  const missingToken = await request(
    "GET",
    "/",
    undefined,
    null
  );
  assert.equal(missingToken.status, 404);
  assert.equal(
    (await responseBody(missingToken)).message,
    "The festival has not been initialized."
  );
  console.log("PASS: visitors can access the public festival endpoint");

  for (const role of ["participant", "organizer", "judge"]) {
    const token = tokenFor(userIds[role]);
    for (const [method, path, body] of [
      ["POST", "/", validConfiguration],
      ["PATCH", "/dates", { firstDate: "2028-02-29" }],
      ["PATCH", "/clock", { festivalClock: "2028-02-27T10:00" }]
    ]) {
      const forbidden = await request(method, path, body, token);
      assert.equal(forbidden.status, 403);
    }
  }
  console.log("PASS: non-admins cannot change festival settings");

  const invalidDate = await request("POST", "/", {
    ...validConfiguration,
    firstDate: "2028-02-30"
  });
  assert.equal(invalidDate.status, 400);
  assert.equal((await responseBody(invalidDate)).errors.firstDate !== undefined, true);
  console.log("PASS: invalid festival calendar dates are rejected");

  const invalidClock = await request("POST", "/", {
    ...validConfiguration,
    festivalClock: "2028-02-27T09:30:01"
  });
  assert.equal(invalidClock.status, 400);
  console.log("PASS: festival clock rejects seconds and non-minute precision");

  const invalidTime = await request("POST", "/", {
    ...validConfiguration,
    festivalClock: "2028-02-27T24:00"
  });
  assert.equal(invalidTime.status, 400);
  console.log("PASS: invalid festival clock times are rejected");

  const initialized = await request("POST", "/", validConfiguration);
  assert.equal(initialized.status, 201);
  const initializedBody = await responseBody(initialized);
  assert.equal(initializedBody.festival.title, validConfiguration.title);
  assert.equal(initializedBody.festival.firstDate, "2028-02-28");
  assert.equal(initializedBody.festival.lastDate, "2028-03-01");
  assert.equal(initializedBody.festival.durationDays, 3);
  assert.equal(initializedBody.festival.timeZone, "Asia/Karachi");
  assert.equal(
    initializedBody.festival.festivalClock,
    "2028-02-27T04:30:00.000Z"
  );
  assert.equal(initializedBody.festival.datesLocked, false);
  console.log("PASS: admin can initialize a three-day festival in Pakistan time");

  const retrieved = await request("GET", "/");
  assert.equal(retrieved.status, 200);
  const publicConfiguration = (await responseBody(retrieved)).festival;
  assert.deepEqual(Object.keys(publicConfiguration).sort(), [
    "durationDays",
    "festivalClock",
    "firstDate",
    "lastDate",
    "timeZone",
    "title"
  ]);
  assert.equal(publicConfiguration.title, validConfiguration.title);
  assert.equal(publicConfiguration.firstDate, "2028-02-28");
  assert.equal(publicConfiguration.lastDate, "2028-03-01");
  assert.equal(publicConfiguration.durationDays, 3);
  assert.equal(publicConfiguration.timeZone, "Asia/Karachi");
  assert.equal(
    publicConfiguration.festivalClock,
    "2028-02-27T04:30:00.000Z"
  );
  console.log("PASS: admin can retrieve only the public festival configuration");

  const visitorConfiguration = await request(
    "GET",
    "/",
    undefined,
    null
  );
  assert.equal(visitorConfiguration.status, 200);
  assert.deepEqual(
    (await responseBody(visitorConfiguration)).festival,
    publicConfiguration
  );
  console.log("PASS: visitors can retrieve public festival information");

  const participantConfiguration = await request(
    "GET",
    "/",
    undefined,
    tokenFor(userIds.participant)
  );
  assert.equal(participantConfiguration.status, 200);
  assert.deepEqual(
    (await responseBody(participantConfiguration)).festival,
    publicConfiguration
  );
  console.log("PASS: participants can retrieve public festival information");

  events.push({
    openingAt: new Date("2028-02-27T17:00:00.000Z"),
    closingAt: new Date("2028-02-27T18:00:00.000Z"),
    isPublished: false
  });
  const changedDates = await request("PATCH", "/dates", {
    firstDate: "2028-02-29"
  });
  assert.equal(changedDates.status, 200);
  const changedConfiguration = (await responseBody(changedDates)).festival;
  assert.equal(changedConfiguration.firstDate, "2028-02-29");
  assert.equal(changedConfiguration.lastDate, "2028-03-02");
  assert.equal(changedConfiguration.title, validConfiguration.title);
  assert.equal(
    changedConfiguration.festivalClock,
    "2028-02-27T04:30:00.000Z"
  );
  console.log("PASS: valid date changes before first publication preserve other settings");

  events.push({
    openingAt: new Date("2028-02-27T19:30:00.000Z"),
    closingAt: new Date("2028-02-27T20:00:00.000Z"),
    isPublished: false
  });
  const invalidatingDateChange = await request("PATCH", "/dates", {
    firstDate: "2028-02-28"
  });
  assert.equal(invalidatingDateChange.status, 409);
  assert.equal(
    festivals[0].firstDate,
    "2028-02-29"
  );
  console.log("PASS: date changes that invalidate existing events are rejected");

  const duplicate = await request("POST", "/", {
    ...validConfiguration,
    firstDate: "2028-03-01"
  });
  assert.equal(duplicate.status, 409);
  assert.equal(festivals.length, 1);
  assert.equal(festivals[0].firstDate, "2028-02-29");
  console.log("PASS: duplicate initialization cannot create or change a festival");

  const advanced = await request("PATCH", "/clock", {
    festivalClock: "2028-02-27T10:00"
  });
  assert.equal(advanced.status, 200);
  assert.equal(
    (await responseBody(advanced)).festival.festivalClock,
    "2028-02-27T05:00:00.000Z"
  );
  console.log("PASS: admin can advance the stored clock");

  for (const value of ["2028-02-27T09:59", "2028-02-27T10:00"]) {
    const rejected = await request("PATCH", "/clock", {
      festivalClock: value
    });
    assert.equal(rejected.status, 409);
  }
  assert.equal(
    festivals[0].festivalClock.toISOString(),
    "2028-02-27T05:00:00.000Z"
  );
  console.log("PASS: backward and non-advancing clock updates are rejected");

  festivals[0].datesLocked = true;
  const lockedDateChange = await request("PATCH", "/dates", {
    firstDate: "2028-03-01"
  });
  assert.equal(lockedDateChange.status, 409);
  assert.match(
    (await responseBody(lockedDateChange)).message,
    /permanently locked/
  );
  assert.equal(festivals[0].firstDate, "2028-02-29");
  console.log("PASS: festival dates cannot be changed after first publication");
} finally {
  server.close();
  await once(server, "close");
  User.findById = originalUserFindById;
  Event.find = originalEventFind;
  Festival.findOne = originalFestivalFindOne;
  Festival.findOneAndUpdate = originalFestivalFindOneAndUpdate;
  Festival.prototype.save = originalFestivalSave;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
