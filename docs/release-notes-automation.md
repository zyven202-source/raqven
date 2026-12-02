# Release notes and announcements

## What exists

| Piece | Where | What it does |
| --- | --- | --- |
| `marketlink_releases` | database (2026-11-19 migration) | The published release list. Public read; only a release manager or the service role can write. `version` is unique. |
| `savo_publish_release()` | `20261202120000_savo_notification_centre.sql` | Service-role-only publisher: writes the release row **and** fans out one notification per existing account, deduplicated by `release:<version>`. |
| `scripts/publish-release.mjs` | `bun run release:publish` | Refuses to publish unless `/version.json` on production reports the commit in this checkout, then derives the note from git. |
| `scripts/generate-release-notes.mjs` | part of `bun run build` | Reads the published releases and writes `dist/release-notes.json` plus a crawlable `dist/release-notes.html`. |
| `/release-notes` | public page | Renders the same list; linked from the footer, the sitemap and the bell. |
| Bell | app header | Release notifications arrive as `kind = 'release'` and link to `/release-notes`. |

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
