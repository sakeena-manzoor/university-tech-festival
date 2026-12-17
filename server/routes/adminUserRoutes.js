import { Router } from "express";
import {
  createManagedUser,
  listUsers
} from "../controllers/adminUserController.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import authenticate from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticate, adminMiddleware);
router.get("/", listUsers);
router.post("/", createManagedUser);

export default router;
