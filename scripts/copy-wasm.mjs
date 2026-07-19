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
import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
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

  /*
   * OCR. tesseract.js otherwise fetches its worker, core and language data
   * from a public CDN on first use — which would tell a third party that
   * someone is running OCR, and would break the installed app offline. All of
   * it is served from our own origin instead.
   */
  {
    from: "node_modules/tesseract.js/dist/worker.min.js",
    to: "tesseract/worker.min.js",
  },
  {
    from: "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    to: "tesseract/lang/eng.traineddata.gz",
  },
  {
    from: "node_modules/@tesseract.js-data/ara/4.0.0_best_int/ara.traineddata.gz",
    to: "tesseract/lang/ara.traineddata.gz",
  },
];

/**
 * Whole directories copied by pattern.
 *
 * tesseract picks its core variant at runtime based on the browser's SIMD
 * support, so all of them have to be present — copying only the one we *think*
 * it wants is precisely the guess that broke the ffmpeg core (ESM vs UMD).
 */
const ASSET_DIRS = [
  {
    from: "node_modules/tesseract.js-core",
    to: "tesseract/core",
    match: /lstm/,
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
  // Nested targets like tesseract/lang/eng.traineddata.gz need their
  // directory created first.
  await mkdir(dirname(join(outDir, asset.to)), { recursive: true });
  await copyFile(source, join(outDir, asset.to));
  copied += 1;
}

for (const group of ASSET_DIRS) {
  const sourceDir = join(root, group.from);
  if (!(await exists(sourceDir))) {
    missing.push(group.from);
    continue;
  }

  const targetDir = join(outDir, group.to);
  await mkdir(targetDir, { recursive: true });

  for (const name of await readdir(sourceDir)) {
    if (!group.match.test(name)) continue;
    await copyFile(join(sourceDir, name), join(targetDir, name));
    copied += 1;
  }
}

console.log(`[copy-wasm] copied ${copied} engine assets`);

if (missing.length > 0) {
  // Not fatal: the affected engine reports a clear "engine failed to load"
  // state at runtime, and every other conversion keeps working.
  console.warn(`[copy-wasm] missing (engine will be unavailable):`);
  for (const path of missing) console.warn(`  - ${path}`);
}
