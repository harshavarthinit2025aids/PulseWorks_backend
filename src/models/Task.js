import mongoose from "mongoose";

const taskSchema = new mongoose.Schema({
  title: { type: String, required: true, minlength: 3, maxlength: 120, trim: true },
  description: { type: String, default: "" },
  priority: { type: String, enum: ["Low", "Medium", "High"], default: "Medium" },
  status: { type: String, enum: ["Pending", "In Progress", "Completed"], default: "Pending" },
  dueDate: { type: Date },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  attachment: { url: String, publicId: String, fileName: String }
}, { timestamps: true });

export default mongoose.model("Task", taskSchema);
