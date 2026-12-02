# Release notes and announcements

## What exists

| Piece | Where | What it does |
| --- | --- | --- |
| `marketlink_releases` | database (2026-11-19 migration) | The published release list. Public read; only a release manager or the service role can write. `version` is unique. |
| `savo_publish_release()` | `20261202120000_savo_notification_centre.sql` | Service-role-only publisher: writes the release row **and** fans out one notification per existing account, deduplicated by `release:<version>`. |
| `scripts/publish-release.mjs` | `bun run release:publish` | Refuses to publish unless `/version.json` on production reports the commit in this checkout, then derives the note from git. |
| `scripts/generate-release-notes.mjs` | part of `bun run build` | Reads the published releases and writes `dist/release-notes.json` plus a crawlable `dist/release-notes.html`. |
| `/release-notes` | public page | Renders the same list; linked from the footer, the sitemap and the bell. |
| Bell | app header and `/dashboard` | Release notifications arrive as `kind = 'release'` and link to `/release-notes`. |
| `/admin/releases` | platform console | The app's release publisher: records a release and fans the announcement out, or sends a one-off announcement to every account. Every call re-checks `app.platform_admins`. |
| `savo_fanout_notification()` | `20261202140000_savo_notification_fanout.sql` | Admin/service-role fan-out for system and account messages: one row per existing account, deduplicated by `fanout:<key>`; refuses the `release` kind and off-site links. |
| `savo_recent_fanouts()` | same migration | Delivery history grouped from the rows themselves, so the console cannot report an announcement the bell did not receive. |

## The release procedure

1. Deploy the build (`sites_deploy` in Freebuff, or the platform's deploy step).
2. Confirm the deployment is live and current:

   ```bash
   curl -s https://savo.freebuff.page/version.json
   ```

   `commit` must equal `git rev-parse --short HEAD` and must not contain `+dirty`.
3. Publish the note:

   ```bash
   SUPABASE_SERVICE_ROLE_KEY=… bun run release:publish
   ```

   The key is the project's `service_role` key. It is never committed and never
   printed; the script reads it from the environment.
4. Rebuild and redeploy so `/release-notes.json` and `/release-notes.html` include
   the new entry. (The bell already shows it from the database at this point;
   the static page catches up on the next build.)

## Publishing from the platform console

A platform admin can do the same thing without shell access: open the platform
sheet in the shop bar → **Releases and announcements**, or go to
`/admin/releases`.

- **Publish a release.** Version, title, summary, and one bullet per line for
  additions and fixes. The same `savo_publish_release` function is called, so the
  rules are identical: the version is unique, a second publish of the same
  version is a no-op, and each account gets exactly one `release` notification.
  The version field is pre-filled with the running build id. The public
  `/release-notes` page catches up on the next build; the bell shows the note
  immediately.
- **Send an announcement.** One message to every existing account, `kind`
  `system` or `account`, optional internal link. The form shows the real
  recipient count from `savo_notification_audience_size()` before sending, and
  mints a dedupe key per attempt so a double click or a retried request delivers
  once. Announcements are deliberately limited to `everywhere`; a release must
  go through the release publisher so it carries its version.

Both forms are drawn only after `is_platform_admin()` says yes, and the RPCs
re-check it — the page hiding is convenience, the refusal is in PostgreSQL.
A normal account calling either function gets SQLSTATE `42501`.

## What is automatic, and what is not

- **Automatic:** the note's content. `release:publish` reads the commit subjects
  between the last published version and `HEAD`, keeps `feat:` / `fix:` /
  `perf:` / `improve:` and drops chore, docs, test and build commits. Nothing is
  written by hand and nothing is invented.
- **Automatic:** the announcement. Publishing fans out one notification per
  account; the unique `(user_id, dedupe_key)` index makes a second publish of the
  same version a no-op.
- **Automatic:** the public page. The build regenerates the list from published
  rows only, so an unshipped update cannot appear.
- **Manual:** step 3. **Freebuff Sites has no post-deploy hook that can run a
  project script today**, so there is no platform event this repository can
  subscribe to. The script is the automation; invoking it is the one manual step,
  and it fails loudly (exit 2) rather than publishing a note for a deployment it
  cannot verify.

If a post-deploy hook becomes available, it should run exactly
`bun run release:publish` with `SUPABASE_SERVICE_ROLE_KEY` set. Everything else is
already idempotent and verification-gated.

**Fan-out cost.** A release or announcement inserts one row per account (plus
one per account for the release itself), so a send to 405 accounts writes 405
rows. That is intentional: the bell is a per-person read, and a shared "everyone"
row would need a second read policy that could leak other people's read state.

**Verifying without spamming.** `supabase/tests/notification_fanout.sql` runs the
whole fan-out inside one transaction and rolls back, so it proves the permission
refusals, the dedupe behaviour and the recipient view without leaving a single
notification behind.
