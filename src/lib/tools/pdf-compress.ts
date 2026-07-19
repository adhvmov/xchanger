import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "@/lib/convert/types";
import { baseName } from "@/lib/utils";

/**
 * Shrinks a PDF by re-rendering its pages as images at a chosen resolution.
 *
 * This is a blunt instrument and the UI says so: proper PDF compression means
 * re-encoding each embedded image and subsetting fonts in place, which no
 * client-side library can do. Re-rendering reliably produces a much smaller
 * file for the common case — a scanned or image-heavy document — at the cost
 * of turning text into pixels.
 *
 * Because of that trade, this refuses to make things worse: if the "compressed"
 * result is larger than the original (which happens with a text-only PDF, where
 * the source is already tiny), the original is returned untouched.
 */

type ProgressFn = (value: number, note?: string) => void;

/** Render DPI per mode. 72 is the PDF's own unit scale, so 1.0 = no supersampling. */
const MODE_SCALE = {
  lossless: 2,
  balanced: 1.35,
  aggressive: 1,
} as const;

const MODE_QUALITY = {
  lossless: 0.92,
  balanced: 0.75,
  aggressive: 0.55,
} as const;

export async function compressPdf(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/wasm/pdf.worker.min.mjs";

  const mode = request.options.compressionMode ?? "balanced";
  const scale = MODE_SCALE[mode] ?? MODE_SCALE.balanced;
  const quality = MODE_QUALITY[mode] ?? MODE_QUALITY.balanced;

  onProgress(10, "Reading PDF");

  // pdf.js takes ownership of the array it is handed and detaches the
  // underlying buffer, so the original bytes are copied aside first. Without
  // this, the "don't make it bigger" fallback at the end fails with
  // "ArrayBuffer.prototype.slice on a detached ArrayBuffer".
  const original = new Uint8Array(request.buffer.byteLength);
  original.set(new Uint8Array(request.buffer));

  let document_;
  try {
    document_ = await pdfjs.getDocument({ data: new Uint8Array(original) })
      .promise;
  } catch {
    throw new ConvertError(
      "This PDF could not be opened — it may be damaged or password-protected.",
      "decode-failed",
    );
  }

  try {
    const { PDFDocument } = await import("pdf-lib");
    const output = await PDFDocument.create();
    const pageCount = document_.numPages;

    for (let pageNo = 1; pageNo <= pageCount; pageNo += 1) {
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
      // PDF pages are transparent by default; without a white base, the JPEG
      // encoder turns unpainted areas black.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: context, viewport }).promise;
      page.cleanup();

      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      const embedded = await output.embedJpg(dataUrl);

      // Keep the original page geometry so the document still prints correctly.
      const unscaled = page.getViewport({ scale: 1 });
      const newPage = output.addPage([unscaled.width, unscaled.height]);
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: unscaled.width,
        height: unscaled.height,
      });

      canvas.width = 0;
      canvas.height = 0;

      onProgress(10 + (80 * pageNo) / pageCount);
    }

    const bytes = await output.save();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    // A text PDF is already smaller than any rasterised version of itself, so
    // returning the original is the honest result.
    const buffer =
      copy.byteLength >= original.byteLength ? original.buffer : copy.buffer;

    return [
      {
        buffer,
        fileName: `${baseName(request.fileName)}-min.pdf`,
        mime: mimeForFormat("pdf"),
      },
    ];
  } finally {
    await document_.destroy();
  }
}
