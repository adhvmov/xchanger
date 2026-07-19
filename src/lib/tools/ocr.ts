import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "@/lib/convert/types";
import { baseName } from "@/lib/utils";

/**
 * Optical character recognition, via tesseract.
 *
 * Every asset — the worker script, the core WASM and the language data — is
 * served from our own origin. tesseract.js defaults to pulling all three from
 * a public CDN on first use, which would mean a third party learns that
 * someone is running OCR, and would break offline use of the installed app.
 * Neither is acceptable for a tool whose whole premise is that nothing leaves
 * your device, so the paths below are pinned to /wasm/tesseract/ and the
 * files are copied out of node_modules at build time.
 *
 * The core is the non-threaded build for the usual reason: threaded WASM needs
 * SharedArrayBuffer, which needs COOP/COEP headers a static export cannot send.
 */

type ProgressFn = (value: number, note?: string) => void;

const TESSERACT_BASE = "/wasm/tesseract";

/** Languages whose data we ship. Adding one means shipping ~3-14MB more. */
export const OCR_LANGUAGES = [
  { id: "eng", label: "English" },
  { id: "ara", label: "العربية" },
] as const;

/** Renders a PDF's pages to canvases so they can be fed to OCR. */
async function pdfToCanvases(
  buffer: ArrayBuffer,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/wasm/pdf.worker.min.mjs";

  const document_ = await pdfjs.getDocument({ data: new Uint8Array(buffer) })
    .promise;

  try {
    const canvases: HTMLCanvasElement[] = [];
    // OCR accuracy depends heavily on resolution; 2x is the usual sweet spot
    // between recognition rate and memory.
    const scale = 2;

    for (let pageNo = 1; pageNo <= document_.numPages; pageNo += 1) {
      if (signal?.aborted) {
        throw new ConvertError("Conversion cancelled.", "cancelled");
      }

      const page = await document_.getPage(pageNo);
      const viewport = page.getViewport({ scale });

      const canvas = window.document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      const context = canvas.getContext("2d");
      if (!context) {
        throw new ConvertError("Could not create a canvas.", "encode-failed");
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: context, viewport }).promise;
      page.cleanup();
      canvases.push(canvas);
    }

    return canvases;
  } finally {
    await document_.destroy();
  }
}

export async function runOcr(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  const language = request.options.ocrLanguage ?? "eng";
  onProgress(5, "Loading OCR engine (one-time)");

  const { createWorker } = await import("tesseract.js");

  let worker;
  try {
    worker = await createWorker(language, 1, {
      workerPath: `${TESSERACT_BASE}/worker.min.js`,
      corePath: `${TESSERACT_BASE}/core`,
      langPath: `${TESSERACT_BASE}/lang`,
      // The data ships gzipped, which is how it is stored in the npm package.
      gzip: true,
      logger: (message: { status: string; progress: number }) => {
        if (message.status === "recognizing text") {
          onProgress(30 + message.progress * 60, "Reading text");
        }
      },
    });
  } catch (error: unknown) {
    throw new ConvertError(
      error instanceof Error
        ? `Could not load the OCR engine: ${error.message}`
        : "Could not load the OCR engine.",
      "engine-load-failed",
    );
  }

  try {
    const sources: Array<HTMLCanvasElement | Blob> =
      request.from === "pdf"
        ? await pdfToCanvases(request.buffer, signal)
        : [new Blob([request.buffer], { type: mimeForFormat(request.from) })];

    if (sources.length === 0) {
      throw new ConvertError("Nothing to read in this file.", "decode-failed");
    }

    const parts: string[] = [];

    for (const [index, source] of sources.entries()) {
      if (signal?.aborted) {
        throw new ConvertError("Conversion cancelled.", "cancelled");
      }

      const { data } = await worker.recognize(source);
      const text = data.text.trim();
      // Label pages only when there is more than one, so a single image just
      // yields its text.
      parts.push(
        sources.length > 1 && text
          ? `--- Page ${index + 1} ---\n${text}`
          : text,
      );

      if (source instanceof HTMLCanvasElement) {
        source.width = 0;
        source.height = 0;
      }
    }

    const combined = parts.filter(Boolean).join("\n\n");
    if (combined === "") {
      throw new ConvertError(
        "No readable text was found. OCR needs reasonably sharp, level text.",
        "decode-failed",
      );
    }

    const bytes = new TextEncoder().encode(combined);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    return [
      {
        buffer: copy.buffer,
        fileName: `${baseName(request.fileName)}.txt`,
        mime: mimeForFormat("txt"),
      },
    ];
  } finally {
    await worker.terminate();
  }
}
