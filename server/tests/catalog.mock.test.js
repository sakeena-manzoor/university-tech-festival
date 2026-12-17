import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import eventRoutes from "../routes/eventRoutes.js";

const originalEventFind = Event.find;
const originalFestivalFindOne = Festival.findOne;
const festivalClock = new Date("2025-03-14T12:00:00.000Z");
const makeEvent = (code, title, format, state, closingAt, fee) => {
  const openingAt =
    state === "Upcoming"
      ? new Date("2025-03-14T13:00:00.000Z")
      : state === "Open"
        ? new Date("2025-03-14T11:00:00.000Z")
        : new Date("2025-03-14T10:00:00.000Z");

  return {
    code,
    title,
    format,
    fee,
    capacity: 10,
    openingAt,
    closingAt: new Date(closingAt),
    organizer: { _id: "organizer-id", name: "Organizer" },
    isPublished: true
  };
};

const publishedEvents = [
  makeEvent("UTIEA", "Alpha Upcoming", "Workshop", "Upcoming", "2025-03-14T15:00:00Z", 100),
  makeEvent("UTIEB", "Beta Upcoming", "Competition", "Upcoming", "2025-03-14T15:00:00Z", 100),
  makeEvent("UPNEXT", "Next Upcoming", "Workshop", "Upcoming", "2025-03-14T16:00:00Z", 300),
  makeEvent("UPLAST", "Last Upcoming", "Workshop", "Upcoming", "2025-03-14T17:00:00Z", 200),
  makeEvent("CLOSED-EARLY", "Closed Early", "Competition", "Closed", "2025-03-14T10:30:00Z", 100),
  makeEvent("CLOSEA", "Closed A", "Workshop", "Closed", "2025-03-14T11:00:00Z", 100),
  makeEvent("CLOSEB", "Closed B", "Competition", "Closed", "2025-03-14T11:00:00Z", 50),
  makeEvent("OPEN-EARLY", "Open Early", "Workshop", "Open", "2025-03-14T13:00:00Z", 500),
  makeEvent("OPENA", "Open A", "Competition", "Open", "2025-03-14T14:00:00Z", 200),
  makeEvent("OPENB", "Open B", "Workshop", "Open", "2025-03-14T14:00:00Z", 200),
  makeEvent("ROBOT-A", "Robotics Workshop", "Workshop", "Open", "2025-03-14T15:30:00Z", 50),
  makeEvent("ROBOT-B", "Robotics Competition", "Competition", "Open", "2025-03-14T16:00:00Z", 50),
  makeEvent("ROBOT-C", "Robotics Competition Closed", "Competition", "Closed", "2025-03-14T11:30:00Z", 50),
  makeEvent("UNPUBLISHED", "Hidden Robotics Workshop", "Workshop", "Open", "2025-03-14T12:30:00Z", 1)
].map((event) => {
  if (event.code === "UNPUBLISHED") event.isPublished = false;
  return event;
});

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  query.populate = () => query;
  query.lean = async () => result;
  return query;
};

Event.find = (filter) => {
  assert.deepEqual(filter, { isPublished: true });
  return makeQuery(publishedEvents.filter((event) => event.isPublished));
};
Festival.findOne = () => makeQuery({ festivalClock });

const app = express();
app.use("/api/events", eventRoutes);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const baseUrl = `http://127.0.0.1:${server.address().port}/api/events`;

const getEvents = (query = "") => fetch(`${baseUrl}${query}`);
const readJson = (response) => response.json();

