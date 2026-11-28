# Google sign-in — configuration and operations

SAVO uses **Supabase Auth's built-in Google provider**. There is no second auth
system, no OAuth client secret in the browser, and no extra package: the same
`@supabase/supabase-js` client that handles email/password calls
`signInWithOAuth({ provider: "google" })`.

Everything below marked **verified** was read back from the live project or
exercised in a browser during implementation. Everything marked **you must do**
needs a human with access to Google Cloud or the Supabase dashboard — this
repository cannot perform it and does not pretend it has.

---

## 1. What is already in place

| Item | Value | State |
| --- | --- | --- |
| Supabase project ref | `lbowjunrhljkntchrmjr` | verified |
| Supabase URL | `https://lbowjunrhljkntchrmjr.supabase.co` | verified from `SUPABASE_URL` |
| Supabase Auth callback (put this in Google) | `https://lbowjunrhljkntchrmjr.supabase.co/auth/v1/callback` | verified (standard Auth path for this project) |
| SAVO production origin | `https://savo.freebuff.page` | verified |
| SAVO post-login route | `https://savo.freebuff.page/auth/callback` | verified — implemented in `src/routes/auth.callback.tsx` |
| Auth `site_url` | `https://savo.freebuff.page` | verified, updated (was `http://localhost:3000`) |
| Redirect allow list | `https://savo.freebuff.page/**,http://localhost:3000/**,http://127.0.0.1:3000/**` | verified, updated (was empty) |
| Google provider enabled | **yes** (`external_google_enabled: true`, client ID `166815625645-…apps.googleusercontent.com`) | verified by API read-back |
| Email/password provider | **yes** (`external_email_enabled: true`) | verified — Google is an addition, not a replacement |

No new environment variables are required. `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` (and their `VITE_` twins) are the only Supabase values
the app reads, and they are already set. Never add a Google client secret to
`.env`, `VITE_*`, or any file that ships to the browser.

---

## 2. Google Cloud — you must do

Console: <https://console.cloud.google.com/> → **APIs & Services → OAuth consent
screen** (now labelled *Google Auth Platform*) and **Credentials**.

