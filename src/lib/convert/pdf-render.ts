import { baseName } from "@/lib/utils";

import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "./types";

/**
 * Rasterises PDF pages to images, and extracts their text layer.
 *
 * Runs on the main thread: pdf.js spawns its own parsing worker, so nesting it
 * inside one of ours would create a nested worker for no gain. Rendering needs
 * a canvas, and pdf.js's renderer targets a 2D context directly.
 */

type ProgressFn = (value: number, note?: string) => void;

/** Scale factor for rasterisation — 2x gives readable text without huge files. */
const RENDER_SCALE = 2;

async function loadPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  // pdf.js needs its worker script URL set explicitly. It is copied into
  // public/ so it is same-origin and precacheable like the other engines.
  pdfjs.GlobalWorkerOptions.workerSrc = "/wasm/pdf.worker.min.mjs";
  return pdfjs;
}

export async function convertPdfSource(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  const pdfjs = await loadPdfJs();
  onProgress(10, "Reading PDF");

  let document;
  try {
    document = await pdfjs.getDocument({ data: new Uint8Array(request.buffer) })
      .promise;
  } catch {
    throw new ConvertError(
      "This PDF could not be opened — it may be damaged or password-protected.",
      "decode-failed",
    );
  }

  const stem = baseName(request.fileName);
  const firstPage = Math.max(1, request.options.pageFrom ?? 1);
  const lastPage = Math.min(
    document.numPages,
    request.options.pageTo ?? document.numPages,
  );

  if (firstPage > lastPage) {
    throw new ConvertError(
      `This PDF has ${document.numPages} page(s); that range is empty.`,
      "unsupported",
    );
  }

  try {
    if (request.to === "txt") {
      const parts: string[] = [];
      for (let pageNo = firstPage; pageNo <= lastPage; pageNo += 1) {
        if (signal?.aborted) {
          throw new ConvertError("Conversion cancelled.", "cancelled");
        }
        const page = await document.getPage(pageNo);
        const content = await page.getTextContent();
        parts.push(
          content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim(),
        );
        page.cleanup();
        onProgress(10 + (85 * (pageNo - firstPage + 1)) / (lastPage - firstPage + 1));
      }

      const joined = parts.join("\n\n");
      if (joined.trim() === "") {
        throw new ConvertError(
          "This PDF has no extractable text — it's likely a scan. Convert it to images instead.",
          "decode-failed",
        );
      }

      const bytes = new TextEncoder().encode(joined);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return [
        { buffer: copy.buffer, fileName: `${stem}.txt`, mime: mimeForFormat("txt") },
      ];
    }

    // ---- rasterise to images -------------------------------------------
    const outputs: ConvertOutput[] = [];
    const mime = mimeForFormat(request.to);
    const quality =
      request.options.quality === undefined
        ? undefined
        : Math.min(1, Math.max(0.01, request.options.quality / 100));
    const padWidth = String(lastPage).length;

    for (let pageNo = firstPage; pageNo <= lastPage; pageNo += 1) {
      if (signal?.aborted) {
        throw new ConvertError("Conversion cancelled.", "cancelled");
      }

      const page = await document.getPage(pageNo);
      const viewport = page.getViewport({ scale: RENDER_SCALE });

      const canvas = document_createCanvas(viewport.width, viewport.height);
      const context = canvas.getContext("2d");
      if (!context) {
        throw new ConvertError("Could not create a canvas.", "encode-failed");
      }

      await page.render({ canvas, canvasContext: context, viewport }).promise;

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mime, quality),
      );
      page.cleanup();

      if (!blob) {
        throw new ConvertError(
          `Page ${pageNo} could not be encoded.`,
          "encode-failed",
        );
      }

      outputs.push({
        buffer: await blob.arrayBuffer(),
        // Zero-padded so a 12-page PDF sorts correctly in a file manager.
        fileName:
          lastPage > firstPage
            ? `${stem}-page-${String(pageNo).padStart(padWidth, "0")}.${request.to}`
            : `${stem}.${request.to}`,
        mime,
      });

      // Free the backing bitmap immediately; a long PDF at 2x scale otherwise
      // holds every rendered page in memory at once.
      canvas.width = 0;
      canvas.height = 0;

      onProgress(
        10 + (85 * (pageNo - firstPage + 1)) / (lastPage - firstPage + 1),
      );
    }

    return outputs;
  } finally {
    await document.destroy();
  }
}

/** Isolated so the DOM dependency is obvious and easy to swap. */
function document_createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = window.document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  return canvas;
}
