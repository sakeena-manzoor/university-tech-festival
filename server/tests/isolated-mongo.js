// Run explicitly with a temporary mongodb-memory-server installation. Never use the application URI.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import Festival from "../models/Festival.js";
import Event from "../models/Event.js";
import User from "../models/User.js";

const require = createRequire(process.env.TESTDIR + "/package.json");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
process.env.NODE_ENV = "production";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
let server;
try {
  process.env.MONGO_URI = db.getUri("isolated");
  await mongoose.connect(process.env.MONGO_URI);
  const { default: app } = await import("../app.js");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const users = Array.from({ length: 14 }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(),
    name: "Tester " + i,
    email: "user" + i + "@test.edu",
    role: i === 13 ? "admin" : i >= 11 ? "organizer" : "participant",
    university: "Test",
    division: "BCA"[i % 3],
  }));
  await User.collection.insertMany(users);
  const token = (i) =>
    jwt.sign({ sub: String(users[i]._id) }, process.env.JWT_SECRET, {
      expiresIn: "5m",
    });
  async function request(i, path, body, method = body ? "POST" : "GET") {
    const r = await fetch(base + "/api/" + path, {
      method,
      headers: {
        authorization: "Bearer " + token(i),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const result = await r.json();
    return { ...result, http: r.status };
  }
  const action = (i, action, code, value, id) =>
    request(i, "registrations/actions/apply", { action, code, value, id });
  const desk = (i) => request(i, "registrations/desk");
  const enter = (i, c) => action(i, "submit", c);
  const clock = (festivalClock) =>
    request(13, "festival/clock", { festivalClock }, "PATCH");
  await Festival.create({
    title: "Test",
    firstDate: "2027-01-10",
    festivalClock: new Date("2027-01-01T04:00Z"),
  });
  const codes = ["W", "T", "X", "Y", "Z", "P", "R", "S", "U", "V", "TEAM"];
  await Event.insertMany(
    codes.map((code, index) => ({
      code,
      title: "Test " + code,
      description: "Registration test",
      organizer: users[11]._id,
      format: ["T", "TEAM"].includes(code) ? "Competition" : "Workshop",
      fee: 100,
      capacity: 1,
      isPublished: code !== "V",
      openingAt: new Date("2027-01-01T05:00Z"),
      closingAt: new Date("2027-01-01T" + (index < 2 ? "06" : "07") + ":00Z"),
    })),
  );
  await test("publication and clock use the same revision", async () => {
    assert.equal((await request(11, "events/V/publish", {})).http, 200);
    assert.equal(
      (await request(11, "events/V", { title: "Edited" }, "PATCH")).http,
      200,
    );
    assert.equal((await clock("2027-01-01T10:00")).http, 200);
  });
  await test("public catalog projects the publication flag for Open filtering", async () => {
    const response = await fetch(base + "/api/events?state=Open");
    const catalog = await response.json();
    assert.equal(catalog.totalCount, codes.length);
    assert.ok(catalog.events.every((event) => event.state === "Open"));
  });
  await test("concurrent registrations, duplicates, owner privacy and promotion", async () => {
    const results = await Promise.all(
      [0, 1, 2, 3, 4, 0].map((i) => enter(i, "W")),
    );
    assert.equal(results.filter((x) => x.http === 409).length, 1);
    const { entries } = await desk(11);
    assert.equal(entries.filter((x) => x.status === "Confirmed").length, 1);
    assert.equal(entries.filter((x) => x.status === "Waiting").length, 4);
    assert.equal((await desk(12)).entries.length, 0);
    const first = entries.find((x) => x.status === "Confirmed");
    assert.equal(
      (await action(12, "withdraw", "W", "wrong owner", first.id)).http,
      403,
    );
    const results2 = await Promise.all([
      action(11, "withdraw", "W", "Test", first.id),
      action(11, "withdraw", "W", "Test", first.id),
      enter(5, "W"),
    ]);
    assert.deepEqual(results2.map((r) => r.http).sort(), [200, 200, 409]);
    const { book } = await Festival.findOne().select("+book");
    assert.equal(book.notices.filter((n) => n.action === "Promoted").length, 1);
    assert.equal(book.notices.length, 8);
  });
  await test("allowance is serialized", async () => {
    const r = await Promise.all(
      ["X", "Y", "Z", "P", "R"].map((c) => enter(6, c)),
    );
    assert.equal(r.filter((x) => x.http === 200).length, 3);
  });
  await test("concurrent invitations, five members and roster lock", async () => {
    assert.equal((await action(7, "create", "T", "Test team")).http, 200);
    const r = await Promise.all(
      [1, 2, 3, 4, 5, 5].map((p) => action(7, "invite", "T", users[p].email)),
    );
    assert.equal(r.filter((x) => x.http === 200).length, 5);
    const invites = (await desk(7)).invites;
    const accepts = await Promise.all(
      invites.map((i) =>
        action(
          users.findIndex((u) => String(u._id) === i.to),
          "accept",
          "T",
          null,
          i.id,
        ),
      ),
    );
    assert.equal(accepts.filter((x) => x.http === 200).length, 4);
    assert.equal((await enter(7, "T")).registration.members.length, 5);
    assert.equal(
      (await desk(7)).invites.filter((i) => i.status === "Expired").length,
      1,
    );
  });
  if (process.env.BROWSER_TEST)
    await test("mobile and desktop entry, direct links and read persistence", async () => {
      const { chromium } = require("playwright-core");
      const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
      });
      try {
        const page = await browser.newPage({
          viewport: { width: 375, height: 800 },
        });
        page.setDefaultTimeout(8000);
        page.on("dialog", (d) => d.accept());
        await page.addInitScript(
          (t) => localStorage.setItem("utf.auth.token", t),
          token(9),
        );
        await page.goto(base + "/events/S");
        await page
          .getByRole("button", { name: "Register", exact: true })
          .click();
        await page.getByText("Changes saved.").waitFor();
        await page.reload();
        await page
          .getByRole("button", { name: "Withdraw", exact: true })
          .waitFor();
        for (const width of [375, 768, 1280]) {
          await page.setViewportSize({ width, height: 800 });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "Overflow at " + width,
          );
        }
        await page.goto(base + "/notifications");
        await page.getByText("Mark read").click();
        await page.getByText("Changes saved.").waitFor();
        await page.reload();
        await page.getByText("Read", { exact: true }).waitFor();
        assert.equal((await desk(9)).notices[0].read, true);
      } finally {
        await browser.close();
      }
    });
  if (process.env.BROWSER_TEST)
    await test("competition creation, invitations, team submission and organizer withdrawal in Edge", async () => {
      const { chromium } = require("playwright-core");
      const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
      });
      try {
        async function visit(id, path) {
          const page = await browser.newPage({
            viewport: { width: 390, height: 844 },
          });
          page.setDefaultTimeout(8000);
          page.on("dialog", (d) => d.accept());
          await page.addInitScript(
            (t) => localStorage.setItem("utf.auth.token", t),
            token(id),
          );
          await page.goto(base + path);
          return page;
        }
        const captain = await visit(8, "/events/TEAM");
        await captain.getByLabel("Team name").fill("Orbits");
        await captain.getByRole("button", { name: /^create$/i }).click();
        for (const i of [9, 10]) {
          await captain.getByLabel("Participant email").fill(users[i].email);
          await captain.getByRole("button", { name: /^invite$/i }).click();
          await captain.getByText("Revoke", { exact: true }).first().waitFor();
          const invitee = await visit(i, "/invitations");
          await invitee
            .getByRole("button", { name: "Accept", exact: true })
            .click();
          await invitee.getByText("Accepted", { exact: true }).waitFor();
          await invitee.close();
          await captain.reload();
        }
        await captain.getByText("Submit whole team").click();
        await captain.getByText(/Orbits #.*Locked/).waitFor();
        const owner = await visit(11, "/events/TEAM");
        await owner.getByLabel("Withdrawal reason").fill("Schedule conflict");
        await owner.getByRole("button", { name: /^withdraw$/i }).click();
        await owner.getByText("Schedule conflict").waitFor();
        await captain.goto(base + "/entries");
        await captain.getByText("Schedule conflict").waitFor();
        assert.equal(
          (await desk(8)).entries.find((x) => x.code === "TEAM").status,
          "Withdrawn",
        );
      } finally {
        await browser.close();
      }
    });
  await test("concurrent close and submission across multiple boundaries", async () => {
    const [advance, entry] = await Promise.all([
      clock("2027-01-01T12:30"),
      enter(10, "W"),
    ]);
    assert.equal(advance.http, 200);
    assert.ok([200, 409].includes(entry.http));
    const { book } = await Festival.findOne().select("+book");
    assert.ok(!book.entries.some((x) => x.status === "Waiting"));
    assert.equal(
      book.entries.filter((x) => x.status === "Confirmed" && x.code === "W")
        .length,
      1,
    );
    assert.ok(
      book.entries.some(
        (x) =>
          x.status === "Expired" &&
          x.resolved.toISOString() === "2027-01-01T06:00:00.000Z",
      ),
    );
    assert.equal((await enter(8, "W")).http, 409);
  });
} finally {
  server?.close();
  await mongoose.disconnect();
  await db.stop();
}
