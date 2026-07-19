import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "@/lib/convert/types";
import { baseName } from "@/lib/utils";

/**
 * PDF page operations, all via pdf-lib.
 *
 * These are structural edits rather than re-renders: pages are copied between
 * documents with their content streams intact, so nothing is rasterised and
 * text stays selectable. (Compressing a PDF is the exception and lives in the
 * main-thread module, because it genuinely has to re-render pages.)
 */

type ProgressFn = (value: number, note?: string) => void;

async function loadPdf(buffer: ArrayBuffer) {
  const { PDFDocument } = await import("pdf-lib");
  try {
    // Encrypted PDFs throw unless this is set; the alternative is a confusing
    // "invalid PDF" for a file that is merely password-protected.
    return await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch {
    throw new ConvertError(
      "This PDF could not be opened — it may be damaged or password-protected.",
      "decode-failed",
    );
  }
}

/** Resolves a 1-based inclusive page range against the document. */
function resolveRange(
  pageCount: number,
  from: number | undefined,
  to: number | undefined,
): number[] {
  const first = Math.max(1, from ?? 1);
  const last = Math.min(pageCount, to ?? pageCount);

  if (first > last) {
    throw new ConvertError(
      `This PDF has ${pageCount} page(s); that range selects none.`,
      "unsupported",
    );
  }

  return Array.from({ length: last - first + 1 }, (_, i) => first - 1 + i);
}

export async function rotatePdf(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const { degrees } = await import("pdf-lib");
  const pdf = await loadPdf(request.buffer);
  onProgress(50);

  const turn = request.options.rotate ?? 90;
  for (const page of pdf.getPages()) {
    // Rotation is cumulative: a page already rotated in the source keeps that
    // baseline, so the result is what the viewer actually shows turned further.
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + turn) % 360));
  }

  const bytes = await pdf.save();
  return [
    {
      buffer: toArrayBuffer(bytes),
      fileName: `${baseName(request.fileName)}-rotated.pdf`,
      mime: mimeForFormat("pdf"),
    },
  ];
}

export async function extractPdfPages(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const { PDFDocument } = await import("pdf-lib");
  const source = await loadPdf(request.buffer);
  onProgress(45);

  const indices = resolveRange(
    source.getPageCount(),
    request.options.pageFrom,
    request.options.pageTo,
  );

  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, indices);
  for (const page of copied) output.addPage(page);

  onProgress(85);
  const bytes = await output.save();

  return [
    {
      buffer: toArrayBuffer(bytes),
      fileName: `${baseName(request.fileName)}-pages.pdf`,
      mime: mimeForFormat("pdf"),
    },
  ];
}

export async function splitPdf(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const { PDFDocument } = await import("pdf-lib");
  const source = await loadPdf(request.buffer);

  const pageCount = source.getPageCount();
  if (pageCount < 2) {
    throw new ConvertError(
      "This PDF has only one page, so there is nothing to split.",
      "unsupported",
    );
  }

  const stem = baseName(request.fileName);
  // Zero-padded so a 12-page split sorts correctly in a file manager.
  const width = String(pageCount).length;
  const outputs: ConvertOutput[] = [];

  for (let index = 0; index < pageCount; index += 1) {
    const single = await PDFDocument.create();
    const [page] = await single.copyPages(source, [index]);
    single.addPage(page);

    outputs.push({
      buffer: toArrayBuffer(await single.save()),
      fileName: `${stem}-page-${String(index + 1).padStart(width, "0")}.pdf`,
      mime: mimeForFormat("pdf"),
    });

    onProgress(10 + (85 * (index + 1)) / pageCount);
  }

  return outputs;
}

/** Combines several PDFs, in the order they appear in the queue. */
export async function mergePdfs(
  buffers: ArrayBuffer[],
  fileName: string,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const { PDFDocument } = await import("pdf-lib");

  if (buffers.length < 2) {
    throw new ConvertError(
      "Merging needs at least two PDFs.",
      "unsupported",
    );
  }

  const merged = await PDFDocument.create();

  for (const [index, buffer] of buffers.entries()) {
    const source = await loadPdf(buffer);
    const pages = await merged.copyPages(source, source.getPageIndices());
    for (const page of pages) merged.addPage(page);
    onProgress(10 + (80 * (index + 1)) / buffers.length);
  }

  return [
    {
      buffer: toArrayBuffer(await merged.save()),
      fileName,
      mime: mimeForFormat("pdf"),
    },
  ];
}

/** pdf-lib returns a view; copy it so the result can be transferred. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
