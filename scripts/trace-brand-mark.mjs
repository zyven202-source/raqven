#!/usr/bin/env node
/**
 * Traces the approved raster mark into one vector outline.
 *
 * The board's artwork is a raster, and that is what the website should keep
 * using. Print and thermal receipts are different: they need a shape that stays
 * sharp at any size and can be drawn offline with one ink. This script reads the
 * alpha channel of `public/brand/savo-mark.png`, follows the actual contours
 * (including the ribbon's counters), simplifies them, and writes:
 *
 *   - `src/components/brand/mark-vector.ts` — the path the receipt uses
 *   - `docs/brand-source/savo-mark-trace.svg` — the same shape for print
 *
 * It is a trace, not a redraw: the geometry comes from the pixels and is
 * verified by rasterising the result and comparing it with the source mask.
 *
 *   node scripts/trace-brand-mark.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "public", "brand", "savo-mark.png");
const modulePath = path.join(root, "src", "components", "brand", "mark-vector.ts");
const svgPath = path.join(root, "docs", "brand-source", "savo-mark-trace.svg");
const VIEW_BOX = 512;

function rdp(points, epsilon) {
  if (points.length < 3) return points;
  const start = points[0];
  const end = points[points.length - 1];
  let index = -1;
  let farthest = 0;

  for (let i = 1; i < points.length - 1; i += 1) {
    const [x, y] = points[i];
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    const length = Math.hypot(dx, dy) || 1;
    const distance = Math.abs(dy * (x - start[0]) - dx * (y - start[1])) / length;
    if (distance > farthest) {
      farthest = distance;
      index = i;
    }
  }

  if (farthest <= epsilon || index === -1) return [start, end];
  const left = rdp(points.slice(0, index + 1), epsilon);
  const right = rdp(points.slice(index), epsilon);
  return [...left.slice(0, -1), ...right];
}

/** Simplifies a closed loop by splitting it at its farthest point from the start. */
function simplifyLoop(points, epsilon) {
  if (points.length < 4) return points;
  const first = points[0];
  let far = 1;
  let farthest = -1;
  for (let i = 1; i < points.length; i += 1) {
    const distance = Math.hypot(points[i][0] - first[0], points[i][1] - first[1]);
    if (distance > farthest) {
      farthest = distance;
      far = i;
    }
  }
  const a = rdp(points.slice(0, far + 1), epsilon);
  const b = rdp([...points.slice(far), first], epsilon);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

/** Marching squares over the alpha mask, returning closed loops of pixel-edge points. */
function traceLoops(mask, width, height) {
  const at = (x, y) => (x >= 0 && y >= 0 && x < width && y < height ? mask[y * width + x] : 0);
  const segments = [];
  const push = (ax, ay, bx, by) => segments.push({ a: [ax, ay], b: [bx, by] });

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tl = at(x, y);
      const tr = at(x + 1, y);
      const br = at(x + 1, y + 1);
      const bl = at(x, y + 1);
      const index = tl | (tr << 1) | (br << 2) | (bl << 3);
      if (index === 0 || index === 15) continue;

      const T = [x + 0.5, y];
      const R = [x + 1, y + 0.5];
      const B = [x + 0.5, y + 1];
      const L = [x, y + 0.5];

      switch (index) {
        case 1:
          push(L[0], L[1], T[0], T[1]);
          break;
        case 2:
          push(T[0], T[1], R[0], R[1]);
          break;
        case 3:
          push(L[0], L[1], R[0], R[1]);
          break;
        case 4:
          push(R[0], R[1], B[0], B[1]);
          break;
        case 5:
          // Saddle: two corners of the cell are filled.
          push(L[0], L[1], T[0], T[1]);
          push(R[0], R[1], B[0], B[1]);
          break;
        case 6:
          push(T[0], T[1], B[0], B[1]);
          break;
        case 7:
          push(L[0], L[1], B[0], B[1]);
          break;
        case 8:
          push(B[0], B[1], L[0], L[1]);
          break;
        case 9:
          push(B[0], B[1], T[0], T[1]);
          break;
        case 10:
          push(T[0], T[1], R[0], R[1]);
          push(B[0], B[1], L[0], L[1]);
          break;
        case 11:
          push(B[0], B[1], R[0], R[1]);
          break;
        case 12:
          push(R[0], R[1], L[0], L[1]);
          break;
        case 13:
          push(R[0], R[1], T[0], T[1]);
          break;
        case 14:
          push(T[0], T[1], L[0], L[1]);
          break;
        default:
          break;
      }
    }
  }

  const key = (point) => `${point[0].toFixed(2)},${point[1].toFixed(2)}`;
  const byEndpoint = new Map();
  segments.forEach((segment, index) => {
    for (const point of [segment.a, segment.b]) {
      const k = key(point);
      const list = byEndpoint.get(k);
      if (list) list.push(index);
      else byEndpoint.set(k, [index]);
    }
  });

  const used = new Uint8Array(segments.length);
  const loops = [];

  for (let seed = 0; seed < segments.length; seed += 1) {
    if (used[seed]) continue;
    used[seed] = 1;
    const first = segments[seed].a;
    let current = segments[seed].b;
    const loop = [first, current];
    const firstKey = key(first);

    // A segment may be stored either way round; follow whichever endpoint it
    // shares with the chain. This is what keeps the outline one closed loop
    // instead of a pile of oriented fragments.
    while (key(current) !== firstKey) {
      const candidates = byEndpoint.get(key(current)) ?? [];
      const next = candidates.find((candidate) => !used[candidate]);
      if (next === undefined) break;
      used[next] = 1;
      const segment = segments[next];
      const forward = key(segment.a) === key(current);
      current = forward ? segment.b : segment.a;
      loop.push(current);
    }

    // Closed loops are stored without the repeated first point.
    if (loop.length > 1 && key(loop[loop.length - 1]) === firstKey) loop.pop();
    if (loop.length >= 4) loops.push(loop);
  }

  return loops;
}

