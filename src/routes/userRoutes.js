import { Router } from "express";
import { protect, adminOnly } from "../middleware/auth.js";
import { listUsers, updateUser } from "../controllers/userController.js";
const router = Router();
router.use(protect, adminOnly);
router.get("/", listUsers);
router.patch("/:id", updateUser);
export default router;
