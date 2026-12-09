import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Message from "../models/Message.js";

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
    socket.join(socket.user._id.toString());
    io.emit("presence:update", { userId: socket.user._id, name: socket.user.name, online: true });
    socket.on("chat:send", async ({ receiverId, message }) => {
      if (!receiverId || !message?.trim()) return;
      const saved = await Message.create({ sender: socket.user._id, receiver: receiverId, message: message.trim() });
      const populated = await saved.populate("sender", "name");
      io.to(receiverId.toString()).emit("chat:message", populated);
      socket.emit("chat:message", populated);
    });
    socket.on("disconnect", () => {
      io.emit("presence:update", { userId: socket.user._id, name: socket.user.name, online: false });
    });
  });
}
