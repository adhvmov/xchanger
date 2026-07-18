/**
 * Generates the PWA icon set.
 *
 * Icons are produced from code rather than committed as binaries so the brand
 * colour lives in exactly one place and the whole set can be regenerated after
 * a palette change. The mark is a mint ring with a gap — a stylised "O" that
 * stays legible at 48px, where fine detail would turn to mush.
 *
 * Maskable variants inset the mark to the safe zone, because Android crops
 * adaptive icons to a circle and an edge-to-edge mark loses its corners.
 */
import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "icons");

const BG = [13, 16, 19]; // near-black, matches the dark theme background
const FG = [61, 227, 185]; // neon mint accent

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);

  let crc = 0xffffffff;
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0);

  return Buffer.concat([length, body, crcBuf]);
}

function encodePng(size, pixel) {
  // Raw scanlines: one filter byte (0 = none) then RGB triplets.
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = pixel(x, y);
      const offset = rowStart + 1 + x * 3;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Blends the mark over the background using a coverage value in 0..1. */
function blend(coverage) {
  return BG.map((bg, i) => Math.round(bg + (FG[i] - bg) * coverage));
}

function makeMark(size, { maskable }) {
  const center = size / 2;
  // Maskable icons keep the mark inside the 80% safe zone Android guarantees.
  const scale = maskable ? 0.62 : 0.8;
  const outer = (size * scale) / 2;
  const inner = outer * 0.58;
  // Antialiasing width, so edges stay smooth at every size.
  const feather = Math.max(1, size / 64);

  return (x, y) => {
    const dx = x + 0.5 - center;
    const dy = y + 0.5 - center;
    const distance = Math.hypot(dx, dy);

    // The gap in the upper right turns the ring into a "C"/"O" mark rather
    // than a plain donut, which reads as deliberate at small sizes.
    const angle = Math.atan2(-dy, dx);
    const inGap =
      angle > Math.PI * 0.12 &&
      angle < Math.PI * 0.42 &&
      distance > inner - feather;

    if (inGap) return BG;

    const outerCoverage = Math.min(
      1,
      Math.max(0, (outer - distance) / feather + 0.5),
    );
    const innerCoverage = Math.min(
      1,
      Math.max(0, (distance - inner) / feather + 0.5),
    );

    return blend(Math.min(outerCoverage, innerCoverage));
  };
}

await mkdir(outDir, { recursive: true });

const TARGETS = [
  { name: "icon-192.png", size: 192, maskable: false },
  { name: "icon-512.png", size: 512, maskable: false },
  { name: "icon-maskable-192.png", size: 192, maskable: true },
  { name: "icon-maskable-512.png", size: 512, maskable: true },
  // iOS ignores the manifest and reads this one from a <link> tag.
  { name: "apple-touch-icon.png", size: 180, maskable: true },
];

for (const target of TARGETS) {
  const png = encodePng(target.size, makeMark(target.size, target));
  await writeFile(join(outDir, target.name), png);
}

console.log(`[generate-icons] wrote ${TARGETS.length} icons to public/icons`);
