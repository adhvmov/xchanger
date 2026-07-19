import type { EngineId } from "@/lib/formats/matrix";

import {
  ConvertError,
  type ConvertOptions,
  type ConvertOutput,
  type WorkerRequest,
  type WorkerResponse,
} from "./types";

/**
 * Owns the worker for each engine and multiplexes jobs onto it.
 *
 * Workers are created lazily on first use and then kept alive: spinning one up
 * costs a module fetch and, for the WASM engines, a fresh engine
 * initialisation, which would otherwise be paid per file in a large batch.
 *
 * Worker *placement* is deliberately per-engine rather than uniform. ffmpeg
 * and pdf.js already manage their own internal workers, so wrapping them in
 * another layer would nest workers — historically broken in Safari — for no
 * benefit. Those engines are marked `runsOnMainThread` and keep the UI
 * responsive through their own threading instead.
 */

interface PendingJob {
  resolve: (outputs: ConvertOutput[]) => void;
  reject: (error: unknown) => void;
  onProgress?: (value: number, note?: string) => void;
}

/**
 * Engines that cannot run in a worker.
 *
 * ffmpeg and pdf-render already thread internally, so nesting them in another
 * worker buys nothing and breaks on older Safari. `document-pdf` is different:
 * it needs a real layout engine to preserve a document's styling, and a worker
 * has no DOM at all.
 */
const MAIN_THREAD_ENGINES = new Set<EngineId>([
  "ffmpeg",
  "pdf-render",
  "document-pdf",
  // `Image` does not exist in a worker, and it is the only reliable decoder
  // for SVG and ICO.
  "raster",
]);

export function runsOnMainThread(engine: EngineId): boolean {
  return MAIN_THREAD_ENGINES.has(engine);
}

/** Engines sharing one worker module, so they share one worker instance. */
function workerKeyFor(engine: EngineId): string | undefined {
  switch (engine) {
    case "canvas":
    case "magick":
    case "heic":
      return "image";
    case "document":
    case "spreadsheet":
    case "data":
    case "archive":
    case "pdf-create":
      return "data";
    default:
      return undefined;
  }
}

function spawnWorker(key: string): Worker {
  // These URLs must be inline literals — the bundler statically analyses
  // `new URL(..., import.meta.url)` to emit the worker chunk, so a computed
  // path would silently produce a broken build.
  switch (key) {
    case "image":
      return new Worker(new URL("../../workers/image.worker.ts", import.meta.url));
    case "data":
      return new Worker(new URL("../../workers/data.worker.ts", import.meta.url));
    default:
      throw new ConvertError(`Unknown worker "${key}".`, "unsupported");
  }
}

const workers = new Map<string, Worker>();
const pending = new Map<string, PendingJob>();

function getWorker(key: string): Worker {
  const existing = workers.get(key);
  if (existing) return existing;

  const worker = spawnWorker(key);

  worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
    const message = event.data;
    const job = pending.get(message.jobId);
    if (!job) return;

    if (message.kind === "progress") {
      job.onProgress?.(message.value, message.note);
      return;
    }

    pending.delete(message.jobId);
    if (message.kind === "done") job.resolve(message.outputs);
    else job.reject(new ConvertError(message.message, message.code));
  });

  worker.addEventListener("error", (event) => {
    // A worker-level error kills every job on it, so fail them all rather
    // than leaving the queue with permanently "converting" rows.
    const error = new ConvertError(
      event.message || "The conversion engine crashed.",
      "engine-load-failed",
    );
    for (const [jobId, job] of pending) {
      job.reject(error);
      pending.delete(jobId);
    }
    // Drop the dead worker so the next job gets a fresh one.
    workers.delete(key);
  });

  workers.set(key, worker);
  return worker;
}

export interface RunJobArgs {
  jobId: string;
  engine: EngineId;
  buffer: ArrayBuffer;
  fileName: string;
  from: string;
  to: string;
  options: ConvertOptions;
  /** Set for tool jobs, which bypass the conversion matrix. */
  tool?: string;
  onProgress?: (value: number, note?: string) => void;
}

export function runInWorker({
  jobId,
  engine,
  buffer,
  fileName,
  from,
  to,
  options,
  tool,
  onProgress,
}: RunJobArgs): Promise<ConvertOutput[]> {
  const key = workerKeyFor(engine);
  if (!key) {
    return Promise.reject(
      new ConvertError(`No worker handles the "${engine}" engine.`, "unsupported"),
    );
  }

  return new Promise<ConvertOutput[]>((resolve, reject) => {
    pending.set(jobId, { resolve, reject, onProgress });

    const message: WorkerRequest = {
      kind: "convert",
      request: { jobId, buffer, fileName, from, to, options, tool },
    };
    // Transferring hands the buffer to the worker with no copy. The caller
    // must not touch it afterwards, which is why callers pass a slice.
    getWorker(key).postMessage(message, [buffer]);
  });
}

export function cancelJob(engine: EngineId, jobId: string): void {
  const key = workerKeyFor(engine);
  if (!key) return;
  const worker = workers.get(key);
  if (!worker) return;

  const message: WorkerRequest = { kind: "cancel", jobId };
  worker.postMessage(message);

  const job = pending.get(jobId);
  if (job) {
    pending.delete(jobId);
    job.reject(new ConvertError("Conversion cancelled.", "cancelled"));
  }
}

/** Tears every engine down — used when the queue is cleared. */
export function terminateAllWorkers(): void {
  for (const [key, worker] of workers) {
    worker.terminate();
    workers.delete(key);
  }
  for (const [jobId, job] of pending) {
    job.reject(new ConvertError("Conversion cancelled.", "cancelled"));
    pending.delete(jobId);
  }
}
