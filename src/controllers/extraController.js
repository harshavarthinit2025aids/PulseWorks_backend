import Notification from "../models/Notification.js";
import Activity from "../models/Activity.js";
import Message from "../models/Message.js";
import Task from "../models/Task.js";
import User from "../models/User.js";
import cloudinary from "../config/cloudinary.js";
import { GoogleGenerativeAI } from "@google/generative-ai";

function getGeminiCandidateModels() {
  return Array.from(
    new Set(
      [
        process.env.GEMINI_MODEL,
        "gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-2.0-flash"
      ].filter(Boolean)
    )
  );
}

function getGeminiApiKey() {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key.startsWith("replace-with-")) return null;
  return key;
}

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

async function callVertexExpress({ apiKey, modelName, systemInstruction, history, prompt }) {
  const url = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const contents = [
    ...(Array.isArray(history) ? history : []),
    { role: "user", parts: [{ text: prompt }] }
  ];
  const body = {
    contents,
    ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {})
  };
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(payload?.error?.message || `Vertex AI request failed (${response.status})`);
    err.statusCode = response.status;
    throw err;
  }
  const text = payload?.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("").trim();
  if (!text) {
    throw createHttpError(502, "Gemini returned an empty response.");
  }
  return text;
}

async function callGenerativeAI({ apiKey, modelName, systemInstruction, history, prompt }) {
  const client = new GoogleGenerativeAI(apiKey);
  const model = client.getGenerativeModel({
    model: modelName,
    ...(systemInstruction ? { systemInstruction } : {})
  });
  if (history) {
    const chat = model.startChat({ history });
    const result = await chat.sendMessage(prompt);
    return result.response.text();
  }
  const result = await model.generateContent(prompt);
  return result.response.text();
}

function mapGeminiError(error) {
  const msg = String(error?.message || "");
  const status = error?.status || error?.statusCode;
  if (status === 429 || /quota|rate limit|RESOURCE_EXHAUSTED/i.test(msg)) {
    return createHttpError(429, "Gemini API quota exceeded. Please try again in a moment.");
  }
  if (/free tier is not available/i.test(msg)) {
    return createHttpError(
      503,
      "Google returned 403: free-tier Gemini API access is disabled on this Google account/project. Turn on 2-Step Verification and try a personal Gmail account in Google AI Studio (https://aistudio.google.com/apikey), or attach billing in AI Studio."
    );
  }
  if (/aiplatform\.googleapis\.com/i.test(msg) && /has not been used|disabled/i.test(msg)) {
    return createHttpError(
      503,
      "Vertex AI API is disabled for this project. Enable aiplatform.googleapis.com in Google Cloud Console or use an eligible Google AI Studio key from https://aistudio.google.com/apikey."
    );
  }
  if (status === 400 || status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(msg)) {
    return createHttpError(503, `Gemini API authorization failed: ${msg || "Update GEMINI_API_KEY on the backend."}`);
  }
  return error;
}

function getOpenAICompatibleProvider() {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey && !groqKey.startsWith("replace-with-")) {
    return {
      name: "Groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: groqKey,
      models: Array.from(
        new Set(
          [
            process.env.GROQ_MODEL,
            "openai/gpt-oss-20b",
            "openai/gpt-oss-120b",
            "qwen/qwen3.8-27b",
            "llama-3.3-70b-versatile",
            "llama-3.1-8b-instant"
          ].filter(Boolean)
        )
      )
    };
  }
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey && !openRouterKey.startsWith("replace-with-")) {
    return {
      name: "OpenRouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: openRouterKey,
      models: Array.from(
        new Set([process.env.OPENROUTER_MODEL, "meta-llama/llama-3.3-70b-instruct:free"].filter(Boolean))
      )
    };
  }
  return null;
}

