// Always use a fresh isolated replica set. Never pass an application URI to this script.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import mongoose from "mongoose";
import Festival from "../models/Festival.js";
import User from "../models/User.js";
import Event from "../models/Event.js";
import { apply } from "../controllers/registrationController.js";

const password = process.env.P28_DEMO_PASSWORD;
if (
  !password ||
  password.length < 16 ||
  Buffer.byteLength(password) > 72 ||
  !process.env.TESTDIR
)
  throw Error(
    "Set TESTDIR and a unique 16–72 byte P28_DEMO_PASSWORD for this local session.",
  );
const { MongoMemoryReplSet } = createRequire(
  process.env.TESTDIR + "/package.json",
)("mongodb-memory-server");
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const uri = db.getUri("p28demo");
process.env.MONGO_URI = uri;
process.env.JWT_SECRET = randomBytes(48).toString("hex");
process.env.NODE_ENV = "production";
let server;
async function close() {
  server?.close();
  await mongoose.disconnect();
  await db.stop();
}
try {
  await mongoose.connect(uri);
  const { default: app } = await import("../app.js");
  const users = {};
  for (const key of [
    "admin",
    "organizer",
    "judge1",
    "judge2",
    "judge3",
    "p1",
    "p2",
    "p3",
    "p4",
    "p5",
    "p6",
  ]) {
    const role = key.startsWith("p")
      ? "participant"
      : key.startsWith("judge")
        ? "judge"
        : key;
    users[key] = await User.create({
      name: "Demo " + key,
      email: key + "@demo.example.edu",
      password,
      role,
      university: "Demo",
      division: "B",
    });
  }
  const at = (h) => new Date("2027-01-04T" + h + ":00:00+05:00");
  await Festival.create({
    firstDate: "2027-01-07",
    title: "P28 Practice Festival",
    festivalClock: at("09"),
    datesLocked: true,
  });
  const admin = users.admin,
    org = users.organizer,
    judges = [users.judge1, users.judge2, users.judge3];
  const command = (u, action, code, params = {}) =>
    apply(
      u,
      { action, code, ...params, transactionId: crypto.randomUUID() },
      true,
    );
  const register = (u, action, code, params = {}) =>
    apply(u, { action, code, ...params });
  await command(admin, "venue", undefined, {
    key: "LAB",
    name: "Prototyping Lab",
    seats: 30,
  });
  await command(admin, "venue", undefined, {
    key: "HALL",
    name: "Innovation Hall",
    seats: 100,
  });
  const venues = (await Festival.findOne().select("+book").lean()).book.venues;
  for (const [code, title, day, hour, fee] of [
    ["DESIGN", "Design Sprint", "07", "09", 0],
    ["BUILD", "Build Challenge", "08", "10", 0],
    ["PAY", "Open Workshop", "09", "11", 502],
    ["CHECK", "Workshop Check-in", "07", "13", 0],
    ["NEXT", "Future Workshop", null, null, 300],
  ]) {
    const competition = ["DESIGN", "BUILD"].includes(code);
    await Event.create({
      code,
      title,
      description: "Local assessment practice",
      organizer: org._id,
      format: competition ? "Competition" : "Workshop",
      capacity: competition ? 4 : 10,
      fee,
      isPublished: true,
      openingAt: at("08"),
      closingAt: at(["PAY", "NEXT"].includes(code) ? "17" : "10"),
    });
    if (day)
      await command(org, "schedule", code, {
        version: 0,
        venue: venues[competition ? 1 : 0].id,
        day: "2027-01-" + day,
        start: hour + ":00",
        end: hour + ":30",
        judges: competition ? judges.map((j) => j.id) : [],
      });
    if (competition) {
      for (const n of [1, 4]) {
        const captain = users["p" + n];
        await register(captain, "create", code, {
          value: n === 1 ? "Orbit" : "Vector",
        });
        for (const offset of [1, 2]) {
          const member = users["p" + (n + offset)];
          await register(captain, "invite", code, { value: member.email });
          const invite = (
            await Festival.findOne().select("+book").lean()
          ).book.invites.at(-1);
          await register(member, "accept", code, { id: invite.id });
        }
        await register(captain, "submit", code);
      }
    } else if (day) {
      for (const n of code === "PAY" ? [1, 2] : [3]) {
        const { registration } = await register(users["p" + n], "submit", code);
        if (n === 2)
          await command(users.p2, "pay", code, {
            id: registration.id,
            reference: "DEMO-PENDING",
            amount: 377,
          });
      }
    }
  }
  await Festival.updateOne(
    {},
    { $set: { festivalClock: at("11") }, $inc: { revision: 1 } },
  );
  for (const code of ["DESIGN", "BUILD", "CHECK"]) {
    await command(org, "open", code);
    if (code === "CHECK") continue;
    const entries = (
      await Festival.findOne().select("+book").lean()
    ).book.entries.filter((x) => x.code === code);
    for (const x of entries)
      for (const member of x.members)
        await command(org, "mark", code, { id: x.id, member, present: true });
    await command(org, "finalize", code);
    if (code === "BUILD") {
      await command(judges[0], "draft", code, {
        id: entries[0].id,
        scores: { Design: 88 },
      });
      continue;
    }
    for (const [index, x] of entries.entries())
      for (const judge of judges)
        await command(judge, "submitScores", code, {
          id: x.id,
          scores: { Design: 80 + index, Execution: 85, Impact: 90 },
        });
    await command(org, "publish", code);
    await command(users.p1, "appeal", code, {
      id: entries[0].id,
      criterion: "Design",
      reason: "Please review the prototype.",
    });
  }
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const response = await fetch(base + "/api/registrations/program");
  const data = await response.json();
  if (
    data.events.length !== 5 ||
    data.events.find((e) => e.code === "DESIGN").results[0].rows.length !== 2
  )
    throw Error();
  if (process.argv.includes("--check")) {
    await close();
    console.log("Isolated practice data verified.");
  } else {
    console.log("Local practice server", base);
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
  }
} catch {
  await close();
  throw Error(
    "Isolated demo failed. Check dependencies and local MongoDB runtime.",
  );
}
