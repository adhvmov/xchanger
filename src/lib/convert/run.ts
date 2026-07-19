import { resolveEngine, type EngineId } from "@/lib/formats/matrix";

import { cancelJob, runInWorker, runsOnMainThread } from "./client";
import {
  ConvertError,
  type ConvertOptions,
  type ConvertOutput,
} from "./types";

/**
 * One entry point for running a conversion, whichever engine handles it.
 *
 * Callers never need to know that ffmpeg and pdf.js run on the main thread
 * while everything else is dispatched to a worker — that placement is an
 * implementation detail of each engine, not of the queue.
 */

export interface RunOptions {
  jobId: string;
  file: File;
  from: string;
  to: string;
  options: ConvertOptions;
  onProgress?: (value: number, note?: string) => void;
  signal?: AbortSignal;
}

/** Engines whose modules run in-page; each manages its own threading. */
async function runOnMainThread(
  engine: EngineId,
  args: RunOptions,
  buffer: ArrayBuffer,
): Promise<ConvertOutput[]> {
  const request = {
    jobId: args.jobId,
    buffer,
    fileName: args.file.name,
    from: args.from,
    to: args.to,
    options: args.options,
  };

  const report = (value: number, note?: string) =>
    args.onProgress?.(value, note);

  if (engine === "ffmpeg") {
    const { convertWithFfmpeg } = await import("./ffmpeg");
    return convertWithFfmpeg(request, report, args.signal);
  }

  if (engine === "document-pdf") {
    const { convertHtmlToPdf } = await import("./html-to-pdf");
    return convertHtmlToPdf(request, report, args.signal);
  }

  if (engine === "raster") {
    const { convertRasterSource } = await import("./raster-source");
    return convertRasterSource(request, report, args.signal);
  }

  const { convertPdfSource } = await import("./pdf-render");
  return convertPdfSource(request, report, args.signal);
}

export async function runConversion(
  args: RunOptions,
): Promise<ConvertOutput[]> {
  const engine = resolveEngine(args.from, args.to);
  if (!engine) {
    throw new ConvertError(
      `Converting ${args.from.toUpperCase()} to ${args.to.toUpperCase()} isn't supported.`,
      "unsupported",
    );
  }

  const buffer = await args.file.arrayBuffer();

  if (runsOnMainThread(engine)) {
    return runOnMainThread(engine, args, buffer);
  }

  // Cancellation reaches the worker as a message rather than an abort, since
  // a worker cannot be interrupted mid-task from the outside.
  const onAbort = () => cancelJob(engine, args.jobId);
  args.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    return await runInWorker({
      jobId: args.jobId,
      engine,
      buffer,
      fileName: args.file.name,
      from: args.from,
      to: args.to,
      options: args.options,
      onProgress: args.onProgress,
    });
  } finally {
    args.signal?.removeEventListener("abort", onAbort);
  }
}
