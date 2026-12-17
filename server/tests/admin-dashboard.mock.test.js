import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import User from "../models/User.js";
import adminDashboardRoutes from "../routes/adminDashboardRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const users = new Map();
const festival = {
  festivalClock: new Date("2028-02-27T05:00:00.000Z")
};
const events = [
  {
    code: "DRAFT-SECRET",
    title: "Private draft name",
    isPublished: false,
    openingAt: new Date("2028-02-27T04:00:00.000Z"),
    closingAt: new Date("2028-02-27T06:00:00.000Z")
  },
  {
    code: "UPCOMING-SECRET",
    title: "Private upcoming name",
    isPublished: true,
    openingAt: new Date("2028-02-27T06:00:00.000Z"),
    closingAt: new Date("2028-02-27T07:00:00.000Z")
  },
  {
    code: "OPEN-SECRET",
    title: "Private open name",
    isPublished: true,
    openingAt: new Date("2028-02-27T04:00:00.000Z"),
    closingAt: new Date("2028-02-27T06:00:00.000Z")
  },
  {
    code: "CLOSED-SECRET",
    title: "Private closed name",
    isPublished: true,
    openingAt: new Date("2028-02-27T03:00:00.000Z"),
    closingAt: new Date("2028-02-27T05:00:00.000Z")
  }
];

const originalUserFindById = User.findById;
const originalEventFind = Event.find;
const originalFestivalFindOne = Festival.findOne;

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  query.lean = async () => result;
  return query;
};

User.findById = (id) => makeQuery(users.get(id.toString()) || null);
Event.find = () => makeQuery(events);
Festival.findOne = () => makeQuery(festival);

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
app.use("/api/admin/dashboard", adminDashboardRoutes);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/admin/dashboard`;
const request = (token) =>
  fetch(baseUrl, {
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });

try {
  const visitorResponse = await request(null);
  assert.equal(visitorResponse.status, 401);

  for (const role of ["participant", "organizer", "judge"]) {
    const response = await request(tokenFor(userIds[role]));
    assert.equal(response.status, 403);
  }
  console.log("PASS: admin event summary requires an authenticated admin");

  const adminResponse = await request(tokenFor(userIds.admin));
  assert.equal(adminResponse.status, 200);
  const body = await adminResponse.json();
  assert.deepEqual(body.counts, {
    Draft: 1,
    Upcoming: 1,
    Open: 1,
    Closed: 1
  });
  assert.equal(body.festivalClock, "2028-02-27T05:00:00.000Z");
  assert.equal("events" in body, false);
  const serializedBody = JSON.stringify(body);
  for (const privateEventValue of [
    "DRAFT-SECRET",
    "UPCOMING-SECRET",
    "OPEN-SECRET",
    "CLOSED-SECRET",
    "Private draft name"
  ]) {
    assert.equal(serializedBody.includes(privateEventValue), false);
  }
  console.log("PASS: admin summary returns state totals without event details");

  Festival.findOne = () => makeQuery(null);
  const unconfiguredResponse = await request(tokenFor(userIds.admin));
  assert.equal(unconfiguredResponse.status, 409);
  assert.equal(
    (await unconfiguredResponse.json()).message,
    "Festival clock is not configured."
  );
  console.log("PASS: summary reports an unconfigured festival");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  User.findById = originalUserFindById;
  Event.find = originalEventFind;
  Festival.findOne = originalFestivalFindOne;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
