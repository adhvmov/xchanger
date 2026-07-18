/**
 * Works around a Next 16 static-export mismatch in RSC prefetch paths.
 *
 * `next build` writes per-segment prefetch payloads as a nested directory
 * tree:
 *
 *     out/ar/__next.ar/__PAGE__.txt
 *
 * but the client requests the same payload with the segments joined by dots:
 *
 *     GET /ar/__next.ar.__PAGE__.txt
 *
 * The result is that every <Link> prefetch 404s. Navigation still works —
 * Next falls back to a full page load — but the console fills with errors and
 * the prefetch optimisation silently does nothing.
 *
 * This copies each payload to the flat name alongside the nested one. It only
 * ever adds files, so if a future Next release fixes the naming, the extra
 * copies are harmless and this script can simply be dropped.
 *
 * Runs from `postbuild`.
 */
import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "out");

let created = 0;

/** Every file beneath `dir`, as path segments relative to it. */
async function collect(dir, prefix = []) {
  const results = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const next = [...prefix, entry.name];
    if (entry.isDirectory()) {
      results.push(...(await collect(join(dir, entry.name), next)));
    } else {
      results.push(next);
    }
  }
  return results;
}

/** Recursively finds directories named `__next.*` anywhere under `dir`. */
async function findSegmentDirs(dir) {
  const found = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    if (entry.name.startsWith("__next.")) {
      found.push(full);
      // Nested __next.* dirs are handled by flattening the parent's whole
      // subtree, so there is no need to descend into them separately.
      continue;
    }
    found.push(...(await findSegmentDirs(full)));
  }
  return found;
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

if (!(await exists(outDir))) {
  console.warn("[flatten-rsc] no out/ directory — skipping");
  process.exit(0);
}

for (const segmentDir of await findSegmentDirs(outDir)) {
  const parent = dirname(segmentDir);
  const segmentName = segmentDir.slice(parent.length + 1);

  for (const relative of await collect(segmentDir)) {
    const flatName = [segmentName, ...relative].join(".");
    const destination = join(parent, flatName);
    if (await exists(destination)) continue;

    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(segmentDir, ...relative), destination);
    created += 1;
  }
}

console.log(`[flatten-rsc] created ${created} flat prefetch aliases`);
