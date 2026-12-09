import Notification from "../models/Notification.js";
import Activity from "../models/Activity.js";
import Message from "../models/Message.js";
import Task from "../models/Task.js";
import cloudinary from "../config/cloudinary.js";
import { GoogleGenerativeAI } from "@google/generative-ai";

const GEMINI_MODEL = "gemini-3.5-flash-lite";

export async function notifications(req, res, next) {
  try { res.json({ notifications: await Notification.find({ recipient: req.user._id }).sort({ createdAt: -1 }).limit(30) }); }
  catch (error) { next(error); }
}
export async function activities(req, res, next) {
  try { res.json({ activities: await Activity.find().sort({ createdAt: -1 }).limit(25) }); }
  catch (error) { next(error); }
}
export async function uploadAttachment(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ message: "Choose a file first" });
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET)
      return res.status(503).json({ message: "Configure Cloudinary credentials in backend/.env first" });
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: "Task not found" });
    const owns = task.createdBy.toString() === req.user._id.toString() || task.assignedTo?.toString() === req.user._id.toString();
    if (req.user.role !== "admin" && !owns) return res.status(403).json({ message: "Not allowed to attach a file" });
    const result = await cloudinary.uploader.upload_stream
      ? await new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream({ resource_type: "auto", folder: "pulseworks" }, (err, value) => err ? reject(err) : resolve(value));
          stream.end(req.file.buffer);
        })
      : null;
    task.attachment = { url: result.secure_url, publicId: result.public_id, fileName: req.file.originalname };
    await task.save();
    res.json({ attachment: task.attachment });
  } catch (error) { next(error); }
}
export async function summarizeTask(req, res, next) {
  try {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ message: "Add GEMINI_API_KEY to backend/.env to enable AI summaries" });
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: "Task not found" });
    const owns = task.createdBy.toString() === req.user._id.toString() || task.assignedTo?.toString() === req.user._id.toString();
    if (req.user.role !== "admin" && !owns) return res.status(403).json({ message: "Not allowed to summarize this task" });
    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({ model: GEMINI_MODEL });
    const result = await model.generateContent(`Write a clear summary in 3 short bullet points. Task title: ${task.title}. Description: ${task.description}`);
    res.json({ summary: result.response.text() });
  } catch (error) { next(error); }
}
export async function chatWithGemini(req, res, next) {
  try {
    if (!process.env.GEMINI_API_KEY)
      return res.status(503).json({ message: "Add GEMINI_API_KEY to backend/.env to enable AI chat" });

    const { message, history = [] } = req.body || {};
    if (typeof message !== "string" || !message.trim() || message.trim().length > 4000)
      return res.status(400).json({ message: "Message must be between 1 and 4000 characters" });
    if (!Array.isArray(history) || history.length > 20 || history.some(item =>
      !item || !["user", "model"].includes(item.role) ||
      typeof item.text !== "string" || !item.text.trim() || item.text.length > 4000
    ))
      return res.status(400).json({ message: "Chat history is invalid or too long" });

    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({
      model: GEMINI_MODEL,
      systemInstruction: "You are PulseWorks AI, a helpful assistant. Answer clearly and do not claim access to private workspace data."
    });
    const chat = model.startChat({
      history: history.map(({ role, text }) => ({ role, parts: [{ text }] }))
    });
    const result = await chat.sendMessage(message.trim());
    res.json({ reply: result.response.text() });
  } catch (error) { next(error); }
}
export async function chatHistory(req, res, next) {
  try {
    const other = req.params.userId;
    const messages = await Message.find({
      $or: [
        { sender: req.user._id, receiver: other },
        { sender: other, receiver: req.user._id }
      ]
    }).sort({ createdAt: 1 }).limit(100).populate("sender", "name").populate("receiver", "name");
    res.json({ messages });
  } catch (error) { next(error); }
}

export async function chatUsers(req, res, next) {
  try {
    const User = (await import("../models/User.js")).default;
    const users = await User.find({ _id: { $ne: req.user._id }, isActive: true }).select("name email role");
    res.json({ users });
  } catch (error) { next(error); }
}

// Workspace analytics used by the Analytics screen.
export async function analytics(req, res, next) {
  try {
    const pipeline = [];
    if (req.user.role !== "admin") {
      pipeline.push({ $match: { $or: [{ assignedTo: req.user._id }, { createdBy: req.user._id }] } });
    }
    pipeline.push({
      $group: {
        _id: null,
        total: { $sum: 1 },
        pending: { $sum: { $cond: [{ $eq: ["$status", "Pending"] }, 1, 0] } },
        inProgress: { $sum: { $cond: [{ $eq: ["$status", "In Progress"] }, 1, 0] } },
        completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } }
      }
    });
    const [summary] = await Task.aggregate(pipeline);
    res.json({ analytics: { total: summary?.total || 0, pending: summary?.pending || 0, inProgress: summary?.inProgress || 0, completed: summary?.completed || 0 } });
  } catch (error) { next(error); }
}
