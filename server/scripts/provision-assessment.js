// Supply a private six-account JSON array on stdin. Never log the input or database errors.
import mongoose from "mongoose";
import User from "../models/User.js";
import { pathToFileURL } from "node:url";

export async function provision(accounts) {
  const roles = [
    "admin",
    "judge",
    "judge",
    "judge",
    "organizer",
    "participant",
  ];
  if (
    !Array.isArray(accounts) ||
    accounts.length !== roles.length ||
    accounts
      .map((a) => a.role)
      .sort()
      .join() !== roles.join() ||
    new Set(accounts.map((a) => a.email.trim().toLowerCase())).size !== 6 ||
    new Set(accounts.map((a) => a.password)).size !== 6
  )
    throw Error("Invalid account set");
  const users = accounts.map(
    ({ role, name, email, password, university, division }) => {
      if (
        typeof password !== "string" ||
        password.length < 16 ||
        Buffer.byteLength(password) > 72
      )
        throw Error("Invalid password");
      return new User({ role, name, email, password, university, division });
    },
  );
  for (const u of users) await u.validate();
  await mongoose.connection.transaction(async (session) => {
    for (const u of users) await u.save({ session });
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (!process.env.MONGO_URI || process.stdin.isTTY) throw Error();
    let input = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) input += chunk;
    const accounts = JSON.parse(input);
    await mongoose.connect(process.env.MONGO_URI);
    await provision(accounts);
    console.log("Six assessment accounts created.");
  } catch {
    console.error(
      "Provisioning failed. Check the private input, duplicate emails and replica set connection.",
    );
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
