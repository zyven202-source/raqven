#!/usr/bin/env bun
/**
 * SAVO backend — one command.
 *
 *   bun run backend:deploy
 *
 * What it does, in order:
 *   1. Checks the Supabase access token and project before changing anything.
 *   2. Applies the bulk-import migration once (it is skipped when the version
 *      is already recorded), then verifies the batch table and its RLS.
 *   3. Deploys the `savo-ai` edge function.
 *
 * The image import this script used to smoke-test has been removed; products
 * are added through the spreadsheet bulk screen, which writes through the
 * `bulk_import_products` function.
 *
 * Environment (from .env / .env.local, which Bun loads):
 *   SUPABASE_ACCESS_TOKEN      required to migrate and deploy
 *   VITE_SUPABASE_URL          the project URL
 *
 * No secret is ever printed. The token stays in this process's environment.
 */
import { execFileSync } from "node:child_process";

const MIGRATION_FILE = "supabase/migrations/20261208120000_savo_ai_stock_import.sql";
const MIGRATION_VERSION = "20261208120000";
const FUNCTION_SLUG = "savo-ai";

const projectUrl = (process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "").replace(
  /\/+$/,
  "",
);
const accessToken = process.env.SUPABASE_ACCESS_TOKEN ?? "";

if (!projectUrl) fail("VITE_SUPABASE_URL is not set. Add it to .env.");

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
  step(2, "Applying the bulk-import migration");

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

console.log("SAVO backend — migrate and deploy");

try {
  await checkProject();
  await migrate();
  await deploy();
  console.log(
    "\n✓ Backend deployed: the bulk-import migration is applied and the savo-ai function is live.",
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
