import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import User from "../models/User.js";
import organizerRoutes from "../routes/organizerRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const users = new Map();
const storedEvents = [];
const festivalClock = new Date("2028-04-10T12:00:00.000Z");
const originalUserFindById = User.findById;
const originalEventFind = Event.find;
const originalFestivalFindOne = Festival.findOne;

const makeQuery = (result) => {
  let selectedResult = result;
  const query = Promise.resolve(result);
  query.select = () => query;
  query.sort = (sortFields) => {
    if (Array.isArray(selectedResult) && sortFields.code === 1) {
      selectedResult = [...selectedResult].sort((first, second) =>
        first.code.localeCompare(second.code)
      );
    }
    return query;
  };
  query.lean = async () => selectedResult;
  return query;
};

User.findById = (id) => makeQuery(users.get(id.toString()) || null);
Event.find = (filter) => {
  const ownedEvents = storedEvents.filter(
    (event) => event.organizer.toString() === filter.organizer.toString()
  );
  const matchingEvents = filter.$or
    ? ownedEvents.filter((event) =>
        filter.$or.some((condition) =>
          condition.title
            ? condition.title.test(event.title)
            : condition.code.test(event.code)
        )
      )
    : ownedEvents;
  return makeQuery(matchingEvents);
};
Festival.findOne = () => makeQuery({ festivalClock });

const organizerId = new mongoose.Types.ObjectId();
const otherOrganizerId = new mongoose.Types.ObjectId();
const participantId = new mongoose.Types.ObjectId();
const judgeId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
users.set(organizerId.toString(), { _id: organizerId, role: "organizer" });
users.set(otherOrganizerId.toString(), {
  _id: otherOrganizerId,
  role: "organizer"
});
users.set(participantId.toString(), { _id: participantId, role: "participant" });
users.set(judgeId.toString(), { _id: judgeId, role: "judge" });
users.set(adminId.toString(), { _id: adminId, role: "admin" });

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256"
  });

const app = express();
app.use(express.json());
app.use("/api/organizer", organizerRoutes);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/organizer`;
const request = (path, token = tokenFor(organizerId)) =>
  fetch(`${baseUrl}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });
const responseBody = (response) => response.json();

const makeEvent = (code, title, owner, isPublished, openingAt, closingAt) => ({
  _id: new mongoose.Types.ObjectId(),
  code,
  title,
  description: `${title} description`,
  format: "Workshop",
  capacity: 10,
  fee: 100,
  organizer: owner,
  isPublished,
  openingAt: new Date(openingAt),
  closingAt: new Date(closingAt)
});

storedEvents.push(
  makeEvent(
    "OWNDRAFT",
    "Draft Robotics",
    organizerId,
    false,
    "2028-04-10T13:00:00.000Z",
    "2028-04-10T14:00:00.000Z"
  ),
  makeEvent(
    "OWNUPCOMING",
    "Upcoming AI",
    organizerId,
    true,
    "2028-04-10T13:00:00.000Z",
    "2028-04-10T14:00:00.000Z"
  ),
  makeEvent(
    "OWNOPEN",
    "Open Robotics",
    organizerId,
    true,
    "2028-04-10T11:00:00.000Z",
    "2028-04-10T13:00:00.000Z"
  ),
  makeEvent(
    "OWNCLOSED",
    "Closed Design",
    organizerId,
    true,
    "2028-04-10T10:00:00.000Z",
    "2028-04-10T11:00:00.000Z"
  ),
  makeEvent(
    "OTHEROPEN",
    "Open Robotics Other Owner",
    otherOrganizerId,
    true,
    "2028-04-10T11:00:00.000Z",
    "2028-04-10T13:00:00.000Z"
  )
);

try {
  const noToken = await request("/dashboard", null);
  assert.equal(noToken.status, 401);
  console.log("PASS: organizer endpoints require authentication");

  for (const id of [participantId, judgeId, adminId]) {
    const denied = await request("/dashboard", tokenFor(id));
    assert.equal(denied.status, 403);
  }
  console.log("PASS: only organizers can access the dashboard and event list");

  const dashboard = await request("/dashboard");
  assert.equal(dashboard.status, 200);
  assert.deepEqual((await responseBody(dashboard)).counts, {
    Draft: 1,
    Upcoming: 1,
    Open: 1,
    Closed: 1
  });
  console.log("PASS: dashboard counts use the stored festival clock");

  const list = await request("/events");
  assert.equal(list.status, 200);
  const listBody = await responseBody(list);
  assert.equal(listBody.events.length, 4);
  assert.deepEqual(
    listBody.events.map((event) => event.code),
    ["OWNCLOSED", "OWNDRAFT", "OWNOPEN", "OWNUPCOMING"]
  );
  assert.equal(
    listBody.events.some((event) => event.code === "OTHEROPEN"),
    false
  );
  console.log("PASS: event listing returns only the current organizer's events");

  const titleSearch = await request("/events?search=%20rObOtIcS%20");
  assert.equal(titleSearch.status, 200);
  assert.deepEqual(
    (await responseBody(titleSearch)).events.map((event) => event.code),
    ["OWNDRAFT", "OWNOPEN"]
  );
  console.log("PASS: title search trims text and ignores case");

  const codeSearch = await request("/events?search=ownup");
  assert.equal(codeSearch.status, 200);
  assert.deepEqual(
    (await responseBody(codeSearch)).events.map((event) => event.code),
    ["OWNUPCOMING"]
  );
  console.log("PASS: event-code search is case-insensitive");

  const noMatches = await request("/events?search=does-not-exist");
  assert.equal(noMatches.status, 200);
  assert.deepEqual((await responseBody(noMatches)).events, []);
  console.log("PASS: searches with no matches return an empty list");

  const invalidSearch = await request("/events?search=one&search=two");
  assert.equal(invalidSearch.status, 400);
  console.log("PASS: malformed search parameters return a clear error");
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
