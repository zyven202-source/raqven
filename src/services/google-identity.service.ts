/**
 * Google Identity Services — the browser half of Google sign-in.
 *
 * SAVO asks Google directly for an ID token (`google.accounts.id`), then hands
 * that token to Supabase Auth (`signInWithIdToken`) to establish the session.
 * Google's own account chooser opens on savo.freebuff.page instead of the
 * browser being sent through the Supabase-hosted authorize endpoint, so the
 * person never sees an infrastructure domain in the flow.
 *
 * ## What is public here and what is not
 *
 * The OAuth **client ID** is public by design: it appears in every GIS request.
 * It ships in the bundle through `VITE_GOOGLE_CLIENT_ID`. The **client secret**
 * never appears in this file, this bundle, or this repository — Supabase holds
 * it server-side to validate the token.
 *
 * ## The nonce
 *
 * Supabase Auth verifies the `nonce` claim in the ID token by hashing the raw
 * nonce it is given (SHA-256, lowercase hex) and comparing. Google, therefore,
 * must be given the **hash**, and `signInWithIdToken` the **raw** value. Passing
 * the same form to both sides is the classic bug: the sign-in is rejected with a
 * nonce error. Google's project setting that skips this check stays off; this
 * module never works around it.
 */

export const GOOGLE_GSI_SCRIPT = "https://accounts.google.com/gsi/client";

type GoogleCredentialResponse = { credential?: string; select_by?: string };

interface GoogleIdConfiguration {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
  nonce?: string;
  ux_mode?: "popup" | "redirect";
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
  itp_support?: boolean;
}

interface GoogleButtonOptions {
  type?: "standard" | "icon";
  theme?: "outline" | "filled_blue" | "filled_black";
  size?: "large" | "medium" | "small";
  text?: "signin_with" | "signup_with" | "continue_with" | "signin";
  shape?: "rectangular" | "pill" | "circle" | "square";
  logo_alignment?: "left" | "center";
  width?: number | string;
  locale?: string;
}

interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize: (config: GoogleIdConfiguration) => void;
      renderButton: (parent: HTMLElement, options: GoogleButtonOptions) => void;
      cancel: () => void;
      disableAutoSelect: () => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

/** The public Web client ID, or `null` when the build has none configured. */
export function googleClientId(): string | null {
  const value = import.meta.env["VITE_GOOGLE_CLIENT_ID"];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

let loader: Promise<void> | null = null;

/**
 * Loads Google's script once per page.
 *
 * The script is injected rather than placed in the document head so the auth
 * pages remain the only place it is needed, and so a blocked network is a
 * rejected promise the button can explain instead of a dead element.
 */
export function loadGoogleIdentity(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google sign-in needs a browser."));
  }
  if (window.google?.accounts?.id) return Promise.resolve();
  if (loader) return loader;

  loader = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-savo-gsi]");
    const script = existing ?? document.createElement("script");
    script.src = GOOGLE_GSI_SCRIPT;
    script.async = true;
    script.defer = true;
    script.dataset["savoGsi"] = "1";

    script.addEventListener(
      "load",
      () => {
        resolve();
      },
      { once: true },
    );
    script.addEventListener(
      "error",
      () => {
        loader = null;
        script.remove();
        reject(new Error("Could not reach Google. Check your connection and try again."));
      },
      { once: true },
    );

    if (!existing) document.head.appendChild(script);
  });

  return loader;
}

