import "dotenv/config";
import http from "http";
import { Server } from "socket.io";
import app from "./app.js";
import connectDB from "./config/db.js";
import { configureSockets } from "./sockets/socket.js";
import logger from "./utils/logger.js";

if (!process.env.JWT_SECRET || !process.env.MONGO_URI) {
  throw new Error("MONGO_URI and JWT_SECRET must be set in backend/.env");
}

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.CLIENT_URL || "http://localhost:5173", credentials: true } });
app.set("io", io);
configureSockets(io);
const PORT = process.env.PORT || 5000;
connectDB().then(() => server.listen(PORT, () => logger.info(`Server running on ${PORT}`)))
  .catch(error => { logger.error("Database connection failed", { message: error.message }); process.exit(1); });
