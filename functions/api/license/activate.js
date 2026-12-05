import { json, getUser } from "../../_shared.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);

  const { code } = await request.json();
  if (!code || typeof code !== "string") {
    return json({ error: "Activation code required" }, 400);
  }

  const license = await env.DB.prepare(
    "SELECT * FROM licenses WHERE activation_code = ?"
  )
    .bind(code.trim())
    .first();

  if (!license) {
    return json({ error: "Invalid activation code" }, 404);
  }

  if (license.status === "active") {
    return json({ error: "This code is already active" }, 400);
  }

  if (license.user_id && license.user_id !== user.id) {
    return json({ error: "This code belongs to another account" }, 403);
  }

  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

  await env.DB.prepare(
    "UPDATE licenses SET user_id = ?, status = 'active', activated_at = datetime('now'), expires_at = ? WHERE id = ?"
  )
    .bind(user.id, expiresAt, license.id)
    .run();

  return json({ ok: true, expires_at: expiresAt });
}
