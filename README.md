# Artificial Freedom - Company Website

Website and customer dashboard for [Artificial Freedom](https://artificialfreedom.com), home of **RCA Link**.

## Architecture

- **Landing page:** static HTML/CSS (`index.html`, `style.css`)
- **Login:** magic link auth via email (`login.html`)
- **Dashboard:** shows the customer's license key to copy into RCA Link (`dashboard.html`)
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
wrangler secret put RESEND_API_KEY   # from resend.com
wrangler secret put SESSION_SECRET   # random 64-char hex: openssl rand -hex 32
```

### 4. Deploy

Push to GitHub. Cloudflare Pages auto-deploys. The `functions/` directory is picked up as Pages Functions.

### 5. Email (Resend)

1. Sign up at [resend.com](https://resend.com)
2. Verify your domain (`artificialfreedom.com`)
3. Create an API key and set it as `RESEND_API_KEY`

### Issuing a license

Insert a row into the `licenses` table for a user:

```sql
INSERT INTO licenses (user_id, license_key, plan, status, expires_at)
VALUES (1, 'AF-XXXX-XXXX-XXXX', 'alpha', 'active', '2027-12-05T00:00:00Z');
```

The customer logs in, sees their key on the dashboard, and copies it into RCA Link.

## Custom domain

In Cloudflare Pages > your project > Custom domains, add `artificialfreedom.com` and `www.artificialfreedom.com`.
