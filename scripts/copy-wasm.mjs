/**
 * Copies engine WASM binaries out of node_modules and into public/wasm/.
 *
 * These are deliberately self-hosted instead of loaded from a CDN:
 *  - Privacy: fetching from a third party would leak which conversions a
 *    visitor is running, which undercuts the whole premise of the app.
 *  - Offline: the service worker can only precache same-origin assets, so
 *    CDN-hosted engines would break the installed PWA the moment it goes offline.
 *  - Workers: a same-origin URL avoids the cross-origin importScripts/blob
 *    workarounds that cross-origin worker payloads otherwise require.
 *
 * Runs from `prebuild` and `predev`, so a fresh clone works without an extra step.
 */
import { copyFile, mkdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "wasm");

/** `optional` assets are skipped with a warning rather than failing the build. */
const ASSETS = [
  {
    from: "node_modules/@imagemagick/magick-wasm/dist/magick.wasm",
    to: "magick.wasm",
  },
  // The UMD build, not the ESM one: @ffmpeg/ffmpeg loads the core inside a
  // classic worker via importScripts(), which cannot evaluate an ES module.
  // Pointing coreURL at dist/esm fails at runtime with "Could not load the
  // media engine" rather than at build time.
  {
    from: "node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js",
    to: "ffmpeg-core.js",
  },
  {
    from: "node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm",
    to: "ffmpeg-core.wasm",
  },
  {
    from: "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
    to: "pdf.worker.min.mjs",
  },
];

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

await mkdir(outDir, { recursive: true });

let copied = 0;
const missing = [];

for (const asset of ASSETS) {
  const source = join(root, asset.from);
  if (!(await exists(source))) {
    missing.push(asset.from);
    continue;
  }
  await copyFile(source, join(outDir, asset.to));
  copied += 1;
}

console.log(`[copy-wasm] copied ${copied}/${ASSETS.length} engine assets`);

if (missing.length > 0) {
  // Not fatal: the affected engine reports a clear "engine failed to load"
  // state at runtime, and every other conversion keeps working.
  console.warn(`[copy-wasm] missing (engine will be unavailable):`);
  for (const path of missing) console.warn(`  - ${path}`);
}
