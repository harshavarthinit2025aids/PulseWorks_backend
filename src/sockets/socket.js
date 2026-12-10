import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Message from "../models/Message.js";
import logger from "../utils/logger.js";

const onlineCounts = new Map();

export function configureSockets(io) {
  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie || "";
      const token = cookieHeader.split(";").map(part => part.trim()).find(part => part.startsWith("token="))?.slice(6) || socket.handshake.auth?.token;
      if (!token) return next(new Error("Authentication required"));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select("-password");
      if (!user || !user.isActive) return next(new Error("Unauthorized socket"));
      socket.user = user;
      next();
    } catch { next(new Error("Invalid socket token")); }
  });

  io.on("connection", socket => {
    const userId = socket.user._id.toString();
    socket.join(userId);
    onlineCounts.set(userId, (onlineCounts.get(userId) || 0) + 1);
    socket.emit("presence:list", Array.from(onlineCounts.keys()));
    io.emit("presence:update", { userId: socket.user._id, name: socket.user.name, online: true });

    socket.on("chat:send", async ({ receiverId, message } = {}) => {
      try {
        if (!receiverId || typeof message !== "string" || !message.trim()) return;
        const saved = await Message.create({ sender: socket.user._id, receiver: receiverId, message: message.trim() });
        const populated = await saved.populate("sender", "name");
        io.to(receiverId.toString()).emit("chat:message", populated);
        socket.emit("chat:message", populated);
      } catch (error) {
        logger.error("Socket chat:send failed", { message: error.message, userId });
        socket.emit("socket:error", { message: "Could not send message" });
      }
    });

    socket.on("disconnect", () => {
      const remaining = (onlineCounts.get(userId) || 1) - 1;
      if (remaining <= 0) {
        onlineCounts.delete(userId);
        io.emit("presence:update", { userId: socket.user._id, name: socket.user.name, online: false });
      } else {
        onlineCounts.set(userId, remaining);
      }
    });
  });
}
