import { getUser } from "./_shared.js";

const PUBLIC = ["/api/auth/login", "/api/auth/verify", "/api/billing/webhook"];

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  if (PUBLIC.some((p) => url.pathname.startsWith(p))) {
    return next();
  }

  if (url.pathname.startsWith("/api/")) {
    const user = await getUser(env.DB, request);
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    context.data = { user };
  }

  return next();
}
