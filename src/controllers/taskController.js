import Task from "../models/Task.js";
import User from "../models/User.js";
import Notification from "../models/Notification.js";
import { recordActivity } from "../utils/activity.js";

function canSee(task, user) {
  return user.role === "admin" ||
    task.createdBy?._id?.toString() === user._id.toString() ||
    task.assignedTo?._id?.toString() === user._id.toString();
}

export async function listTasks(req, res, next) {
  try {
    const query = {};
    if (req.user.role !== "admin") query.$or = [{ assignedTo: req.user._id }, { createdBy: req.user._id }];
    if (req.query.status) query.status = req.query.status;
    if (req.query.search) query.title = { $regex: req.query.search, $options: "i" };
    const sort = req.query.sort === "priority" ? { priority: -1 } : { dueDate: 1 };
    const tasks = await Task.find(query).populate("assignedTo", "name email").populate("createdBy", "name").sort(sort);
    res.json({ tasks });
  } catch (error) { next(error); }
}

export async function getTask(req, res, next) {
  try {
    const task = await Task.findById(req.params.id).populate("assignedTo", "name email").populate("createdBy", "name");
    if (!task) return res.status(404).json({ message: "Task not found" });
    if (!canSee(task, req.user)) return res.status(403).json({ message: "You cannot view this task" });
    res.json({ task });
  } catch (error) { next(error); }
}

export async function createTask(req, res, next) {
  try {
    const { title, description, priority, status, dueDate } = req.body;
    if (!title || title.trim().length < 3 || title.trim().length > 120)
      return res.status(400).json({ message: "Title must be 3–120 characters" });
    const task = await Task.create({ title: title.trim(), description, priority, status, dueDate: dueDate || null, createdBy: req.user._id });
    await recordActivity({ user: req.user, action: "Created task", details: task.title }, req.app.get("io"));
    res.status(201).json({ task });
  } catch (error) { next(error); }
}

export async function updateTask(req, res, next) {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: "Task not found" });
    const owns = task.createdBy.toString() === req.user._id.toString() || task.assignedTo?.toString() === req.user._id.toString();
    if (req.user.role !== "admin" && !owns) return res.status(403).json({ message: "You cannot update this task" });
    const allowed = ["title", "description", "priority", "status", "dueDate"];
    allowed.forEach(key => { if (req.body[key] !== undefined) task[key] = req.body[key]; });
    await task.save();
    const updated = await Task.findById(task._id).populate("assignedTo", "name email").populate("createdBy", "name");
    await recordActivity({ user: req.user, action: "Updated task", details: task.title }, req.app.get("io"));
    req.app.get("io")?.emit("task:updated", updated);
    res.json({ task: updated });
  } catch (error) { next(error); }
}

export async function deleteTask(req, res, next) {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: "Task not found" });
    await task.deleteOne();
    await recordActivity({ user: req.user, action: "Deleted task", details: task.title }, req.app.get("io"));
    res.json({ message: "Task deleted" });
  } catch (error) { next(error); }
}

export async function assignTask(req, res, next) {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ message: "Select an active member to assign" });
    const member = await User.findById(userId);
    if (!member || !member.isActive) return res.status(404).json({ message: "Active member not found" });
    const task = await Task.findByIdAndUpdate(req.params.id, { assignedTo: member._id }, { new: true })
      .populate("assignedTo", "name email").populate("createdBy", "name");
    if (!task) return res.status(404).json({ message: "Task not found" });
    const notification = await Notification.create({ recipient: member._id, task: task._id, message: `A task was assigned to you: ${task.title}` });
    const io = req.app.get("io");
    io?.to(member._id.toString()).emit("notification:new", notification);
    await recordActivity({ user: req.user, action: "Assigned task", details: `${task.title} to ${member.name}` }, io);
    res.json({ task });
  } catch (error) { next(error); }
}
