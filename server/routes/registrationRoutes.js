import { Router } from "express";
import {
  program,
  change,
  overview,
  mutate,
  getMyRegistrations,
  registerForEvent,
} from "../controllers/registrationController.js";
import authenticate from "../middleware/authMiddleware.js";

const router = Router();

router.get("/program", program);
router.get("/workspace", authenticate, program);
router.post("/operations", authenticate, change);
router.get("/stats", overview);
router.get("/desk", authenticate, overview);
router.post("/actions/apply", authenticate, mutate);
router.post("/:code", authenticate, registerForEvent);
router.get("/me", authenticate, getMyRegistrations);

export default router;
