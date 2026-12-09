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
 *      refused, then a signed-in call asks the function for its status and
 *      sends a stock list through the vision model, checking real rows come
 *      back. The sign-in needs no password: it picks the first active shop
 *      owner (or SAVO_SMOKE_EMAIL) and mints a one-time link with the
 *      service_role key. SAVO_SMOKE_PASSWORD still works if you prefer it.
 *
 * The smoke test writes no products and stores no photograph. It spends one
 * quota request and one small model call; nothing else.
 *
 * Environment (from .env / .env.local, which Bun loads):
 *   SUPABASE_ACCESS_TOKEN      required to migrate and deploy
 *   VITE_SUPABASE_URL          the project URL
 *   SUPABASE_PUBLISHABLE_KEY   or VITE_SUPABASE_PUBLISHABLE_KEY
 *   SAVO_SMOKE_EMAIL           optional; defaults to the first active shop owner
 *   SAVO_SMOKE_PASSWORD        optional; without it a one-time link is minted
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

let cachedServiceRoleKey = "";

/**
 * The service_role key, used only to mint a one-time sign-in link so the smoke
 * test needs no password. Read from the environment or the Management API. It
 * stays in this process and is never printed.
 */
async function serviceRoleKey() {
  if (cachedServiceRoleKey) return cachedServiceRoleKey;

  const fromEnv = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (fromEnv) {
    cachedServiceRoleKey = fromEnv;
    return fromEnv;
  }

  if (!accessToken) {
    fail(
      "A password-less smoke sign-in needs SUPABASE_ACCESS_TOKEN (it reads the service_role key) or SAVO_SMOKE_PASSWORD in .env.local.",
    );
  }

  let keys;
  try {
    keys = await management(`/v1/projects/${projectRef}/api-keys`);
  } catch (error) {
    fail(`Could not read the project API keys: ${error.message}`);
  }

  const key = Array.isArray(keys)
    ? keys.find((entry) => entry?.name === "service_role" && entry?.api_key)?.api_key
    : null;
  if (!key) {
    fail(
      "The project has no service_role key to mint a smoke session with. Set SAVO_SMOKE_PASSWORD in .env.local instead.",
    );
  }

  cachedServiceRoleKey = key;
  return key;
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
 * and the validator work end to end. Drawing text needs a font with real
 * glyphs on the machine running the script. Without one, librsvg draws empty
 * boxes — tofu — which look like ink to a naive check and reach the model as
 * nonsense. So a proportional width test runs first and a fontless machine is
 * reported as such, never as a backend failure.
 */

/** Width of one line of drawn text, in pixels, ink-trimmed. */
async function drawnWidth(text) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="200">
    <rect width="1200" height="200" fill="#ffffff"/>
    <text x="20" y="140" font-family="DejaVu Sans, Arial, sans-serif" font-size="42" fill="#111">${text}</text>
  </svg>`;
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
  const { info } = await sharp(jpeg)
    .greyscale()
    .trim({ threshold: 200 })
    .toBuffer({ resolveWithObject: true });
  return info.width;
}

/**
 * Can this machine draw letters? With a real proportional font eight Ws are
 * far wider than eight is. With no usable font every glyph is the same empty
 * box, so both widths match and the page would mean nothing to the model.
 */
async function canDrawLetters() {
  const wide = await drawnWidth("WWWWWWWW");
  const narrow = await drawnWidth("iiiiiiii");
  return narrow > 0 && wide / narrow >= 1.5;
}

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

  if (!(await canDrawLetters())) {
    fail(
      "This machine has no font with real glyphs, so the drawn list would be empty boxes and the model would have nothing to read.\n" +
        "    This is not a backend problem. Point SAVO_SMOKE_IMAGE at a photograph of a real list\n" +
        "    (SAVO_SMOKE_IMAGE=/path/to/list.jpg bun run backend:smoke), or install fontconfig with a font such as DejaVu Sans and run again.",
    );
  }

  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();

  note("using a generated printed list (SAVO_SMOKE_IMAGE uses a real photograph)");
  return { mimeType: "image/jpeg", data: `data:image/jpeg;base64,${jpeg.toString("base64")}` };
}

/**
 * Who the smoke test signs in as. SAVO_SMOKE_EMAIL wins; otherwise the first
 * active shop owner is used, so the command works with no account set up.
 */
async function smokeEmail() {
  const fromEnv = (process.env.SAVO_SMOKE_EMAIL ?? "").trim();
  if (fromEnv) return fromEnv;

  let rows;
  try {
    rows = await sql(`
      select u.email
      from auth.users u
      join public.shop_members m on m.user_id = u.id
      where m.status = 'active' and m.role = 'owner'
      order by m.created_at
      limit 1
    `);
  } catch {
    return null;
  }

  const email = Array.isArray(rows) ? rows[0]?.email : null;
  if (email) {
    note(`no SAVO_SMOKE_EMAIL set — signing in as ${email} (no password needed)`);
  }
  return email ?? null;
}

/**
 * A session for the smoke account. A password is optional: without one, the
 * service_role key mints a one-time link and that link is exchanged for a
 * token. No email is sent and no password is stored or printed.
 */
async function signIn(email) {
  const password = (process.env.SAVO_SMOKE_PASSWORD ?? "").trim();
  if (password) return await signInWithPassword(email, password);

  const serviceKey = await serviceRoleKey();
  const linkResponse = await fetch(`${projectUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ type: "magiclink", email }),
  });

  const linkText = await linkResponse.text();
  if (!linkResponse.ok) {
    fail(
      `Could not mint a smoke sign-in link for ${email} (HTTP ${linkResponse.status}).\n    Check that the account exists, or set SAVO_SMOKE_EMAIL and SAVO_SMOKE_PASSWORD.`,
    );
  }

  let link = null;
  try {
    link = JSON.parse(linkText);
  } catch {
    /* not JSON */
  }
  const tokenHash = link?.hashed_token ?? link?.properties?.hashed_token;
  if (!tokenHash) fail("The sign-in link came back without a token to verify.");

  const verifyResponse = await fetch(`${projectUrl}/auth/v1/verify`, {
    method: "POST",
    headers: { apikey: anonKey, "content-type": "application/json" },
    body: JSON.stringify({ type: "magiclink", token_hash: tokenHash }),
  });
  if (!verifyResponse.ok) {
    fail(`The one-time smoke sign-in was refused (HTTP ${verifyResponse.status}).`);
  }
  const session = await verifyResponse.json();
  if (!session?.access_token) fail("The one-time smoke sign-in returned no access token.");

  note(`signed in as ${email} with a one-time link (no password)`);
  return session.access_token;
}

async function signInWithPassword(email, password) {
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
  return token;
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

  const email = await smokeEmail();
  if (!email) {
    console.log(
      "\n! Signed-in smoke test SKIPPED: no active shop owner was found to sign in as.\n" +
        "  Set SAVO_SMOKE_EMAIL (and SAVO_SMOKE_PASSWORD if you want password sign-in) in .env.local,\n" +
        "  then run `bun run backend:smoke`. Until then no photograph has been read.",
    );
    return false;
  }

  const token = await signIn(email);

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
      fail("Nothing was verified: the signed-in smoke test did not run.");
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
        "  Set SAVO_SMOKE_EMAIL to a shop account, then run `bun run backend:smoke`.",
    );
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
