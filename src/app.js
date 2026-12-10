import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import { corsOptions } from "./config/cors.js";
import authRoutes from "./routes/authRoutes.js";
import taskRoutes from "./routes/taskRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import extraRoutes from "./routes/extraRoutes.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 200, standardHeaders: true, legacyHeaders: false }));
app.get("/", (req, res) => res.send("PulseWorks AI API is running"));
app.get("/api/health", (req, res) => {
  const geminiKey = process.env.GEMINI_API_KEY || "";
  const groqKey = process.env.GROQ_API_KEY || "";
  const openRouterKey = process.env.OPENROUTER_API_KEY || "";
  res.json({
    status: "ok",
    db: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
    geminiConfigured: Boolean(geminiKey && !geminiKey.startsWith("replace-with-")),
    fallbackAiConfigured: Boolean(
      (groqKey && !groqKey.startsWith("replace-with-")) ||
      (openRouterKey && !openRouterKey.startsWith("replace-with-"))
    ),
    cloudinaryConfigured: Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
  });
});
app.use("/api/auth", authRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/users", userRoutes);
app.use("/api", extraRoutes);
app.use(notFound);
app.use(errorHandler);
app.set("io", null);
export default app;
