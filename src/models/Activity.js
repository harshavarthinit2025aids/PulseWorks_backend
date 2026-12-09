import mongoose from "mongoose";
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  userName: String,
  action: String,
  details: String
}, { timestamps: true });
export default mongoose.model("Activity", schema);
