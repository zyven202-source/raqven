/**
 * SAVO's brand data, in one place.
 *
 * The identity is the approved monogram: an interlocking ribbon `S` — three
 * horizontal runs joined by two tight turns — cut diagonally at the top right
 * and the bottom left. The upper run is espresso, the middle bronze, the lower
 * espresso again, so the ribbon reads as woven rather than drawn in one ink.
 * It holds at 16 pixels and works reversed out of espresso.
 *
 * The shipped logo is the artwork cropped from the approved board
 * (`public/brand/*.png`). This file is the one-ink rendition of that same
 * monogram for surfaces that must draw it rather than load it — a thermal
 * receipt has no network and no image, so it prints the path below. These
 * constants are the palette and the path those surfaces share. This file is
 * data, not a component.
 */

/** The square every asset is drawn in. */
export const VIEW_BOX = 512;

/** The tile the monogram sits in, for the app icon. */
export const CONTAINER = {
  /** Corner radius in the 512-unit viewBox (116/512 ≈ the CSS squircle). */
  cornerRadius: 116,
} as const;

/**
 * The Espresso Bronze palette.
 *
 * Names are semantic where the product uses them (ink, cream) and literal where
 * the brand does (espresso, bronze, sand), so neither a component nor an asset
 * has to guess.
 */
export const BRAND = {
  /** Primary — the tile, headings, primary actions. #29211C */
  espresso: "#29211c",
  /** The deepest ground. #1C1613 */
  espressoDeep: "#1c1613",
  /** Secondary — bronze: accents, rules, marks. #927653 */
  bronze: "#927653",
  /** Tertiary — sand: quiet fills and the label. #CBB99F */
  sand: "#cbb99f",
  /** Background — warm paper. #F7F2EA */
  parchment: "#f7f2ea",
  /** Surface — the warm card tone. #EAE0D3 */
  surface: "#eae0d3",
  /** Body text. #2B241F */
  text: "#2b241f",
} as const;

/**
 * The ribbon, as one stroked path on the 512 grid.
 *
 * `path` is the centre line; `stroke` is the ribbon's thickness. Drawn with
 * `stroke-linecap="butt"` and `stroke-linejoin="round"` it produces the mark's
 * silhouette, which is what the receipt header and other in-app surfaces need
 * at small sizes.
 */
export const MARK = {
  path: "M 420 100 H 200 A 53 53 0 0 0 200 206 H 320 A 53 53 0 0 1 320 312 H 20",
  stroke: 86,
  linecap: "butt" as const,
} as const;