1. **Branding** — *Google Auth Platform → Branding*. These are the exact values,
   and they are the only place SAVO's name and links appear on Google's own
   screen. See section 2a for what each field does.

   | Field | Value |
   | --- | --- |
   | App name | `SAVO` |
   | User support email | `mahircade341@gmail.com` |
   | App logo | `public/icon-512.png` from this repository (512 × 512 PNG, 367 KB — Google's minimum is 120 × 120, its maximum is 1 MB, and the file is square) |
   | Application home page | `https://savo.freebuff.page` |
   | Privacy policy link | `https://savo.freebuff.page/legal/privacy` |
   | Terms of service link | `https://savo.freebuff.page/legal/terms` |
   | Authorised domains | `savo.freebuff.page`, `lbowjunrhljkntchrmjr.supabase.co` |
   | Developer contact email | `mahircade341@gmail.com` |
2. **Audience.** Choose **External** (SAVO's users are the public, not a
   Workspace organisation). Leave it in **Testing** while validating, then press
   **Publish app** before public launch — in Testing, only the Google accounts
   listed under *Test users* (max 100) can sign in, and refresh tokens expire
   after 7 days. That is a Google restriction, not a SAVO one.
3. **Data access / scopes.** Nothing beyond the defaults: `openid`, `email`,
   `profile`. SAVO asks Google for a name, an email address and an avatar and
   nothing else. Do **not** request Gmail, Drive or Calendar scopes — they would
   trigger Google's sensitive-scope review and are not used by any code here.
4. **Create credentials → OAuth client ID → Web application.**
   - Name: `SAVO web`
   - **Authorised JavaScript origins** (needed by the browser SDK):
     - `https://savo.freebuff.page`
     - `http://localhost:3000` (local development only)
   - **Authorised redirect URIs** — exactly one is required:
     - `https://lbowjunrhljkntchrmjr.supabase.co/auth/v1/callback`
5. Copy the **Client ID** and **Client secret**. Do not paste either into chat,
   a commit, an issue, or any file in this repository.

### 2a. What Google renders, and what SAVO cannot change

Google draws the consent screen. SAVO's site cannot style it, restyle it, or
inject the SAVO logo into it with CSS — the name, logo, homepage and policy
links on that screen come **only** from the Branding fields saved in the Google
Auth Platform, not from anything in `src/`. The button *inside* SAVO is ours
(`GoogleSignInButton` in `src/routes/-auth-parts.tsx`, with the Google mark drawn
inline); everything after the redirect is Google's.

So the honest statement of what a user sees, in order:

1. The SAVO sign-in page, SAVO logo and wordmark — ours, verified.
2. The Google account chooser, headed *“Sign in with Google”* and *“to continue
to SAVO”* — Google's, and it says **SAVO** only once the branding above is
   saved. If the Branding section is empty, Google shows the OAuth client's
   project identifier instead of a product name.
3. Under the app name, Google prints the **authorised domain**
   (`savo.freebuff.page`); it never shows the policy links themselves, only
   checks that they resolve.
4. The scopes line: *“To continue, Google will share your name, email address,
   profile picture and language with SAVO.”* — because SAVO asks for `openid`,
   `email`, `profile` and nothing else.

Two further limits worth stating plainly:

- While the app is in **Testing**, only the Google accounts added as test users
  see a working consent screen at all. Publishing the app (**Audience → Publish
  app**) is what makes it available to everyone.
- The policy and terms pages must be publicly reachable without signing in, or
  Google rejects them at verification time. Both are: `/legal/privacy` and
  `/legal/terms` return 200 signed-out (verified with `curl`), and each is
  reachable from the sign-in and sign-up screens and from the marketing footer.
  Note that the Privacy Policy still renders two values as *“not yet set”* —
  the business registration and ODPC numbers in `src/config/legal.ts`. That is a
  real, visible gap on a page Google may review; filling it in is an owner task,
  not something this repository can invent.

Verify what Google actually shows after saving the branding:

```
https://lbowjunrhljkntchrmjr.supabase.co/auth/v1/authorize?provider=google
```

Open it signed-out. The account chooser must say **SAVO** and
`savo.freebuff.page`; if it names the project ref instead, the Branding fields
were not saved (or the browser cached the old screen — retry in a private
window).

---

## 3. Supabase dashboard — you must do

Dashboard → project `lbowjunrhljkntchrmjr` → **Authentication → Sign In /
Providers → Google**:

1. Enable **Google**.
2. Paste the **Client ID** and **Client secret** from step 2.4.
3. Leave **Skip nonce checks** off and **Allow users without an email** off.
4. Save. The callback URL shown on that page must read
   `https://lbowjunrhljkntchrmjr.supabase.co/auth/v1/callback` — it is the same
   string registered with Google in step 2.4. If they differ by even a trailing
   slash, Google answers `redirect_uri_mismatch` and no sign-in can complete.

Then confirm:

- **Authentication → URL Configuration**: Site URL
  `https://savo.freebuff.page`, Redirect URLs containing the three entries in
  section 1 (already set).
- **Authentication → Providers → Email** stays enabled. Google is an addition,
  never a replacement.

Verify from a shell once the secret is saved:

```bash
curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/lbowjunrhljkntchrmjr/config/auth" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["external_google_enabled"], bool(d["external_google_client_id"]))'
```

Both printed `True` once the client was saved: the provider is on, and the app's
preflight check now lets the browser leave for Google instead of explaining that
the provider is disabled.

---

## 4. The flow, as implemented

```
/auth/login or /auth/signup
      │  press "Continue with Google"
      ▼
supabase.auth.signInWithOAuth({ provider: "google",
                                options: { redirectTo: "<origin>/auth/callback?next=…" } })
      ▼
https://lbowjunrhljkntchrmjr.supabase.co/auth/v1/authorize?provider=google
      ▼
accounts.google.com  (account picker: prompt=select_account)
      ▼
https://lbowjunrhljkntchrmjr.supabase.co/auth/v1/callback?code=…   ← registered with Google
      ▼
https://savo.freebuff.page/auth/callback?next=…                    ← registered in Supabase
      ▼
session confirmed → window.location.replace(next ?? "/onboarding")
```

- Flow type is the client default (**implicit**), so the session arrives in the
  URL fragment and is picked up by `detectSessionInUrl`. The callback route also
  works unchanged if the project is later switched to PKCE.
- `next` is accepted only when it starts with a single `/`, so the callback
  cannot be used as an open redirect.
- Cancel/failure: Google returns `?error=access_denied`, and the callback page
  says the sign-in was cancelled. No half-state, no silent loop.

## 5. Accounts, roles and linking

- Google identity becomes a normal row in `auth.users`. `handle_new_user()`
  already inserts `public.profiles` from `raw_user_meta_data` (`full_name`,
  `phone`), and Google supplies `full_name`, so the profile exists before
  onboarding renders. `phone` stays `NULL` — the column is nullable and the
  onboarding screens do not require it.
- **No privileges are granted by signing in.** Ownership and employment come
  only from `public.shop_members`, checked by `is_shop_member`,
  `has_shop_role`, `is_shop_owner` and enforced by RLS. A brand-new Google user
  lands on `/onboarding` with no shop, exactly like a new email user.
- Profile metadata (`full_name`, `avatar_url`) is display data. Nothing in the
  authorization path reads it.
- **Email matching.** Supabase Auth automatically links a new OAuth identity to
  an existing user when the email address matches *and* is verified by the
  provider ("automatic identity linking"). SAVO's application code never merges
  accounts, and there is no project setting that disables Supabase's automatic
  linking. What that means here, precisely: someone who signs in with Google for
  `owner@shop.co.ke` reaches the same `auth.users` row — and therefore the same
  shops — as the password account for that address, but only because Google has
  proved they control that mailbox. It grants nothing extra, and it cannot move
  a user between shops. If the owner ever wants provider-separated identities,
  the only route is a different Supabase project per identity model; that is a
  product decision, not a code toggle.

## 6. Rollback

The change is additive and reversible without touching data or schema:

1. **Disable the button** (fastest): Supabase dashboard → Authentication →
   Providers → Google → disable. The button then explains that Google is not
   switched on; email/password is unaffected. No deploy needed.
2. **Remove the UI**: revert the commit that adds `src/routes/auth.callback.tsx`
   and the Google blocks in `src/routes/auth.login.tsx` /
   `src/routes/auth.signup.tsx`. `src/services/auth.service.ts` additions are
   inert without them.
3. Existing Google-created accounts remain valid Supabase users and can set a
   password through *Forgot password* — disabling a provider does not delete
   accounts.
4. Auth `site_url` / redirect allow list can be reverted in
   Authentication → URL Configuration; note the previous value was
   `http://localhost:3000` with an empty allow list, which is not what
   production wants.
