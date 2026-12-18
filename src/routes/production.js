// routes/production.js - Shift status, production workflow & reject tracking with RBAC
import { Hono } from "hono";
import { store } from "../db/store.js";
import { requireAuth } from "../middleware/auth.js";

export const productionRouter = new Hono();

productionRouter.use("*", requireAuth(["karyawan", "owner"]));

// Get current shift status (includes activeBatch for auto-resume across refresh)
productionRouter.get("/status", async (c) => {
  await store.load(c.env);
  const st = store.getStatus();
  return c.json({
    success: true,
    ...st
  });
});

// Open store / start shift
productionRouter.post("/open-store", async (c) => {
  try {
    const user = c.get("user");
    const result = await store.openStore(user, c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

// Start a batch (records authenticated operator & deducts raw materials)
productionRouter.post("/batch/start", async (c) => {
  try {
    const body = await c.req.json();
    const user = c.get("user");
    const batch = await store.startBatch(body, user, c.env);
    return c.json({
      success: true,
      batch,
      activeBatches: store.activeBatches,
      locations: store.locations,
      materialShortages: batch.materialShortages || []
    });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

// Finish cooking & record actual good output + reject quantity & reason
productionRouter.post("/batch/finish", async (c) => {
  try {
    const body = await c.req.json();
    const batch = await store.finishCooking(body, c.env);
    return c.json({ success: true, batch, activeBatches: store.activeBatches });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

// Allocate finished output into Freezer vs Kedai
productionRouter.post("/batch/allocate", async (c) => {
  try {
    const body = await c.req.json();
    const batch = await store.allocateStock(body, c.env);
    return c.json({ success: true, batch, activeBatches: store.activeBatches });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

// Cancel an active batch that has not been allocated yet
productionRouter.post("/batch/cancel", async (c) => {
  try {
    const body = await c.req.json();
    const user = c.get("user");
    const result = await store.cancelActiveBatch(body || {}, user, c.env);
    return c.json({ success: true, ...result });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

// Close store & reconcile day with physical count (blocked if batch is mid-cook)
productionRouter.post("/close-store", async (c) => {
  try {
    let data = {};
    try {
      data = await c.req.json();
    } catch {}
    const user = c.get("user");
    const result = await store.closeStore(data, user, c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

// List batches (period query: today, 7d, this_month, last_month, or startDate & endDate)
productionRouter.get("/batches", async (c) => {
  await store.load(c.env);
  const period = c.req.query("period");
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  const rawList = (period || startDate || endDate)
    ? store.getBatchesByPeriod(period || "custom", startDate, endDate)
    : store.batches;
  const list = rawList.map((b) => store.enrichBatchWithExpiry(b));
  return c.json({
    success: true,
    totalBatches: list.length,
    period: (startDate || endDate) ? "custom" : (period || "all"),
    startDate: startDate || null,
    endDate: endDate || null,
    batches: list
  });
});
