import logger from "../utils/logger.js";

export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}
export function errorHandler(err, req, res, next) {
  logger.error(err.message, { stack: err.stack, path: req.originalUrl });
  const status = err.statusCode || 500;
  res.status(status).json({ message: err.message || "Server error" });
}
