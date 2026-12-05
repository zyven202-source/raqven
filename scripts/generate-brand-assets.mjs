#!/usr/bin/env node
/**
 * Builds every raster brand asset from the artwork cut out of the board.
 *
 * The source of truth is `public/brand/savo-icon.png` — the app tile cropped
 * from the uploaded board by `scripts/crop-brand-from-board.mjs`. This script
 * only resizes that exact artwork to the sizes browsers, Android and social
 * cards ask for, and packs the tab icons into a real ICO container. Nothing
 * here redraws the mark.
 *
 *   node scripts/generate-brand-assets.mjs
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const brand = path.join(root, "public", "brand");
const pub = path.join(root, "public");

/** The espresso ground the tile and every opaque icon sit on. */
const ESPRESSO = "#29211C";

async function render(source, size, out, { flatten = true } = {}) {
  let image = sharp(source).resize(size, size, { fit: "contain" });
  // An app icon is opaque: iOS fills transparency with black.
  if (flatten) image = image.flatten({ background: ESPRESSO });
  const png = await image.png({ compressionLevel: 9 }).toBuffer();
  await writeFile(path.join(pub, out), png);
  return png;
}

/**
 * The maskable cut: the reversed monogram on an espresso square, inset into the
 * Android safe zone. The tile's own glossy rim cannot be cropped by a launcher
 * mask, so this cut draws the mark alone on the flat ground.
 */
async function maskable(size) {
  const mark = await sharp(path.join(brand, "savo-mark-light.png"))
    .resize({ height: Math.round(size * 0.58) })
    .png()
    .toBuffer();
  const { width, height } = await sharp(mark).metadata();
  return sharp({ create: { width: size, height: size, channels: 4, background: ESPRESSO } })
    .composite([
      {
        input: mark,
        left: Math.round((size - width) / 2),
        top: Math.round((size - height) / 2),
      },
    ])
    .png()
    .toBuffer();
}

/**
 * A Windows ICO containing PNG frames. The container is a 6-byte header,
 * one 16-byte directory entry per frame, then the PNG payloads — the format
 * Vista and every current browser read.
 */
function ico(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(frames.length, 4);

  const entries = [];
  let offset = 6 + frames.length * 16;
  for (const { size, png } of frames) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // palette colours
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...frames.map((f) => f.png)]);
}

async function main() {
  await mkdir(brand, { recursive: true });
  const icon = path.join(brand, "savo-icon.png");

  // Browser + PWA surfaces.
  await render(icon, 192, "icon-192.png");
  await render(icon, 512, "icon-512.png");
  await writeFile(path.join(pub, "icon-maskable-512.png"), await maskable(512));
  await render(icon, 180, "apple-touch-icon.png");

  // Android launcher aliases (same artwork, the names Android tooling expects).
  await render(icon, 192, "android-chrome-192x192.png");
  await render(icon, 512, "android-chrome-512x512.png");

  const f16 = await render(icon, 16, "favicon-16x16.png");
  const f32 = await render(icon, 32, "favicon-32x32.png");
  const f48 = await sharp(icon).resize(48, 48).flatten({ background: ESPRESSO }).png().toBuffer();
  await writeFile(
    path.join(pub, "favicon.ico"),
    ico([
      { size: 16, png: f16 },
      { size: 32, png: f32 },
      { size: 48, png: f48 },
    ]),
  );

  // 1200×630 — Open Graph, Twitter and every chat unfurl.
  const socialPng = await sharp(path.join(brand, "savo-social.png"))
    .resize(1200, 630, { fit: "cover" })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(path.join(pub, "savo-social-preview.png"), socialPng);
  await writeFile(path.join(pub, "og-image.png"), socialPng);

  console.log("Brand assets written to public/");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
