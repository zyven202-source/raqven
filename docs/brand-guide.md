# SAVO brand guide — Espresso Bronze

The identity is warm, quiet and precise: a shop's own paperwork, printed on good
paper. Nothing in it glows, and nothing is coloured for decoration.

## 1. Palette

| Role       | Token                          | Hex       | Use                                                                  |
| ---------- | ------------------------------ | --------- | -------------------------------------------------------------------- |
| Primary    | `--espresso` / `--primary`     | `#29211C` | Wordmark, primary buttons, the opening band, active navigation       |
| Secondary  | `--bronze` / `--brand-accent`  | `#927653` | Eyebrows, rules, icons, links on hover, small accents                |
| Tertiary   | `--sand` / `--mint`            | `#CBB99F` | The shelf label in the emblem, quiet fills, reversed CTA on espresso |
| Background | `--parchment` / `--background` | `#F7F2EA` | The page                                                             |
| Surface    | `--surface-warm` / `--sunken`  | `#EAE0D3` | Warm grouping bands, the icon's drawer                               |
| Text       | `--foreground`                 | `#2B241F` | Body copy                                                            |
| Card       | `--card`                       | `#FDFAF5` | Rows, panels, tables                                                 |

Supporting tokens: `--border #DED2C0`, `--line-strong #C9B9A2`,
`--muted-foreground #6D6154`.

**Status colours** are deliberately muted so a shop's figures stay the loudest
thing on a screen: positive `#5C6B47` on `#E9ECDF`, caution `#8A6A3F` on
`#F2E7D5`, negative `#8F3D30` on `#F4E2DD`.

**Not in the palette:** blue, red, green, neon, gradients, glass, glow. Depth is
a hairline plus one small contact shadow.

## 2. Typography

- **Display — Fraunces.** Headlines and screen titles. Weights 500–600, tracking
  `-0.02em` at display sizes. Never body copy.
- **Body — Manrope.** Everything read at length, UI labels, numbers. Weights
  400–600.
- **Wordmark.** The lockup's four letters ship as artwork, cropped from the
  approved board: Manrope ExtraBold, uppercase, generous tracking. They are never
  re-typed next to the mark, so the logo cannot drift from the signed-off file.
- **Numbers** use tabular figures (`.tnum`) so columns of money line up.
- Scale: 11px eyebrow (uppercase, `0.1em` tracking) · 13–15px UI · 16–17px body ·
  1.75rem app title · 2.4–4.25rem display.

Both faces are loaded from Google Fonts in `src/routes/__root.tsx` (Fraunces
500–700, Manrope 400–800). The tagline under the logo is the one piece of the
lockup set in live text, so it can wrap and translate; everything else is the
board's own pixels.

## 3. The emblem

An interlocking ribbon `S`: three horizontal runs joined by two tight turns,
cut diagonally at the top right and the bottom left so the ends read as flags
rather than rounded bars. The upper run is espresso, the middle bronze, the
lower espresso again — the ribbon reads as woven, which is what makes the mark
belong to a shop's ledger rather than to a generic monogram.

- Clear space: at least half the ribbon's thickness on every side.
- Minimum size: 16px for the single-ink favicon cut, 32px for the two-tone mark.
- Do not stretch it, recolour it outside the palette, add a glow or a bevel, or
  place the two-tone cut on a busy photograph without a solid ground.
- On espresso grounds use the reversed cut (`savo-logo-light.png`); the
  espresso half of the two-tone mark would disappear into the ground.
- The artwork is never redrawn. Every lockup, mark, icon and social card is cut
  from `docs/brand-source/reference-board.png` by
  `scripts/crop-brand-from-board.mjs`, which keys out the board's ground so the
  same pixels sit on parchment or espresso.
- The tab icon is a deliberate simplification, not the tile shrunk: the mark's
  own silhouette in one sand ink on a flat espresso square
  (`tabIcon()` in `scripts/generate-brand-assets.mjs`). At 16 pixels the tile's
  glossy rim downscaled into a pale ring and the two-tone ribbon went muddy;
  the simplified cut holds its shape.
