import { randomToken, cookieHeader } from "../../_shared.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const token = url.searchParams.get("token");

  if (!token) {
    return new Response("Missing token", { status: 400 });
  }

  const link = await env.DB.prepare(
    "SELECT * FROM magic_links WHERE token = ? AND used = 0 AND expires_at > datetime('now')"
  )
    .bind(token)
    .first();

  if (!link) {
    return new Response(expired(), { status: 400, headers: { "Content-Type": "text/html" } });
  }

  await env.DB.prepare("UPDATE magic_links SET used = 1 WHERE id = ?")
    .bind(link.id)
    .run();

  let user = await env.DB.prepare("SELECT * FROM users WHERE email = ?")
    .bind(link.email)
    .first();

  if (!user) {
    await env.DB.prepare("INSERT INTO users (email) VALUES (?)")
      .bind(link.email)
      .run();
    user = await env.DB.prepare("SELECT * FROM users WHERE email = ?")
      .bind(link.email)
      .first();
  }

  const sessionToken = randomToken();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  await env.DB.prepare(
    "INSERT INTO sessions (user_id, token, expires_at) VALUES (?, ?, ?)"
  )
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

function expired() {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Link Expired</title>
  <style>body{font-family:Inter,sans-serif;background:#0a0a0f;color:#e4e4ef;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
  .box{text-align:center;max-width:400px;padding:40px}.box h2{margin-bottom:12px}.box p{color:#8888a0;margin-bottom:24px}
  a{color:#818cf8;text-decoration:none}</style></head>
  <body><div class="box"><h2>Link expired</h2><p>This sign-in link has expired or was already used.</p><a href="/login">Request a new one</a></div></body></html>`;
}
