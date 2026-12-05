#!/usr/bin/env node
/**
 * Cuts the shipped brand artwork out of the uploaded board.
 *
 * The board at `docs/brand-source/reference-board.png` is the approved identity
 * and it is a raster, so the logo on the site, the favicon and the store icon
 * are crops of that exact artwork — not a redrawing of it. The parchment crops
 * have their cream ground keyed to transparency; the espresso crop keeps only
 * the pixels brighter than the tile behind the mark. The app tile is cropped on
 * its rounded rectangle so the cream board does not show in its corners.
 *
 * Everything is saved at twice the board's resolution where the source allows,
 * so a 2× screen has real pixels to draw.
 *
 *   node scripts/crop-brand-from-board.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const board = path.join(root, "docs", "brand-source", "reference-board.png");
const out = path.join(root, "public", "brand");

/** Regions measured on the 1536×1024 board. */
const REGIONS = {
  /** Mark only, on the parchment ground, from the primary lockup. */
  mark: { left: 96, top: 66, width: 254, height: 268 },
  /** Inset of the light card: ink mark + SAVO on parchment. */
  logo: { left: 1116, top: 442, width: 364, height: 156 },
  /** Inset of the dark card: reversed mark + SAVO on espresso. */
  logoLight: { left: 676, top: 442, width: 394, height: 156 },
  /** Mark inside the 512 tile, brighter than the espresso tile behind it. */
  markLight: { left: 968, top: 84, width: 206, height: 206 },
  /** The dark rounded app tile. */
  icon: { left: 936, top: 52, width: 270, height: 270 },
  /** The social banner from the bottom right of the board. */
  social: { left: 784, top: 673, width: 727, height: 301 },
};

/** The tile's corner radius on the board, as a fraction of its width. */
const TILE_RADIUS = 0.222;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smooth = (value, from, to) => clamp((value - from) / (to - from), 0, 1);

async function raw(region) {
  return sharp(board).extract(region).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}

/** Removes a flat parchment ground, keeping anti-aliased edges soft. */
async function keyParchment(region, { from = 12, to = 34 } = {}) {
  const { data, info } = await raw(region);
  const [br, bg, bb] = [data[0], data[1], data[2]];
  for (let i = 0; i < data.length; i += 4) {
    const distance = Math.max(
      Math.abs(data[i] - br),
      Math.abs(data[i + 1] - bg),
      Math.abs(data[i + 2] - bb),
    );
    data[i + 3] = Math.round(255 * smooth(distance, from, to));
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
}

/** Keeps the mark's bright pixels and drops the espresso tile behind them. */
async function keyEspresso(region, { from = 78, to = 116 } = {}) {
  const { data, info } = await raw(region);
  for (let i = 0; i < data.length; i += 4) {
    const luminance = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    data[i + 3] = Math.round(255 * smooth(luminance, from, to));
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
}

/** Hardens the keyed alpha so a faint tile wash cannot survive as a box. */
async function clean(image) {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 26) data[i] = 0;
    else if (data[i] > 232) data[i] = 255;
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
}

/** Trims the keyed ground away so every crop is edge to edge. */
async function cut(image) {
  const trimmed = await (await clean(image)).trim({ threshold: 8 }).png().toBuffer();
  const meta = await sharp(trimmed).metadata();
  const scaled = await sharp(trimmed)
    .resize({ width: meta.width * 2, kernel: "lanczos3" })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return scaled;
}

async function save(buffer, name) {
  await writeFile(path.join(out, name), buffer);
  const meta = await sharp(buffer).metadata();
  console.log(`${name.padEnd(26)} ${meta.width}×${meta.height}`);
}

async function main() {
  await mkdir(out, { recursive: true });

  await save(await cut(await keyParchment(REGIONS.mark)), "savo-mark.png");
  await save(await cut(await keyParchment(REGIONS.logo)), "savo-logo.png");
  await save(
    await cut(await keyEspresso(REGIONS.logoLight, { from: 30, to: 70 })),
    "savo-logo-light.png",
  );
  await save(await cut(await keyEspresso(REGIONS.markLight)), "savo-mark-light.png");

  // The tile is cropped on its own rounded rectangle, so no board cream is left
  // in the corners.
  const tile = await sharp(board).extract(REGIONS.icon).png().toBuffer();
  const radius = Math.round(REGIONS.icon.width * TILE_RADIUS);
  const mask = Buffer.from(
    `<svg width="${REGIONS.icon.width}" height="${REGIONS.icon.height}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="100%" height="100%" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`,
  );
  const rounded = await sharp(tile)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  // A launcher crops to its own shape, so the tile is delivered full bleed on
  // espresso — the board's cream corners would otherwise be a white frame.
  const icon = await sharp(rounded)
    .resize(512, 512, { kernel: "lanczos3" })
    .flatten({ background: "#29211C" })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await save(icon, "savo-icon.png");

  const social = await sharp(board)
    .extract(REGIONS.social)
    .resize(1200, 630, { fit: "cover", position: "centre" })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await save(social, "savo-social.png");

  console.log("\nBrand artwork cut from docs/brand-source/reference-board.png");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