export interface GoogleNonce {
  /** Goes to Supabase `signInWithIdToken({ nonce })`. */
  raw: string;
  /** Goes to `google.accounts.id.initialize({ nonce })`. */
  hashed: string;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * A fresh nonce pair for one sign-in attempt.
 *
 * 32 random bytes, so it is not guessable and not reused; the hash is what
 * Google embeds in the token and what Supabase compares against.
 */
export async function createGoogleNonce(): Promise<GoogleNonce> {
  const cryptoApi = typeof window === "undefined" ? undefined : window.crypto;
  if (!cryptoApi?.getRandomValues || !cryptoApi.subtle) {
    throw new Error(
      "This browser cannot run Google's sign-in security check. Use your email and password instead.",
    );
  }

  const raw = toHex(cryptoApi.getRandomValues(new Uint8Array(32)));
  const digest = await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return { raw, hashed: toHex(new Uint8Array(digest)) };
}

/**
 * Initialises GIS for this attempt and renders Google's own button.
 *
 * Google's branding guidelines require their rendered button for this flow, so
 * the mark, the wording and the localisation come from Google. Everything else
 * on the page is SAVO's.
 */
export async function mountGoogleButton(
  container: HTMLElement,
  options: {
    nonce: GoogleNonce;
    width?: number;
    onCredential: (response: GoogleCredentialResponse) => void;
  },
): Promise<() => void> {
  const clientId = googleClientId();
  if (!clientId) {
    throw new Error("Google sign-in is not configured for this SAVO deployment.");
  }

  await loadGoogleIdentity();
  const api = window.google?.accounts?.id;
  if (!api) throw new Error("Google sign-in could not load. Please try again.");

  // GIS accepts 200–400 px. It does not always honour the low end: in practice
  // it paints a 400 px iframe whichever width is asked for, so the caller's
  // column is respected by scaling below rather than by this number.
  const width = Math.max(200, Math.min(400, Math.floor(options.width ?? 320)));

  container.innerHTML = "";
  container.style.height = "";
  api.initialize({
    client_id: clientId,
    nonce: options.nonce.hashed,
    // A popup keeps the person on SAVO while Google shows its own chooser.
    ux_mode: "popup",
    // Never reuse a Google session silently: on a shared shop phone that is the
    // difference between signing in and signing in as someone else.
    auto_select: false,
    cancel_on_tap_outside: true,
    callback: options.onCredential,
  });
  api.renderButton(container, {
    type: "standard",
    // SAVO's auth screens are dark; the black treatment is the one Google
    // provides for a dark surface, so the button belongs to the page instead of
    // sitting on it as a white slab.
    theme: "filled_black",
    size: "large",
    text: "continue_with",
    shape: "rectangular",
    logo_alignment: "center",
    width,
  });

  /**
   * Fit Google's box inside the form.
   *
   * GIS renders its own fixed-width wrapper (400 px in practice) whatever width
   * is requested, and that wrapper carries a pale frame — so on a narrow column
   * it both overhangs and leaves a white border. Scaling the wrapper by the
   * ratio it actually needs keeps it exactly as wide as the field beside it, at
   * the cost of a barely perceptible 4% on the label. The wrapper's height is
   * reserved so the form below does not jump.
   *
   * GIS inserts that wrapper asynchronously, so this is retried briefly and
   * re-applied on any resize rather than assumed to exist on the first frame.
   */
  const applyFit = () => {
    const wrapper = container.firstElementChild;
    if (!(wrapper instanceof HTMLElement)) return;
    const available = container.getBoundingClientRect().width;
    // `offsetWidth` is the untransformed layout width, so repeated calls do not
    // compound the scale.
    const natural = wrapper.offsetWidth;
    if (!available || !natural) return;
    if (natural <= available + 1) {
      wrapper.style.transform = "";
      container.style.height = "";
      return;
    }

    const scale = available / natural;
    wrapper.style.transformOrigin = "center center";
    wrapper.style.transform = `scale(${scale})`;
    const height = wrapper.offsetHeight;
    if (height) container.style.height = `${Math.ceil(height * scale)}px`;
  };

  applyFit();
  const observer = new ResizeObserver(applyFit);
  observer.observe(container);
  const startedAt = Date.now();
  const timer = window.setInterval(() => {
    applyFit();
    if (Date.now() - startedAt > 3_000) window.clearInterval(timer);
  }, 100);

  return () => {
    observer.disconnect();
    window.clearInterval(timer);
  };
}
