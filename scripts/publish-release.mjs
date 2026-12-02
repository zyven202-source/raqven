// Publishes a release note for the deployment that is already live.
//
// **When to run it.** After `sites_deploy` (or any deployment) has succeeded and
// `/version.json` on the production origin reports the commit you just shipped.
// Running it earlier is refused: an announcement that describes an update nobody
// can load is a false claim, and the brief for this feature was explicit about
// that.
//
// **What it publishes.** The commit subjects between the last published version
// and HEAD, grouped into what was added or improved and what was fixed. Only
// conventional prefixes are used (`feat:`, `fix:`, `perf:`…); chore, docs, test
// and build commits are not user-visible and are left out of the announcement.
//
// **How duplicates are prevented.** `marketlink_releases.version` is unique and
// `savo_publish_release` fans out one notification per account with a dedupe key
// of `release:<version>`. Publishing the same commit twice changes nothing.
//
// **Credentials.** Publishing needs the project's service role key, in
// `SUPABASE_SERVICE_ROLE_KEY`. It is never committed and never printed. Without
// it the script stops and prints the manual step instead of pretending.
//
//   bun run release:publish
//
// Freebuff Sites has no post-deploy hook that can run this automatically today,
// so it is a step in the release checklist (docs/release-notes-automation.md).

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

try {
  process.loadEnvFile(join(ROOT, ".env"));
} catch {
  /* optional */
}
try {
  process.loadEnvFile(join(ROOT, ".env.local"));
} catch {
  /* optional */
}

const SITE_URL = /export const SITE_URL = "([^"]+)"/.exec(
  readFileSync(join(ROOT, "src/lib/seo.ts"), "utf8"),
)?.[1];
if (!SITE_URL) throw new Error("release:publish — SITE_URL could not be read");

const SUPABASE_URL = process.env["VITE_SUPABASE_URL"] ?? process.env["SUPABASE_URL"] ?? "";
const SUPABASE_KEY =
  process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"] ?? "";
const SERVICE_KEY = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";

const git = (command) => execSync(command, { cwd: ROOT }).toString().trim();
const commit = git("git rev-parse --short HEAD");
const dirty = git("git status --porcelain") !== "";

function stop(message, code = 1) {
  console.error(`\nrelease:publish — ${message}\n`);
  process.exit(code);
}

if (dirty) {
  stop(
    "the working tree has uncommitted changes. Publish the commit that is actually deployed, not local edits.",
  );
}

// ------------------------------------------------- 1) is this deployment live?
let deployed = null;
try {
  const response = await fetch(`${SITE_URL}/version.json`, { cache: "no-store" });
  if (response.ok) deployed = await response.json();
} catch (error) {
  stop(`could not read ${SITE_URL}/version.json (${error?.message ?? error}).`);
}

if (!deployed || deployed.commit !== commit) {
  stop(
    `the live deployment is ${deployed?.commit ?? "unknown"}, but this checkout is ${commit}. ` +
      "Deploy first, verify /version.json, then publish.",
  );
}
console.log(`live deployment confirmed: ${deployed.buildId}`);

// ------------------------------------------- 2) what has already been announced?
async function rpcAnon(name, args) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args ?? {}),
  });
  if (!response.ok) return null;
  return response.json();
}

const published = (await rpcAnon("marketlink_release_feed", { p_limit: 50 })) ?? [];
if (published.some((release) => release?.version === commit)) {
  console.log(`release ${commit} has already been announced; nothing to do.`);
  process.exit(0);
}

const newest = published[0]?.version;
const range = newest && /^[0-9a-f]{7,40}$/.test(newest) ? `${newest}..HEAD` : "-30";
let subjects = [];
try {
  subjects = git(`git log --format=%s ${range}`).split("\n").filter(Boolean);
} catch {
  subjects = git("git log --format=%s -20").split("\n").filter(Boolean);
}

// A merge or a version bump is not a feature. Only what a shopkeeper can see.
const highlights = [];
const fixes = [];
for (const subject of subjects) {
  const cleaned = subject
    .replace(/^(feat|fix|perf|refactor|style|improve|chore|docs|test|build|ci)(\([^)]*\))?:\s*/i, "")
    .replace(/\s*\(#\d+\)\s*$/, "")
    .trim();
  if (!cleaned) continue;
  if (/^(feat|improve|perf|style|refactor)(\(|:)/i.test(subject)) highlights.push(cleaned);
  else if (/^fix(\(|:)/i.test(subject)) fixes.push(cleaned);
}
const unique = (list) => [...new Set(list)].slice(0, 12);

if (highlights.length === 0 && fixes.length === 0) {
  stop("no user-visible commits (feat:/fix:/perf:) since the last release. Nothing to announce.");
}

const dateLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(new Date());
const title = `SAVO update — ${dateLabel}`;
const summary =
  "An update to SAVO that is already live: the changes below are in the deployed application.";

console.log(`\n${title} (${commit})`);
for (const item of unique(highlights)) console.log(`  + ${item}`);
for (const item of unique(fixes)) console.log(`  ~ ${item}`);

if (!SERVICE_KEY || !SUPABASE_URL) {
  stop(
    "no service role key available, so nothing was published.\n" +
      "Set SUPABASE_SERVICE_ROLE_KEY in the environment that runs this script\n" +
      "(Supabase dashboard → Project Settings → API → service_role), then re-run.\n" +
      "The release page and the bell read only published rows, so they stay empty until then.",
    2,
  );
}

const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/savo_publish_release`, {
  method: "POST",
  headers: {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    p_version: commit,
    p_title: title,
    p_summary: summary,
    p_highlights: unique(highlights),
    p_fixes: unique(fixes),
    p_notes_path: "/release-notes",
  }),
});

if (!response.ok) {
  stop(`publishing failed: HTTP ${response.status} ${await response.text()}`);
}

console.log(`\npublished release ${commit}. Accounts receive one notification per version.`);
console.log("Rebuild and redeploy so /release-notes.html includes it, or let the next release pick it up.");
