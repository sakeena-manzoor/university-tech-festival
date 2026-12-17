import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";
import authRoutes from "../routes/authRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const users = new Map();
const originalFindById = User.findById;
const originalFindByIdAndUpdate = User.findByIdAndUpdate;
const updateCalls = [];

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  return query;
};

User.findById = (id) => makeQuery(users.get(id.toString()) || null);
User.findByIdAndUpdate = (id, update, options) => {
  updateCalls.push({ id: id.toString(), update, options });
  const user = users.get(id.toString());
  if (!user) return makeQuery(null);

  Object.assign(user, update.$set);
  return makeQuery(user);
};

const participantId = new mongoose.Types.ObjectId();
const anotherParticipantId = new mongoose.Types.ObjectId();
const organizerId = new mongoose.Types.ObjectId();
const judgeId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();

const participant = {
  _id: participantId,
  name: "Original Participant",
  email: "participant@example.com",
  password: "participant-password-hash",
  university: "Old University",
  division: "A",
  role: "participant"
};
const anotherParticipant = {
  _id: anotherParticipantId,
  name: "Other Participant",
  email: "other@example.com",
  password: "other-password-hash",
  university: "Other University",
  division: "B",
  role: "participant"
};
for (const user of [
  participant,
  anotherParticipant,
  { _id: organizerId, role: "organizer" },
  { _id: judgeId, role: "judge" },
  { _id: adminId, role: "admin" }
]) {
  users.set(user._id.toString(), user);
}

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256"
  });

const app = express();
app.use(express.json());
app.use("/api/auth", authRoutes);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/auth/me`;
const patchProfile = (body, token = tokenFor(participantId)) =>
  fetch(baseUrl, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  });
const responseBody = (response) => response.json();

try {
  const noToken = await patchProfile({ name: "Updated" }, null);
  assert.equal(noToken.status, 401);
  console.log("PASS: profile updates require authentication");

  for (const id of [organizerId, judgeId, adminId]) {
    const denied = await patchProfile(
      { name: "Not allowed" },
      tokenFor(id)
    );
    assert.equal(denied.status, 403);
  }
  console.log("PASS: only participants can update profiles");

  const originalPassword = participant.password;
  const originalEmail = participant.email;
  const originalDivision = participant.division;
  const update = await patchProfile({
    name: "  Updated Participant ",
    university: "  New University  "
  });
  assert.equal(update.status, 200);
  const updateBody = await responseBody(update);
  assert.deepEqual(updateBody.user, {
    id: participantId.toString(),
    name: "Updated Participant",
    email: originalEmail,
    role: "participant",
    university: "New University",
    division: originalDivision
  });
  assert.equal(JSON.stringify(updateBody).includes(originalPassword), false);
  assert.equal("password" in updateBody.user, false);
  const lastUpdate = updateCalls[updateCalls.length - 1];
  assert.equal(lastUpdate.id, participantId.toString());
  assert.deepEqual(lastUpdate.options, {
    new: true,
    runValidators: true
  });
  console.log("PASS: participant can update only their own name and university safely");

  const universityBeforePartialUpdate = participant.university;
  const nameOnly = await patchProfile({ name: "Name Only Update" });
  assert.equal(nameOnly.status, 200);
  assert.equal(participant.name, "Name Only Update");
  assert.equal(participant.university, universityBeforePartialUpdate);
  console.log("PASS: a valid partial profile update preserves other fields");

  for (const field of ["email", "password", "role", "division", "userId"]) {
    const before = { ...participant };
    const rejected = await patchProfile({ [field]: "changed" });
    assert.equal(rejected.status, 400);
    assert.deepEqual(participant, before);
  }
  console.log("PASS: protected and unsupported profile fields are rejected");

  for (const body of [
    {},
    { name: "   " },
    { university: "" },
    { name: 7 }
  ]) {
    const rejected = await patchProfile(body);
    assert.equal(rejected.status, 400);
  }
  console.log("PASS: empty or invalid profile fields are rejected");

  assert.equal(anotherParticipant.name, "Other Participant");
  assert.equal(anotherParticipant.university, "Other University");
  console.log("PASS: another participant's profile remains unchanged");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  User.findById = originalFindById;
  User.findByIdAndUpdate = originalFindByIdAndUpdate;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
