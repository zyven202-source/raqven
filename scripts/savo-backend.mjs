#!/usr/bin/env bun
/**
 * SAVO AI stock import — backend in one command.
 *
 *   bun run backend:deploy
 *
 * What it does, in order:
 *   1. Checks the Supabase access token and project before changing anything.
 *   2. Applies the stock-import migration once (it is skipped when the version
 *      is already recorded), then verifies the table, RPC and RLS exist.
 *   3. Deploys the `savo-ai` edge function.
 *   4. Smoke-tests the deployed function: unauthenticated requests must be
 *      refused, and — when SAVO_SMOKE_EMAIL / SAVO_SMOKE_PASSWORD are set — a
 *      signed-in call asks the function for its status, then sends a generated
 *      stock list through the vision model and checks real rows come back.
 *
 * The smoke test writes no products and stores no photograph. It spends one
 * quota request and one small model call; nothing else.
 *
 * Environment (from .env / .env.local, which Bun loads):
 *   SUPABASE_ACCESS_TOKEN      required to migrate and deploy
 *   VITE_SUPABASE_URL          the project URL
 *   SUPABASE_PUBLISHABLE_KEY   or VITE_SUPABASE_PUBLISHABLE_KEY
 *   SAVO_SMOKE_EMAIL           optional, enables the signed-in smoke test
 *   SAVO_SMOKE_PASSWORD        optional, enables the signed-in smoke test
 *   SAVO_SMOKE_IMAGE           optional photograph of a real list; without it
 *                              the smoke test draws a printed one
 *
 * Flags:
 *   --smoke-only   skip the migration and deploy; just test what is live
 *
 * No secret is ever printed. The token stays in this process's environment.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import sharp from "sharp";

const MIGRATION_FILE = "supabase/migrations/20261208120000_savo_ai_stock_import.sql";
const MIGRATION_VERSION = "20261208120000";
const FUNCTION_SLUG = "savo-ai";

const argv = new Set(process.argv.slice(2));
const smokeOnly = argv.has("--smoke-only");

const projectUrl = (process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "").replace(
  /\/+$/,
  "",
);
const anonKey =
  process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";
const accessToken = process.env.SUPABASE_ACCESS_TOKEN ?? "";

if (!projectUrl) fail("VITE_SUPABASE_URL is not set. Add it to .env.");
if (!anonKey) fail("SUPABASE_PUBLISHABLE_KEY is not set. Add it to .env.");

let projectRef;
try {
  projectRef = new URL(projectUrl).hostname.split(".")[0];
} catch {
  fail(`VITE_SUPABASE_URL is not a URL: ${projectUrl}`);
}

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function step(number, title) {
  console.log(`\n[${number}] ${title}`);
}

function note(message) {
  console.log(`    ${message}`);
}

/** Management API. Errors carry the status and a short body, never the token. */
async function management(path, init = {}) {
  const response = await fetch(`https://api.supabase.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${text.replace(/\s+/g, " ").slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : null;
}

async function sql(query) {
  return await management(`/v1/projects/${projectRef}/database/query`, {
    method: "POST",
    body: JSON.stringify({ query }),
  });
}

async function callFunction(token, body) {
  const response = await fetch(`${projectUrl}/functions/v1/${FUNCTION_SLUG}`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!response.ok) {
    const message = payload?.error?.message ?? text.slice(0, 300);
    throw new Error(`HTTP ${response.status}: ${message}`);
  }
  return payload;
}

// ---------------------------------------------------------------------------
// 1. Credentials and project
// ---------------------------------------------------------------------------

async function checkProject() {
  step(1, "Checking the Supabase access token");
  if (!accessToken) {
    fail(
      "SUPABASE_ACCESS_TOKEN is not set. Create one at https://supabase.com/dashboard/account/tokens and add it to .env.local as SUPABASE_ACCESS_TOKEN=...",
    );
  }
  try {
    const project = await management(`/v1/projects/${projectRef}`);
    note(`project: ${project.name ?? projectRef} (${projectRef})`);
  } catch (error) {
    fail(
      `Supabase rejected the request for ${projectRef}. If the token is expired, replace SUPABASE_ACCESS_TOKEN in .env.local with a fresh one.\n    ${error.message}`,
    );
  }
}

// ---------------------------------------------------------------------------
// 2. Migration
// ---------------------------------------------------------------------------

async function migrate() {
  step(2, "Applying the stock-import migration");

  const applied = await sql(
    `select version from supabase_migrations.schema_migrations where version = '${MIGRATION_VERSION}'`,
  );

  if (Array.isArray(applied) && applied.length > 0) {
    note(`version ${MIGRATION_VERSION} is already recorded — not re-applied`);
  } else {
    try {
      execFileSync("bun", ["scripts/apply-migration.mjs", MIGRATION_FILE], {
        stdio: "inherit",
        env: process.env,
      });
    } catch {
      fail("The migration did not apply. The error above is from the database.");
    }
  }

  const [check] = await sql(`
    select
      (select count(*)::int from information_schema.tables
        where table_schema = 'public' and table_name = 'stock_import_batches') as table_count,
      (select count(*)::int from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'bulk_import_products') as function_count,
      (select c.relrowsecurity from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'stock_import_batches') as rls
  `);

  if (Number(check?.table_count) < 1) fail("stock_import_batches does not exist after migrating.");
  if (Number(check?.function_count) < 1)
    fail("bulk_import_products does not exist after migrating.");
  if (check?.rls !== true) fail("stock_import_batches has RLS disabled after migrating.");

  note("table, bulk_import_products and row-level security are in place");
}

// ---------------------------------------------------------------------------
// 3. Function deploy
// ---------------------------------------------------------------------------

async function deploy() {
  step(3, "Deploying the savo-ai function");
  try {
    execFileSync(
      "bunx",
      ["supabase", "functions", "deploy", FUNCTION_SLUG, "--project-ref", projectRef],
      { stdio: "inherit", env: process.env },
    );
  } catch {
    fail("The function deploy failed. The CLI output above says why.");
  }
}

// ---------------------------------------------------------------------------
// 4. Smoke tests
// ---------------------------------------------------------------------------

/**
 * The list the smoke test reads.
 *
 * A real photograph is the better test, so SAVO_SMOKE_IMAGE can point at one.
 * Otherwise a printed list is drawn here, which proves image input, JSON mode
 * and the validator work end to end. Drawing text needs fonts on the machine
 * running the script: without them librsvg renders a blank page and the model
 * correctly answers that there is nothing to read, so the render is checked for
 * ink first and a blank page is reported as a missing font, never as a
 * backend failure.
 */
async function smokeImage() {
  const photoPath = (process.env.SAVO_SMOKE_IMAGE ?? "").trim();
  if (photoPath) {
    let bytes;
    try {
      bytes = readFileSync(photoPath);
    } catch {
      fail(`SAVO_SMOKE_IMAGE cannot be read: ${photoPath}`);
    }
    const extension = photoPath.toLowerCase().split(".").pop();
    const mimeType =
      extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/jpeg";
    note(`using the photograph at ${photoPath}`);
    return { mimeType, data: `data:${mimeType};base64,${bytes.toString("base64")}` };
  }

  const items = [
    ["SUGAR 2KG", "180", "2"],
    ["SALT 1KG", "40", "3"],
    ["MILK 500ML", "60", "6"],
  ];
  const lines = items
    .map(
      ([name, price, qty], index) => `
      <text x="80" y="${230 + index * 110}" font-family="DejaVu Sans, Arial, sans-serif" font-size="42" fill="#111">${name}</text>
      <text x="700" y="${230 + index * 110}" font-family="DejaVu Sans, Arial, sans-serif" font-size="42" fill="#111">${price}</text>
      <text x="860" y="${230 + index * 110}" font-family="DejaVu Sans, Arial, sans-serif" font-size="42" fill="#111">${qty}</text>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="760">
    <rect width="1000" height="760" fill="#ffffff"/>
    <text x="80" y="120" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" fill="#444">PRICE LIST</text>
    <text x="80" y="180" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" fill="#666">PRODUCT</text>
    <text x="700" y="180" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" fill="#666">KES</text>
    <text x="860" y="180" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" fill="#666">QTY</text>
    ${lines}
    <line x1="70" y1="196" x2="930" y2="196" stroke="#999" stroke-width="2"/>
  </svg>`;

  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();

  // Anything actually drawn? Without a font the band that should hold the first
  // row stays pure white, and saying so here is more useful than the model
  // correctly answering that there is nothing to read.
  const ink = await sharp(jpeg)
    .extract({ left: 80, top: 205, width: 800, height: 100 })
    .greyscale()
    .stats();
  if (ink.channels[0].min > 200) {
    fail(
      "The generated list came out blank because this machine has no fonts installed, so the model had nothing to read.\n" +
        "    This is not a backend problem. Point SAVO_SMOKE_IMAGE at a photograph of a real list\n" +
        "    (SAVO_SMOKE_IMAGE=/path/to/list.jpg bun run backend:smoke), or install fontconfig with a font such as DejaVu Sans and run again.",
    );
  }

  note("using a generated printed list (SAVO_SMOKE_IMAGE uses a real photograph)");
  return { mimeType: "image/jpeg", data: `data:image/jpeg;base64,${jpeg.toString("base64")}` };
}

async function smoke() {
  step(4, "Smoke-testing the deployed function");

  // Unauthenticated calls must never be served. The gateway (verify_jwt) or the
  // function itself both answer 401 — what matters is that it is not 200.
  const unauthenticated = await fetch(`${projectUrl}/functions/v1/${FUNCTION_SLUG}`, {
    method: "POST",
    headers: { apikey: anonKey, "content-type": "application/json" },
    body: JSON.stringify({ action: "stock_import_status" }),
  });

  if (unauthenticated.status === 200) {
    fail(
      "The function answered an unauthenticated request with 200. Check verify_jwt / the auth gate before shipping.",
    );
  }
  note(`unauthenticated request refused (HTTP ${unauthenticated.status})`);

  const email = process.env.SAVO_SMOKE_EMAIL;
  const password = process.env.SAVO_SMOKE_PASSWORD;

  if (!email || !password) {
    console.log(
      "\n! Signed-in smoke test SKIPPED: set SAVO_SMOKE_EMAIL and SAVO_SMOKE_PASSWORD in .env.local\n" +
        "  (an account that belongs to a shop), then run `bun run backend:smoke`.\n" +
        "  Until then the deploy is confirmed only structurally — no photograph has been read.",
    );
    return false;
  }

  const authResponse = await fetch(`${projectUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!authResponse.ok) {
    fail(
      `Smoke sign-in failed (HTTP ${authResponse.status}). Check SAVO_SMOKE_EMAIL / SAVO_SMOKE_PASSWORD.`,
    );
  }
  const session = await authResponse.json();
  const token = session.access_token;
  if (!token) fail("Smoke sign-in returned no access token.");

  const userResponse = await fetch(`${projectUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  if (!userResponse.ok) fail("Could not read the smoke user.");
  const user = await userResponse.json();

  const memberships = await fetch(
    `${projectUrl}/rest/v1/shop_members?select=shop_id&user_id=eq.${user.id}&status=eq.active&limit=1`,
    { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } },
  );
  if (!memberships.ok) fail("Could not read the smoke user's shop membership.");
  const rows = await memberships.json();
  const shopId = Array.isArray(rows) ? rows[0]?.shop_id : null;
  if (!shopId) {
    fail(
      "The smoke account belongs to no active shop. Use an account that does, or add one to a shop first.",
    );
  }

  const status = await callFunction(token, { action: "stock_import_status" });
  if (!status?.ready) {
    fail(`The function is deployed but not ready: ${status?.reason ?? "no reason given"}`);
  }
  note(`status: ready (vision model ${status.model})`);

  const image = await smokeImage();
  const result = await callFunction(token, { action: "stock_import", shopId, image });

  const extracted = Array.isArray(result?.items) ? result.items : [];
  if (extracted.length === 0) {
    fail("The vision model returned no rows for the generated list — image input is not working.");
  }

  note(`vision model read ${extracted.length} row(s) as ${result.model}`);
  for (const item of extracted.slice(0, 5)) {
    note(
      `· ${item.product_name} — price ${item.selling_price ?? "?"}, qty ${item.quantity ?? "?"} ${item.unit ?? ""}`.trimEnd(),
    );
  }

  return true;
}

// ---------------------------------------------------------------------------

console.log("SAVO backend — AI stock import");

try {
  let verified;
  if (smokeOnly) {
    verified = await smoke();
    if (!verified) {
      fail(
        "Nothing was verified: --smoke-only needs SAVO_SMOKE_EMAIL and SAVO_SMOKE_PASSWORD in .env.local.",
      );
    }
  } else {
    await checkProject();
    await migrate();
    await deploy();
    verified = await smoke();
  }

  if (verified) {
    console.log(
      "\n✓ Backend verified: the deployed function read an image with the vision model and returned valid rows.\n" +
        "  The inventory screen shows AI import once its capability probe succeeds (next load or window focus).",
    );
  } else {
    console.log(
      "\n! Backend deployed, but NOT verified end to end: no photograph has been read yet.\n" +
        "  Set SAVO_SMOKE_EMAIL and SAVO_SMOKE_PASSWORD, then run `bun run backend:smoke`.",
    );
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
