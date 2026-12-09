import Activity from "../models/Activity.js";
import logger from "./logger.js";

export async function recordActivity({ user, action, details = "" }, io) {
  const item = await Activity.create({
    user: user?._id,
    userName: user?.name || "System",
    action,
    details
  });
  logger.info("Activity", { action, userId: user?._id?.toString(), details });
  io?.emit("activity:new", item);
  return item;
}
