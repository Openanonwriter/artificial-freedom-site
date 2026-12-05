import { json, getUser } from "../../_shared.js";

const PLANS = {
  starter: { name: "Starter", price_id: "" },
  pro: { name: "Pro", price_id: "" },
};

export async function onRequestPost(context) {
  const { request, env } = context;
  const user = await getUser(env.DB, request);
  if (!user) return json({ error: "Unauthorized" }, 401);

  const { plan } = await request.json();
  if (!PLANS[plan]) {
    return json({ error: "Invalid plan" }, 400);
  }

  const priceId = PLANS[plan].price_id || env[`STRIPE_PRICE_${plan.toUpperCase()}`];
  if (!priceId) {
    return json({ error: "Plan not configured yet" }, 500);
  }

  let billing = await env.DB.prepare(
    "SELECT stripe_customer_id FROM billing WHERE user_id = ? LIMIT 1"
  )
    .bind(user.id)
    .first();

  let customerId = billing?.stripe_customer_id;

  if (!customerId) {
    const customerRes = await fetch("https://api.stripe.com/v1/customers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ email: user.email }),
    });
    const customer = await customerRes.json();
    customerId = customer.id;
  }

  const params = new URLSearchParams({
    "mode": "subscription",
    "customer": customerId,
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    "success_url": `${env.SITE_URL}/dashboard?billing=success`,
    "cancel_url": `${env.SITE_URL}/dashboard?billing=cancel`,
    "metadata[user_id]": String(user.id),
    "metadata[plan]": plan,
  });

  const sessionRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const session = await sessionRes.json();

  if (!session.url) {
    return json({ error: "Failed to create checkout session" }, 500);
  }

  return json({ url: session.url });
}
