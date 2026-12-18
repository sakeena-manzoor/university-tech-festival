import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import connectDB from "./config/db.js";
import adminDashboardRoutes from "./routes/adminDashboardRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import adminUserRoutes from "./routes/adminUserRoutes.js";
import eventRoutes from "./routes/eventRoutes.js";
import festivalRoutes from "./routes/festivalRoutes.js";
import organizerRoutes from "./routes/organizerRoutes.js";
import registrationRoutes from "./routes/registrationRoutes.js";
import {
  apiErrorHandler,
  apiNotFoundHandler
} from "./middleware/errorHandler.js";

dotenv.config({
  path: fileURLToPath(new URL("./.env", import.meta.url)),
  quiet: true
});

const app = express();
const frontendBuildPath =
  process.env.VERCEL === "1" ? "../public" : "../client/dist";
const clientDistPath = fileURLToPath(
  new URL(frontendBuildPath, import.meta.url)
);
const clientIndexPath = fileURLToPath(
  new URL(`${frontendBuildPath}/index.html`, import.meta.url)
);
const allowedOrigins = new Set(
  [
    process.env.CLIENT_ORIGIN,
    ...(process.env.NODE_ENV === "production"
      ? []
      : ["http://localhost:5173"])
  ].filter(Boolean)
);

app.use(
  cors({
    origin: (origin, callback) =>
      callback(null, !origin || allowedOrigins.has(origin))
  })
);
app.use(express.json());
app.get("/api/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});
app.use("/api", async (req, res, next) => {
  try {
    await connectDB();
    return next();
  } catch (error) {
    error.status = 503;
    return next(error);
  }
});
app.use("/api/auth", authRoutes);
app.use("/api/admin/dashboard", adminDashboardRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/festival", festivalRoutes);
app.use("/api/organizer", organizerRoutes);
app.use("/api/registrations", registrationRoutes);

app.use("/api", apiNotFoundHandler);

if (process.env.NODE_ENV === "production") {
  app.use(express.static(clientDistPath));
  app.get("/{*path}", (req, res, next) => {
    if (!req.accepts("html")) return next();

    return res.sendFile(clientIndexPath, (error) => {
      if (error) next(error);
    });
  });
} else {
  app.get("/", (req, res) => {
    res.send("University Technology Festival API is running!");
  });
}

app.use(apiErrorHandler);

export default app;
