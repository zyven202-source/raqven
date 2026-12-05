// Gives every solution page a static head and a crawlable body.
//
// The solution pages are ordinary client routes, and SAVO ships as a static SPA:
// the host answers every path with one shell. Without this pass, `/solutions/
// inventory-management` would arrive with the home page's title, canonical and
// body copy — a crawler would be told the page is the landing page, and the
// page's own argument would exist only after JavaScript ran.
//
// So each page is written as `<path>.html` from the content in
// `src/lib/solutions.json`, which is the same file the React route reads. The
// head is built the way `pageMeta()` builds it and the body copy is the page's
// real copy. `deploy/site-worker.js` serves these files.
//
//   node scripts/prerender-solutions.mjs

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const ROOT = process.cwd();
const read = (file) => readFileSync(join(ROOT, file), "utf8");

const SITE_URL = /export const SITE_URL = "([^"]+)"/.exec(read("src/lib/seo.ts"))?.[1];
if (!SITE_URL) throw new Error("prerender-solutions: SITE_URL could not be read");

const { pages } = JSON.parse(read("src/lib/solutions.json"));
if (!Array.isArray(pages) || pages.length === 0) {
  throw new Error("prerender-solutions: solutions.json has no pages");
}

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const shell = read("dist/index.html");
const failures = [];

/** Exactly one match, or the shell is not the shape this script assumes. */
function replaceTag(html, pattern, replacement, label) {
  const matches = html.match(new RegExp(pattern.source, "g")) ?? [];
  if (matches.length !== 1) {
    failures.push(`${label}: expected 1 match, found ${matches.length}`);
    return html;
  }
  return html.replace(pattern, replacement);
}

const BODY_START = "<!--seo-body:start-->";
const BODY_END = "<!--seo-body:end-->";

function bodyHtml(solution) {
  const sections = solution.sections
    .map((section) => {
      const points = section.points.length
        ? `<ul>${section.points.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ul>`
        : "";
      return `<h2>${escapeHtml(section.heading)}</h2><p>${escapeHtml(section.body)}</p>${points}`;
    })
    .join("");

  const related = solution.related
    .map((slug) => {
      const entry = pages.find((page) => page.slug === slug);
      return entry
        ? `<li><a href="/solutions/${escapeHtml(entry.slug)}">${escapeHtml(entry.navLabel)}</a></li>`
        : "";
    })
    .join("");

  const nav = pages
    .map((page) => `<a href="/solutions/${escapeHtml(page.slug)}">${escapeHtml(page.navLabel)}</a>`)
    .join(" · ");

  return [
    BODY_START,
    `<div data-seo-prerender style="background:#f7f2ea;color:#2b241f;font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:2.5rem 1.5rem;line-height:1.6">`,
    `<main style="max-width:44rem;margin:0 auto">`,
    `<p style="margin:0 0 .75rem;color:#6f5838;font-size:.8rem;letter-spacing:.08em;text-transform:uppercase">SAVO · ${escapeHtml(solution.eyebrow)}</p>`,
    `<h1 style="margin:0 0 1rem;font-size:2rem;line-height:1.15">${escapeHtml(solution.h1)}</h1>`,
    `<p style="margin:0 0 1.25rem">${escapeHtml(solution.lead)}</p>`,
    sections,
    `<h2>What it does not do</h2><p>${escapeHtml(solution.honest)}</p>`,
    related ? `<h2>Also part of SAVO</h2><ul>${related}</ul>` : "",
    `<p style="margin:1.75rem 0 0;font-size:.9rem"><a href="/solutions" style="color:#6f5838">All solutions</a> · ${nav}</p>`,
    `<p style="margin:.75rem 0 0;font-size:.9rem"><a href="/guest" style="color:#6f5838">Try the guest preview</a> · <a href="/auth/signup" style="color:#6f5838">Open your shop</a></p>`,
    `</main></div>`,
    `<script>document.currentScript.previousElementSibling.remove();document.currentScript.remove();</script>`,
    BODY_END,
  ]
    .filter(Boolean)
    .join("");
}

function injectBody(html, body) {
  const pattern = new RegExp(`${BODY_START}[\\s\\S]*?${BODY_END}`);
  if (pattern.test(html)) return html.replace(pattern, body);
  failures.push("the built shell has no SEO body markers");
  return html;
}

