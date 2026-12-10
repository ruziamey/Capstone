// routes/users.js - Owner user, PIN, Owner login credentials, and trusted devices management
import { Hono } from "hono";
import { store } from "../db/store.js";
import { requireAuth, getTrustedDevice } from "../middleware/auth.js";

export const usersRouter = new Hono();

// All account & device management actions require Owner role
usersRouter.use("*", requireAuth(["owner"]));

usersRouter.get("/", async (c) => {
  await store.load(c.env);
  return c.json({
    success: true,
    users: store.getUsers()
  });
});

usersRouter.get("/devices", async (c) => {
  const currentDev = await getTrustedDevice(c);
  return c.json({
    success: true,
    devices: store.getTrustedDevices(currentDev?.id || null)
  });
});

usersRouter.delete("/devices/:id", async (c) => {
  try {
    const deviceId = c.req.param("id");
    const res = await store.revokeDeviceById(deviceId, c.env);
    return c.json(res);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

usersRouter.post("/owner-credentials", async (c) => {
  try {
    const body = await c.req.json();
    const actingUser = c.get("user");
    const currentDev = await getTrustedDevice(c);
    const res = await store.updateOwnerCredentials(body, actingUser?.id, currentDev?.id || null, c.env);
    return c.json(res);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

usersRouter.post("/owner-recovery-code", async (c) => {
  try {
    let body = {};
    try {
      body = await c.req.json();
    } catch {}
    const actingUser = c.get("user");
    const res = await store.regenerateRecoveryCode(body, actingUser?.id, c.env);
    return c.json(res);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

usersRouter.post("/", async (c) => {
  try {
    const body = await c.req.json();
    const res = await store.createUser(body, c.env);
    return c.json({ success: true, ...res });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

usersRouter.get("/:id/pin", async (c) => {
  try {
    const userId = c.req.param("id");
    const res = await store.revealUserPin(userId, c.env);
    if (!res.success) {
      return c.json({ success: false, code: res.code, message: res.message }, res.status || 400);
    }
    return c.json(res);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

usersRouter.post("/:id/reset-pin", async (c) => {
  try {
    const userId = c.req.param("id");
    const res = await store.resetUserPin(userId, c.env);
    return c.json({ success: true, ...res });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

usersRouter.delete("/:id", async (c) => {
  try {
    const userId = c.req.param("id");
    const actingUser = c.get("user");
    const res = await store.deleteUser(userId, actingUser?.id, c.env);
    return c.json(res);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});
