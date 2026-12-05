// Publishes the release list the public "What's new" page reads.
//
// Source of truth is `marketlink_releases` — rows a release manager publishes
// after a deployment is live (`scripts/publish-release.mjs` does that from the
// commit history). This script never writes to the database. It reads the
// published rows with the public key and writes two files into `dist/`:
//
//   /release-notes.json   the list the page fetches
//   /release-notes.html   the same page with the list already in its bytes
//
// The second one matters for the same reason `prerender-heads.mjs` exists: a
// crawler that does not run JavaScript would otherwise see an empty list.
//
// It never fails a build. A database that is briefly unreachable must not block
// a release — it writes an empty list and says so.
//
//   node scripts/generate-release-notes.mjs

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (file) => readFileSync(join(ROOT, file), "utf8");

try {
  process.loadEnvFile(join(ROOT, ".env"));
} catch {
  /* no .env: real environment variables may be present */
}
try {
  process.loadEnvFile(join(ROOT, ".env.local"));
} catch {
  /* optional */
}

const SITE_URL = /export const SITE_URL = "([^"]+)"/.exec(read("src/lib/seo.ts"))?.[1];
if (!SITE_URL) throw new Error("generate-release-notes: SITE_URL could not be read");

const SUPABASE_URL = process.env["VITE_SUPABASE_URL"] ?? process.env["SUPABASE_URL"] ?? "";
const SUPABASE_KEY =
  process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"] ?? "";

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

async function fetchReleases() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.warn("release-notes: no Supabase URL/key in the environment; writing an empty list");
    return [];
  }
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/marketlink_release_feed`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_limit: 50 }),
    });
    if (!response.ok) {
      console.warn(`release-notes: release feed answered ${response.status}; writing an empty list`);
      return [];
    }
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch (error) {
    console.warn(`release-notes: could not reach the release feed (${error?.message ?? error})`);
    return [];
  }
}

const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);

const releases = (await fetchReleases()).map((entry) => ({
  version: typeof entry?.version === "string" ? entry.version : "",
  title: typeof entry?.title === "string" ? entry.title : "",
  summary: typeof entry?.summary === "string" ? entry.summary : null,
  highlights: list(entry?.highlights),
  fixes: list(entry?.fixes),
  published_at: typeof entry?.published_at === "string" ? entry.published_at : new Date().toISOString(),
}));

const outDir = join(ROOT, "dist");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "release-notes.json"), `${JSON.stringify({ releases }, null, 2)}\n`);

// ---------------------------------------------------------------- static page
const shell = read("dist/index.html");
const failures = [];

function replaceTag(html, pattern, replacement, label) {
  const matches = html.match(new RegExp(pattern.source, "g")) ?? [];
  if (matches.length !== 1) {
    failures.push(`${label}: expected 1 match, found ${matches.length}`);
    return html;
  }
  return html.replace(pattern, replacement);
}

const title = "SAVO release notes — what changed, and when";
const description =
  "Every SAVO update that has gone live, described from the changes it actually made: new features, fixes and improvements, with the version and date.";

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(date)
    : "";
};

const releaseHtml = releases.length
  ? releases
      .map((release) => {
        const highlights = release.highlights.length
          ? `<h3>New and improved</h3><ul>${release.highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
          : "";
        const fixes = release.fixes.length
          ? `<h3>Fixed</h3><ul>${release.fixes.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
          : "";
        return [
          `<article>`,
          `<h2>${escapeHtml(release.title)}</h2>`,
          `<p><small>${escapeHtml(release.version)} · ${escapeHtml(formatDate(release.published_at))}</small></p>`,
          release.summary ? `<p>${escapeHtml(release.summary)}</p>` : "",
          highlights,
          fixes,
          `</article>`,
        ]
          .filter(Boolean)
          .join("");
      })
      .join("")
  : `<p>No release note has been published yet. SAVO only announces an update once it is deployed and checked, and this page is built from that published list.</p>`;

const body = [
  "<!--seo-body:start-->",
  `<div data-seo-prerender style="background:#f7f2ea;color:#2b241f;font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:2.5rem 1.5rem;line-height:1.6">`,
  `<main style="max-width:44rem;margin:0 auto">`,
  `<h1 style="margin:0 0 1rem;font-size:2rem;line-height:1.15">What changed, and when.</h1>`,
  `<p style="margin:0 0 1.5rem">SAVO publishes a note after an update is live, not before. Each one is written from the changes that release actually made, and the same list appears in the notification bell inside the app.</p>`,
  releaseHtml,
  `<p style="margin:1.75rem 0 0;font-size:.9rem"><a href="/" style="color:#6f5838">SAVO</a> · <a href="/features" style="color:#6f5838">Features</a> · <a href="/solutions" style="color:#6f5838">Solutions</a> · <a href="/guest" style="color:#6f5838">Guest preview</a></p>`,
  `</main></div>`,
  `<script>document.currentScript.previousElementSibling.remove();document.currentScript.remove();</script>`,
  "<!--seo-body:end-->",
].join("");

let html = shell.replace(/<!--seo-body:start-->[\s\S]*?<!--seo-body:end-->/, body);
if (html === shell) failures.push("the built shell has no SEO body markers");

const url = `${SITE_URL}/release-notes`;
html = replaceTag(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`, "title");
html = replaceTag(
  html,
  /<meta name="description" content="[^"]*"\s*\/>/,
  `<meta name="description" content="${escapeHtml(description)}"/>`,
  "description",
);
html = replaceTag(
  html,
  /<meta name="robots" content="[^"]*"\s*\/>/,
  `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"/>`,
  "robots",
);
html = replaceTag(
  html,
  /<meta property="og:title" content="[^"]*"\s*\/>/,
  `<meta property="og:title" content="${escapeHtml(title)}"/>`,
  "og:title",
);
html = replaceTag(
  html,
  /<meta property="og:description" content="[^"]*"\s*\/>/,
  `<meta property="og:description" content="${escapeHtml(description)}"/>`,
  "og:description",
);
html = replaceTag(
  html,
  /<meta property="og:url" content="[^"]*"\s*\/>/,
  `<meta property="og:url" content="${escapeHtml(url)}"/>`,
  "og:url",
);
html = replaceTag(
  html,
  /<meta name="twitter:title" content="[^"]*"\s*\/>/,
  `<meta name="twitter:title" content="${escapeHtml(title)}"/>`,
  "twitter:title",
);
html = replaceTag(
  html,
  /<meta name="twitter:description" content="[^"]*"\s*\/>/,
  `<meta name="twitter:description" content="${escapeHtml(description)}"/>`,
  "twitter:description",
);
html = replaceTag(
  html,
  /<link rel="canonical" href="[^"]*"\s*\/>/,
  `<link rel="canonical" href="${escapeHtml(url)}"/>`,
  "canonical",
);

if (failures.length) {
  console.error("generate-release-notes: refusing to ship a wrong page");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

writeFileSync(join(outDir, "release-notes.html"), html);
console.log(`release-notes: ${releases.length} published release(s) written to dist/`);
