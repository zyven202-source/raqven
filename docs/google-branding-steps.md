# Google branding — the exact steps

Google draws the account chooser itself. Nothing in `src/` can change the name,
logo or links on it: they come **only** from the *Google Auth Platform* branding
panel for the OAuth client SAVO already uses. Until that panel is filled in,
Google has no product name to show, so it falls back to the domain of the app —
which is why the chooser currently reads *"to continue to freebuff.page"*
instead of *"to continue to SAVO"*.

Everything here needs a human signed in to the Google account that owns the
Cloud project for client ID `166815625645-…apps.googleusercontent.com`. No code
change, deploy or key is involved, and the flow keeps working before and after.

---

## 1. Before you start

| You need | Where it comes from |
| --- | --- |
| Access to the Google Cloud project that owns the Web client ID | The account that created the OAuth client |
| The SAVO logo, 512 × 512 PNG | `public/icon-512.png` in this repository (square, well inside Google's 120 × 120 minimum and 1 MB maximum) |
| Publicly reachable policy pages | Already live: `https://savo.freebuff.page/legal/privacy`, `https://savo.freebuff.page/legal/terms` (both answer 200 signed-out) |

Values to enter, exactly:

| Field | Value |
| --- | --- |
| App name | `SAVO` |
| User support email | `mahircade341@gmail.com` |
| App logo | `public/icon-512.png` |
| Application home page | `https://savo.freebuff.page` |
| Privacy policy link | `https://savo.freebuff.page/legal/privacy` |
| Terms of service link | `https://savo.freebuff.page/legal/terms` |
| Authorised domains | `savo.freebuff.page` and `lbowjunrhljkntchrmjr.supabase.co` |
| Developer contact email | `mahircade341@gmail.com` |

## 2. Steps

1. Open <https://console.cloud.google.com/> and pick the project that owns the
   client ID above (the project name appears in the top bar; switch with the
   project selector if it is not already selected).
2. Left menu → **APIs & Services** → **OAuth consent screen**. This screen is now
   titled **Google Auth Platform**; if you land on its overview, use the
   **Branding** tab.
3. **Branding → Edit** (or *Get started* on a project that has never had one).
   Fill in:
   - **App name** `SAVO`
   - **User support email** `mahircade341@gmail.com`
   - **App logo** — upload `public/icon-512.png`
   - **Application home page** `https://savo.freebuff.page`
   - **Application privacy policy link** `https://savo.freebuff.page/legal/privacy`
   - **Application terms of service link** `https://savo.freebuff.page/legal/terms`
   - **Authorised domains** — add `savo.freebuff.page`, then
     `lbowjunrhljkntchrmjr.supabase.co` (the second is where Google returns the
     consent result to Supabase Auth)
   - **Developer contact information** `mahircade341@gmail.com`
4. **Save**. Google may take a few minutes to propagate the name.
5. **Audience** tab → confirm **User type: External**. While validating, it is
   fine to stay in **Testing** and list yourself under **Test users**; only those
   accounts can sign in until you publish.
6. When you are ready for real customers: **Audience → Publish app → Confirm**.
   Unpublished apps are limited to 100 test users and their refresh tokens expire
   after 7 days. SAVO only asks for `openid`, `email`, `profile`, which are
   non-sensitive, so publishing does not require a Google review or a security
   assessment.
7. **Data access** tab → verify the scopes are only `openid`, `email`, `profile`.
   Add nothing else: Gmail/Drive/Calendar scopes would trigger Google's
   sensitive-scope review and are not used anywhere in this repository.

## 3. Verify

1. Open <https://savo.freebuff.page/auth/login> in a **private window** (Google
   caches the chooser).
2. Press **Continue with Google**. The chooser header must read
   *"to continue to SAVO"*, with the SAVO logo, and the small print must name
   `savo.freebuff.page` as the site. If it still names `freebuff.page` as the
   app, the Branding fields were not saved (or the old screen was cached — retry
   in a fresh private window).
3. Google's own line under the app name will keep showing the registrable domain
   `freebuff.page`, because that is the domain SAVO is currently served from.
   That line is Google's, not SAVO's, and only a custom domain
   (`savo.co.ke`, say) plus a re-issued client would change it. The **app name**
   is the part branding controls.
4. Complete a sign-in. Nothing else changes: Supabase still receives the ID
   token and creates the session.

## 4. After branding, what a first-time Google user sees

1. SAVO's sign-in or sign-up page — SAVO logo, SAVO type, Privacy and Terms links.
2. Google's chooser, headed **"to continue to SAVO"**, with the SAVO logo and
   the `savo.freebuff.page` domain line.
3. *"Google will share your name, email address, profile picture and language
   with SAVO."*
4. Back on SAVO: for sign-up, the terms tick is required and the account is
   created; for sign-in, the shop workspace opens.

## 5. If you cannot get into the Google project

Nothing in sign-in is broken without branding — the flow works, it just says
`freebuff.page` where the product name should be. Record that as a known
cosmetic gap; it is not a reason to change any code, and disabling nonce
verification or adding a second auth provider would not fix it.
