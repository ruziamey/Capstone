// src/index.js - Main Cloudflare Worker entry point
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { authRouter } from "./routes/auth.js";
import { usersRouter } from "./routes/users.js";
import { masterRouter } from "./routes/master.js";
import { inventoryRouter } from "./routes/inventory.js";
import { productionRouter } from "./routes/production.js";
import { reportsRouter } from "./routes/reports.js";

const app = new Hono();

// Global Middlewares
app.use("*", logger());

// Strict same-origin / allowlisted CORS
app.use("/api/*", async (c, next) => {
  const allowedOrigin = c.env?.ALLOWED_ORIGIN || new URL(c.req.url).origin;
  const corsMiddleware = cors({
    origin: (origin) => (origin === allowedOrigin ? origin : ""),
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type"]
  });
  return corsMiddleware(c, next);
});

// Security headers & no-store caching on API responses
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "same-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (c.req.path.startsWith("/api/")) {
    c.header("Cache-Control", "no-store, no-cache, must-revalidate");
  }
});

// Health check
app.get("/health", (c) => {
  return c.json({
    status: "ok",
    app: "Jeol Smart Stock Control",
    platform: "Cloudflare Workers / Hono",
    timestamp: new Date().toISOString()
  });
});

// API Routes
app.route("/api/auth", authRouter);
app.route("/api/users", usersRouter);
app.route("/api/master", masterRouter);
app.route("/api/inventory", inventoryRouter);
app.route("/api/production", productionRouter);
app.route("/api/reports", reportsRouter);

// Fallback for Cloudflare Workers Static Assets binding (when deployed with assets)
app.all("*", async (c, next) => {
  if (c.env && c.env.ASSETS && typeof c.env.ASSETS.fetch === "function") {
    return await c.env.ASSETS.fetch(c.req.raw);
  }
  return next();
});

export default app;
