import mongoose from "mongoose";
const schema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  message: { type: String, required: true },
  task: { type: mongoose.Schema.Types.ObjectId, ref: "Task" },
  read: { type: Boolean, default: false }
}, { timestamps: true });
export default mongoose.model("Notification", schema);
