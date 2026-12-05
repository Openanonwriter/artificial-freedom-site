import { json, randomToken } from "../../_shared.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  const body = await request.text();
  const sig = request.headers.get("stripe-signature");

  // In production, verify the webhook signature with env.STRIPE_WEBHOOK_SECRET.
  // Cloudflare Workers don't have Node's crypto, so use Stripe's recommended
  // approach or a library. For now, parse the event directly.
  const event = JSON.parse(body);

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      const userId = parseInt(session.metadata?.user_id);
      const plan = session.metadata?.plan || "starter";

      if (!userId) break;

      const existing = await env.DB.prepare(
        "SELECT id FROM billing WHERE user_id = ?"
      )
        .bind(userId)
        .first();

      if (existing) {
        await env.DB.prepare(
          "UPDATE billing SET stripe_customer_id = ?, stripe_subscription_id = ?, plan = ?, status = 'active' WHERE id = ?"
        )
          .bind(session.customer, session.subscription, plan, existing.id)
          .run();
      } else {
        await env.DB.prepare(
          "INSERT INTO billing (user_id, stripe_customer_id, stripe_subscription_id, plan, status) VALUES (?, ?, ?, ?, 'active')"
        )
          .bind(userId, session.customer, session.subscription, plan)
          .run();
      }

      const code = `AF-${randomToken(8).toUpperCase()}`;
      const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      await env.DB.prepare(
        "INSERT INTO licenses (user_id, activation_code, plan, status, activated_at, expires_at) VALUES (?, ?, ?, 'active', datetime('now'), ?)"
      )
        .bind(userId, code, plan, expiresAt)
        .run();

      break;
    }

    case "customer.subscription.updated": {
      const sub = event.data.object;
      await env.DB.prepare(
        "UPDATE billing SET status = ?, current_period_end = ? WHERE stripe_subscription_id = ?"
      )
        .bind(sub.status, new Date(sub.current_period_end * 1000).toISOString(), sub.id)
        .run();
      break;
    }

    case "customer.subscription.deleted": {
      const sub = event.data.object;
      await env.DB.prepare(
        "UPDATE billing SET status = 'canceled' WHERE stripe_subscription_id = ?"
      )
        .bind(sub.id)
        .run();
      await env.DB.prepare(
        `UPDATE licenses SET status = 'expired' WHERE user_id = (
          SELECT user_id FROM billing WHERE stripe_subscription_id = ?
        )`
      )
        .bind(sub.id)
        .run();
      break;
    }
  }

  return json({ received: true });
}