- The one exception to image artwork is a thermal receipt, which prints offline
  with no image available: it draws the single-ink ribbon path in
  `mark-geometry.ts`, the same silhouette in black.
- Size limits of the raster lockups. Both are saved at 2× (640×188 ink,
  620×184 reversed) and every placement on the site draws them 40px tall,
  ~136px wide, so even a 2× screen asks for ~272 device pixels from a 640-pixel
  file. The ink cut stays sharp to roughly 160 CSS pixels wide at 2× — its
  native crop width — and the reversed cut to about 155. Past ~68px tall the
  artwork is being enlarged, and a placement that needed more would need a
  larger board to cut from, not a bigger export.

## 4. Asset inventory

| File                                                              | Size      | Purpose                                     |
| ----------------------------------------------------------------- | --------- | ------------------------------------------- |
| `docs/brand-source/reference-board.png`                           | 1536×1024 | The approved board; the source of every cut |
| `public/brand/savo-mark.png`                                      | 494×476   | Two-tone monogram for light grounds         |
| `public/brand/savo-mark-light.png`                                | 334×286   | Reversed monogram for espresso grounds      |
| `public/brand/savo-logo.png`                                      | 640×188   | Primary horizontal lockup                   |
| `public/brand/savo-logo-light.png`                                | 620×184   | Reversed lockup for espresso grounds        |
| `public/brand/savo-icon.png`                                      | 512×512   | App tile: bronze monogram on espresso       |
| `public/brand/savo-social.png`                                    | 1200×630  | Social card source                          |
| `public/favicon.ico`                                              | 16/32/48  | Browser tab, simplified cut                 |
| `public/favicon-16x16.png`, `favicon-32x32.png`                   | 16/32     | Browser tab, simplified cut                 |
| `public/apple-touch-icon.png`                                     | 180×180   | iOS home screen                             |
| `public/icon-192.png`, `icon-512.png`                             | 192/512   | PWA `any` icons                             |
| `public/icon-maskable-512.png`                                    | 512       | PWA `maskable` icon                         |
| `public/android-chrome-192x192.png`, `android-chrome-512x512.png` | 192/512   | Android launcher aliases                    |
| `public/savo-social-preview.png`, `og-image.png`                  | 1200×630  | Open Graph / Twitter                        |

The crops are cut from the board, then the served rasters from the crops —
neither is ever edited by hand:

```bash
node scripts/crop-brand-from-board.mjs    # art, marks, tile and card from the board
node scripts/generate-brand-assets.mjs    # every PNG and favicon.ico
node scripts/verify-brand-assets.mjs      # 29 assertions on the shipped files
```

No fonts are needed: the wordmark is part of the cropped artwork.

## 5. Logo usage in code

Use the component, not an `<img>`:

```tsx
import { Logo } from "@/components/brand/Logo";

<Logo />                          // primary, on parchment
<Logo tone="light" />             // on espresso (reversed lockup)
<Logo showTagline />              // with "Simple. Smart. Powerful."
<Logo compact markSize="h-9" />   // app tile only, for dense chrome
```

`Logo` renders `/brand/savo-logo.png` (or `/brand/savo-logo-light.png` on
espresso), so it inherits exactly the artwork the board carries. `compact`
renders `/brand/savo-icon.png`. `markSize` is a height utility — `h-10` by
default — and the lockup keeps its aspect ratio.

## 6. Voice

Plain, specific, unhurried. Say what a screen records and what it refuses to
pretend. No invented statistics, testimonials or superlatives. Money is written
with the shop's currency symbol and two decimals; nothing is rounded up for
effect.

## 7. Accessibility

Text on parchment must reach 4.5:1; body `#2B241F` on `#F7F2EA` is ≈ 12.9:1, and
bronze `#927653` on parchment is ≈ 4.6:1 and is used only for labels at 11px
semi-bold or larger marks. On espresso, parchment text is ≈ 12.4:1. Focus rings
are 2px bronze with a 2px offset. Touch targets are at least 44×44px.
