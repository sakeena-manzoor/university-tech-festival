import { Router } from "express";
import {
  advanceFestivalClock,
  getFestivalConfiguration,
  initializeFestival,
  updateFestivalDates
} from "../controllers/festivalController.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import authenticate from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", getFestivalConfiguration);

router.use(authenticate, adminMiddleware);
router.post("/", initializeFestival);
router.patch("/dates", updateFestivalDates);
router.patch("/clock", advanceFestivalClock);

export default router;
