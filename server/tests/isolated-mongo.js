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
  await test("assessment accounts use unique identities, bcrypt and rollback on collision", async () => {
    const { provision } = await import("../scripts/provision-assessment.js");
    const accounts = [
      "admin",
      "organizer",
      "participant",
      "judge",
      "judge",
      "judge",
    ].map((role, i) => ({
      role,
      name: "Assessment " + i,
      email: "access" + i + "@test.edu",
      university: "Test",
      division: "B",
      password: randomBytes(24).toString("hex"),
    }));
    await User.init();
    await provision(accounts);
    assert.equal(await User.countDocuments({ role: "judge" }), 3);
    const u = await User.findOne({ email: accounts[0].email });
    assert.ok(await u.comparePassword(accounts[0].password));
    accounts[0].email = "new@test.edu";
    await assert.rejects(provision(accounts));
    assert.equal(await User.countDocuments({ email: accounts[0].email }), 0);
  });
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
      organizer: users[code === "U" ? 12 : 11]._id,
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
  await test("legacy entries backfill on a single write and remain in the original collection", async () => {
    const { default: Registration } = await import("../models/Registration.js");
    const legacy = await Registration.create({
      event: (await Event.findOne({ code: "V" }))._id,
      participant: users[0]._id,
      createdAt: new Date("2027-01-01T05:59Z"),
    });
    const inspect = async () =>
      (await request(13, "registrations/workspace?entry=" + legacy._id))
        .statements;
    assert.equal((await inspect())[0].charge, 75);
    const payload = {
      action: "venue",
      transactionId: "legacy1",
      key: "OLD",
      name: "Archive",
      seats: 20,
    };
    await Promise.all(
      [1, 2].map(() => request(13, "registrations/operations", payload)),
    );
    assert.equal((await inspect()).length, 1);
    assert.ok(await Registration.exists({ _id: legacy._id }));
    const stored = await Festival.findOne().select("+book");
    assert.equal(stored.book.bills.length, 1);
    assert.equal(
      stored.book.audit.filter((a) => a.action === "invoice").length,
      1,
    );
    const venueId = stored.book.venues[0].id;
    assert.equal(
      (
        await request(13, "registrations/operations", {
          action: "removeVenue",
          transactionId: "del1",
          id: venueId,
        })
      ).http,
      200,
    );
  });
  await test("concurrent registrations, duplicates, owner privacy and promotion", async () => {
    const results = await Promise.all(
      [0, 1, 2, 3, 4, 0].map((i) => enter(i, "W")),
    );
    assert.equal(results.filter((x) => x.http === 409).length, 1);
    const entries = (await desk(11)).entries.filter((x) => x.code === "W");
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
  await test("program API serializes bookings, retries, decisions and cancellation", async () => {
    const op = (i, action, data) =>
      request(i, "registrations/operations", {
        transactionId: crypto.randomUUID(),
        action,
        ...data,
      });
    const admin = () => request(13, "registrations/workspace");
    assert.equal(
      (await op(13, "venue", { key: "H", name: "Hall", seats: 12 })).http,
      200,
    );
    const venue = (await admin()).venues[0].id;
    const slot = {
      venue,
      day: "2027-01-10",
      start: "09:00",
      end: "10:00",
      version: 0,
    };
    const moves = await Promise.all(
      ["S", "U"].map((code, index) =>
        op(11 + index, "schedule", { ...slot, code }),
      ),
    );
    assert.deepEqual(moves.map((r) => r.http).sort(), [200, 409]);
    const code = moves[0].http === 200 ? "S" : "U";
    assert.equal(
      (
        await op(code === "U" ? 12 : 11, "schedule", {
          ...slot,
          code,
          end: "11:00",
        })
      ).http,
      409,
    );
    const event = {
      code: "PAY",
      title: "Payment",
      description: "Test",
      organizer: users[11]._id,
      format: "Workshop",
      capacity: 1,
      fee: 100,
      isPublished: true,
      openingAt: new Date("2026-12-31"),
      closingAt: new Date("2027-01-07"),
    };
    await Event.create(event);
    const entry = await enter(8, "PAY");
    const id = entry.registration.id;
    const pay = {
      id,
      code: "PAY",
      reference: " demo ",
      amount: 75,
      transactionId: "pay1",
    };
    const retry = await Promise.all([op(8, "pay", pay), op(8, "pay", pay)]);
    assert.equal(retry[0].http, 200);
    assert.deepEqual(retry[0], retry[1]);
    assert.equal((await op(8, "pay", { ...pay, amount: 1 })).http, 409);
    const outcomes = await Promise.all(
      ["verify", "reject"].map((action) =>
        op(13, action, {
          id,
          code: "PAY",
          reference: "DEMO",
          reason: "review",
        }),
      ),
    );
    assert.deepEqual(outcomes.map((r) => r.http).sort(), [200, 409]);
    if (outcomes[1].http === 200) {
      assert.equal(
        (
          await op(8, "pay", {
            ...pay,
            transactionId: "pay2",
            reference: "fresh",
          })
        ).http,
        200,
      );
      assert.equal(
        (await op(13, "verify", { code: "PAY", id, reference: "fresh" })).http,
        200,
      );
    }
    assert.equal((await op(13, "cancel", { code: "PAY" })).http, 200);
    const refunds = await Promise.all(
      [1, 2].map(() => op(13, "refund", { code: "PAY", id, amount: 50 })),
    );
    assert.deepEqual(refunds.map((r) => r.http).sort(), [200, 409]);
    const report = await request(
      13,
      "registrations/workspace?event=PAY&reference=demo",
    );
    assert.equal(report.statements[0].due, 25);
    assert.equal(report.report.net, 25);
    const narrowed = await request(
      13,
      "registrations/workspace?event=PAY&organizer=" +
        users[11]._id +
        "&action=refund&entry=" +
        id,
    );
    assert.equal(narrowed.report.net, 25);
    assert.equal(narrowed.audit.length, 1);
    assert.equal(narrowed.statements.length, 1);
    assert.equal(
      (
        await request(
          13,
          "registrations/workspace?event=PAY&organizer=" + users[12]._id,
        )
      ).report.net,
      0,
    );
    const pub = await (await fetch(base + "/api/registrations/program")).json();
    assert.ok(pub.events.find((e) => e.code === "PAY").canceled);
    assert.ok(pub.events.every((e) => !e.entries));
    if (process.env.BROWSER_TEST) {
      const { chromium } = require("playwright-core");
      const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
      });
      try {
        for (const [i, label] of [
          [13, "Festival operations"],
          [11, "Sessions & attendance"],
          [8, "My festival"],
          [null, "Festival program"],
        ]) {
          const page = await browser.newPage({
            viewport: { width: 375, height: 812 },
          });
          page.setDefaultTimeout(6000);
          if (i !== null)
            await page.addInitScript(
              (t) => localStorage.setItem("utf.auth.token", t),
              token(i),
            );
          await page.goto(base + (i === null ? "/program" : "/workspace"));
          await page
            .getByRole("heading", { name: label, exact: true })
            .waitFor();
          await page.getByLabel("Festival day").waitFor();
          if (i === 13) {
            await page.getByText("Finance & audit", { exact: true }).click();
            await page.getByText("Record refund").waitFor();
          }
          await page.close();
        }
      } finally {
        await browser.close();
      }
    }
  });
  if (process.env.BROWSER_TEST)
    await test("independent browser sessions schedule, pay, verify, cancel and refund", async () => {
      const { chromium } = require("playwright-core");
      const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
      });
      try {
        const visit = async (i) => {
          const page = await browser.newPage({
            viewport: { width: 1280, height: 850 },
          });
          page.setDefaultTimeout(7000);
          page.on("dialog", (d) => d.accept());
          await page.addInitScript(
            (t) => localStorage.setItem("utf.auth.token", t),
            token(i),
          );
          await page.goto(base + "/workspace");
          await page.getByLabel("Festival day").waitFor();
          return page;
        };
        const click = async (page, name) => {
          const response = page.waitForResponse((r) =>
            r.url().endsWith("/operations"),
          );
          const refresh = page.waitForResponse((r) =>
            r.url().includes("/registrations/workspace"),
          );
          await page.getByRole("button", { name }).first().click();
          const result = await response;
          assert.equal(result.status(), 200, (await result.json()).message);
          await refresh;
          await page.locator("fieldset:enabled").waitFor();
        };
        await Event.create({
          code: "LAB",
          title: "Browser Lab",
          description: "Trial",
          organizer: users[11]._id,
          format: "Workshop",
          capacity: 1,
          fee: 100,
          isPublished: true,
          openingAt: new Date("2027-01-01T05:00Z"),
          closingAt: new Date("2027-01-08"),
        });
        assert.equal((await enter(8, "LAB")).http, 200);
        const admin = await visit(13),
          owner = await visit(11),
          participant = await visit(8);
        await admin.getByText("Venues", { exact: true }).click();
        const form = admin.locator("form").first();
        await form.locator("[name=key]").fill("LAB");
        await form.locator("[name=name]").fill("Test Laboratory");
        await form.locator("[name=seats]").fill("4");
        await click(admin, "Add venue");
        await owner.reload();
        await owner.getByLabel("Event or results").selectOption("LAB");
        await owner.locator("[name=venue]").selectOption({
          label: "Test Laboratory " + String.fromCharCode(183) + " 4",
        });
        await owner.locator("[name=day]").selectOption("2027-01-12");
        await owner.locator("[name=start]").fill("12:00");
        await owner.locator("[name=end]").fill("13:00");
        await click(owner, "Save session");
        await participant.reload();
        await participant.getByLabel("Event or results").selectOption("LAB");
        await participant.getByLabel("Fresh payment reference").fill("WEB");
        await click(participant, "Simulate payment");
        await admin.reload();
        await admin.getByText("Finance & audit", { exact: true }).click();
        await click(admin, "Verify payment");
        await admin
          .getByRole("button", { name: "Events", exact: true })
          .click();
        await admin.getByLabel("Event or results").selectOption("LAB");
        await click(admin, "Cancel event");
        await admin.getByText("Finance & audit", { exact: true }).click();
        await admin.locator("[name=event]").selectOption("LAB");
        await admin.getByText("Apply filters").click();
        await admin.getByText("Statements (1)", { exact: true }).waitFor();
        await admin.locator("[name=amount]").fill("75");
        await admin.locator("[name=transactionId]").fill("REFWEB");
        await click(admin, "Record refund");
        await participant.reload();
        await participant.getByText(/Refunded PKR 75/).waitFor();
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
  await test("three judges, private drafts, result publication and certified appeal over HTTP", async () => {
    const panel = [14, 15, 16].map((i) => ({
      _id: new mongoose.Types.ObjectId(),
      role: "judge",
      name: "Panel " + i,
      email: "panel" + i + "@test.edu",
    }));
    await User.collection.insertMany(panel);
    users.push(...panel);
    const read = async (i) =>
      (await request(i, "registrations/workspace")).events.find(
        (e) => e.code === "T",
      );
    const op = async (i, action, fields = {}) => {
      const result = await request(i, "registrations/operations", {
        transactionId: crypto.randomUUID(),
        action,
        code: "T",
        ...fields,
      });
      assert.equal(result.http, 200, result.message);
    };
    const venue = (await request(13, "registrations/workspace")).venues[0].id;
    await op(11, "schedule", {
      day: "2027-01-11",
      start: "09:30",
      end: "10:30",
      version: 0,
      venue,
      judges: panel.map((j) => String(j._id)),
    });
    const { id, members } = (await read(11)).entries[0];
    const amount = (await read(7)).entries[0].invoice.balance;
    await op(7, "pay", { id, amount, reference: "CAP" });
    await op(13, "verify", { id, reference: "cap" });
    await op(11, "open");
    for (const { id: member } of members)
      await op(11, "mark", { member, id, present: true });
    await op(11, "finalize");
    await op(14, "draft", { id, scores: { Design: 33 } });
    assert.equal((await read(15)).entries[0].vote, undefined);
    if (process.env.BROWSER_TEST) {
      const { chromium } = require("playwright-core");
      const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
      });
      try {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
        });
        page.setDefaultTimeout(7000);
        await page.addInitScript(
          (t) => localStorage.setItem("utf.auth.token", t),
          token(14),
        );
        await page.goto(base + "/workspace");
        await page.getByLabel("Design").fill("80");
        await page.getByLabel("Execution").fill("80");
        await page.getByLabel("Impact").fill("80");
        await page.getByText("Submit scores").click();
        await page.getByText("Revise submission").waitFor();
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      } finally {
        await browser.close();
      }
    }
    await Promise.all(
      [14, 15, 16].map((i) =>
        op(i, "submitScores", {
          id,
          scores: { Design: 90, Execution: 90, Impact: 90 },
        }),
      ),
    );
    if (process.env.BROWSER_TEST) {
      const { chromium } = require("playwright-core");
      const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
      });
      try {
        const visit = async (i) => {
          const page = await browser.newPage({
            viewport: { width: 390, height: 844 },
          });
          page.setDefaultTimeout(6500);
          page.on("dialog", (d) => d.accept());
          if (i !== null)
            await page.addInitScript(
              (t) => localStorage.setItem("utf.auth.token", t),
              token(i),
            );
          await page.goto(base + (i === null ? "/program" : "/workspace"));
          await page.getByLabel("Event or results").selectOption("T");
          return page;
        };
        const owner = await visit(11);
        await owner.getByText("Publish results").click();
        await owner.getByLabel("Publication").waitFor();
        const captain = await visit(7);
        await captain.locator("[name=criterion]").selectOption("Design");
        await captain.getByLabel(/Grounds/).fill("Design review");
        await captain.getByRole("button", { name: /Appeal #/ }).click();
        await captain.getByText(/Design review/).waitFor();
        const admin = await visit(13);
        await admin.locator("[name=certified]").fill("100");
        await admin
          .locator("form")
          .filter({ has: admin.locator("[name=certified]") })
          .locator("[name=reason]")
          .fill("certified");
        await admin
          .getByRole("button", { name: "Accept", exact: true })
          .click();
        await admin.getByText("94.50", { exact: true }).waitFor();
        const guest = await visit(null);
        await guest.getByText("94.50", { exact: true }).waitFor();
        await guest.getByLabel("Publication").selectOption("1");
        await guest
          .getByText("94.50", { exact: true })
          .waitFor({ state: "detached" });
        assert.equal(
          await guest.locator("tbody td").last().textContent(),
          "90.00",
        );
      } finally {
        await browser.close();
      }
    } else {
      await op(11, "publish");
      await op(7, "appeal", {
        id,
        criterion: "Design",
        reason: "Design review",
      });
      await op(13, "rule", {
        id,
        decision: "Accept",
        version: 1,
        reason: "certified",
        certified: 100,
      });
    }
    assert.deepEqual(
      (await read(7)).results.map((v) => v.rows[0].score),
      ["90.00", "94.50"],
    );
  });
} finally {
  server?.close();
  await mongoose.disconnect();
  await db.stop();
}
