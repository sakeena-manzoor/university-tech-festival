import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import {
  apiErrorHandler,
  apiNotFoundHandler
} from "../middleware/errorHandler.js";

const app = express();
app.use(express.json());
app.post("/api/body", (req, res) => res.json({ ok: true }));
app.get("/api/rejected", (req, res, next) => {
  const error = new Error("validation detail");
  error.status = 422;
  next(error);
});
app.get("/api/error", (req, res, next) =>
  next(new Error("private diagnostic detail"))
);
app.use("/api", apiNotFoundHandler);
app.use(apiErrorHandler);

const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const baseUrl = `http://127.0.0.1:${server.address().port}`;

try {
  const malformedJson = await fetch(`${baseUrl}/api/body`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{"
  });
  assert.equal(malformedJson.status, 400);
  assert.match(malformedJson.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await malformedJson.json(), {
    message: "Request body must be valid JSON."
  });
  console.log("PASS: malformed API request bodies return JSON with status 400");

  const missingRoute = await fetch(`${baseUrl}/api/missing`);
  assert.equal(missingRoute.status, 404);
  assert.match(missingRoute.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await missingRoute.json(), {
    message: "API endpoint not found."
  });
  console.log("PASS: unknown API routes return JSON with status 404");

  const rejectedRequest = await fetch(`${baseUrl}/api/rejected`);
  assert.equal(rejectedRequest.status, 422);
  assert.match(rejectedRequest.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await rejectedRequest.json(), {
    message: "Request could not be processed."
  });
  console.log("PASS: API errors preserve their valid client-error status");

  const internalError = await fetch(`${baseUrl}/api/error`);
  assert.equal(internalError.status, 500);
  assert.match(internalError.headers.get("content-type"), /application\/json/);
  const errorBody = await internalError.json();
  assert.deepEqual(errorBody, { message: "Internal server error." });
  assert.equal(JSON.stringify(errorBody).includes("private diagnostic"), false);
  console.log("PASS: unhandled API errors return sanitized JSON with status 500");
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
