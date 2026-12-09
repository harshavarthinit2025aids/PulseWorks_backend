import User from "../models/User.js";
export async function listUsers(req, res, next) {
  try { res.json({ users: await User.find().select("-password").sort({ name: 1 }) }); }
  catch (error) { next(error); }
}
export async function updateUser(req, res, next) {
  try {
    const updates = {};
    if (["admin", "member"].includes(req.body.role)) updates.role = req.body.role;
    if (typeof req.body.isActive === "boolean") updates.isActive = req.body.isActive;
    const user = await User.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true }).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ user });
  } catch (error) { next(error); }
}
