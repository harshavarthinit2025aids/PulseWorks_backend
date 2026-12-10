import { jest, describe, test, beforeAll, beforeEach, expect } from "@jest/globals";
import request from "supertest";
import bcrypt from "bcryptjs";

const mockUser = { _id: "507f1f77bcf86cd799439011", name: "Test Admin", email: "admin@example.com", role: "admin", isActive: true, password: "" };
const User = {
  findOne: jest.fn(), countDocuments: jest.fn(), create: jest.fn(),
  findById: jest.fn()
};
const Task = { find: jest.fn(), aggregate: jest.fn() };
const Activity = { find: jest.fn() };
const Notification = { find: jest.fn() };
const Message = { find: jest.fn() };

jest.unstable_mockModule("../src/models/User.js", () => ({ default: User }));
jest.unstable_mockModule("../src/models/Task.js", () => ({ default: Task }));
jest.unstable_mockModule("../src/models/Activity.js", () => ({ default: Activity }));
jest.unstable_mockModule("../src/models/Notification.js", () => ({ default: Notification }));




jest.unstable_mockModule("../src/models/Message.js", () => ({ default: Message }));
jest.unstable_mockModule("../src/utils/activity.js", () => ({ recordActivity: jest.fn().mockResolvedValue(undefined) }));

process.env.JWT_SECRET = "test-secret-for-pulseworks-api-tests";
const { default: app } = await import("../src/app.js");

beforeAll(async () => { mockUser.password = await bcrypt.hash("Password123", 4); });
beforeEach(() => {
  jest.clearAllMocks();
  User.findOne.mockImplementation(async ({ email }) => email === mockUser.email ? mockUser : null);
  User.countDocuments.mockResolvedValue(1);
  User.create.mockImplementation(async data => ({ ...mockUser, ...data }));
  User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(mockUser) });
  Task.find.mockReturnValue({ populate: () => ({ populate: () => ({ sort: jest.fn().mockResolvedValue([{ _id: "task-1", title: "Test task", status: "Pending" }]) }) }) });
  Activity.find.mockReturnValue({ sort: () => ({ limit: jest.fn().mockResolvedValue([{ _id: "activity-1", action: "Registered" }]) }) });
  Task.aggregate.mockResolvedValue([{ total: 4, pending: 1, inProgress: 2, completed: 1 }]);
});

describe("PulseWorks API", () => {
  test("Register accepts valid details and returns 201 with an auth cookie", async () => {
    const response = await request(app).post("/api/auth/register").send({ name: "New User", email: "new@example.com", password: "Password123" });
    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe("new@example.com");
    expect(response.headers["set-cookie"][0]).toContain("token=");
  });

  test("Register rejects a short password", async () => {
    const response = await request(app).post("/api/auth/register").send({ name: "New User", email: "new@example.com", password: "short" });
    expect(response.status).toBe(400);
  });

  test("Login accepts valid credentials", async () => {
    const response = await request(app).post("/api/auth/login").send({ email: mockUser.email, password: "Password123" });
    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe("admin");
    expect(response.headers["set-cookie"][0]).toContain("token=");
  });

  test("Login rejects an incorrect password", async () => {
    const response = await request(app).post("/api/auth/login").send({ email: mockUser.email, password: "wrong-password" });
    expect(response.status).toBe(401);
  });

  test("Dashboard task API returns tasks for an authenticated user", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: mockUser.email, password: "Password123" });
    const response = await request(app).get("/api/tasks").set("Cookie", login.headers["set-cookie"]);
    expect(response.status).toBe(200);
    expect(response.body.tasks).toHaveLength(1);
  });

  test("Dashboard activity API returns activity for an authenticated user", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: mockUser.email, password: "Password123" });
    const response = await request(app).get("/api/activities").set("Cookie", login.headers["set-cookie"]);
    expect(response.status).toBe(200);
    expect(response.body.activities).toHaveLength(1);
  });

  test("Dashboard activity API rejects unauthenticated requests", async () => {
    const response = await request(app).get("/api/activities");
    expect(response.status).toBe(401);
  });

  test("Analytics API returns task totals for an authenticated user", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: mockUser.email, password: "Password123" });
    const response = await request(app).get("/api/analytics").set("Cookie", login.headers["set-cookie"]);
    expect(response.status).toBe(200);
    expect(response.body.analytics).toEqual({ total: 4, pending: 1, inProgress: 2, completed: 1 });
  });

  test("Analytics API rejects unauthenticated requests", async () => {
    const response = await request(app).get("/api/analytics");
    expect(response.status).toBe(401);
  });

  test("Health API reports service status", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });

  test("CORS allows deployed Vercel frontend origin", async () => {
    const response = await request(app)
      .get("/")
      .set("Origin", "https://pulse-works-frontend.vercel.app");
    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBe("https://pulse-works-frontend.vercel.app");
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });

  test("Bearer token authentication works as fallback for protected routes", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: mockUser.email, password: "Password123" });
    expect(login.body.token).toBeTruthy();
    const response = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${login.body.token}`);
    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(mockUser.email);
  });

  test("Logout succeeds and clears auth cookie", async () => {
    const response = await request(app).post("/api/auth/logout");
    expect(response.status).toBe(200);
    expect(response.headers["set-cookie"][0]).toContain("token=;");
  });

  test("Gemini chat validates prompt and reports missing API key cleanly", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const login = await request(app).post("/api/auth/login").send({ email: mockUser.email, password: "Password123" });
    const badPrompt = await request(app)
      .post("/api/chat/assistant")
      .set("Cookie", login.headers["set-cookie"])
      .send({ message: "   " });
    expect(badPrompt.status).toBe(400);

    const noKey = await request(app)
      .post("/api/chat/assistant")
      .set("Cookie", login.headers["set-cookie"])
      .send({ message: "Hello Gemini" });
    expect(noKey.status).toBe(503);
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  });
});
