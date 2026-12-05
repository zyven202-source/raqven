#!/usr/bin/env node
/**
 * Writes the vector brand sources in `public/brand/` from one geometry.
 *
 * The identity is a single mark — the interlocking ribbon S — drawn once here
 * and reused by the app icon, the favicon, the wordmark lockups and the social
 * card. Editing a number in `MARK` therefore cannot leave half the assets on
 * an old drawing.
 *
 *   node scripts/generate-brand-svgs.mjs
 *
 * Rasterise afterwards with `scripts/generate-brand-assets.mjs`.
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const brand = path.join(root, "public", "brand");

/** Espresso Bronze. */
const C = {
  espresso: "#29211C",
  espressoDeep: "#1C1613",
  bronze: "#927653",
  sand: "#CBB99F",
  parchment: "#F7F2EA",
  surface: "#EAE0D3",
  text: "#2B241F",
};

/**
 * The mark, on a 512-unit grid.
 *
 * Three horizontal runs joined by two half-circle turns, tight enough that the
 * gap between runs is a fifth of the ribbon's thickness.
 */
const MARK = {
  thickness: 86,
  radius: 53,
  top: 100,
  mid: 206,
  bottom: 312,
  topRight: 420,
  left: 200,
  right: 320,
  bottomLeft: 20,
};

/** Bounding box of the drawn ribbon, used to centre the mark. */
const BOX = {
  x: MARK.bottomLeft - MARK.thickness / 2,
  y: MARK.top - MARK.thickness / 2,
  width: MARK.right + MARK.radius + MARK.thickness / 2 - (MARK.bottomLeft - MARK.thickness / 2),
  height: MARK.bottom + MARK.thickness / 2 - (MARK.top - MARK.thickness / 2),
};
const CENTRE = { x: BOX.x + BOX.width / 2, y: BOX.y + BOX.height / 2 };

/** The ribbon: three runs, two half-circle turns, butt ends. */
const RIBBON =
  `M ${MARK.topRight} ${MARK.top} H ${MARK.left} ` +
  `A ${MARK.radius} ${MARK.radius} 0 0 0 ${MARK.left} ${MARK.mid} ` +
  `H ${MARK.right} A ${MARK.radius} ${MARK.radius} 0 0 1 ${MARK.right} ${MARK.bottom} ` +
  `H ${MARK.bottomLeft}`;

/**
 * Where the ribbon changes colour.
 *
 * The upper run is espresso, the middle run bronze and the lower run espresso
 * again, as in the brand board. Each boundary is one diagonal, so the colour
 * changes along the ribbon's own weave rather than in a horizontal band.
 */
const WEAVE = {
  upper: [
    [-100, -100],
    [600, -100],
    [600, 143],
    [254, 143],
    [198, 266],
    [-100, 266],
  ],
  lower: [
    [302, 262],
    [274, 366],
    [-100, 366],
    [-100, 262],
  ],
};

/**
 * Diagonal ends: the top edge runs further right, the bottom edge further
 * left, so the ribbon reads as a cut flag rather than a rounded bar.
 */
const FLAG_CUTS = ["533,-100 700,-100 700,148 356,148", "-300,269 100,269 40,355 -300,355"];

const polygon = (list) => list.map(([x, y]) => `${x},${y}`).join(" ");

function defs({ reversed = false } = {}) {
  const stops = reversed ? ["#E2CDAC", "#C2A377", "#8A6B4A"] : ["#D9C2A0", "#B08F63", "#7A5E41"];
  return `  <defs>
    <linearGradient id="bronze" gradientUnits="userSpaceOnUse" x1="${BOX.x}" y1="${BOX.y}" x2="${BOX.x + BOX.width}" y2="${BOX.y + BOX.height}">
      <stop offset="0" stop-color="${stops[0]}"/>
      <stop offset="0.45" stop-color="${stops[1]}"/>
      <stop offset="1" stop-color="${stops[2]}"/>
    </linearGradient>
    <mask id="flags" maskUnits="userSpaceOnUse" x="-100" y="-100" width="800" height="800">
      <rect x="-100" y="-100" width="800" height="800" fill="#fff"/>
${FLAG_CUTS.map((points) => `      <polygon points="${points}" fill="#000"/>`).join("\n")}
    </mask>
    <clipPath id="weaveUpper"><polygon points="${polygon(WEAVE.upper)}"/></clipPath>
    <clipPath id="weaveLower"><polygon points="${polygon(WEAVE.lower)}"/></clipPath>
  </defs>`;
}

/** One run of the ribbon. */
const ribbon = (stroke, clip) =>
  `<path d="${RIBBON}" fill="none" stroke="${stroke}" stroke-width="${MARK.thickness}" stroke-linecap="butt" stroke-linejoin="round"${clip ? ` clip-path="url(#${clip})"` : ""}/>`;

/** The mark. `reversed` draws it entirely in bronze, for espresso grounds. */
function mark({ reversed = false } = {}) {
  const bronze = `    ${ribbon("url(#bronze)")}`;
  const body = reversed
    ? bronze
    : `${bronze}
    <g clip-path="url(#weaveUpper)">${ribbon(C.espresso)}</g>
    <g clip-path="url(#weaveLower)">${ribbon(C.espresso)}</g>`;
  return `  <g mask="url(#flags)">\n${body}\n  </g>`;
}

