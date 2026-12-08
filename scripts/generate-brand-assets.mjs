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
 * It also writes `brand/savo-tile-flat.png`: the same reversed mark on a flat
 * espresso rounded square, for the 40px compact logo in app chrome, where the
 * glossy tile's rim turns into a pale fringe.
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
 * The chrome tile: the reversed mark on flat espresso, with the tile's own
 * rounded corner. No rim, no bevel — at 40px the glossy tile's highlight reads
 * as a grey outline around the artwork, which is exactly what this cut removes.
 */
async function flatTile(size) {
  const mark = await sharp(path.join(brand, "savo-mark-light.png"))
    .resize({ height: Math.round(size * 0.56) })
    .png()
    .toBuffer();
  const meta = await sharp(mark).metadata();
  const radius = Math.round(size * 0.222);
  const tile = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="100%" height="100%" rx="${radius}" ry="${radius}" fill="${ESPRESSO}"/></svg>`,
  );

  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      { input: tile, left: 0, top: 0 },
      {
        input: mark,
        left: Math.round((size - meta.width) / 2),
        top: Math.round((size - meta.height) / 2),
      },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * The tab icon: the mark's own silhouette, filled with one sand ink on a flat
 * espresso square.
 *
 * A 16-pixel slot cannot hold the glossy tile — its rim downscales into a pale
 * ring and the two-tone ribbon turns to mud. This cut keeps the same artwork's
 * outline (taken from the reversed mark's alpha) and drops everything a tab
 * cannot show: the bevel, the gradient and the second ink. It is rendered at 8×
 * and reduced, so the diagonal cuts stay clean at 16 pixels.
 */
async function tabIcon(size) {
  const scale = 8;
  const canvas = size * scale;
  const source = await sharp(path.join(brand, "savo-mark-light.png"))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const markHeight = Math.round(canvas * 0.64);
  const markWidth = Math.round((markHeight * source.info.width) / source.info.height);
  const { data, info } = await sharp(source.data, {
    raw: { width: source.info.width, height: source.info.height, channels: 4 },
  })
    .resize({ width: markWidth, height: markHeight, fit: "fill" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // One ink: the silhouette, in sand, with the mark's own gaps left open.
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 203;
    data[i + 1] = 185;
    data[i + 2] = 159;
  }
  const mark = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();

  const radius = Math.round(canvas * 0.22);
  const tile = Buffer.from(
    `<svg width="${canvas}" height="${canvas}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="100%" height="100%" rx="${radius}" ry="${radius}" fill="${ESPRESSO}"/></svg>`,
  );
  const composed = await sharp(tile)
    .png()
    .toBuffer()
    .then((png) =>
      sharp(png)
        .composite([
          {
            input: mark,
            left: Math.round((canvas - info.width) / 2),
            top: Math.round((canvas - info.height) / 2),
          },
        ])
        .png()
        .toBuffer(),
    );
  return sharp(composed).resize(size, size, { kernel: "lanczos3" }).png().toBuffer();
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

  // Compact chrome tile — the same artwork without the glossy rim.
  await writeFile(path.join(brand, "savo-tile-flat.png"), await flatTile(512));

  // Browser + PWA surfaces.
  await render(icon, 192, "icon-192.png");
  await render(icon, 512, "icon-512.png");
  await writeFile(path.join(pub, "icon-maskable-512.png"), await maskable(512));
  await render(icon, 180, "apple-touch-icon.png");

  // Android launcher aliases (same artwork, the names Android tooling expects).
  await render(icon, 192, "android-chrome-192x192.png");
  await render(icon, 512, "android-chrome-512x512.png");

  const f16 = await tabIcon(16);
  const f32 = await tabIcon(32);
  const f48 = await tabIcon(48);
  await writeFile(path.join(pub, "favicon-16x16.png"), f16);
  await writeFile(path.join(pub, "favicon-32x32.png"), f32);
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
