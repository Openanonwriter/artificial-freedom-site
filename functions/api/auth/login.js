import { json, randomToken, sendMagicLinkEmail } from "../../_shared.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  const { email } = await request.json();

  if (!email || !email.includes("@")) {
    return json({ error: "Valid email required" }, 400);
  }

  const token = randomToken();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  await env.DB.prepare(
    "INSERT INTO magic_links (email, token, expires_at) VALUES (?, ?, ?)"
  )
    .bind(email.toLowerCase().trim(), token, expiresAt)
    .run();

  const url = `${env.SITE_URL}/api/auth/verify?token=${token}`;
  await sendMagicLinkEmail(env, email, url);

  return json({ ok: true });
}
