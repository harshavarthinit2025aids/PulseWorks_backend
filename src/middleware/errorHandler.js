import logger from "../utils/logger.js";

export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}
export function errorHandler(err, req, res, next) {
  logger.error(err.message, { stack: err.stack, path: req.originalUrl });
  let status = err.statusCode || 500;
  let message = err.message || "Server error";
  if (err.name === "ValidationError" || err.name === "CastError") {
    status = 400;
  } else if (err.code === "LIMIT_FILE_SIZE") {
    status = 400;
    message = "File exceeds the 5 MB upload limit";
  } else if (err.name === "MulterError") {
    status = 400;
  }
  res.status(status).json({ message });
}
