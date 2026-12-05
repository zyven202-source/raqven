#!/usr/bin/env node
/**
 * Builds every raster brand asset from the vector sources in `public/brand/`.
 *
 * The source of truth is the SVG: the icon, the maskable cut, the favicon cut
 * and the social card are drawn once. This script only rasterises them at the
 * sizes browsers, Android and social cards actually ask for, and packs the
 * PNGs into a real ICO container for `favicon.ico`.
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

const read = (name) => readFile(path.join(brand, name));

async function render(svg, size, out, { flatten } = {}) {
  let image = sharp(svg, { density: 384 }).resize(size, size, { fit: "contain" });
  // An app icon is opaque: iOS fills transparency with black.
  if (flatten) image = image.flatten({ background: "#29211C" });
  const png = await image.png({ compressionLevel: 9 }).toBuffer();
  await writeFile(path.join(pub, out), png);
  return png;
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
  const icon = await read("savo-icon.svg");
  const maskable = await read("savo-icon-maskable.svg");
  const favicon = await read("savo-favicon.svg");
  const social = await read("savo-social-preview.svg");

  // Browser + PWA surfaces.
  await render(icon, 192, "icon-192.png", { flatten: true });
  await render(icon, 512, "icon-512.png", { flatten: true });
  await render(maskable, 512, "icon-maskable-512.png", { flatten: true });
  await render(maskable, 180, "apple-touch-icon.png", { flatten: true });

  // Android launcher aliases (same artwork, the names Android tooling expects).
  await render(maskable, 192, "android-chrome-192x192.png", { flatten: true });
  await render(maskable, 512, "android-chrome-512x512.png", { flatten: true });

  const f16 = await render(favicon, 16, "favicon-16x16.png");
  const f32 = await render(favicon, 32, "favicon-32x32.png");
  const f48 = await sharp(favicon, { density: 384 }).resize(48, 48).png().toBuffer();
  await writeFile(
    path.join(pub, "favicon.ico"),
    ico([
      { size: 16, png: f16 },
      { size: 32, png: f32 },
      { size: 48, png: f48 },
    ]),
  );

  // 1200×630 — Open Graph, Twitter and every chat unfurl.
  const socialPng = await sharp(social, { density: 144 })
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
