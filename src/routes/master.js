// routes/master.js - Master products & recipe (BOM/HPP) CRUD with RBAC
import { Hono } from "hono";
import { store } from "../db/store.js";
import { requireAuth } from "../middleware/auth.js";

export const masterRouter = new Hono();

// Read access for Karyawan & Owner
masterRouter.get("/products", requireAuth(["karyawan", "owner"]), async (c) => {
  await store.load(c.env);
  return c.json({
    success: true,
    data: store.getProducts()
  });
});

masterRouter.get("/products/:key", requireAuth(["karyawan", "owner"]), async (c) => {
  await store.load(c.env);
  const key = c.req.param("key");
  const product = store.getProduct(key);
  if (!product) {
    return c.json({ success: false, message: "Produk tidak ditemukan." }, 404);
  }
  return c.json({ success: true, data: product });
});

// Write access restricted to Owner / Finance
masterRouter.post("/products", requireAuth(["owner"]), async (c) => {
  try {
    const body = await c.req.json();
    const product = await store.saveProduct(body, c.env);
    return c.json({ success: true, data: product });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

masterRouter.put("/products/:key", requireAuth(["owner"]), async (c) => {
  try {
    const key = c.req.param("key");
    const body = await c.req.json();
    const product = await store.saveProduct({ ...body, key }, c.env);
    return c.json({ success: true, data: product });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});

masterRouter.delete("/products/:key", requireAuth(["owner"]), async (c) => {
  try {
    const key = c.req.param("key");
    const success = await store.deleteProduct(key, c.env);
    if (!success) {
      return c.json({ success: false, message: "Produk tidak ditemukan." }, 404);
    }
    return c.json({ success: true, message: "Resep berhasil dihapus." });
  } catch (err) {
    return c.json({ success: false, message: err.message }, 400);
  }
});
