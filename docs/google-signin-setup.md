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
| SAVO sign-in method | Google Identity Services in the browser, then `signInWithIdToken` | implemented in `src/services/google-identity.service.ts` and `src/services/auth.service.ts` |
| SAVO post-login route | `https://savo.freebuff.page/onboarding` (or `?redirect=` target) | verified |
| Legacy redirect route | `https://savo.freebuff.page/auth/callback` | kept for browsers already mid-redirect when this shipped; the new flow never navigates to it |
| Auth `site_url` | `https://savo.freebuff.page` | verified, updated (was `http://localhost:3000`) |
| Redirect allow list | `https://savo.freebuff.page/**,http://localhost:3000/**,http://127.0.0.1:3000/**` | verified, updated (was empty) |
| Google provider enabled | **yes** (`external_google_enabled: true`, client ID `821049852701-…apps.googleusercontent.com`) | verified by API read-back |
| Email/password provider | **yes** (`external_email_enabled: true`) | verified — Google is an addition, not a replacement |

One new **public** variable is required:

```
VITE_GOOGLE_CLIENT_ID=821049852701-hdp87og9dktue0m39v3u0sevqtiaek4a.apps.googleusercontent.com
```

**This value must be the client ID of the same Google OAuth client whose ID and
secret are saved on the Supabase Google provider — not merely a valid one.**
Google signs the ID token for whichever client the page was initialised with,
and `signInWithIdToken` is accepted only when that token's audience equals the
project's configured client ID. When the two drift, Google authorises the person
perfectly and Supabase refuses the result, and the login page says *"Google
returned a sign-in SAVO could not verify."* That was a real production outage,
caused by rotating the Supabase credentials without rebuilding the frontend.
Check both values before considering a credential rotation:

```bash
# what the browser will authorise with
curl -s https://savo.freebuff.page/version.json >/dev/null  # bundle build id
curl -s https://savo.freebuff.page/auth/login | grep -oE 'assets/[^"]+\.js' | sort -u | \
  while read -r c; do curl -s "https://savo.freebuff.page/$c" \
  | grep -oE '[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com'; done | sort -u
# what Supabase validates against
curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/lbowjunrhljkntchrmjr/config/auth" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["external_google_client_id"])'
```

It is baked into the bundle at build time because Google Identity Services needs
it in the browser. A Web client ID is public by design — it appears in every GIS
request. The matching **client secret** is never in this repository, `.env`,
`VITE_*`, or any file that ships to the browser; it exists only in the Supabase
provider settings.

---

## 2. Google Cloud — you must do

Console: <https://console.cloud.google.com/> → **APIs & Services → OAuth consent
screen** (now labelled *Google Auth Platform*) and **Credentials**.

1. **Branding** — *Google Auth Platform → Branding*. These are the exact values,
   and they are the only place SAVO's name and links appear on Google's own
   screen. See section 2a for what each field does, and
   [`docs/google-branding-steps.md`](google-branding-steps.md) for the
   click-by-click walkthrough and its verification step.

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
   - **Authorised JavaScript origins** — now mandatory, because Google
     Identity Services loads in the browser and is checked against this list:
     - `https://savo.freebuff.page`
     - `http://localhost:3000` (local development only)

     An origin that is missing here makes GIS refuse to render, with *"The given
     origin is not allowed for the given client ID"*. That is the single most
     likely cause of a button that says *Google sign-in unavailable* on a new
     hostname.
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

SAVO asks Google for a signed ID token **in the browser**, then hands that token
to Supabase Auth. The person never leaves the SAVO origin, so the Supabase
project domain no longer appears in the middle of signing in.

```
/auth/login or /auth/signup
      │  press Google's own "Continue with Google" (rendered by GIS)
      ▼
google.accounts.id.initialize({ client_id, nonce: sha256(rawNonce), ux_mode: "popup" })
      ▼
Google's account chooser — a popup over savo.freebuff.page
      ▼
credential: a signed Google ID token, back into the page
      ▼
supabase.auth.signInWithIdToken({ provider: "google", token: credential, nonce: rawNonce })
      ▼
Supabase validates signature, issuer, expiry, audience and nonce → a normal session
      ▼
sign-up with the terms ticked (the popup is blocked until it is) → consent rows → /onboarding
sign-in for an existing account → ?redirect= target, else /onboarding
```

- **Nonce.** Each attempt uses 32 fresh random bytes. Google is given the
  **SHA-256 hex hash**; `signInWithIdToken` is given the **raw** value, because
  Supabase hashes the raw value itself and compares. Sending the same form to
  both sides is the bug that produces a nonce error. The project setting
  `external_google_skip_nonce_check` **must be `false`**, and this code is written
  so the check passes. Note: on 30 November 2026 the live project reported it as
  **`true`**, most likely toggled during the credential rotation below. That is a
  weakening, not a fix, and should be turned back off once a real Google sign-in
  has been seen to succeed with it off. A new nonce is generated per attempt, so
  a spent credential cannot be replayed.
- **No secret in the browser.** The client ID is public; the secret stays in
  Supabase. The credential itself is passed straight to Supabase and is never
  written to `localStorage`, `sessionStorage` or a cookie.
- **Cancellation.** Google's popup closes silently. A cancel is only inferred
  when the blur that lost focus began on Google's own button (its iframe had
  focus), and no credential arrives within 1.5 s of the page coming back.
  Switching tabs, clicking a password field or returning to the page after any
  other detour is not reported as a cancelled sign-in.
- **New account from the sign-in page.** A Google identity Supabase has never
  seen is a new account, and `/auth/login` has no consent box. That case is
  signed out locally and sent to `/auth/signup`, where the tick is required and
  the consent rows are written. Sign-in therefore cannot waive the terms. The
  test is deliberately narrow (`isNewGoogleAccount`): `created_at` and
  `last_sign_in_at` within 5 s of each other, the account under two minutes old,
  and every identity on it created in that same window — so an existing account,
  or a Google identity linked to an older one, is never treated as new.
- **Roles.** A session is still just a session. Nothing in the Google token is
  consulted for authorization: `public.shop_members`, `is_shop_member`,
  `has_shop_role`, `is_shop_owner` and RLS decide everything, exactly as before.
- **`/auth/callback`** remains, unchanged, for browsers that were already
  mid-redirect when this shipped. New sign-ins never navigate to it.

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

1. **Disable the provider** (fastest): Supabase dashboard → Authentication →
   Providers → Google → disable. GIS still renders, and the exchange is refused;
   email/password is unaffected. No deploy needed.
2. **Remove the UI**: revert the commit that adds
   `src/services/google-identity.service.ts` and the Google blocks in
   `src/routes/auth.login.tsx` / `src/routes/auth.signup.tsx`.
   `signInWithGoogleIdToken` and `isNewGoogleAccount` in
   `src/services/auth.service.ts` are inert without them, and `/auth/callback`
   can stay as a harmless route.
3. **Return to the redirect flow**, if ever needed: the previous implementation
   (Supabase `signInWithOAuth` + `/auth/callback`) is in the git history at
   commit `271a256` and needs its redirect allow list, which is still
   configured.
3. Existing Google-created accounts remain valid Supabase users and can set a
   password through *Forgot password* — disabling a provider does not delete
   accounts.
4. Auth `site_url` / redirect allow list can be reverted in
   Authentication → URL Configuration; note the previous value was
   `http://localhost:3000` with an empty allow list, which is not what
   production wants.
