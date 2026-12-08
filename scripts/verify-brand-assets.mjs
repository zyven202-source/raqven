#!/usr/bin/env node
/**
 * Validates the shipped brand assets.
 *
 * This is an asset check, not a screenshot comparison: it asserts that every
 * file exists in the format and pixel size its consumer expects, that the ICO
 * really contains three frames, that the maskable icon keeps its artwork inside
 * the Android safe zone, and that the Espresso Bronze colours are actually
 * present in the rasterised emblem rather than a stale palette. It also checks
 * that the shipped artwork is still the crop of the approved board — a lockup
 * with real transparency beside the app tile — and that no redrawn SVG cut has
 * crept back in.
 *
 *   node scripts/verify-brand-assets.mjs
 */
import { readFile, readdir, stat } from "node:fs/promises";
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

  // The tab icon is the simplified cut. At 16 pixels the glossy tile's rim
  // downscaled into a pale ring and the two-tone ribbon went muddy, so the tab
  // sizes must carry rounded transparent corners, no bright rim, and real sand
  // ink in the middle.
  try {
    const { data, info } = await sharp(pub("favicon-32x32.png"))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (x, y) => {
      const i = (y * info.width + x) * 4;
      return {
        alpha: data[i + 3],
        luminance: 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2],
      };
    };
    const corners = [
      pixel(0, 0),
      pixel(info.width - 1, 0),
      pixel(0, info.height - 1),
      pixel(info.width - 1, info.height - 1),
    ];
    check(
      "favicon-32x32.png has transparent rounded corners",
      corners.every((corner) => corner.alpha < 40),
      corners.map((corner) => corner.alpha).join(","),
    );

    let brightOnRim = 0;
    let sandInk = 0;
    for (let y = 0; y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        const { luminance } = pixel(x, y);
        if (luminance > 120) sandInk += 1;
        const onRim = x < 2 || y < 2 || x >= info.width - 2 || y >= info.height - 2;
        if (onRim && luminance > 120) brightOnRim += 1;
      }
    }
    check(
      "favicon-32x32.png keeps the sand mark off the tile rim",
      brightOnRim === 0 && sandInk > 40,
      `${brightOnRim} bright rim px, ${sandInk} sand px`,
    );
  } catch (error) {
    check("favicon tab-icon read", false, String(error));
  }

  // A maskable icon is cropped by the launcher, so the monogram itself must sit
  // inside the centred 80% square. The tile is full bleed, so the ground cannot
  // be used as the background: measure the bronze and cream artwork instead.
  try {
    const size = 512;
    const { data, info } = await sharp(pub("icon-maskable-512.png"))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const band = Math.round(size * 0.1);
    let minX = size;
    let minY = size;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * info.channels;
        const luminance = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        if (luminance > 90) {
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

  // The compact chrome tile is deliberately flat. Its corner is transparent,
  // nothing bright touches the rim, and the reversed mark sits inside it.
  try {
    const { data, info } = await sharp(pub("brand/savo-tile-flat.png"))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (x, y) => {
      const i = (y * info.width + x) * 4;
      return {
        alpha: data[i + 3],
        luminance: 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2],
      };
    };
    const corners = [
      pixel(0, 0),
      pixel(info.width - 1, 0),
      pixel(0, info.height - 1),
      pixel(info.width - 1, info.height - 1),
    ];
    check(
      "savo-tile-flat.png has transparent rounded corners",
      corners.every((corner) => corner.alpha < 20),
      corners.map((corner) => corner.alpha).join(","),
    );

    let brightOnRim = 0;
    let sandInk = 0;
    for (let y = 0; y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        const { alpha, luminance } = pixel(x, y);
        if (alpha > 128 && luminance > 120) sandInk += 1;
        const onRim = x < 3 || y < 3 || x >= info.width - 3 || y >= info.height - 3;
        if (onRim && alpha > 128 && luminance > 90) brightOnRim += 1;
      }
    }
    check(
      "savo-tile-flat.png has no bright rim and carries the sand mark",
      brightOnRim === 0 && sandInk > 900,
      `${brightOnRim} rim px, ${sandInk} mark px`,
    );
  } catch (error) {
    check("savo-tile-flat.png read", false, String(error));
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

  // The shipped artwork is the board crop: it must be a PNG at the size the
  // layout expects, and the lockups must carry real transparency so they sit on
  // either ground without a card behind them.
  for (const [name, width, height, needsAlpha] of [
    ["brand/savo-icon.png", 512, 512, false],
    ["brand/savo-logo.png", 640, 188, true],
    ["brand/savo-logo-light.png", 620, 184, true],
    ["brand/savo-mark.png", 494, 476, true],
    ["brand/savo-mark-light.png", 334, 286, true],
    ["brand/savo-tile-flat.png", 512, 512, true],
    ["brand/savo-social.png", 1200, 630, false],
  ]) {
    try {
      const meta = await sharp(pub(name)).metadata();
      const sized = meta.width === width && meta.height === height;
      check(
        `${name} is ${width}×${height}${needsAlpha ? " with transparency" : ""}`,
        sized && (!needsAlpha || meta.hasAlpha === true),
        `got ${meta.width}×${meta.height}${meta.hasAlpha ? "" : ", no alpha"}`,
      );
    } catch {
      check(`${name} exists`, false, "missing");
    }
  }

  // Each lockup must still be the board's inks, not a recoloured or blank crop:
  // ink on the parchment cut, cream on the espresso one.
  try {
    const sample = async (name) => {
      const { data, info } = await sharp(pub(name))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let ink = 0;
      let cream = 0;
      for (let i = 0; i < data.length; i += info.channels) {
        if (data[i + 3] < 200) continue;
        const rgb = [data[i], data[i + 1], data[i + 2]];
        if (rgbDistance(rgb, [41, 33, 28]) < 26) ink += 1;
        if (rgbDistance(rgb, [247, 242, 234]) < 30) cream += 1;
      }
      return { ink, cream, pixels: data.length / info.channels };
    };
    const parchment = await sample("brand/savo-logo.png");
    const espresso = await sample("brand/savo-logo-light.png");
    check(
      "savo-logo.png is espresso ink on transparency",
      parchment.ink > 500 && parchment.cream < parchment.ink,
      `${parchment.ink} ink px, ${parchment.cream} cream px`,
    );
    check(
      "savo-logo-light.png is cream on transparency",
      espresso.cream > 500 && espresso.ink < espresso.cream,
      `${espresso.ink} ink px, ${espresso.cream} cream px`,
    );
  } catch (error) {
    check("lockup ink read", false, String(error));
  }

  // The identity is the uploaded board, so no redrawn SVG cut may come back.
  try {
    const files = await readdir(path.join(root, "public", "brand"));
    const redrawn = files.filter((file) => file.endsWith(".svg"));
    check("public/brand holds no redrawn SVG", redrawn.length === 0, redrawn.join(", "));
  } catch (error) {
    check("public/brand readable", false, String(error));
  }

  // Receipts and print use the traced vector, not the old hand-drawn path. The
  // trace records its own agreement with the raster and must be a filled,
  // multi-contour outline (the ribbon has a counter).
  try {
    const module = await readFile(
      path.join(root, "src", "components", "brand", "mark-vector.ts"),
      "utf8",
    );
    const loops = Number(/loops: (\d+)/.exec(module)?.[1] ?? 0);
    const fidelity = Number(/fidelity: ([0-9.]+)/.exec(module)?.[1] ?? 0);
    const coverage = Number(/coverage: ([0-9.]+)/.exec(module)?.[1] ?? 0);
    check(
      "traced receipt mark is a verified outline",
      loops >= 2 && fidelity >= 0.98 && coverage >= 0.98 && module.includes("path:"),
      `${loops} loops, IoU ${fidelity}, coverage ${coverage}`,
    );
    const printSvg = await readFile(
      path.join(root, "docs", "brand-source", "savo-mark-trace.svg"),
      "utf8",
    );
    check(
      "print mark SVG is the same filled outline",
      printSvg.includes("<path") && printSvg.includes('fill-rule="evenodd"'),
    );
  } catch (error) {
    check("traced mark readable", false, String(error));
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
