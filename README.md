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

## Standalone tools

Every tool is one file, runs on Windows and Linux, and writes a text or JSON
report. Built for RMM deployment: drop it on a box, get a report back.

### HuntFacts

Read-only threat-hunt snapshot: autoruns, services, scheduled tasks, users,
network and LOLDrivers hash check in a single portable exe.

The closest alternatives are KAPE (Kroll, free but needs YAML targets
configured) and Velociraptor (AGPL, needs a server to build a collector).
Sysinternals Autoruns CLI covers only autoruns. None of them combine all of
these checks in one portable binary with text/JSON output — KAPE and
Velociraptor are frameworks that need setup, not something you drop on a box
via RMM and get a report back.

### DiskHealthFacts

Disk health via SMART and NVMe data, using CrystalDiskInfo's rules. Reports a
Good / Caution / Bad verdict with the reason spelled out.

smartctl (smartmontools, GPL) is the standard CLI but gives raw SMART data with
no health verdict. CrystalDiskInfo gives Good / Caution / Bad verdicts but is
GUI only — no CLI, cannot be scripted or deployed via RMM. DiskHealthFacts is
the only tool that combines CrystalDiskInfo's actual health rules with
scriptable CLI output in a single cross-platform binary.

### DiskSizeFacts

Per-disk total / used / free space and the largest files. On NTFS it reads the
Master File Table directly instead of walking folders.

WizTree is the closest (also reads NTFS MFT for speed), but it is GUI-first,
Windows-only, and its licence prohibits free commercial use — a problem for
MSPs. ncdu and dust are Linux-only CLI tools with no MFT support. DiskSizeFacts
is the only MFT-based CLI disk analyser that works cross-platform in one file.

### MinidumpFacts

Crash dump analysis: why a Windows machine blue-screened or a program crashed,
read from minidump files. Identifies the bugcheck, faulting driver, and stack
trace — no debugger, no symbol server, no WinDbg expertise needed.

BlueScreenView (NirSoft) is the go-to lightweight viewer but is GUI only, has
no stack traces, and cannot easily be pointed at arbitrary dump files. WinDbg
does full analysis but needs symbol server setup and significant expertise.
MinidumpFacts is the only tool that does full dump analysis in a single
portable binary without external dependencies.

## Custom domain

In Cloudflare Pages > your project > Custom domains, add `artificialfreedom.com` and `www.artificialfreedom.com`.

### Downloads

Signed-in customers with a license that is active and has not ended get a **Downloads** panel next to their
activation keys (`src/downloads.js`). The files are GitHub releases of the private RCA Link repository, made by
its build workflow only when a build is released as a package (tag `pkg/<package>/<build>`): this Worker reads
them with a read-only token and streams a file to the customer. Nothing is public, and no GitHub address or
token reaches the browser.

```bash
wrangler secret put GITHUB_RELEASES_TOKEN   # fine-grained token: read-only Contents on the RCA Link repository only
wrangler d1 execute artificialfreedom-db --remote --file=schema.sql   # adds the package_grants table
```

- Which package a customer gets: `PACKAGE_RULES` in `wrangler.toml` maps the license's product and plan to a
  package name (`"*"` = any plan). To give one customer something else, add rows to `package_grants`; a customer
  with rows there gets exactly those packages and the plan rule is not used:

  ```bash
  wrangler d1 execute artificialfreedom-db --remote \
    --command "INSERT INTO package_grants (email, package, note) VALUES ('person@example.com', 'acme', 'custom build')"
  ```
- The newest published release of a package is the one shown. A package nobody has released shows nothing.
- Routes: `GET /api/downloads` (the list: package, build, files with size and SHA-256),
  `GET /api/download?package=...&file=...` (one file, checked against the customer's packages again).
- Tried on the live site (2026-12-06 UTC): a licensed account saw the `standard` package's six files; a download
  matched its SHA-256; another package and `SHA256SUMS` were refused; signed out, both routes answer 401. Not
  tried: a customer with rows in `package_grants`, and an account whose license has ended.

