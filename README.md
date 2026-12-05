# Artificial Freedom - Company Website

Website and customer dashboard for [Artificial Freedom](https://artificialfreedom.com), home of **RCA Link**.

## Architecture

- **Landing page:** static HTML/CSS (`index.html`, `style.css`)
- **Login:** magic link auth via email (`login.html`)
- **Dashboard:** license status, activation codes, Stripe billing (`dashboard.html`)
- **Backend:** Cloudflare Pages Functions (`functions/`) with D1 database

## Setup

### 1. Create the D1 database

```bash
wrangler d1 create artificialfreedom-db
```

Copy the `database_id` into `wrangler.toml`.

### 2. Apply the schema

```bash
wrangler d1 execute artificialfreedom-db --file=schema.sql
```

### 3. Set secrets

```bash
wrangler secret put RESEND_API_KEY        # from resend.com
wrangler secret put SESSION_SECRET        # random 64-char hex
wrangler secret put STRIPE_SECRET_KEY     # from stripe.com
wrangler secret put STRIPE_WEBHOOK_SECRET # from stripe webhook endpoint
wrangler secret put STRIPE_PRICE_STARTER  # Stripe price ID for starter plan
wrangler secret put STRIPE_PRICE_PRO      # Stripe price ID for pro plan
```

### 4. Deploy

Push to GitHub. Cloudflare Pages auto-deploys on push. The `functions/` directory is picked up automatically as Pages Functions.

### 5. Stripe webhook

In the Stripe dashboard, create a webhook endpoint pointing to:
```
https://artificialfreedom.com/api/billing/webhook
```
Events to listen for: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`.

### 6. Email (Resend)

1. Sign up at [resend.com](https://resend.com)
2. Verify your domain (`artificialfreedom.com`)
3. Create an API key and set it as `RESEND_API_KEY`

## Alpha form

The contact form on the landing page uses a Formspree placeholder. Replace `PLACEHOLDER` in `index.html` with your Formspree form ID.

## Custom domain

In Cloudflare Pages > your project > Custom domains, add `artificialfreedom.com` and `www.artificialfreedom.com`.
