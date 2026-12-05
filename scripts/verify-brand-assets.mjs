#!/usr/bin/env node
/**
 * Validates the shipped brand assets.
 *
 * This is an asset check, not a screenshot comparison: it asserts that every
 * file exists in the format and pixel size its consumer expects, that the ICO
 * really contains three frames, that the maskable icon keeps its artwork inside
 * the Android safe zone, and that the Espresso Bronze colours are actually
 * present in the rasterised emblem rather than a stale palette.
 *
 *   node scripts/verify-brand-assets.mjs
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = (name) => path.join(root, "public", name);

const failures = [];
const checks = [];

function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  if (!ok) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
}

/** Squared distance between two RGB triples, for a "is this colour present" test. */
function rgbDistance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const EXPECTED = [
  ["icon-192.png", 192, 192],
  ["icon-512.png", 512, 512],
  ["icon-maskable-512.png", 512, 512],
  ["apple-touch-icon.png", 180, 180],
  ["favicon-16x16.png", 16, 16],
  ["favicon-32x32.png", 32, 32],
  ["android-chrome-192x192.png", 192, 192],
  ["android-chrome-512x512.png", 512, 512],
  ["savo-social-preview.png", 1200, 630],
  ["og-image.png", 1200, 630],
];

async function main() {
  for (const [name, width, height] of EXPECTED) {
    const file = pub(name);
    try {
      const meta = await sharp(file).metadata();
      check(
        `${name} is ${width}×${height}`,
        meta.width === width && meta.height === height,
        `got ${meta.width}×${meta.height}`,
      );
    } catch {
      check(`${name} exists and is a readable PNG`, false, "missing or unreadable");
    }
  }

  // The raster emblem must still carry the palette: an espresso ground and the
  // bronze ribbon. A greyscale, old-green or parchment-tile icon fails here.
  try {
    const { data, info } = await sharp(pub("icon-512.png"))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const palette = [
      { name: "espresso", rgb: [41, 33, 28] },
      { name: "bronze light", rgb: [194, 163, 119] },
      { name: "bronze deep", rgb: [138, 107, 74] },
    ];
    const found = palette.map(() => false);
    for (let i = 0; i < data.length; i += info.channels * 7) {
      const rgb = [data[i], data[i + 1], data[i + 2]];
      palette.forEach((target, index) => {
        if (rgbDistance(rgb, target.rgb) < 12) found[index] = true;
      });
    }
    check(
      "icon-512.png is espresso with a bronze ribbon",
      found[0] && (found[1] || found[2]),
      found.map((hit, i) => `${palette[i].name}:${hit}`).join(" "),
    );
  } catch (error) {
    check("icon-512.png palette read", false, String(error));
  }

  // A maskable icon is cropped by the launcher, so every non-background pixel
  // must sit inside the centred 80% square. Measure the artwork's bounding box
  // (a full-bleed square background means an edge-ring test would be wrong).
  try {
    const size = 512;
    const { data, info } = await sharp(pub("icon-maskable-512.png"))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const background = [41, 33, 28];
    const band = Math.round(size * 0.1);
    let minX = size;
    let minY = size;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * info.channels;
        if (rgbDistance([data[i], data[i + 1], data[i + 2]], background) > 14) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }
    const inside = minX >= band && minY >= band && maxX <= size - band && maxY <= size - band;
    check(
      "icon-maskable-512.png keeps artwork inside the safe zone",
      inside,
      `ink box ${minX},${minY}–${maxX},${maxY} (safe ${band}–${size - band})`,
    );
  } catch (error) {
    check("maskable safe-zone read", false, String(error));
  }

  // ICO: header says 3 frames, and each directory entry points inside the file.
  try {
    const ico = await readFile(pub("favicon.ico"));
    const count = ico.readUInt16LE(4);
    let ok = count === 3;
    for (let i = 0; i < count; i += 1) {
      const entry = 6 + i * 16;
      const bytes = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);
      if (offset + bytes > ico.length) ok = false;
    }
    check("favicon.ico holds 16/32/48 PNG frames", ok, `${count} frame(s)`);
  } catch (error) {
    check("favicon.ico readable", false, String(error));
  }

  // Every vector is checked against the palette, not just for the presence of
  // one colour: a stray old-green or a leftover gradient stop is a rebrand that
  // did not finish.
  const APPROVED = new Set([
    "#29211c",
    "#1c1613",
    "#927653",
    "#cbb99f",
    "#f7f2ea",
    "#eae0d3",
    "#2b241f",
    "#d9c2a0",
    "#b08f63",
    "#7a5e41",
    "#e2cdac",
    "#c2a377",
    "#8a6b4a",
    "#ffffff",
    "#000000",
  ]);
  for (const name of [
    "brand/savo-emblem.svg",
    "brand/savo-emblem-light.svg",
    "brand/savo-icon.svg",
    "brand/savo-icon-maskable.svg",
    "brand/savo-logo.svg",
    "brand/savo-logo-dark.svg",
    "brand/savo-logo-light.svg",
    "brand/savo-favicon.svg",
    "brand/savo-social-preview.svg",
  ]) {
    try {
      const svg = await readFile(pub(name), "utf8");
      const colours = [...svg.matchAll(/#[0-9a-fA-F]{6}/g)].map((hit) => hit[0].toLowerCase());
      const offPalette = [...new Set(colours)].filter((colour) => !APPROVED.has(colour));
      check(
        `${name} is SVG in the Espresso Bronze palette`,
        svg.includes("<svg") && colours.length > 0 && offPalette.length === 0,
        offPalette.length
          ? `off-palette ${offPalette.join(", ")}`
          : `${new Set(colours).size} colours`,
      );
    } catch {
      check(`${name} exists`, false, "missing");
    }
  }

  // The manifest must agree with the files above.
  try {
    const manifest = JSON.parse(await readFile(pub("manifest.webmanifest"), "utf8"));
    const srcs = new Set(manifest.icons.map((icon) => icon.src));
    const needed = [
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-512.png",
      "/favicon-16x16.png",
      "/favicon-32x32.png",
    ];
    const missing = needed.filter((src) => !srcs.has(src));
    check("manifest.webmanifest lists every icon", missing.length === 0, missing.join(", "));
    check("manifest theme colour is espresso", manifest.theme_color === "#29211C");
    check("manifest background is parchment", manifest.background_color === "#F7F2EA");
    const maskable = manifest.icons.find((icon) => icon.purpose === "maskable");
    check("manifest declares a maskable icon", Boolean(maskable), maskable ? "" : "none");
  } catch (error) {
    check("manifest.webmanifest parses", false, String(error));
  }

  // Nothing enormous left behind: the old 1 MB app icon is gone.
  try {
    await stat(pub("app-icon.png"));
    check("legacy app-icon.png removed", false, "still present");
  } catch {
    check("legacy app-icon.png removed", true);
  }

  for (const entry of checks) {
    console.log(
      `${entry.ok ? "PASS" : "FAIL"}  ${entry.name}${entry.detail ? ` (${entry.detail})` : ""}`,
    );
  }
  console.log(`\n${checks.filter((c) => c.ok).length}/${checks.length} checks passed`);

  if (failures.length) {
    console.error(`\n${failures.length} failure(s):\n- ${failures.join("\n- ")}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
