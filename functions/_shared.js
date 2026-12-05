export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function cookieHeader(name, value, maxAge) {
  const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "Secure", "SameSite=Lax"];
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  return parts.join("; ");
}

export function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const pair of header.split(";")) {
    const [k, ...v] = pair.trim().split("=");
    if (k) cookies[k.trim()] = v.join("=").trim();
  }
  return cookies;
}

export async function getUser(db, request) {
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

export async function sendMagicLinkEmail(env, email, url) {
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
