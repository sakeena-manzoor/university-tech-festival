import express from "express";
import app from "./server/app.js";

const vercelApp = express();
vercelApp.use((req, res, next) => {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA;
  if (/^[a-f0-9]{40}$/.test(commit)) res.set("X-Festival-Commit", commit);
  next();
});
vercelApp.use(app);

export default vercelApp;