/** Scale + translate that places the mark centred in a 512 square. */
function centre(scale = 1, x = 256, y = 256) {
  return `translate(${x} ${y}) scale(${scale}) translate(${-CENTRE.x} ${-CENTRE.y})`;
}

const svg = ({
  viewBox,
  label,
  desc,
  body,
}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${label}">
  <title>${label}</title>
  <desc>${desc}</desc>
${body}
</svg>
`;

const FAVICON_FLAG_TOP = "-20,-20 90,-20 90,17 44,17";
const FAVICON_FLAG_BOTTOM = "-20,32 14,32 4,58 -20,58";

const files = {
  "savo-emblem.svg": svg({
    viewBox: `${BOX.x - 2} ${BOX.y - 2} ${BOX.width + 4} ${BOX.height + 4}`,
    label: "SAVO emblem",
    desc: "The SAVO monogram: an interlocking ribbon S, espresso above and bronze below.",
    body: `${defs()}\n${mark()}`,
  }),

  "savo-emblem-light.svg": svg({
    viewBox: `${BOX.x - 2} ${BOX.y - 2} ${BOX.width + 4} ${BOX.height + 4}`,
    label: "SAVO emblem — reversed",
    desc: "The SAVO monogram for espresso grounds, drawn entirely in bronze.",
    body: `${defs({ reversed: true })}\n${mark({ reversed: true })}`,
  }),

  "savo-icon.svg": svg({
    viewBox: "0 0 512 512",
    label: "SAVO app icon",
    desc: "The SAVO monogram in bronze on an espresso tile.",
    body: `${defs({ reversed: true })}
  <rect width="512" height="512" rx="116" fill="${C.espresso}"/>
  <rect x="1.5" y="1.5" width="509" height="509" rx="114.5" fill="none" stroke="${C.bronze}" stroke-opacity="0.28" stroke-width="3"/>
  <g transform="${centre(0.9)}">
${mark({ reversed: true })}
  </g>`,
  }),

  "savo-icon-maskable.svg": svg({
    viewBox: "0 0 512 512",
    label: "SAVO app icon (maskable)",
    desc: "Full-bleed espresso ground with the bronze monogram inside the Android safe zone.",
    body: `${defs({ reversed: true })}
  <rect width="512" height="512" fill="${C.espresso}"/>
  <g transform="${centre(0.68)}">
${mark({ reversed: true })}
  </g>`,
  }),

  "savo-favicon.svg": svg({
    viewBox: "0 0 64 64",
    label: "SAVO",
    desc: "The SAVO monogram cut to one ink so it survives a 16px browser tab.",
    body: `  <defs>
    <mask id="flags" maskUnits="userSpaceOnUse" x="-20" y="-20" width="104" height="104">
      <rect x="-20" y="-20" width="104" height="104" fill="#fff"/>
      <polygon points="${FAVICON_FLAG_TOP}" fill="#000"/>
      <polygon points="${FAVICON_FLAG_BOTTOM}" fill="#000"/>
    </mask>
  </defs>
  <rect width="64" height="64" rx="15" fill="${C.espresso}"/>
  <g transform="translate(32 32) scale(0.133) translate(${-CENTRE.x} ${-CENTRE.y})" mask="url(#flags)">
    ${ribbon(C.parchment)}
  </g>`,
  }),

  "savo-social-preview.svg": svg({
    viewBox: "0 0 1200 630",
    label: "SAVO — Simple. Smart. Powerful.",
    desc: "Espresso card with the bronze monogram, the SAVO wordmark and the tagline.",
    body: `${defs({ reversed: true })}
  <rect width="1200" height="630" fill="${C.espressoDeep}"/>
  <rect x="32" y="32" width="1136" height="566" fill="none" stroke="${C.bronze}" stroke-opacity="0.35" stroke-width="2"/>
  <g transform="${centre(0.72, 230, 316)}">
${mark({ reversed: true })}
  </g>
  <text x="430" y="310" font-family="Manrope" font-size="132" font-weight="800" letter-spacing="6" fill="${C.parchment}">SAVO</text>
  <text x="436" y="378" font-family="Manrope" font-size="34" font-weight="500" letter-spacing="4.5" fill="${C.sand}">Simple. Smart. Powerful.</text>
  <rect x="436" y="412" width="72" height="3" fill="${C.bronze}"/>`,
  }),
};

/** Lockup: mark + wordmark. `reversed` is the version for espresso grounds. */
function lockup({ reversed }) {
  const wordmark = reversed ? C.parchment : C.espresso;
  return svg({
    viewBox: "0 0 340 96",
    label: "SAVO",
    desc: reversed
      ? "The SAVO lockup for espresso grounds: parchment wordmark and bronze monogram."
      : "The SAVO lockup for parchment grounds: espresso wordmark and two-tone monogram.",
    body: `${defs({ reversed })}
  <g transform="translate(-2 4) scale(0.182) translate(${-BOX.x} ${-BOX.y})">
${mark({ reversed })}
  </g>
  <text x="88" y="60" font-family="Manrope" font-size="40" font-weight="800" letter-spacing="1.6" fill="${wordmark}">SAVO</text>`,
  });
}

files["savo-logo.svg"] = lockup({ reversed: false });
files["savo-logo-dark.svg"] = lockup({ reversed: false });
files["savo-logo-light.svg"] = lockup({ reversed: true });

for (const [name, contents] of Object.entries(files)) {
  await writeFile(path.join(brand, name), contents);
  console.log(`wrote public/brand/${name}`);
}
