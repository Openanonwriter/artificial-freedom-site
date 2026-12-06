# Artificial Freedom - Company Website

Website and customer dashboard for [Artificial Freedom](https://artificialfreedom.com), home of **RCA Link**.

## Architecture

- **Landing page:** static HTML/CSS (`index.html`, `style.css`)
- **Login:** magic link auth via email (`login.html`)
- **Dashboard:** seats, machines, and one-time activation keys for RCA Link (`dashboard.html`, `dashboard.js`)
- **Backend:** a Cloudflare Worker (`src/worker.js`) with static assets and a D1 database for sign-in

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

### Licensing

Licenses are not kept in this site's database. They live in the license server (the `rcalink-license`
repository), which this Worker reaches through a service binding (`LICENSES`, to `rcalink-license-portal`) plus
the shared secret `PORTAL_SECRET`:

```bash
wrangler secret put PORTAL_SECRET   # the same value as in rcalink-license-portal
```

- A customer is whoever the license admin page lists with the same e-mail address they sign in with here.
- The dashboard shows their seats, the machines using them, and a button that makes a **one-time activation
  key** in the browser (`public/key.js`, a copy of the license server's `web/key.js`: keep them the same). Only
  the key's hash is sent; the key works once, on one machine, for a limited time (30 minutes; set in the license server's
  `crates/license-portal/wrangler.toml`, and this dashboard shows whatever it is), and is stored nowhere.
- Routes: `GET /api/license/status`, `POST /api/license/activation-key`, `POST /api/license/release-device`.
- The old `licenses` table in this site's database (the `AF-` keys) is no longer read. RCA Link never accepted
  those keys.

## Custom domain

In Cloudflare Pages > your project > Custom domains, add `artificialfreedom.com` and `www.artificialfreedom.com`.
