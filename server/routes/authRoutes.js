import { Router } from "express";
import {
  getCurrentUser,
  registerParticipant,
  signIn
} from "../controllers/authController.js";
import { updateParticipantProfile } from "../controllers/profileController.js";
import authenticate from "../middleware/authMiddleware.js";

const router = Router();

router.post("/register", registerParticipant);
router.post("/signin", signIn);
router.get("/me", authenticate, getCurrentUser);
router.patch("/me", authenticate, updateParticipantProfile);

export default router;
