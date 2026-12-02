// routes/auth.js - Email+Password device gate, 4-digit PIN login, HttpOnly cookies & session check
import { Hono } from "hono";
import { store } from "../db/store.js";
import { parseCookies, getClientIpKey } from "../utils/security.js";
import {
  SESSION_COOKIE_NAME,
  DEVICE_COOKIE_NAME,
  getSessionUser,
  getTrustedDevice
} from "../middleware/auth.js";

export const authRouter = new Hono();

function buildCookieHeader(c, name, value, maxAgeSeconds) {
  const isHttps =
    c.req.url.startsWith("https://") ||
    c.req.header("x-forwarded-proto") === "https";
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

// Initial / Public-Safe Device Login (Email/Username + Password)
authRouter.post("/password-login", async (c) => {
  try {
    let body = {};
    try {
      body = await c.req.json();
    } catch {}
    const { identifier, email, password, rememberDevice = true, deviceName = "" } = body;
    const loginId = identifier ?? email ?? "";
    if (!loginId || !password) {
      return c.json({ success: false, message: "Email / username dan password wajib diisi." }, 400);
    }

    const ipKey = getClientIpKey(c);
    const userAgent = c.req.header("user-agent") || "";
    const result = await store.authenticateByPassword(
      { identifier: loginId, password, rememberDevice: Boolean(rememberDevice), deviceName, userAgent },
      c.env,
      ipKey
    );

    if (!result.success) {
      return c.json({ success: false, message: result.message }, result.status || 401);
    }

    c.header("Set-Cookie", buildCookieHeader(c, SESSION_COOKIE_NAME, result.signedCookie, 43200), { append: true });
    if (result.deviceCookie) {
      c.header("Set-Cookie", buildCookieHeader(c, DEVICE_COOKIE_NAME, result.deviceCookie, 2592000), { append: true });
    }
    return c.json({
      success: true,
      user: result.user,
      deviceAuthorized: Boolean(result.device),
      device: result.device
    });
  } catch (err) {
    return c.json({ success: false, message: "Terjadi kesalahan saat masuk." }, 500);
  }
});

// Self-service Password Reset via One-Time Recovery Code
authRouter.post("/reset-password-recovery", async (c) => {
  try {
    let body = {};
    try {
      body = await c.req.json();
    } catch {}
    const { identifier, email, recoveryCode, newPassword, revokeOtherDevices = false } = body;
    const ipKey = getClientIpKey(c);
    const currentDev = await getTrustedDevice(c);
    const result = await store.resetPasswordWithRecoveryCode(
      {
        identifier: identifier ?? email ?? "",
        recoveryCode,
        newPassword,
        revokeOtherDevices: Boolean(revokeOtherDevices)
      },
      currentDev?.id || null,
      c.env,
      ipKey
    );

    if (!result.success) {
      return c.json({ success: false, message: result.message }, result.status || 400);
    }
    return c.json(result);
  } catch (err) {
    return c.json({ success: false, message: "Terjadi kesalahan saat mereset password." }, 500);
  }
});

// Fast Daily PIN Login (Requires previously unlocked/trusted device cookie)
authRouter.post("/login", async (c) => {
  try {
    const trustedDevice = await getTrustedDevice(c);
    if (!trustedDevice) {
      return c.json({
        success: false,
        code: "DEVICE_NOT_AUTHORIZED",
        message: "Perangkat ini belum diaktifkan. Silakan masuk menggunakan Email & Password terlebih dahulu."
      }, 403);
    }

    let body = {};
    try {
      body = await c.req.json();
    } catch {}
    const { pin, role } = body;
    if (!pin) {
      return c.json({ success: false, message: "PIN wajib diisi." }, 400);
    }

    const ipKey = getClientIpKey(c);
    const result = await store.authenticate(pin, role, c.env, ipKey);
    if (!result.success) {
      return c.json({ success: false, message: result.message }, result.status || 401);
    }

    c.header("Set-Cookie", buildCookieHeader(c, SESSION_COOKIE_NAME, result.signedCookie, 43200));
    return c.json({ success: true, user: result.user, deviceAuthorized: true, device: trustedDevice });
  } catch (err) {
    return c.json({ success: false, message: "Terjadi kesalahan saat masuk." }, 500);
  }
});

authRouter.post("/logout", async (c) => {
  try {
    let body = {};
    try {
      body = await c.req.json();
    } catch {}
    const cookies = parseCookies(c.req.header("cookie") || "");
    const rawCookie = cookies[SESSION_COOKIE_NAME];
    if (rawCookie) {
      await store.revokeSessionCookie(rawCookie, c.env);
    }
    c.header("Set-Cookie", buildCookieHeader(c, SESSION_COOKIE_NAME, "", 0), { append: true });

    if (body && body.revokeDevice) {
      const rawDev = cookies[DEVICE_COOKIE_NAME];
      if (rawDev) {
        await store.revokeDeviceCookie(rawDev, c.env);
      }
      c.header("Set-Cookie", buildCookieHeader(c, DEVICE_COOKIE_NAME, "", 0), { append: true });
    }
    return c.json({ success: true, message: "Berhasil keluar." });
  } catch (err) {
    c.header("Set-Cookie", buildCookieHeader(c, SESSION_COOKIE_NAME, "", 0));
    return c.json({ success: true });
  }
});

authRouter.get("/me", async (c) => {
  try {
    const [user, device] = await Promise.all([getSessionUser(c), getTrustedDevice(c)]);
    if (!user) {
      return c.json({
        success: true,
        authenticated: false,
        user: null,
        deviceAuthorized: Boolean(device),
        device
      });
    }
    return c.json({
      success: true,
      authenticated: true,
      deviceAuthorized: Boolean(device),
      device,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        email: user.email || "",
        mustRotatePin: Boolean(user.mustRotatePin),
        mustChangePassword: Boolean(user.mustChangePassword),
        hasRecoveryCode: Boolean(user.hasRecoveryCode)
      }
    });
  } catch (err) {
    return c.json({ success: true, authenticated: false, user: null, deviceAuthorized: false, device: null });
  }
});
