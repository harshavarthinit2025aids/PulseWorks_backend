import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import logger from "../utils/logger.js";
import { recordActivity } from "../utils/activity.js";

function isSecureRequest(req) {
  return Boolean(
    req?.secure ||
    req?.headers?.["x-forwarded-proto"] === "https" ||
    process.env.NODE_ENV === "production" ||
    process.env.RENDER
  );
}

function getCookieOptions(req) {
  const secure = isSecureRequest(req);
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
}

function sendToken(user, req, res) {
  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "7d" });
  res.cookie("token", token, getCookieOptions(req));
  return token;
}

export async function register(req, res, next) {
  try {
    const { name, email, password } = req.body;
    if (!name?.trim() || !email?.trim() || !password || password.length < 8)
      return res.status(400).json({ message: "Enter name, valid email and password (at least 8 characters)" });
    const normalizedEmail = email.toLowerCase().trim();
    if (await User.findOne({ email: normalizedEmail }))
      return res.status(409).json({ message: "Email is already registered" });
    const count = await User.countDocuments();
    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await User.create({
      name: name.trim(), email: normalizedEmail, password: hashedPassword,
      role: count === 0 ? "admin" : "member"
    });
    const token = sendToken(user, req, res);
    await recordActivity({ user, action: "Registered", details: "Created an account" }, req.app.get("io"));
    res.status(201).json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role }
    });
  } catch (error) { next(error); }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase().trim() });
    if (!user || !user.isActive || !(await bcrypt.compare(password || "", user.password)))
      return res.status(401).json({ message: "Invalid email or password" });
    const token = sendToken(user, req, res);
    logger.info("User login", { userId: user._id.toString() });
    await recordActivity({ user, action: "Logged in" }, req.app.get("io"));
    res.json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role }
    });
  } catch (error) { next(error); }
}

export async function logout(req, res, next) {
  try {
    const secure = isSecureRequest(req);
    res.clearCookie("token", {
      httpOnly: true,
      secure,
      sameSite: secure ? "none" : "lax"
    });
    let activeUser = req.user;
    if (!activeUser) {
      const authHeader = req.headers.authorization || "";
      const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
      const rawToken = req.cookies?.token || bearer;
      if (rawToken) {
        try {
          const decoded = jwt.verify(rawToken, process.env.JWT_SECRET);
          activeUser = await User.findById(decoded.id).select("-password");
        } catch {
          // Ignore expired or invalid tokens on logout
        }
      }
    }
    if (activeUser) await recordActivity({ user: activeUser, action: "Logged out" }, req.app.get("io"));
    res.json({ message: "Logged out successfully" });
  } catch (error) { next(error); }
}

export async function me(req, res) {
  res.json({ user: req.user });
}
