// Downloads in the customer dashboard.
//
// The programs are GitHub releases of the (private) RCA Link repository, made by its build workflow
// when a build is released as a package: tag `pkg/<package>/<build>`. This Worker reads them with a
// read-only token (GITHUB_RELEASES_TOKEN) and hands a file to a signed-in customer only when that
// customer may have the package it belongs to. Nothing is public and no link to GitHub leaves here.
//
// Which packages a customer may have:
//   1. rows for their e-mail address in the table package_grants (set by hand). If there are any,
//      those are the customer's packages, and the plan rule is not used;
//   2. otherwise the PACKAGE_RULES variable: product -> plan -> package, "*" for any plan.
// Either way the customer needs a license that is active and has not ended.

const PACKAGE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const HIDDEN = new Set(["SHA256SUMS", "latest.json"]);

export function usableLicenses(licenses, now) {
  return (licenses || []).filter((l) => l.status === "active" && (l.expires_at === null || l.expires_at > now));
}

export function parseRules(text) {
  try {
    const rules = JSON.parse(text || "{}");
    return rules && typeof rules === "object" && !Array.isArray(rules) ? rules : {};
  } catch (_) {
    return {};
  }
}

// The packages for these licenses: grants if there are any, else the plan rules. Sorted, no doubles.
export function packagesFor(licenses, grants, rules, now) {
  const usable = usableLicenses(licenses, now);
  if (usable.length === 0) return [];
  const out = new Set();
  const granted = (grants || []).filter((g) => PACKAGE.test(g));
  if (granted.length > 0) {
    for (const g of granted) out.add(g);
  } else {
    for (const l of usable) {
      const byPlan = rules[l.product];
      if (!byPlan || typeof byPlan !== "object") continue;
      const p = Object.prototype.hasOwnProperty.call(byPlan, l.plan) ? byPlan[l.plan] : byPlan["*"];
      if (typeof p === "string" && PACKAGE.test(p)) out.add(p);
    }
  }
  return [...out].sort();
}

// The newest published release of a package: by the time it was published. (GitHub's own order goes
// by the commit's date, which two releases of one commit share.)
export function pickRelease(releases, pkg) {
  const prefix = "pkg/" + pkg + "/";
  const mine = (releases || []).filter((r) => !r.draft && !r.prerelease && typeof r.tag_name === "string" && r.tag_name.startsWith(prefix));
  mine.sort((a, b) => String(b.published_at || "").localeCompare(String(a.published_at || "")));
  return mine[0] || null;
}

export function fileLabel(name) {
  const z = /-(linux|windows)-(x64|arm64)\.zip$/.exec(name);
  if (z) return (z[1] === "linux" ? "Linux" : "Windows") + " (" + z[2] + ")";
  if (name === "rcalink-view.exe") return "Windows app (x64)";
  if (name === "rcalink.exe") return "Windows agent and bridge program (x64)";
  const m = /-linux-(x64|arm64)\.(run|tar\.gz)$/.exec(name);
  if (m) return (m[2] === "run" ? "Linux installer" : "Linux archive, for installing by hand") + " (" + m[1] + ")";
  return name;
}

// One line on what a download holds, for the two zips customers get.
export function fileAbout(name) {
  const z = /-(linux|windows)-(x64|arm64)\.zip$/.exec(name);
  if (!z) return null;
  return z[1] === "linux"
    ? "The RCA Link app for Linux with its installer (unzip, then: sh install.sh), and the agent programs for Windows and Linux boxes."
    : "The RCA Link app for Windows (unzip, then start rcalink-view.exe), and the agent programs for Windows and Linux boxes.";
}

// "<64 hex>  <name>" lines, as sha256sum writes them.
export function parseSums(text) {
  const sums = {};
  for (const line of (text || "").split("\n")) {
    const m = /^([0-9a-f]{64})  ([A-Za-z0-9._-]+)$/.exec(line.trim());
    if (m) sums[m[2]] = m[1];
  }
  return sums;
}

// What the dashboard gets for one package: no ids, no GitHub addresses.
export function describe(pkg, release, sums) {
  const files = (release.assets || [])
    .filter((a) => FILE.test(a.name) && !HIDDEN.has(a.name) && a.state === "uploaded")
    .map((a) => ({ name: a.name, label: fileLabel(a.name), about: fileAbout(a.name), size: a.size, sha256: sums[a.name] || null }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return { package: pkg, build: release.tag_name.slice(("pkg/" + pkg + "/").length), published_at: release.published_at, files };
}

function gh(env, path, accept) {
  return fetch("https://api.github.com/repos/" + env.GITHUB_REPO + path, {
    headers: {
      Authorization: "Bearer " + env.GITHUB_RELEASES_TOKEN,
      Accept: accept || "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "artificialfreedom-site",
    },
    redirect: "manual",
  });
}

// An asset's bytes. GitHub answers with a redirect to a short-lived address; that one is fetched
// without our token, so the token never goes anywhere but api.github.com.
async function assetBody(env, id) {
  const first = await gh(env, "/releases/assets/" + id, "application/octet-stream");
  if (first.status === 200) return first;
  const to = first.headers.get("Location");
  if (first.status < 300 || first.status >= 400 || !to) return null;
  const res = await fetch(to);
  return res.ok ? res : null;
}

async function releases(env) {
  if (!env.GITHUB_RELEASES_TOKEN || !env.GITHUB_REPO) return null;
  const res = await gh(env, "/releases?per_page=100");
  if (res.status !== 200) return null;
  return res.json();
}

async function grantsFor(env, email) {
  try {
    const rows = await env.DB.prepare("SELECT package FROM package_grants WHERE email = ? COLLATE NOCASE").bind(email).all();
    return (rows.results || []).map((r) => r.package);
  } catch (_) {
    return []; // the table is not there yet: plan rules only
  }
}

// `licenses` is what the license server says about this signed-in customer.
export async function listDownloads(env, email, licenses, now) {
  const packages = packagesFor(licenses, await grantsFor(env, email), parseRules(env.PACKAGE_RULES), now);
  if (packages.length === 0) return { packages: [] };
  const all = await releases(env);
  if (all === null) return { packages: [], error: "Downloads are unavailable right now." };
  const out = [];
  for (const pkg of packages) {
    const rel = pickRelease(all, pkg);
    if (!rel) continue;
    const sumsAsset = (rel.assets || []).find((a) => a.name === "SHA256SUMS");
    let sums = {};
    if (sumsAsset) {
      const body = await assetBody(env, sumsAsset.id);
      if (body) sums = parseSums(await body.text());
    }
    out.push(describe(pkg, rel, sums));
  }
  return { packages: out };
}

// One file, for a customer who may have its package. Returns a Response, or a status number.
export async function download(env, email, licenses, now, pkg, name) {
  if (!PACKAGE.test(pkg || "") || !FILE.test(name || "") || HIDDEN.has(name)) return 400;
  const packages = packagesFor(licenses, await grantsFor(env, email), parseRules(env.PACKAGE_RULES), now);
  if (!packages.includes(pkg)) return 403;
  const all = await releases(env);
  if (all === null) return 502;
  const rel = pickRelease(all, pkg);
  const asset = rel && (rel.assets || []).find((a) => a.name === name && a.state === "uploaded");
  if (!asset) return 404;
  const body = await assetBody(env, asset.id);
  if (!body) return 502;
  return new Response(body.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(asset.size),
      "Content-Disposition": 'attachment; filename="' + name + '"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