function pageHtml({ path, title, description, noindex, body }) {
  const url = `${SITE_URL}${path}`;
  const robots = noindex
    ? "noindex, nofollow"
    : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";

  let html = injectBody(shell, body);
  html = replaceTag(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`, `${path} title`);
  html = replaceTag(
    html,
    /<meta name="description" content="[^"]*"\s*\/>/,
    `<meta name="description" content="${escapeHtml(description)}"/>`,
    `${path} description`,
  );
  html = replaceTag(
    html,
    /<meta name="robots" content="[^"]*"\s*\/>/,
    `<meta name="robots" content="${robots}"/>`,
    `${path} robots`,
  );
  html = replaceTag(
    html,
    /<meta property="og:title" content="[^"]*"\s*\/>/,
    `<meta property="og:title" content="${escapeHtml(title)}"/>`,
    `${path} og:title`,
  );
  html = replaceTag(
    html,
    /<meta property="og:description" content="[^"]*"\s*\/>/,
    `<meta property="og:description" content="${escapeHtml(description)}"/>`,
    `${path} og:description`,
  );
  html = replaceTag(
    html,
    /<meta property="og:url" content="[^"]*"\s*\/>/,
    `<meta property="og:url" content="${escapeHtml(url)}"/>`,
    `${path} og:url`,
  );
  html = replaceTag(
    html,
    /<meta name="twitter:title" content="[^"]*"\s*\/>/,
    `<meta name="twitter:title" content="${escapeHtml(title)}"/>`,
    `${path} twitter:title`,
  );
  html = replaceTag(
    html,
    /<meta name="twitter:description" content="[^"]*"\s*\/>/,
    `<meta name="twitter:description" content="${escapeHtml(description)}"/>`,
    `${path} twitter:description`,
  );
  html = replaceTag(
    html,
    /<link rel="canonical" href="[^"]*"\s*\/>/,
    `<link rel="canonical" href="${escapeHtml(url)}"/>`,
    `${path} canonical`,
  );

  if (!html.includes(`<link rel="canonical" href="${escapeHtml(url)}"/>`)) {
    failures.push(`${path}: canonical does not point at ${url}`);
  }
  if (!html.includes(escapeHtml(description))) {
    failures.push(`${path}: description was not written`);
  }

  return html;
}

const written = [];

function write(pagePath, html) {
  const output = join(ROOT, "dist", `${pagePath.slice(1)}.html`);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, html);
  written.push(pagePath);
}

// The index of solution pages.
write(
  "/solutions",
  pageHtml({
    path: "/solutions",
    title: "Solutions — how shops use SAVO",
    description:
      "How SAVO handles inventory, the till, sales history, expenses, customer credit and reports — one page for each job, with what it does and what it deliberately does not.",
    noindex: false,
    body: [
      BODY_START,
      `<div data-seo-prerender style="background:#f7f2ea;color:#2b241f;font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:2.5rem 1.5rem;line-height:1.6">`,
      `<main style="max-width:44rem;margin:0 auto">`,
      `<h1 style="margin:0 0 1rem;font-size:2rem;line-height:1.15">The jobs a shop does, one page each.</h1>`,
      `<p style="margin:0 0 1.25rem">Each page takes one part of running a shop — the shelf, the counter, the day&rsquo;s numbers, the money owed — and says exactly how SAVO handles it, including what it refuses to pretend.</p>`,
      `<ul>${pages
        .map(
          (page) =>
            `<li><a href="/solutions/${escapeHtml(page.slug)}" style="color:#6f5838">${escapeHtml(page.navLabel)}</a> — ${escapeHtml(page.lead)}</li>`,
        )
        .join("")}</ul>`,
      `<p style="margin:1.75rem 0 0;font-size:.9rem"><a href="/guest" style="color:#6f5838">Try the guest preview</a> · <a href="/features" style="color:#6f5838">Features</a> · <a href="/pricing" style="color:#6f5838">Pricing</a></p>`,
      `</main></div>`,
      `<script>document.currentScript.previousElementSibling.remove();document.currentScript.remove();</script>`,
      BODY_END,
    ].join(""),
  }),
);

for (const solution of pages) {
  write(
    `/solutions/${solution.slug}`,
    pageHtml({
      path: `/solutions/${solution.slug}`,
      title: solution.metaTitle,
      description: solution.metaDescription,
      noindex: false,
      body: bodyHtml(solution),
    }),
  );
}

if (failures.length) {
  console.error("prerender-solutions: refusing to ship a wrong page");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

for (const pagePath of written) console.log(`solution  ${pagePath} -> dist${pagePath}.html`);
console.log(`${written.length} solution pages written`);
