import { Router } from "express";
import {
  getOrganizerDashboard,
  listOrganizerEvents
} from "../controllers/organizerController.js";
import authenticate from "../middleware/authMiddleware.js";
import organizerMiddleware from "../middleware/organizerMiddleware.js";

const router = Router();

router.use(authenticate, organizerMiddleware);
router.get("/dashboard", getOrganizerDashboard);
router.get("/events", listOrganizerEvents);

export default router;
