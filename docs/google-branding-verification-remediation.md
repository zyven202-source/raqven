# Google OAuth branding: verification remediation

Written 29 November 2026. This is the evidence record for the two findings Google
returned on SAVO's OAuth consent-screen branding. It separates what was changed
in the repository, what was observed on the live site, and what only the
operator or Google can do.

Production site: <https://savo.freebuff.page>
Privacy policy: <https://savo.freebuff.page/legal/privacy>
Terms of service: <https://savo.freebuff.page/legal/terms>
Support address on the app: `mahircade341@gmail.com`

---

## 1. Confirmed issues

### Google's findings, verbatim in substance

1. **Homepage ownership not proven.** "The homepage `https://savo.freebuff.page`
   is not registered to the applicant, and ownership must be verified before
   requesting verification again."
2. **Privacy policy insufficient.** "The privacy policy at
   `https://savo.freebuff.page/legal/privacy` does not contain sufficient
   information about the application's data collection and usage."

### What was actually wrong underneath them

Reading the code and the live pages produced these concrete causes. They are
listed because the fix has to address the cause, not the wording of the review.

| # | Cause | Where it was |
| - | ----- | ------------ |
| A | The privacy policy had **no section about Google Sign-In at all**, even though the product ships a Google sign-in that stores Google-supplied profile data. | `src/routes/legal.privacy.tsx` |
| B | The policy told the reader the page was **not finished** and that two registration numbers were placeholders. A reviewer reads that as "this policy is not final". | `LegalPage` banner, `src/config/legal.ts` `TODO_` values |
| C | The operator was labelled **"Legal name"**, which implies a registered entity. The operator has confirmed there is no registered business and no ODPC number. | `src/routes/legal.privacy.tsx` |
| D | Google was listed only as a **font provider**. Google is also the identity provider for a sign-in flow that receives and stores personal data. | `PROCESSORS` in `src/config/legal.ts` |
| E | The policy already said sign-in is by "email address and password" only, which stopped being true when Google sign-in shipped. | "Why it is collected" |
| F | The deployment's Worker turned **any non-route HTML file into a 404**, so a Google Search Console verification file uploaded to the site could never verify. | `deploy/site-worker.js` |

Nothing in the reviewed code showed data being collected beyond what the policy
now describes: no analytics SDK, no advertising code, no AI feature reading
profile data.

---

## 2. Files changed

| File | Change | Why |
| ---- | ------ | --- |
| `src/config/legal.ts` | `POLICY_VERSION` → `2026-11-29`, effective date → 29 November 2026. Added `GOOGLE_SIGN_IN_DATA`, `GOOGLE_NEVER_RECEIVED`, `NO_REGISTRATIONS`. Added a Google row to `PERSONAL_DATA_INVENTORY`. Added a "no Google password/contacts/Gmail" line to `NOT_COLLECTED`. Expanded the `PROCESSORS` Google row from fonts to Sign-In + fonts. Replaced the two `TODO_` registration values with the accurate statement that no registration exists. | The policy has to describe the sign-in that exists, and must not print a placeholder as if a number were merely missing. |
| `src/routes/legal.privacy.tsx` | Rewrote "Who is publishing this" (operator, not a company; no registration numbers; no claim of exemption). Added sections: **Google Sign-In and account information**, with what Google sends, why, where each value is kept, what is never received, who can see it, how it is used and not used, the Google API Services User Data Policy / Limited Use statement, retention, deletion and how to revoke access at Google. Added the Google pointer to "Why it is collected". | This is the substance Google's second finding asked for. |
| `deploy/site-worker.js` | Added a narrow `GOOGLE_SITE_VERIFICATION_FILE` branch (`/google<token>.html`, root level) that serves the bytes stored at `/verify/google<token>.html.txt` with 200, before the generic HTML-to-404 rewrite. | The platform redirects real `.html` assets before the Worker runs, so Search Console's HTML-file proof could not work otherwise. |
| `scripts/prerender-heads.mjs` | The privacy page's crawlable copy now states that the operator is an individual, not a registered company, and summarises the Google Sign-In data and the no-tracking position. | A reviewer (or a client without JavaScript) reads that copy, and it has to agree with the policy body. |
| `docs/google-branding-verification-remediation.md` | This report. | Evidence. |

No migration, no dependency, no authentication-flow change, no Supabase setting
change, no CSS token change, no route added or removed.

The `TODO_` placeholder machinery itself was **not** deleted. It still exists for
any future field that is genuinely unset, and `UNCONFIGURED_FIELDS` is now empty
because there is nothing left unset. That is why the "This page is not finished"
banner no longer renders — the condition is data, not a switch someone flipped.

