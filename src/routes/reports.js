// routes/reports.js - Owner analytics, CSV export (formula-safe), and anomaly actions
import { Hono } from "hono";
import { store } from "../db/store.js";
import { requireAuth } from "../middleware/auth.js";

export const reportsRouter = new Hono();

reportsRouter.use("*", requireAuth(["owner"]));

reportsRouter.get("/yield-trend", async (c) => {
  await store.load(c.env);
  const period = c.req.query("period") || "today";
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  const history = store.getYieldTrendByPeriod(period, startDate, endDate);
  return c.json({
    success: true,
    period: (startDate || endDate) ? "custom" : period,
    startDate: startDate || null,
    endDate: endDate || null,
    history
  });
});

reportsRouter.get("/export-csv", async (c) => {
  await store.load(c.env);
  const period = c.req.query("period") || "today";
  const startDate = c.req.query("startDate");
  const endDate = c.req.query("endDate");
  const { csv, filename } = store.getAuditCSV(period, startDate, endDate);
  c.header("Content-Type", "text/csv; charset=utf-8");
  c.header("Content-Disposition", `attachment; filename="${filename}"`);
  return c.body(csv);
});

reportsRouter.get("/anomaly-actions", async (c) => {
  await store.load(c.env);
  return c.json({
    success: true,
    actions: store.getAnomalyActions()
  });
});

reportsRouter.post("/anomaly-actions", async (c) => {
  try {
    const body = await c.req.json();
    const user = c.get("user");
    const record = await store.saveAnomalyAction(body, user, c.env);
    return c.json({ success: true, record });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

reportsRouter.delete("/anomaly-actions", async (c) => {
  try {
    const key = c.req.query("key");
    if (!key) return c.json({ success: false, message: "Key wajib diisi." }, 400);
    await store.deleteAnomalyAction(key, c.env);
    return c.json({ success: true });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});
