import { json, getUser } from "../../_shared.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);

  const license = await env.DB.prepare(
    `SELECT license_key, plan, status, machine_id, activated_at, expires_at
     FROM licenses WHERE user_id = ?
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first();

  return json({
    email: user.email,
    license: license || null,
  });
}
