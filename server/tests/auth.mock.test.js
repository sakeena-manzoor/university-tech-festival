import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import authRoutes from "../routes/authRoutes.js";

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = randomBytes(32).toString("hex");

const users = new Map();
const originalFindOne = User.findOne;
const originalFindById = User.findById;
const originalSave = User.prototype.save;

const makeQuery = (result) => {
  const query = Promise.resolve(result);
  query.select = async () => result;
  return query;
};

User.findOne = ({ email }) => makeQuery(users.get(email) || null);
User.findById = (id) =>
  makeQuery(
    [...users.values()].find((user) => user._id.toString() === id) || null
  );
User.prototype.save = async function () {
  await this.validate();

  if (users.has(this.email)) {
    const error = new Error("Duplicate email");
    error.code = 11000;
    throw error;
  }

  this.password = await bcrypt.hash(this.password, 10);
  users.set(this.email, this);
  return this;
};

const app = express();
app.use(express.json());
app.use("/api/auth", authRoutes);

const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const baseUrl = `http://127.0.0.1:${server.address().port}/api/auth`;
const postJson = (path, body) =>
  fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });

const readSafeResponse = async (response, storedPasswordHash) => {
  const body = await response.json();
  const serializedBody = JSON.stringify(body);

  assert.equal(serializedBody.includes("password123"), false);
  if (storedPasswordHash) {
    assert.equal(serializedBody.includes(storedPasswordHash), false);
  }

  return body;
};

try {
  const registration = await postJson("/register", {
    name: "Participant",
    email: "  Student.Name@Example.COM  ",
    password: "password123",
    university: "University",
    division: "A"
  });
  assert.equal(registration.status, 201);

  const registeredBody = await readSafeResponse(registration);
  assert.equal(registeredBody.user.email, "student.name@example.com");
  assert.equal(registeredBody.user.role, "participant");
  assert.equal("password" in registeredBody.user, false);

  const registeredUser = users.get("student.name@example.com");
  assert.ok(registeredUser);
  assert.notEqual(registeredUser.password, "password123");
  console.log("PASS: participant registration returns normalized, safe account details");

  const duplicateRegistration = await postJson("/register", {
    name: "Duplicate",
    email: "STUDENT.NAME@example.com",
    password: "password123",
    university: "University",
    division: "B"
  });
  assert.equal(duplicateRegistration.status, 409);
  await readSafeResponse(duplicateRegistration, registeredUser.password);
  console.log("PASS: duplicate email is rejected");

  const adminRegistration = await postJson("/register", {
    name: "Admin",
    email: "admin@example.com",
    password: "password123",
    university: "University",
    division: "A",
    role: "admin"
  });
  assert.equal(adminRegistration.status, 400);
  await readSafeResponse(adminRegistration, registeredUser.password);
  assert.equal(users.has("admin@example.com"), false);
  console.log("PASS: public admin-registration attempt is rejected");

  const invalidEmailRegistration = await postJson("/register", {
    name: "Invalid",
    email: "plainaddress",
    password: "password123",
    university: "University",
    division: "A"
  });
  assert.equal(invalidEmailRegistration.status, 400);
  await readSafeResponse(invalidEmailRegistration, registeredUser.password);
  console.log("PASS: invalid email is rejected");

  const incorrectSignIn = await postJson("/signin", {
    email: "student.name@example.com",
    password: "incorrect-password"
  });
  assert.equal(incorrectSignIn.status, 401);
  await readSafeResponse(incorrectSignIn, registeredUser.password);
  console.log("PASS: incorrect sign-in credentials are rejected");

  const correctSignIn = await postJson("/signin", {
    email: "STUDENT.NAME@EXAMPLE.COM",
    password: "password123"
  });
  assert.equal(correctSignIn.status, 200);

  const signInBody = await readSafeResponse(
    correctSignIn,
    registeredUser.password
  );
  assert.equal("password" in signInBody.user, false);

  const decodedToken = jwt.verify(
    signInBody.token,
    process.env.JWT_SECRET,
    { algorithms: ["HS256"] }
  );
  assert.equal(decodedToken.sub, registeredUser._id.toString());
  assert.ok(decodedToken.exp > decodedToken.iat);
  console.log("PASS: correct sign-in returns a verifiable JWT and safe user details");

  const meWithoutToken = await fetch(`${baseUrl}/me`);
  assert.equal(meWithoutToken.status, 401);
  await readSafeResponse(meWithoutToken, registeredUser.password);
  console.log("PASS: /me rejects requests without a token");

  const meWithToken = await fetch(`${baseUrl}/me`, {
    headers: { authorization: `Bearer ${signInBody.token}` }
  });
  assert.equal(meWithToken.status, 200);

  const meBody = await readSafeResponse(meWithToken, registeredUser.password);
  assert.equal(meBody.user.email, "student.name@example.com");
  assert.equal("password" in meBody.user, false);
  console.log("PASS: /me returns safe current-user details with a valid token");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  User.findOne = originalFindOne;
  User.findById = originalFindById;
  User.prototype.save = originalSave;

  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
}
