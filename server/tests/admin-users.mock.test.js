import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";
import adminUserRoutes from "../routes/adminUserRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const storedUsers = [];
const originalFind = User.find;
const originalFindOne = User.findOne;
const originalFindById = User.findById;
const originalSave = User.prototype.save;

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = () => query;
  query.sort = () => query;
  query.lean = async () => result;
  return query;
};

const userMatches = (user, filter) => {
  if (filter.role && user.role !== filter.role) return false;
  if (!filter.$or) return true;

  return filter.$or.some((condition) => {
    if (condition.name) return condition.name.test(user.name);
    if (condition.email) return condition.email.test(user.email);
    return false;
  });
};

User.find = (filter) =>
  makeQuery(storedUsers.filter((user) => userMatches(user, filter)));
User.findOne = ({ email }) =>
  makeQuery(storedUsers.find((user) => user.email === email) || null);
User.findById = (id) =>
  makeQuery(
    [...storedUsers, ...permissionUsers].find(
      (user) => user._id.toString() === id.toString()
    ) || null
  );
User.prototype.save = async function () {
  await this.validate();

  if (storedUsers.some((user) => user.email === this.email)) {
    const error = new Error("Duplicate email");
    error.code = 11000;
    throw error;
  }

  this.password = await bcrypt.hash(this.password, 10);
  storedUsers.push(this);
  return this;
};

const admin = {
  _id: new mongoose.Types.ObjectId(),
  name: "Festival Admin",
  email: "admin@example.com",
  role: "admin",
  password: "admin-password-hash"
};
const participant = {
  _id: new mongoose.Types.ObjectId(),
  name: "Sam Participant",
  email: "sam.participant@example.com",
  role: "participant",
  university: "Example University",
  division: "A",
  password: "participant-password-hash"
};
storedUsers.push(admin, participant);
const permissionUsers = ["organizer", "judge"].map((role) => ({
  _id: new mongoose.Types.ObjectId(),
  role
}));

const tokenFor = (id) =>
  jwt.sign({ sub: id.toString() }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    algorithm: "HS256"
  });

const app = express();
app.use(express.json());
app.use("/api/admin/users", adminUserRoutes);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/admin/users`;
const request = (method, path, body, token = tokenFor(admin._id)) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
const responseBody = (response) => response.json();
const safeBody = async (response, secrets = []) => {
  const body = await responseBody(response);
  const serialized = JSON.stringify(body);

  assert.equal(serialized.includes('"password"'), false);
  for (const secret of secrets) {
    assert.equal(serialized.includes(secret), false);
  }
  return body;
};

try {
  const noToken = await request("GET", "/", undefined, null);
  assert.equal(noToken.status, 401);
  console.log("PASS: user management requires authentication");

  for (const role of ["participant", "organizer", "judge"]) {
    const user = [...storedUsers, ...permissionUsers].find(
      (entry) => entry.role === role
    );
    const denied = await request(
      "GET",
      "/",
      undefined,
      tokenFor(user._id)
    );
    assert.equal(denied.status, 403);
  }
  console.log("PASS: only admins can access user-management endpoints");

  const createOrganizer = await request("POST", "/", {
    name: "Ada Organizer",
    email: "  Ada.Organizer@Example.COM  ",
    password: "organizer-password",
    role: "organizer"
  });
  assert.equal(createOrganizer.status, 201);
  const organizerBody = await safeBody(createOrganizer, [
    "organizer-password"
  ]);
  assert.equal(organizerBody.user.email, "ada.organizer@example.com");
  assert.equal(organizerBody.user.role, "organizer");
  assert.equal("password" in organizerBody.user, false);
  const organizer = storedUsers.find(
    (user) => user.email === "ada.organizer@example.com"
  );
  assert.ok(organizer);
  assert.notEqual(organizer.password, "organizer-password");
  assert.equal(await bcrypt.compare("organizer-password", organizer.password), true);
  console.log("PASS: admin can create a normalized, password-hashed organizer");

  const createJudge = await request("POST", "/", {
    name: "Grace Judge",
    email: "Grace.Judge@Example.com",
    password: "judge-password",
    role: "judge"
  });
  assert.equal(createJudge.status, 201);
  const judgeBody = await safeBody(createJudge, ["judge-password"]);
  assert.equal(judgeBody.user.email, "grace.judge@example.com");
  assert.equal(judgeBody.user.role, "judge");
  console.log("PASS: admin can create a judge account");

  const createAdmin = await request("POST", "/", {
    name: "Not an Admin",
    email: "new-admin@example.com",
    password: "admin-password",
    role: "admin"
  });
  assert.equal(createAdmin.status, 400);
  assert.equal(
    storedUsers.some((user) => user.email === "new-admin@example.com"),
    false
  );
  console.log("PASS: this API cannot create admin accounts");

  const duplicateEmail = await request("POST", "/", {
    name: "Duplicate Judge",
    email: "  ADA.ORGANIZER@EXAMPLE.COM ",
    password: "another-password",
    role: "judge"
  });
  assert.equal(duplicateEmail.status, 409);
  console.log("PASS: duplicate email is rejected across roles and casing");

  const listAll = await request("GET", "/");
  assert.equal(listAll.status, 200);
  const allUsersBody = await safeBody(listAll, [
    organizer.password,
    storedUsers.find((user) => user.email === "grace.judge@example.com")
      .password
  ]);
  assert.equal(allUsersBody.users.length, 4);
  console.log("PASS: admin can list users without password hashes");

  const searchByName = await request(
    "GET",
    "/?search=%20aDa%20"
  );
  const searchByNameBody = await safeBody(searchByName, [
    organizer.password
  ]);
  assert.equal(searchByName.status, 200);
  assert.deepEqual(
    searchByNameBody.users.map((user) => user.email),
    ["ada.organizer@example.com"]
  );
  console.log("PASS: name search trims text and ignores case");

  const searchByEmail = await request(
    "GET",
    "/?search=GRACE.JUDGE%40EXAMPLE.COM"
  );
  const searchByEmailBody = await safeBody(searchByEmail);
  assert.deepEqual(
    searchByEmailBody.users.map((user) => user.email),
    ["grace.judge@example.com"]
  );
  console.log("PASS: email search ignores case");

  const filterByRole = await request("GET", "/?role=judge");
  const roleFilterBody = await safeBody(filterByRole);
  assert.deepEqual(
    roleFilterBody.users.map((user) => user.role),
    ["judge"]
  );
  console.log("PASS: role filtering returns only matching users");

  const combinedSearchAndRole = await request(
    "GET",
    "/?search=example.com&role=organizer"
  );
  const combinedBody = await safeBody(combinedSearchAndRole);
  assert.deepEqual(
    combinedBody.users.map((user) => user.email),
    ["ada.organizer@example.com"]
  );
  console.log("PASS: search and role filters combine");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  User.find = originalFind;
  User.findOne = originalFindOne;
  User.findById = originalFindById;
  User.prototype.save = originalSave;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
