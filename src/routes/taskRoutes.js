import { Router } from "express";
import multer from "multer";
import { protect, adminOnly } from "../middleware/auth.js";
import { listTasks, getTask, createTask, updateTask, deleteTask, assignTask } from "../controllers/taskController.js";
import { uploadAttachment, summarizeTask } from "../controllers/extraController.js";
const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/png", "image/jpeg", "application/pdf"];
    cb(allowed.includes(file.mimetype) ? null : new Error("Only PNG, JPG and PDF files are allowed"), allowed.includes(file.mimetype));
  }
});
router.use(protect);
router.get("/", listTasks);
router.post("/", createTask);
router.get("/:id", getTask);
router.put("/:id", updateTask);
router.delete("/:id", adminOnly, deleteTask);
router.post("/:id/assign", adminOnly, assignTask);
router.post("/:id/upload", upload.single("file"), uploadAttachment);
router.post("/:id/summarize", summarizeTask);
export default router;