async function main() {
  const { data, info } = await sharp(source)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  // The crop keeps the board's soft contact shadow as low-alpha pixels. A
  // one-ink receipt mark has no shadow, so the contour follows solid ink, not
  // the shadow's feathered edge.
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i += 1) {
    mask[i] = data[i * 4 + 3] >= 200 ? 1 : 0;
  }

  let loops = traceLoops(mask, width, height);
  if (loops.length === 0) throw new Error("No contours found in the mark.");

  // The raster is 2× the board crop, so 1 source pixel is already small. 0.9
  // keeps the diagonal cuts and tight turns while dropping staircase noise.
  const scale = VIEW_BOX / Math.max(width, height);
  const offsetX = (VIEW_BOX - width * scale) / 2;
  const offsetY = (VIEW_BOX - height * scale) / 2;

  const toPath = (epsilon) => {
    const simplified = loops.map((loop) => simplifyLoop(loop, epsilon));
    const points = simplified.reduce((sum, loop) => sum + loop.length, 0);
    const path = simplified
      .map((loop) => {
        const commands = loop.map(([x, y], index) => {
          const px = (x * scale + offsetX).toFixed(1);
          const py = (y * scale + offsetY).toFixed(1);
          return `${index === 0 ? "M" : "L"}${px} ${py}`;
        });
        return `${commands.join("")}Z`;
      })
      .join("");
    return { path, loops: simplified.length, points };
  };

  let result = toPath(0.9);

  // Compare in the path's own coordinate system. Rendering the 512-unit path
  // into a 494×476 canvas would distort its aspect and make a correct outline
  // look wrong.
  const reference = new Uint8Array(VIEW_BOX * VIEW_BOX);
  for (let y = 0; y < VIEW_BOX; y += 1) {
    for (let x = 0; x < VIEW_BOX; x += 1) {
      const sx = Math.round((x + 0.5 - offsetX) / scale);
      const sy = Math.round((y + 0.5 - offsetY) / scale);
      if (sx >= 0 && sy >= 0 && sx < width && sy < height) {
        reference[y * VIEW_BOX + x] = mask[sy * width + sx];
      }
    }
  }

  /** 3×3 dilation, so a one-pixel difference is not counted as a miss. */
  const dilate = (input) => {
    const output = new Uint8Array(input.length);
    for (let y = 0; y < VIEW_BOX; y += 1) {
      for (let x = 0; x < VIEW_BOX; x += 1) {
        if (!input[y * VIEW_BOX + x]) continue;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < VIEW_BOX && ny < VIEW_BOX) {
              output[ny * VIEW_BOX + nx] = 1;
            }
          }
        }
      }
    }
    return output;
  };

  const referenceDilated = dilate(reference);

  // Fidelity check: render the trace and compare it with the source alpha. The
  // source has soft anti-aliased edges, so an exact binary overlap would score
  // low even for a perfect outline; a one-pixel tolerance is the right test.
  const verify = async (candidate) => {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${VIEW_BOX}" height="${VIEW_BOX}" ` +
      `viewBox="0 0 ${VIEW_BOX} ${VIEW_BOX}"><path d="${candidate.path}" fill="#000" ` +
      `fill-rule="evenodd"/></svg>`;
    const rendered = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
    const traced = new Uint8Array(reference.length);
    let intersection = 0;
    let union = 0;
    for (let i = 0; i < reference.length; i += 1) {
      traced[i] = rendered[i * 4 + 3] >= 128 ? 1 : 0;
      if (reference[i] && traced[i]) intersection += 1;
      if (reference[i] || traced[i]) union += 1;
    }

    const tracedDilated = dilate(traced);
    let referenceHit = 0;
    let tracedHit = 0;
    let referenceCount = 0;
    let tracedCount = 0;
    for (let i = 0; i < reference.length; i += 1) {
      if (reference[i]) {
        referenceCount += 1;
        if (tracedDilated[i]) referenceHit += 1;
      }
      if (traced[i]) {
        tracedCount += 1;
        if (referenceDilated[i]) tracedHit += 1;
      }
    }

    return {
      iou: union === 0 ? 0 : intersection / union,
      coverage: Math.min(
        referenceHit / Math.max(1, referenceCount),
        tracedHit / Math.max(1, tracedCount),
      ),
    };
  };

  let score = await verify(result);
  for (const epsilon of [0.5, 0.3]) {
    if (score.coverage >= 0.99) break;
    result = toPath(epsilon);
    score = await verify(result);
  }
  const iou = score.iou;

  if (score.coverage < 0.985) {
    // Debug detail is useful here: a low score is almost always a bad contour
    // chain or a coordinate-scale mistake, not a bad epsilon.
    console.error(`loops=${result.loops} points=${result.points}`);
    throw new Error(
      `Trace fidelity too low (IoU ${iou.toFixed(3)}, 1px coverage ${score.coverage.toFixed(3)}).`,
    );
  }

  const module = `/**
 * The approved mark, traced once as a filled vector outline.
 *
 * Generated by \`scripts/trace-brand-mark.mjs\` from the alpha channel of
 * \`public/brand/savo-mark.png\` — the board's own artwork. Do not hand-edit:
 * re-run the script after changing the source crop.
 *
 * Use this where a raster cannot go: thermal receipts (offline, one ink) and
 * print. The website keeps using the cropped PNG lockups.
 */
export const MARK_VECTOR = {
  viewBox: ${VIEW_BOX},
  /** Closed contours, including the ribbon's counters, in a ${VIEW_BOX} square. */
  path:
    ${JSON.stringify(result.path)},
  loops: ${result.loops},
  points: ${result.points},
  /** Source-to-outline agreement, measured against the raster alpha. */
  fidelity: ${iou.toFixed(4)},
  /** Nearest-boundary agreement within one pixel; edge anti-aliasing is ignored. */
  coverage: ${score.coverage.toFixed(4)},
} as const;
`;
  await writeFile(modulePath, module);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${VIEW_BOX}" height="${VIEW_BOX}" ` +
    `viewBox="0 0 ${VIEW_BOX} ${VIEW_BOX}" role="img" aria-label="SAVO mark">` +
    `<path d="${result.path}" fill="#29211C" fill-rule="evenodd"/></svg>\n`;
  await writeFile(svgPath, svg);

  console.log(
    `traced ${result.loops} contour(s), ${result.points} points, IoU ${iou.toFixed(4)}, ` +
      `1px coverage ${score.coverage.toFixed(4)}`,
  );
  console.log(`wrote ${path.relative(root, modulePath)}`);
  console.log(`wrote ${path.relative(root, svgPath)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