async function callOpenAICompatible({ provider, systemInstruction, history, prompt }) {
  const messages = [];
  if (systemInstruction) {
    messages.push({ role: "system", content: systemInstruction });
  }
  for (const item of history || []) {
    const text = item?.parts?.map(part => part.text || "").join("") || "";
    if (!text) continue;
    messages.push({ role: item.role === "model" ? "assistant" : "user", content: text });
  }
  messages.push({ role: "user", content: prompt });

  let lastError = null;
  for (const model of provider.models) {
    const response = await fetch(provider.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`
      },
      body: JSON.stringify({ model, messages })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMsg = payload?.error?.message || `${provider.name} request failed (${response.status})`;
      lastError = createHttpError(response.status === 429 ? 429 : 503, errMsg);
      if (response.status === 404 || payload?.error?.code === "model_not_found") {
        continue;
      }
      throw lastError;
    }
    const text = payload?.choices?.[0]?.message?.content?.trim();
    if (!text) {
      throw createHttpError(502, `${provider.name} returned an empty response.`);
    }
    return text;
  }

  throw lastError || createHttpError(502, `No supported ${provider.name} model was available.`);
}

let geminiCooldownKey = "";
let geminiCooldownUntil = 0;

async function runGemini({ systemInstruction, history, prompt }) {
  const apiKey = getGeminiApiKey();
  const fallbackProvider = getOpenAICompatibleProvider();

  if (!apiKey || (fallbackProvider && geminiCooldownKey === apiKey && Date.now() < geminiCooldownUntil)) {
    if (fallbackProvider) {
      return callOpenAICompatible({ provider: fallbackProvider, systemInstruction, history, prompt });
    }
    throw createHttpError(503, "Add a valid GEMINI_API_KEY to backend environment variables to enable Gemini AI.");
  }

  const models = getGeminiCandidateModels();
  const strategies = apiKey.startsWith("AQ.")
    ? [callVertexExpress, callGenerativeAI]
    : [callGenerativeAI];

  let lastError = null;

  for (const runner of strategies) {
    for (const modelName of models) {
      try {
        return await runner({ apiKey, modelName, systemInstruction, history, prompt });
      } catch (error) {
        lastError = error;
        const msg = String(error?.message || "");
        const status = error?.status || error?.statusCode;
        if (status === 404 || /not found|is not supported/i.test(msg)) {
          continue;
        }
        if (apiKey.startsWith("AQ.") && runner === callVertexExpress && (status === 401 || status === 403)) {
          break;
        }
        if (fallbackProvider) {
          if (status === 401 || status === 403) {
            geminiCooldownKey = apiKey;
            geminiCooldownUntil = Date.now() + 5 * 60 * 1000;
          }
          return callOpenAICompatible({ provider: fallbackProvider, systemInstruction, history, prompt });
        }
        throw mapGeminiError(error);
      }
    }
  }

  if (fallbackProvider) {
    return callOpenAICompatible({ provider: fallbackProvider, systemInstruction, history, prompt });
  }
  if (lastError) {
    throw mapGeminiError(lastError);
  }
  throw createHttpError(502, "No supported Gemini model was available for your API key.");
}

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
      return res.status(503).json({ message: "Configure Cloudinary credentials in backend environment variables first" });
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET
    });
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: "Task not found" });
    const owns = task.createdBy.toString() === req.user._id.toString() || task.assignedTo?.toString() === req.user._id.toString();
    if (req.user.role !== "admin" && !owns) return res.status(403).json({ message: "Not allowed to attach a file" });
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ resource_type: "auto", folder: "pulseworks" }, (err, value) => err ? reject(err) : resolve(value));
      stream.end(req.file.buffer);
    });
    task.attachment = { url: result.secure_url, publicId: result.public_id, fileName: req.file.originalname };
    await task.save();
    res.json({ attachment: task.attachment });
  } catch (error) { next(error); }
}
export async function summarizeTask(req, res, next) {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: "Task not found" });
    const owns = task.createdBy.toString() === req.user._id.toString() || task.assignedTo?.toString() === req.user._id.toString();
    if (req.user.role !== "admin" && !owns) return res.status(403).json({ message: "Not allowed to summarize this task" });
    const summary = await runGemini({
      prompt: `Write a clear summary in 3 short bullet points. Task title: ${task.title}. Description: ${task.description || "No description"}`
    });
    res.json({ summary });
  } catch (error) { next(error); }
}
export async function chatWithGemini(req, res, next) {
  try {
    const { message, history = [] } = req.body || {};
    if (typeof message !== "string" || !message.trim() || message.trim().length > 4000)
      return res.status(400).json({ message: "Message must be between 1 and 4000 characters" });
    if (!Array.isArray(history) || history.length > 20 || history.some(item =>
      !item || !["user", "model"].includes(item.role) ||
      typeof item.text !== "string" || !item.text.trim() || item.text.length > 20000
    ))
      return res.status(400).json({ message: "Chat history is invalid or too long" });

    const formattedHistory = history.map(({ role, text }) => ({ role, parts: [{ text: text.trim() }] }));
    while (formattedHistory.length && formattedHistory[0].role !== "user") {
      formattedHistory.shift();
    }

    const reply = await runGemini({
      systemInstruction: "You are PulseWorks AI, a helpful assistant. Answer clearly and do not claim access to private workspace data.",
      history: formattedHistory,
      prompt: message.trim()
    });
    res.json({ reply });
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

export async function sendDirectMessage(req, res, next) {
  try {
    const receiverId = req.params.userId;
    const text = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!text || text.length > 2000) {
      return res.status(400).json({ message: "Message must be between 1 and 2000 characters" });
    }
    const receiver = await User.findById(receiverId).select("_id isActive");
    if (!receiver || !receiver.isActive) {
      return res.status(404).json({ message: "Recipient not found" });
    }
    const saved = await Message.create({ sender: req.user._id, receiver: receiverId, message: text });
    const populated = await saved.populate("sender", "name");
    const io = req.app.get("io");
    io?.to(receiverId.toString()).emit("chat:message", populated);
    io?.to(req.user._id.toString()).emit("chat:message", populated);
    res.status(201).json({ message: populated });
  } catch (error) { next(error); }
}

export async function chatUsers(req, res, next) {
  try {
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
