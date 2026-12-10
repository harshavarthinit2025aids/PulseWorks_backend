const DEFAULT_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://pulse-works-frontend.vercel.app"
];

const VERCEL_PREVIEW_PATTERN = /^https:\/\/pulse-works-frontend(-[a-z0-9-]+)?\.vercel\.app$/i;

function normalizeOrigin(origin) {
  return typeof origin === "string" ? origin.trim().replace(/\/+$/, "") : "";
}

export function getAllowedOrigins() {
  const configured = (process.env.CLIENT_URL || "")
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ORIGINS, ...configured]));
}

export function isOriginAllowed(origin) {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (getAllowedOrigins().includes(normalized)) return true;
  if (VERCEL_PREVIEW_PATTERN.test(normalized)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(normalized)) return true;
  return false;
}

export const corsOptions = {
  origin(origin, callback) {
    if (isOriginAllowed(origin)) return callback(null, true);
    const err = new Error(`Origin ${origin} not allowed by CORS`);
    err.statusCode = 403;
    return callback(err);
  },
  credentials: true
};
