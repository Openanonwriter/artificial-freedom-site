# Artificial Freedom - Company Website

Static site for [Artificial Freedom](https://artificialfreedom.com), home of **RCA Link**.

## Deploy to Cloudflare Pages

1. Push this repo to GitHub.
2. Go to [Cloudflare Dashboard](https://dash.cloudflare.com) > Workers & Pages > Create > Pages > Connect to Git.
3. Select this repository.
4. Build settings:
   - **Framework preset:** None
   - **Build command:** (leave empty)
   - **Build output directory:** `/` (or `.`)
5. Deploy.

Cloudflare Pages will serve `index.html` and `style.css` directly. No build step needed.

## Alpha form

The contact form in `index.html` points to a Formspree placeholder (`https://formspree.io/f/PLACEHOLDER`).
Replace `PLACEHOLDER` with your Formspree form ID, or swap it for Cloudflare Workers, a Google Form, or any endpoint.

## Custom domain

In Cloudflare Pages > your project > Custom domains, add your domain. If your DNS is already on Cloudflare it configures automatically.
