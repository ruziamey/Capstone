// routes/inventory.js - Multi-location stock, restock, transfer & sales sync with RBAC
import { Hono } from "hono";
import { store } from "../db/store.js";
import { requireAuth } from "../middleware/auth.js";

export const inventoryRouter = new Hono();

// Summary readable by both Karyawan (stock cards) & Owner
inventoryRouter.get("/summary", requireAuth(["karyawan", "owner"]), async (c) => {
  await store.load(c.env);
  return c.json({
    success: true,
    cycle: store.cycle,
    locations: store.locations,
    finishedBatchStock: store.getFinishedBatchStockList()
  });
});

// Outflow & stock mutations restricted to Owner / Finance
inventoryRouter.post("/sample", requireAuth(["owner"]), async (c) => {
  try {
    const body = await c.req.json();
    const user = c.get("user");
    const result = await store.recordSample(body, user, c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

inventoryRouter.post("/import-randu", requireAuth(["owner"]), async (c) => {
  try {
    let items = null;
    try {
      const body = await c.req.json();
      if (body && Array.isArray(body.items)) items = body.items;
    } catch {}
    const user = c.get("user");
    const result = await store.importRanduSales(items, user, c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

inventoryRouter.post("/restock", requireAuth(["owner"]), async (c) => {
  try {
    const body = await c.req.json();
    const user = c.get("user");
    const result = await store.restockMaterial(body, user, c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

inventoryRouter.post("/transfer", requireAuth(["owner"]), async (c) => {
  try {
    const body = await c.req.json();
    const user = c.get("user");
    const result = await store.transferStock(body, user, c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

inventoryRouter.get("/material-logs", requireAuth(["owner"]), async (c) => {
  await store.load(c.env);
  return c.json({
    success: true,
    logs: store.getMaterialLogs()
  });
});