---

## 3. Privacy policy

### Sections changed

- **Who is publishing this** — now says SAVO is published by an individual,
  gives the operator's name, trading name, email, phone and postal address, and
  states plainly that there is no company, no business-registration number and
  no data-protection registration number. It says whether Kenyan law requires
  either registration is being checked, and that the page claims no exemption.
- **What SAVO collects** — new first row for Google account details, pointing at
  the Google section.
- **Google Sign-In and account information** (new) — the six values Google
  sends, each with why it is needed and where it is kept; what Google never
  sends; who can see the name; the four things the data is not used for; the
  Limited Use statement; retention and deletion; how to revoke access.
- **Why it is collected** — recognises Google Sign-In instead of claiming
  password-only sign-in.
- **Who else processes it** — Google's row now covers identity provision as well
  as fonts.
- **What SAVO deliberately does not collect** — added the Google password,
  contacts, Gmail, Drive, Calendar and Photos.

### What the Google section claims, and the evidence for each claim

| Claim in the policy | Evidence in this repository |
| --- | --- |
| Google sends a signed token that SAVO exchanges for a normal session | `src/services/google-identity.service.ts` (`window.google.accounts.id`), `signInWithGoogleIdToken` in `src/services/auth.service.ts` |
| The sign-in requests only `openid`, `email`, `profile` | Scope is not requested in code; Supabase's Google provider default. **Not verified from this environment** — see §5. |
| The name is copied into the SAVO profile once, at account creation | `handle_new_user()` in `supabase/migrations/20260927150525_...sql` inserts `raw_user_meta_data->>'full_name'` |
| The profile-picture link is stored but not used by SAVO | `profiles.avatar_url` exists in the schema and is never written or read in `src/`; no component renders it |
| The account service keeps email and provider identifier | Supabase Auth `auth.users` / `auth.identities`; the app only reads `user.email`, `user.id` |
| No analytics or advertising code reads any of it | No analytics/ads SDK in the bundle; `src/lib/analytics-tracker` only records in-app events |
| The name is visible to other members of the shop | Member directory RPC `20260928000300_ravqen_member_directory.sql` returns `profiles.full_name` |
| Deleting the account removes the profile | Account deletion path in Settings › Data & privacy (`DataPrivacySection`) |

### Existing claims re-checked

Verified against the implementation rather than trusted:

- Account deletion in Settings › Data & privacy — present (`DataPrivacySection`).
- Email-based deletion request — the policy's own instructions match
  `supportEmail`.
- Data export — present in the same section.
- Consent records and consent history — `record` mutation on sign-up and in
  Settings; `POLICY_VERSION` is stored with them.
- Password reset — `requestPasswordReset` / `verifyRecoveryToken` in
  `auth.service.ts`.
- Product-update email preference — present in Settings, off by default.
- Shop membership and role checks — `is_shop_member` / `has_shop_role` in
  migrations.
- Private storage buckets — private bucket policies in migrations.
- Activity logging — append-only log table with no client write policy.
- Access controls and RLS — every shop table carries `shop_id` and RLS.
- The provider list — Supabase, Google, Freebuff, matching the deployed stack.

### Claims that still need confirmation

- **Whether either registration is legally required.** The operator has no
  business registration and no ODPC registration. The policy states that fact
  and does not claim exemption. Confirming the obligation needs Kenyan legal
  advice; nothing here decides it.
- **Supabase's data region.** `PROCESSORS` says "Choose the region closest to
  Kenya at signup" — a product instruction, not a verified statement about this
  project's region, which was not read in this pass.
- **The Google scope list.** See §5: it is Google's default for Supabase's
  provider and could not be read from the token here.
- The legal-review items already flagged in `LEGAL_REVIEW_ITEMS` (liability,
  governing law, controller/processor role, retention windows, refund position)
  are unchanged and still flagged.

---

## 4. Homepage ownership

Google's finding is about **Search Console ownership of the homepage**, not
about a missing field in the branding form. Listing `freebuff.page` in
Authorized domains does not prove anything; Google checks whether the applicant
has verified the property.

### What the platform actually supports

Freebuff documents custom domains at <https://docs.freebuff.page/custom-domains/>:
a site can be served on a hostname the operator owns by adding DNS records at
their registrar. It does not document a way for a project owner to publish DNS
records for `freebuff.page`, the shared parent domain.

### Which verification methods are usable here