try {
  const search = await getEvents("?search=%20rObOtIcS%20");
  assert.equal(search.status, 200);
  const searchBody = await readJson(search);
  assert.deepEqual(
    searchBody.events.map((event) => event.code),
    ["ROBOT-C", "ROBOT-A", "ROBOT-B"]
  );
  assert.equal(searchBody.totalCount, 3);
  console.log("PASS: title search trims text and ignores case");

  const combined = await getEvents(
    "?search=%20rObOtIcS%20&format=Competition&state=Open"
  );
  const combinedBody = await readJson(combined);
  assert.deepEqual(
    combinedBody.events.map((event) => event.code),
    ["ROBOT-B"]
  );
  assert.equal(combinedBody.totalCount, 1);
  console.log("PASS: search, format, and state filters combine");

  const statesByFilter = [];
  for (const state of ["Upcoming", "Closed", "Open"]) {
    const stateResponse = await getEvents(`?state=${state}`);
    const stateBody = await readJson(stateResponse);
    assert.ok(stateBody.events.every((event) => event.state === state));
    statesByFilter.push(...stateBody.events.map((event) => event.state));
  }
  assert.deepEqual([...new Set(statesByFilter)].sort(), [
    "Closed",
    "Open",
    "Upcoming"
  ]);
  console.log("PASS: published events receive all three states from the stored clock");

  const defaultPage = await getEvents();
  const defaultPageBody = await readJson(defaultPage);
  assert.deepEqual(
    defaultPageBody.events.map((event) => event.code),
    [
      "UTIEA",
      "UTIEB",
      "UPNEXT",
      "UPLAST",
      "CLOSED-EARLY",
      "CLOSEA"
    ]
  );
  console.log("PASS: default ordering uses state, closing time, then code");

  const feeAscending = await getEvents("?sort=fee-asc");
  const feeAscendingBody = await readJson(feeAscending);
  assert.deepEqual(
    feeAscendingBody.events.slice(0, 4).map((event) => event.code),
    ["CLOSEB", "ROBOT-A", "ROBOT-B", "ROBOT-C"]
  );
  console.log("PASS: fee ascending replaces state grouping and ties use code");

  const feeDescending = await getEvents("?sort=fee-desc");
  const feeDescendingBody = await readJson(feeDescending);
  assert.equal(feeDescendingBody.events[0].code, "OPEN-EARLY");
  console.log("PASS: fee descending sort works");

  const closingAscending = await getEvents("?sort=closing-asc");
  const closingAscendingBody = await readJson(closingAscending);
  assert.deepEqual(
    closingAscendingBody.events.slice(0, 3).map((event) => event.code),
    ["CLOSED-EARLY", "CLOSEA", "CLOSEB"]
  );
  console.log("PASS: closing ascending sort and code tie-break work");

  const closingDescending = await getEvents("?sort=closing-desc");
  const closingDescendingBody = await readJson(closingDescending);
  assert.deepEqual(
    closingDescendingBody.events.slice(0, 2).map((event) => event.code),
    ["UPLAST", "ROBOT-B"]
  );
  console.log("PASS: closing descending sort works");

  const secondPage = await getEvents("?page=2");
  const secondPageBody = await readJson(secondPage);
  assert.deepEqual(
    secondPageBody.events.map((event) => event.code),
    ["CLOSEB", "ROBOT-C", "OPEN-EARLY", "OPENA", "OPENB", "ROBOT-A"]
  );
  assert.equal(secondPageBody.page, 2);
  assert.equal(secondPageBody.pageSize, 6);
  assert.equal(secondPageBody.totalCount, 13);
  assert.equal(secondPageBody.totalPages, 3);
  console.log("PASS: pagination uses six results and reports pre-pagination total");

  const leadingZeroPage = await getEvents("?page=01");
  assert.equal(leadingZeroPage.status, 200);
  assert.equal((await readJson(leadingZeroPage)).page, 1);
  console.log("PASS: a leading-zero positive page value is accepted as an integer");

  for (const invalidQuery of [
    "?format=Seminar",
    "?state=Pending",
    "?sort=title-asc",
    "?page=0",
    "?page=1.5"
  ]) {
    const response = await getEvents(invalidQuery);
    assert.equal(response.status, 400);
    await readJson(response);
  }
  console.log("PASS: invalid format, state, sort, and page values return errors");

  const homeResponse = await getEvents("/home");
  assert.equal(homeResponse.status, 200);
  const homeBody = await readJson(homeResponse);
  assert.equal(homeBody.totalPublishedEvents, 13);
  assert.deepEqual(
    homeBody.nextDeadlines.map((event) => event.code),
    ["OPEN-EARLY", "OPENA", "OPENB"]
  );
  assert.equal(homeBody.nextDeadlines.length, 3);
  console.log("PASS: Home data counts published events and sorts next deadlines");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  Event.find = originalEventFind;
  Festival.findOne = originalFestivalFindOne;
}
