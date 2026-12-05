import { json, getUser } from "../../_shared.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);

  const licenses = await env.DB.prepare(
    "SELECT activation_code, plan, status, machine_id, activated_at, expires_at FROM licenses WHERE user_id = ? ORDER BY created_at DESC"
  )
    .bind(user.id)
    .all();

  const billing = await env.DB.prepare(
    "SELECT plan, status, current_period_end FROM billing WHERE user_id = ? ORDER BY created_at DESC LIMIT 1"
  )
    .bind(user.id)
    .first();

  return json({
    email: user.email,
    licenses: licenses.results || [],
    billing: billing || null,
  });
}
