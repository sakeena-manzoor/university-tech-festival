import { Router } from "express";
import { getAdminEventCounts } from "../controllers/adminDashboardController.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import authenticate from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticate, adminMiddleware);
router.get("/", getAdminEventCounts);

export default router;
