import type { QueueJob } from "@/lib/store/queue";

/**
 * Bundles every converted file into a single ZIP.
 *
 * Uses fflate's streaming `Zip` rather than `zipSync` because a large batch of
 * videos would otherwise need every output held in memory *twice* — once as
 * the inputs and once as the finished archive — which is exactly when a tab
 * runs out of memory.
 */

/** Ensures each entry has a unique name, since jobs can collide on output names. */
function uniqueName(taken: Set<string>, name: string): string {
  if (!taken.has(name)) {
    taken.add(name);
    return name;
  }

  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";

  let counter = 2;
  let candidate = `${stem} (${counter})${ext}`;
  while (taken.has(candidate)) {
    counter += 1;
    candidate = `${stem} (${counter})${ext}`;
  }
  taken.add(candidate);
  return candidate;
}

export async function downloadAllAsZip(
  jobs: QueueJob[],
  fileName = "omniconvert.zip",
): Promise<void> {
  const { Zip, ZipPassThrough } = await import("fflate");

  const outputs = jobs.flatMap((job) => job.outputs);
  if (outputs.length === 0) return;

  // fflate types its output as Uint8Array<ArrayBufferLike>, which since
  // TS 5.7 no longer satisfies BlobPart because it might in principle be
  // backed by a SharedArrayBuffer. It never is here, so narrow the type once
  // rather than casting at every use.
  const chunks: Uint8Array<ArrayBuffer>[] = [];

  await new Promise<void>((resolve, reject) => {
    const zip = new Zip((error, chunk, final) => {
      if (error) {
        reject(error);
        return;
      }
      chunks.push(chunk as Uint8Array<ArrayBuffer>);
      if (final) resolve();
    });

    void (async () => {
      try {
        const taken = new Set<string>();
        for (const output of outputs) {
          // Converted files are already compressed (JPEG, MP4, PNG), so
          // re-deflating them costs CPU for roughly nothing. Store them.
          const entry = new ZipPassThrough(uniqueName(taken, output.fileName));
          zip.add(entry);
          entry.push(new Uint8Array(await output.blob.arrayBuffer()), true);
        }
        zip.end();
      } catch (error) {
        reject(error);
      }
    })();
  });

  triggerDownload(new Blob([...chunks], { type: "application/zip" }), fileName);
}

/** Saves a blob to disk via a transient anchor, cleaning up after itself. */
export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoking immediately can cancel the download in some browsers; a tick
  // of delay is enough for the navigation to have been queued.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
