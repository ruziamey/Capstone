// middleware/auth.js - Session & Trusted Device verification and Role-Based Access Control (RBAC)
import { store } from "../db/store.js";
import { parseCookies } from "../utils/security.js";

export const SESSION_COOKIE_NAME = "jeol_session";
export const DEVICE_COOKIE_NAME = "jeol_device";

export async function getSessionUser(c) {
  const cookies = parseCookies(c.req.header("cookie") || "");
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (!rawCookie) return null;
  return await store.verifySessionCookie(rawCookie, c.env);
}

export async function getTrustedDevice(c) {
  const cookies = parseCookies(c.req.header("cookie") || "");
  const rawDevice = cookies[DEVICE_COOKIE_NAME];
  if (!rawDevice) return null;
  return await store.verifyDeviceCookie(rawDevice, c.env);
}

export function requireAuth(allowedRoles = ["karyawan", "owner"]) {
  return async (c, next) => {
    const user = await getSessionUser(c);
    if (!user) {
      return c.json({ success: false, message: "Sesi habis atau belum login. Silakan masuk kembali." }, 401);
    }
    if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
      return c.json({ success: false, message: "Akses ditolak. Fitur ini khusus untuk Owner / Finance." }, 403);
    }
    c.set("user", user);
    await next();
  };
}
