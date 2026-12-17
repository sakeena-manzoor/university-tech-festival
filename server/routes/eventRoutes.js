import { Router } from "express";
import {
  createEvent,
  editEvent,
  getHomeData,
  getPublishedEventByCode,
  getPublishedEvents,
  publishEvent,
  unpublishEvent
} from "../controllers/eventController.js";
import authenticate from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", getPublishedEvents);
router.get("/home", getHomeData);
router.get("/:code", getPublishedEventByCode);
router.post("/", authenticate, createEvent);
router.patch("/:code", authenticate, editEvent);
router.post("/:code/publish", authenticate, publishEvent);
router.post("/:code/unpublish", authenticate, unpublishEvent);

export default router;
