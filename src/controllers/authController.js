import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import logger from "../utils/logger.js";
import { recordActivity } from "../utils/activity.js";

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000
};

function sendToken(user, res) {
  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "7d" });
  res.cookie("token", token, cookieOptions);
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
    sendToken(user, res);
    await recordActivity({ user, action: "Registered", details: "Created an account" }, req.app.get("io"));
    res.status(201).json({ user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase().trim() });
    if (!user || !user.isActive || !(await bcrypt.compare(password || "", user.password)))
      return res.status(401).json({ message: "Invalid email or password" });
    sendToken(user, res);
    logger.info("User login", { userId: user._id.toString() });
    await recordActivity({ user, action: "Logged in" }, req.app.get("io"));
    res.json({ user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
}

export async function logout(req, res, next) {
  try {
    res.clearCookie("token", {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax"
    });
    if (req.user) await recordActivity({ user: req.user, action: "Logged out" }, req.app.get("io"));
    res.json({ message: "Logged out successfully" });
  } catch (error) { next(error); }
}

export async function me(req, res) {
  res.json({ user: req.user });
}
