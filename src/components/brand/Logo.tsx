import { cn } from "@/lib/utils";

interface LogoProps {
  className?: string;
  /** `light` is for espresso grounds; `ink` for parchment ones. */
  tone?: "ink" | "light";
  showTagline?: boolean;
  compact?: boolean;
  /** Height class for the artwork, e.g. `h-8`. */
  markSize?: string;
}

/**
 * SAVO's logo, as shipped.
 *
 * Both lockups are the artwork cut out of the approved board
 * (`docs/brand-source/reference-board.png`) by
 * `scripts/crop-brand-from-board.mjs`: the monogram and the SAVO wordmark are
 * the board's own pixels, not a second drawing of them. The parchment cut sits
 * on light grounds; the espresso cut has the cream wordmark so the name stays
 * legible on espresso.
 *
 * `compact` returns the flat tile alone, which is what dense chrome (the shop
 * bar, the till header) should use: a wordmark at 36 pixels is noise, and the
 * glossy app tile's rim reads as a pale fringe at 40px.
 *
 * `markSize` is a height utility, so the lockup keeps its aspect ratio at every
 * size.
 */
const LOCKUPS = {
  ink: { src: "/brand/savo-logo.png", width: 640, height: 188 },
  light: { src: "/brand/savo-logo-light.png", width: 620, height: 184 },
} as const;

export function Logo({
  className,
  tone = "ink",
  showTagline = false,
  compact = false,
  markSize = "h-10",
}: LogoProps) {
  const reversed = tone === "light";

  if (compact) {
    return (
      <img
        src="/brand/savo-tile-flat.png"
        alt=""
        aria-hidden
        width={512}
        height={512}
        className={cn("aspect-square w-auto shrink-0 select-none", markSize, className)}
        draggable={false}
      />
    );
  }

  const lockup = LOCKUPS[tone];

  return (
    <span className={cn("inline-flex select-none flex-col items-start gap-1.5", className)}>
      <img
        src={lockup.src}
        alt="SAVO"
        width={lockup.width}
        height={lockup.height}
        className={cn("w-auto object-contain", markSize)}
        draggable={false}
      />
      {showTagline ? (
        <span
          className={cn(
            "block text-[10px] leading-none tracking-[0.16em]",
            reversed ? "text-cream/60" : "text-muted-foreground",
          )}
        >
          Simple. Smart. Powerful.
        </span>
      ) : null}
    </span>
  );
}
