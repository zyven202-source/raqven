import { cn } from "@/lib/utils";

interface LogoProps {
  className?: string;
  /** `light` is for espresso grounds; `ink` for parchment ones. */
  tone?: "ink" | "light";
  showTagline?: boolean;
  compact?: boolean;
  /** Kept so existing callers keep working; it sizes the emblem. */
  markSize?: string;
}

/**
 * SAVO's logo: the approved emblem beside the wordmark.
 *
 * The emblem is the shipped vector (`/brand/savo-emblem.svg`) — the same
 * artwork every icon in `public/` is rasterised from — so the logo, the
 * favicon and the home-screen icon cannot drift apart. The reversed cut
 * (`savo-emblem-light.svg`) is used on espresso grounds, where the espresso
 * half of the two-tone mark would disappear.
 *
 * `compact` returns the app tile alone, which is what dense chrome (the shop
 * bar, the till header) should use: a wordmark at 36 pixels is noise.
 *
 * `tone` only decides which cut is drawn, for a parchment or an espresso
 * ground. Both keep the bronze; only the wordmark changes colour.
 */
export function Logo({
  className,
  tone = "ink",
  showTagline = false,
  compact = false,
  markSize = "size-10",
}: LogoProps) {
  const reversed = tone === "light";

  const tile = (
    <span className={cn("grid shrink-0 place-items-center", markSize)} aria-hidden>
      <img
        src={
          compact
            ? "/brand/savo-icon.svg"
            : reversed
              ? "/brand/savo-emblem-light.svg"
              : "/brand/savo-emblem.svg"
        }
        alt=""
        width={512}
        height={512}
        className="size-full object-contain"
        draggable={false}
      />
    </span>
  );

  if (compact) return tile;

  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      {tile}
      <span className="leading-none">
        <span
          className={cn(
            "block font-sans text-[1.0625rem] font-extrabold uppercase tracking-[0.14em]",
            reversed ? "text-cream" : "text-ink",
          )}
        >
          SAVO
        </span>
        {showTagline ? (
          <span
            className={cn(
              "mt-1.5 block text-[11px] leading-none tracking-wide",
              reversed ? "text-cream/60" : "text-muted-foreground",
            )}
          >
            Simple. Smart. Powerful.
          </span>
        ) : null}
      </span>
    </div>
  );
}