| Search Console method | Possible with `savo.freebuff.page`? | Why |
| --- | --- | --- |
| **HTML file upload** (URL-prefix property) | **Yes**, with a rename | The platform answers any real `/x.html` asset with a 307 to `/x` *before the Worker runs*, so the file's bytes are stored at `/verify/google<token>.html.txt` and the Worker returns them at the exact `.html` URL Google requests. Verified in `wrangler dev`: 200 with the file's body. |
| **HTML meta tag** (URL-prefix) | Yes, with a code change | Would need the token written into the shell head. Not done, because the file method needs no token in the source. |
| **DNS TXT record** (Domain property) | **No** | Requires write access to `freebuff.page`'s DNS, which the operator does not have. This is a platform-level action. |
| **DNS CNAME record** (subdomain) | **No** | `savo.freebuff.page` is already pointed at the platform by the platform; the operator cannot add records to a zone they do not control. |

### Conclusion

- A **URL-prefix property for `https://savo.freebuff.page/`**, verified by HTML
  file, is the supported path and needs no platform action.
- A **Domain property** is not obtainable without Freebuff adding a DNS record,
  and should not be attempted repeatedly.
- If Google's brand review insists on domain-level ownership rather than the
  homepage URL property, the only durable fix is a **custom domain the operator
  controls** (e.g. `savo.co.ke`), pointed at the site with a CNAME. That costs a
  domain registration and needs the operator's explicit approval; it also
  changes the origin the OAuth client is configured for, so it is not part of
  this pass.
- **No verification has been performed.** There is no Search Console account
  here, so no token exists and none was invented.

### Exact steps for the operator (Phase 3 outcome)

1. Sign in to <https://search.google.com/search-console> with
   `mahircade341@gmail.com`.
2. Add property → **URL prefix** → `https://savo.freebuff.page/`.
3. Choose **HTML file**. Download the file — it is named
   `google<token>.html`.
4. Save it in this repository **without changing its contents** at
   `public/verify/google<token>.html.txt` — that is, keep the name
   `google<token>.html` and add `.txt` after it. The extra suffix is there
   because the platform redirects any real `/something.html` asset to
   `/something` before the Worker is reached; the `.txt` name keeps the asset
   layer out of the way while the Worker answers the `.html` URL with the file's
   exact bytes.
5. Rebuild and deploy. Check it yourself first:
   `curl -s https://savo.freebuff.page/google<token>.html` must print
   `google-site-verification: google<token>.html` and nothing else.
6. Back in Search Console, click **Verify**.
7. Only after that, return to the branding form and resubmit for verification.

---

## 5. Test results

Run on 29 November 2026 in this workspace against the code in this branch. The
live site still serves the previous build (`version.json` = `5913965`), because
deploying needs explicit authorization.

| # | Test | Result | Evidence |
| - | ---- | ------ | -------- |
| 1 | Homepage answers publicly | **PASS** | `curl -I https://savo.freebuff.page` → 200, `text/html`, 13,519 bytes |
| 2 | Privacy policy answers publicly | **PASS** | `curl` → 200, `text/html`, 13,606 bytes |
| 3 | Terms page answers publicly | **PASS** | `curl` → 200, `text/html`, 13,085 bytes |
| 4 | Login/signup policy links point at those URLs | **PASS** | `AuthLegalLinks` renders `/legal/privacy` and `/legal/terms`; verified on the rendered pages in the previous pass |
| 4b | The policy's crawlable copy names the operator's status and the Google data | **PASS** | Built `dist/legal/privacy.html`: "…published by Abdirahman Hilowle Adan, an individual trading as SAVO — not a registered company… what Google sends when you sign in with Google", plus the Google data and no-tracking lines |
| 5 | Google sign-in disclosure matches the implementation | **PASS (code review)** | Every row of `GOOGLE_SIGN_IN_DATA` traced to a file; see §3 table |
| 6 | Terms of the Google sign-in scope (`openid email profile`) | **NOT VERIFIED** | Needs the Supabase provider config read or a real token; neither was available in this environment |
| 7 | TypeScript | see below | `bun run typecheck` |
| 8 | Lint on changed files | see below | `bunx eslint` |
| 9 | Production build | see below | `bun run build` |
| 10 | Email/password auth still works | **NOT RUN** | No live sign-in test without an account; code path untouched by this change |
| 11 | No secret in the frontend bundle | **PASS (inspection)** | Only `VITE_GOOGLE_CLIENT_ID` and the Supabase publishable key are in `src/`; both are public by design |
| 12 | Worker serves `/google<token>.html` with 200 | **PASS (local)** | `wrangler dev` (workerd, same Worker + real `dist`): stand-in at `dist/verify/googletest1234.html.txt` → `GET /googletest1234.html` 200 `text/html`, body `google-site-verification: googletest1234.html`; `HEAD` 200 |
| 13 | A missing verification file is not mistaken for a pass | **PASS (local)** | `GET /googlemissing.html` → 404 (the SPA shell does not contain the marker) |
| 13b | Unknown paths and real pages unchanged | **PASS (local)** | `/nonsense` → 404; `/legal/privacy`, `/legal/terms`, `/`, `/.well-known/assetlinks.json` → 200 |
| 14 | Search Console verification completed | **BLOCKED** | No Search Console access, no token |
| 15 | Branding verification resubmitted | **NOT RUN** | Deliberately not submitted |

