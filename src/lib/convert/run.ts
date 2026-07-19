import { resolveEngine, type EngineId } from "@/lib/formats/matrix";
import { getTool, type ToolId } from "@/lib/tools/registry";

import { cancelJob, runInWorker, runsOnMainThread } from "./client";
import {
  ConvertError,
  type ConvertOptions,
  type ConvertOutput,
} from "./types";

/**
 * One entry point for running a job, whether it is a format conversion or a
 * tool, and whichever thread its implementation needs.
 *
 * Callers never need to know that ffmpeg, pdf.js and the canvas tools run on
 * the main thread while everything else is dispatched to a worker — that
 * placement is a property of each engine, not of the queue.
 */

export interface RunOptions {
  jobId: string;
  file: File;
  from: string;
  to: string;
  /** Set for tool jobs; `to` is ignored when present. */
  tool?: ToolId;
  options: ConvertOptions;
  onProgress?: (value: number, note?: string) => void;
  signal?: AbortSignal;
}

/** Engines whose modules run in-page; each manages its own threading. */
async function runEngineOnMainThread(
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
  const buffer = await args.file.arrayBuffer();
  const report = (value: number, note?: string) =>
    args.onProgress?.(value, note);

  // ---- tool jobs -------------------------------------------------------
  if (args.tool) {
    const tool = getTool(args.tool);
    if (!tool) {
      throw new ConvertError(`Unknown tool "${args.tool}".`, "unsupported");
    }

    const request = {
      jobId: args.jobId,
      buffer,
      fileName: args.file.name,
      from: args.from,
      to: args.to,
      options: args.options,
      tool: args.tool,
    };

    if (tool.mainThread) {
      const { runMainThreadTool } = await import("@/lib/tools/run");
      return runMainThreadTool(args.tool, request, report, args.signal);
    }

    const onAbort = () => cancelJob("data", args.jobId);
    args.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      return await runInWorker({
        jobId: args.jobId,
        engine: "data",
        buffer,
        fileName: args.file.name,
        from: args.from,
        to: args.to,
        options: args.options,
        tool: args.tool,
        onProgress: args.onProgress,
      });
    } finally {
      args.signal?.removeEventListener("abort", onAbort);
    }
  }

  // ---- format conversions ---------------------------------------------
  const engine = resolveEngine(args.from, args.to);
  if (!engine) {
    throw new ConvertError(
      `Converting ${args.from.toUpperCase()} to ${args.to.toUpperCase()} isn't supported.`,
      "unsupported",
    );
  }

  if (runsOnMainThread(engine)) {
    return runEngineOnMainThread(engine, args, buffer);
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
