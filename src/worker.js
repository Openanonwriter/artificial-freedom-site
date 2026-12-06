import { listDownloads, download } from "./downloads.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

function cookieHeader(name, value, maxAge) {
  const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "Secure", "SameSite=Lax"];
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  return parts.join("; ");
}

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const pair of header.split(";")) {
    const [k, ...v] = pair.trim().split("=");
    if (k) cookies[k.trim()] = v.join("=").trim();
  }
  return cookies;
}

async function getUser(db, request) {
  const cookies = parseCookies(request.headers.get("Cookie"));
  const token = cookies.session;
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.created_at FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > datetime('now')`
    )
    .bind(token)
    .first();
  return row || null;
}

async function sendMagicLinkEmail(env, email, url) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.FROM_EMAIL,
      to: email,
      subject: "Sign in to Artificial Freedom",
      html: `
        <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; padding: 40px 20px;">
          <h2 style="color: #111; margin-bottom: 8px;">Sign in to Artificial Freedom</h2>
          <p style="color: #555; line-height: 1.6;">Click the button below to sign in. This link expires in 15 minutes.</p>
          <a href="${url}" style="display: inline-block; margin: 24px 0; padding: 12px 32px; background: #6366f1; color: #fff; text-decoration: none; border-radius: 8px; font-weight: 600;">Sign In</a>
          <p style="color: #999; font-size: 13px;">If you didn't request this, you can ignore this email.</p>
        </div>
      `,
    }),
  });
  return res.ok;
}

async function handleLogin(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const { email } = await request.json();
  if (!email || !email.includes("@")) return json({ error: "Valid email required" }, 400);

  const token = randomToken();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await env.DB.prepare("INSERT INTO magic_links (email, token, expires_at) VALUES (?, ?, ?)")
    .bind(email.toLowerCase().trim(), token, expiresAt)
    .run();

  const url = `${env.SITE_URL}/api/auth/verify?token=${token}`;
  await sendMagicLinkEmail(env, email, url);
  return json({ ok: true });
}

async function handleVerify(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  if (!token) return new Response("Missing token", { status: 400 });

  const link = await env.DB.prepare(
    "SELECT * FROM magic_links WHERE token = ? AND used = 0 AND expires_at > datetime('now')"
  ).bind(token).first();

  if (!link) {
    return new Response(expiredPage(), { status: 400, headers: { "Content-Type": "text/html" } });
  }

  await env.DB.prepare("UPDATE magic_links SET used = 1 WHERE id = ?").bind(link.id).run();

  let user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(link.email).first();
  if (!user) {
    await env.DB.prepare("INSERT INTO users (email) VALUES (?)").bind(link.email).run();
    user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(link.email).first();
  }

  const sessionToken = randomToken();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare("INSERT INTO sessions (user_id, token, expires_at) VALUES (?, ?, ?)")
    .bind(user.id, sessionToken, expiresAt)
    .run();

  return new Response(null, {
    status: 302,
    headers: {
      Location: "/dashboard",
      "Set-Cookie": cookieHeader("session", sessionToken, 30 * 24 * 60 * 60),
    },
  });
}

async function handleLogout(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const cookies = parseCookies(request.headers.get("Cookie"));
  const token = cookies.session;
  if (token) {
    await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(token).run();
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/",
      "Set-Cookie": cookieHeader("session", "", 0),
    },
  });
}

// The license server (the rcalink-license repository) is reached through a service binding to its
// portal-facing Worker, which has no address of its own. This Worker has signed the customer in and
// vouches for their e-mail address; the license server limits everything to the customer who has it.
// No license key is stored or handled here: the dashboard makes a one-time key in the browser and
// only its hash passes through.
async function licenseServer(env, path, body) {
  if (!env.LICENSES || !env.PORTAL_SECRET) {
    return { status: 503, data: { code: "not_set_up", message: "Licensing is not set up yet." } };
  }
  const res = await env.LICENSES.fetch("https://license-server" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-RCL-Portal-Secret": env.PORTAL_SECRET },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* not JSON */ }
  if (data === null) return { status: 502, data: { code: "server_error", message: "The license server did not answer." } };
  return { status: res.status, data };
}

// A change must come from our own dashboard: a custom header (another site cannot send one), JSON,
// and the browser's own word on where the request came from.
function fromDashboard(request, env) {
  if (request.headers.get("X-AF-Dashboard") !== "1") return false;
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) return false;
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(env.SITE_URL).origin && origin !== new URL(request.url).origin) return false;
  return true;
}

async function handleLicenseStatus(request, env) {
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);

  const { status, data } = await licenseServer(env, "/v1/summary", { email: user.email });
  // Signed in, but not (yet) a customer with a license: an empty dashboard, not an error.
  if (status === 404 && data.code === "no_customer") {
    return json({ email: user.email, customer: null, total: 0, used: 0, available: 0, licenses: [], devices: [] });
  }
  if (status !== 200) return json({ email: user.email, error: data.message || "Licensing is unavailable." }, status === 503 ? 503 : 502);
  return json({ email: user.email, ...data });
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 2048) return null;
  try { return JSON.parse(text); } catch (_) { return null; }
}

// Registers the hash of a key the dashboard just made in the browser. The key itself never arrives here.
async function handleActivationKey(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);
  if (!fromDashboard(request, env)) return json({ error: "Not allowed" }, 403);
  const body = await readJson(request);
  if (!body || typeof body.key_hash !== "string" || !/^[0-9a-f]{64}$/.test(body.key_hash) || Object.keys(body).length !== 1) {
    return json({ error: "Bad request" }, 400);
  }
  const { status, data } = await licenseServer(env, "/v1/activation-key", { email: user.email, product: "rcalink", key_hash: body.key_hash });
  if (status !== 200) return json({ error: data.message || "Could not make an activation key." }, status >= 500 ? 502 : status);
  return json({ expires_at: data.expires_at, valid_seconds: data.valid_seconds });
}

async function handleReleaseDevice(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);
  if (!fromDashboard(request, env)) return json({ error: "Not allowed" }, 403);
  const body = await readJson(request);
  if (!body || !Number.isSafeInteger(body.device_id) || body.device_id < 1 || Object.keys(body).length !== 1) {
    return json({ error: "Bad request" }, 400);
  }
  const { status, data } = await licenseServer(env, "/v1/release-device", { email: user.email, device_id: body.device_id });
  if (status !== 200) return json({ error: data.message || "Could not free this machine." }, status >= 500 ? 502 : status);
  return json({ ok: true });
}

// The customer's licenses as the license server has them, for deciding what they may download.
async function licensesOf(env, user) {
  const { status, data } = await licenseServer(env, "/v1/summary", { email: user.email });
  if (status === 404 && data.code === "no_customer") return { licenses: [], now: Date.now() / 1000 };
  if (status !== 200) return null;
  return { licenses: data.licenses || [], now: data.now || Date.now() / 1000 };
}

async function handleDownloads(request, env) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);
  const lic = await licensesOf(env, user);
  if (lic === null) return json({ packages: [], error: "Downloads are unavailable right now." }, 502);
  return json(await listDownloads(env, user.email, lic.licenses, lic.now));
}

async function handleDownload(request, env, url) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);
  const lic = await licensesOf(env, user);
  if (lic === null) return json({ error: "Downloads are unavailable right now." }, 502);
  const res = await download(env, user.email, lic.licenses, lic.now, url.searchParams.get("package"), url.searchParams.get("file"));
  if (typeof res !== "number") return res;
  const why = { 400: "Bad request", 403: "This download is not part of your license.", 404: "Not found", 502: "Downloads are unavailable right now." };
  return json({ error: why[res] || "Error" }, res);
}

async function handleAlphaRequest(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const ct = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!ct.startsWith("application/json")) return json({ error: "Bad request" }, 400);

  let body;
  try { body = await request.json(); } catch (_) { return json({ error: "Bad request" }, 400); }

  const email = (body.email || "").replace(/\s/g, "").toLowerCase();
  if (!email || !email.includes("@") || email.length > 320) return json({ error: "Valid email required" }, 400);

  const company = (body.company || "").trim().slice(0, 200) || null;
  const message = (body.message || "").trim().slice(0, 2000) || null;
  const ip = request.headers.get("CF-Connecting-IP") || null;

  await env.DB.prepare(
    "INSERT INTO alpha_requests (email, company, message, ip) VALUES (?, ?, ?, ?)"
  ).bind(email, company, message, ip).run();

  if (env.RESEND_API_KEY) {
    try {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: env.NOTIFY_FROM || env.FROM_EMAIL,
          to: env.NOTIFY_TO || env.FROM_EMAIL,
          subject: `Alpha request: ${email}`,
          html: `<p><b>Email:</b> ${email}</p>`
            + (company ? `<p><b>Company:</b> ${company}</p>` : "")
            + (message ? `<p><b>Message:</b> ${message}</p>` : ""),
        }),
      });
    } catch (_) { /* notification is best-effort */ }
  }

  return json({ ok: true });
}

function expiredPage() {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Link Expired</title>
  <style>body{font-family:Inter,sans-serif;background:#0a0a0f;color:#e4e4ef;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
  .box{text-align:center;max-width:400px;padding:40px}.box h2{margin-bottom:12px}.box p{color:#8888a0;margin-bottom:24px}
  a{color:#818cf8;text-decoration:none}</style></head>
  <body><div class="box"><h2>Link expired</h2><p>This sign-in link has expired or was already used.</p><a href="/login">Request a new one</a></div></body></html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/auth/login") return handleLogin(request, env);
    if (path === "/api/auth/verify") return handleVerify(request, env);
    if (path === "/api/auth/logout") return handleLogout(request, env);
    if (path === "/api/license/status") return handleLicenseStatus(request, env);
    if (path === "/api/license/activation-key") return handleActivationKey(request, env);
    if (path === "/api/license/release-device") return handleReleaseDevice(request, env);
    if (path === "/api/downloads") return handleDownloads(request, env);
    if (path === "/api/download") return handleDownload(request, env, url);
    if (path === "/api/alpha/request") return handleAlphaRequest(request, env);

    if (path.startsWith("/api/")) return json({ error: "Not found" }, 404);

    return env.ASSETS.fetch(request);
  },
};