`curl` results for 1–3 were taken against the currently published build, so they
prove the URLs are public and reachable; they do **not** prove the new policy copy
is live. That needs a deploy.

---

## 6. Manual Google Cloud actions

None of these have been done; each needs the operator's Google account.

### A. Privacy policy (no Google action needed once deployed)

The page change is the fix. Nothing in the Auth Platform form needs editing for
this finding.

### B. Homepage ownership

1. Complete the Search Console steps in §4 — property type **URL prefix**,
   method **HTML file**, deploy, verify.
2. Confirm Search Console shows the property as **Verified** for the same Google
   account that owns the OAuth project.

### C. Branding form — field by field

| Field | Value | Note |
| --- | --- | --- |
| App name | `SAVO` | |
| User support email | `mahircade341@gmail.com` | |
| Application home page | `https://savo.freebuff.page` | Must be the URL-prefix property verified in B |
| Application privacy policy link | `https://savo.freebuff.page/legal/privacy` | Fixed in this pass |
| Application terms of service link | `https://savo.freebuff.page/legal/terms` | Unchanged |
| App logo | `public/icon-512.png` (120×120 minimum, square, no text) | |
| Authorised domains | `savo.freebuff.page`, `lbowjunrhljkntchrmjr.supabase.co` | Add only what the flow uses |
| Developer contact email | `mahircade341@gmail.com` | |

Confirm the OAuth client whose branding this is has client ID
`166815625645-8pn376p27797rj55mkndkk8t4jjeefc8.apps.googleusercontent.com` — that
is the ID the production bundle uses. Branding saved against a different client
in the same project would not change SAVO's sign-in.

### D. What each action actually does

- **Saving** branding stores the form values. It changes nothing for users yet.
- **Publishing the app** moves the consent screen out of Testing and lets anyone
  in the allowed audience use it.
- **Branding verification** is Google reviewing the name, logo and links. Until
  it passes, the chooser keeps showing the domain (`freebuff.page`) where the
  app name would appear.
- **Domain ownership verification** is Search Console, a separate system from
  the Auth Platform. Passing one does not pass the other.
- Google decides which label appears in each step. SAVO's own name and logo will
  not replace the `freebuff.page` domain line in the account chooser while the
  app is served from that domain; only a custom domain changes that line.

### E. Do not

- Do not resubmit verification before Search Console shows the property verified.
- Do not remove `https://lbowjunrhljkntchrmjr.supabase.co` from the authorised
  domains — the OAuth redirect depends on it.
- Do not turn on "Skip nonce check" to work around anything.

---

## 7. Reverification readiness

**NOT READY.** Two blockers, one of which is entirely outside the code:

1. **The privacy policy fix is not live.** The copy is corrected in the
   repository; the published page is still the old one until a deploy is
   authorized.
2. **Homepage ownership is not verified.** There is no Search Console property
   for `savo.freebuff.page`. The HTML-file method is now supported by the
   deployment, but only the operator can obtain the token and click Verify.

Once both are done, the two findings have an answer: the policy describes
collection and use accurately, and Google can see a verified property for the
homepage it is asked to trust.

---

## 8. Rollback

Every change is in four files, three of them source and one of them the deploy
Worker, plus this document.

- **Revert the commit** (`git revert <sha>`) and rebuild. That restores the
  previous policy copy, the previous Worker and the previous docs in one step.
- **Do not** restore the `TODO_` registration values unless the operator wants
  the "not yet set" chips back; they were inaccurate, not merely unfilled.
- No migration ran, so there is no database change to undo.
- No Supabase setting changed, so nothing needs reversing in the dashboard.
- No user data is touched by any of this: deletion, consent records, profiles and
  shop isolation are untouched.
- The Worker change is additive. Removing the `GOOGLE_SITE_VERIFICATION_FILE`
  branch restores the exact previous behaviour, including the 404 for HTML
  files that are not app routes.
- If Search Console verification is abandoned, also delete any
  `public/verify/google*.html.txt` file; nothing else references it.
