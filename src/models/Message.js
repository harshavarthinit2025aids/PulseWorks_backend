import mongoose from "mongoose";
const schema = new mongoose.Schema({
  sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  receiver: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  message: { type: String, required: true, maxlength: 2000 }
}, { timestamps: true });
export default mongoose.model("Message", schema);
