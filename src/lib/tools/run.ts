import {
  ConvertError,
  type ConvertOutput,
  type ConvertRequest,
} from "@/lib/convert/types";

import { getTool, type ToolId } from "./registry";

/**
 * Dispatches a tool job.
 *
 * Split across two entry points because tools divide the same way engines do:
 * anything needing a DOM (canvas, `Image`, pdf.js rendering) has to be on the
 * main thread, while the pure-data tools run in the shared worker. The queue
 * doesn't need to know which is which — `runsToolOnMainThread` tells it.
 */

type ProgressFn = (value: number, note?: string) => void;

export function runsToolOnMainThread(id: ToolId): boolean {
  return getTool(id)?.mainThread ?? false;
}

/** Tools that run in the data worker — no DOM needed. */
export async function runWorkerTool(
  id: ToolId,
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  switch (id) {
    case "compress": {
      const { compressImage } = await import("./compress");
      return compressImage(request, onProgress);
    }
    case "strip-metadata": {
      const { stripMetadata } = await import("./metadata");
      return stripMetadata(request);
    }
    case "pdf-rotate": {
      const { rotatePdf } = await import("./pdf-tools");
      return rotatePdf(request, onProgress);
    }
    case "pdf-extract": {
      const { extractPdfPages } = await import("./pdf-tools");
      return extractPdfPages(request, onProgress);
    }
    case "pdf-split": {
      const { splitPdf } = await import("./pdf-tools");
      return splitPdf(request, onProgress);
    }
    default:
      throw new ConvertError(
        `"${id}" is not a background tool.`,
        "unsupported",
      );
  }
}

/** Tools needing a DOM. */
export async function runMainThreadTool(
  id: ToolId,
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  switch (id) {
    case "transform": {
      const { transformImage } = await import("./image-edit");
      return transformImage(request, onProgress);
    }
    case "watermark": {
      const { watermarkImage } = await import("./image-edit");
      return watermarkImage(request, onProgress);
    }
    case "remove-background": {
      const { removeBackground } = await import("./image-edit");
      return removeBackground(request, onProgress);
    }
    case "pdf-compress": {
      const { compressPdf } = await import("./pdf-compress");
      return compressPdf(request, onProgress, signal);
    }
    case "ocr": {
      const { runOcr } = await import("./ocr");
      return runOcr(request, onProgress, signal);
    }
    default:
      throw new ConvertError(
        `"${id}" is not a foreground tool.`,
        "unsupported",
      );
  }
}
