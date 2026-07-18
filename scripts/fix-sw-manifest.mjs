/**
 * Repairs the precache manifest inside the generated service worker.
 *
 * Two problems, both of which silently break the PWA rather than failing the
 * build:
 *
 * 1. **Windows path separators.** On Windows, serwist emits nested public/
 *    assets into the manifest with backslashes — `/wasm\magick.wasm` instead
 *    of `/wasm/magick.wasm`. That URL cannot be fetched, so service-worker
 *    installation aborts with "Cache.put() encountered a network error" and
 *    the worker stays stuck in `installing` forever. The manifest looks fine,
 *    sw.js is served correctly, and the app simply never installs as a PWA.
 *
 * 2. **The engine binaries get precached.** They total ~60MB (ffmpeg-core.wasm
 *    alone is 32MB). Precaching downloads all of it during install, on a
 *    visitor's first page view, which defeats the lazy engine loading the
 *    whole app is designed around. They are runtime-cached on first real use
 *    instead (see the /wasm/ rule in src/app/sw.ts), so offline support is
 *    unchanged once a conversion has actually been run.
 *
 * serwist's own `exclude` and `manifestTransforms` options cannot fix either:
 * the public/ assets are globbed in *after* those hooks run, and `exclude`
 * matches against the same already-mangled paths.
 *
 * This edits only string literals inside the precache array, so it is safe
 * against the surrounding minified code. Runs from `postbuild`, before the
 * flatten step.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// public/sw.js is what the next build emits; out/sw.js is the copy actually
// served. Both are patched so a rebuild and a re-export stay consistent.
const TARGETS = ["public/sw.js", "out/sw.js"];

/** Matches a single precache entry: {'revision':...,'url':'...'} */
const ENTRY = /\{'revision':((?:null)|(?:'[^']*')),'url':'([^']*)'\}/g;

let patchedFiles = 0;

for (const relative of TARGETS) {
  const path = join(root, relative);

  let source;
  try {
    source = await readFile(path, "utf8");
  } catch {
    continue; // out/sw.js won't exist if the export hasn't run yet.
  }

  let normalized = 0;
  let dropped = 0;

  const result = source.replace(ENTRY, (match, revision, url) => {
    const fixed = url.replace(/\\\\/g, "/").replace(/\\/g, "/");
    if (fixed !== url) normalized += 1;

    if (fixed.startsWith("/wasm/")) {
      dropped += 1;
      // Removing the entry entirely would leave a dangling comma, so it is
      // replaced with a harmless duplicate-free marker instead: dropping it
      // from the array is done by the filter below.
      return "";
    }

    return `{'revision':${revision},'url':'${fixed}'}`;
  });

  // Clean up the commas left by removed entries.
  const cleaned = result
    .replace(/,{2,}/g, ",")
    .replace(/\[\s*,/g, "[")
    .replace(/,\s*\]/g, "]");

  if (cleaned !== source) {
    await writeFile(path, cleaned, "utf8");
    patchedFiles += 1;
    console.log(
      `[fix-sw] ${relative}: normalised ${normalized} path(s), dropped ${dropped} engine binary entr(ies)`,
    );
  }
}

if (patchedFiles === 0) {
  console.log("[fix-sw] nothing to patch");
}
