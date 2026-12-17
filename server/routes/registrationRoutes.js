import { Router } from "express";
import {
  getMyRegistrations,
  registerForEvent
} from "../controllers/registrationController.js";
import authenticate from "../middleware/authMiddleware.js";

const router = Router();

router.post("/:code", authenticate, registerForEvent);
router.get("/me", authenticate, getMyRegistrations);

export default router;
