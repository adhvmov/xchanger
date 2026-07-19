import { baseName } from "@/lib/utils";

import { documentToHtml } from "./document-html";
import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "./types";

/**
 * Renders a document to PDF **with its styling intact** — colours, headings,
 * tables, borders and layout all survive.
 *
 * This runs on the main thread because that is the only place a real layout
 * engine exists. The document is laid out in an offscreen iframe at A4 width,
 * painted to a canvas, and sliced into pages.
 *
 * The trade-off is that the resulting text is not selectable: the page is an
 * image. That is inherent to client-side HTML-to-PDF — there is no browser API
 * that emits a styled, text-based PDF — and preserving what the document
 * actually looks like is the point. `txt` sources skip this path entirely and
 * get real text, since plain text has no design to preserve.
 */

type ProgressFn = (value: number, note?: string) => void;

/** A4 at 96dpi (CSS pixels), and the same page in PDF points. */
const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;
const PAGE_WIDTH_PT = 595.28;
const PAGE_HEIGHT_PT = 841.89;

/** 2x supersampling keeps text crisp; beyond this, memory cost outruns gain. */
const RENDER_SCALE = 2;

/**
 * Removes anything executable before the markup is put in the DOM.
 *
 * A converted file is untrusted input. The iframe below is sandboxed without
 * `allow-scripts`, which is the real protection, but stripping scripts and
 * event handlers as well means a single misconfiguration cannot turn "convert
 * this HTML file" into script execution on our own origin.
 */
function stripActiveContent(html: string): string {
  return html
    .replace(/<\s*script[\s\S]*?<\/\s*script\s*>/gi, "")
    .replace(/<\s*script[^>]*\/?>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son\w+\s*=\s*'[^']*'/gi, "")
    .replace(/\son\w+\s*=\s*[^\s>]+/gi, "")
    .replace(/javascript:/gi, "");
}

interface RenderResult {
  canvas: HTMLCanvasElement;
  /** The document's page colour, so short pages can be filled to match. */
  background: string;
}

/** Lays the document out offscreen and hands back its rendered canvas. */
async function renderToCanvas(
  html: string,
  onProgress: ProgressFn,
): Promise<RenderResult> {
  const iframe = document.createElement("iframe");

  // `allow-same-origin` without `allow-scripts` is the important combination:
  // we keep DOM access so the content can be measured and painted, while the
  // document's own scripts are never executed.
  iframe.setAttribute("sandbox", "allow-same-origin");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = [
    "position:fixed",
    "left:-20000px",
    "top:0",
    `width:${PAGE_WIDTH_PX}px`,
    "height:100px",
    "border:0",
    "visibility:hidden",
  ].join(";");

  document.body.appendChild(iframe);

  try {
    const loaded = new Promise<void>((resolve, reject) => {
      iframe.addEventListener("load", () => resolve(), { once: true });
      // A document that never fires load would otherwise hang the job forever.
      setTimeout(() => reject(new ConvertError(
        "The document took too long to lay out.",
        "encode-failed",
      )), 30_000);
    });

    iframe.srcdoc = stripActiveContent(html);
    await loaded;

    const frameDocument = iframe.contentDocument;
    if (!frameDocument?.body) {
      throw new ConvertError(
        "The document could not be laid out for rendering.",
        "encode-failed",
      );
    }

    const view = iframe.contentWindow;
    const computed = view?.getComputedStyle(frameDocument.body);

    // Respect the document's own page background; only fall back to white when
    // it is genuinely transparent. Forcing white here would quietly discard a
    // tinted page, which is exactly the styling this path exists to preserve.
    const declaredBackground = computed?.backgroundColor ?? "";
    const isTransparent =
      declaredBackground === "" ||
      declaredBackground === "transparent" ||
      /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(declaredBackground);
    const pageBackground = isTransparent ? "#ffffff" : declaredBackground;

    // Likewise, only impose page margins when the author set none — otherwise
    // their spacing is replaced by ours.
    const hasOwnPadding = [
      computed?.paddingTop,
      computed?.paddingRight,
      computed?.paddingBottom,
      computed?.paddingLeft,
    ].some((value) => value && parseFloat(value) > 1);

    frameDocument.body.style.margin = "0";
    if (!hasOwnPadding) frameDocument.body.style.padding = "48px 40px";
    frameDocument.body.style.boxSizing = "border-box";
    frameDocument.body.style.width = `${PAGE_WIDTH_PX}px`;
    frameDocument.body.style.background = pageBackground;

    // Grow the frame to the full content height so nothing is clipped: the
    // canvas capture only sees what the iframe's viewport contains.
    const contentHeight = Math.max(
      frameDocument.body.scrollHeight,
      frameDocument.documentElement.scrollHeight,
      PAGE_HEIGHT_PX,
    );
    iframe.style.height = `${contentHeight}px`;

    // Let any webfonts settle before painting, or text renders in a fallback.
    if (frameDocument.fonts?.ready) {
      await Promise.race([
        frameDocument.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    }

    onProgress(45, "Rendering layout");

    const { default: html2canvas } = await import("html2canvas-pro");
    const canvas = await html2canvas(frameDocument.body, {
      scale: RENDER_SCALE,
      backgroundColor: pageBackground,
      width: PAGE_WIDTH_PX,
      height: contentHeight,
      windowWidth: PAGE_WIDTH_PX,
      windowHeight: contentHeight,
      // Images are same-origin blobs or data URIs; no proxy is available and
      // a tainted canvas would fail the export outright.
      useCORS: true,
      logging: false,
    });

    return { canvas, background: pageBackground };
  } finally {
    iframe.remove();
  }
}

/** Parses the "rgb(r, g, b)" / "#rrggbb" that getComputedStyle returns. */
function parseRgb(color: string): [number, number, number] | undefined {
  const functional = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (functional) {
    return [
      Number(functional[1]),
      Number(functional[2]),
      Number(functional[3]),
    ];
  }

  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const value = parseInt(hex[1], 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }

  // Named colours and modern syntaxes (oklch, color-mix) are left to the
  // rendered bitmap, which already has them baked in.
  return undefined;
}

export async function convertHtmlToPdf(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  onProgress(10, "Preparing document");

  const html = await documentToHtml(request, onProgress);
  const { canvas, background } = await renderToCanvas(html, onProgress);

  if (signal?.aborted) {
    throw new ConvertError("Conversion cancelled.", "cancelled");
  }

  onProgress(70, "Building PDF");

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });

  const pageHeightSource = Math.floor(PAGE_HEIGHT_PX * RENDER_SCALE);
  const pageCount = Math.max(1, Math.ceil(canvas.height / pageHeightSource));

  // Slices are cut from the full-height render one page at a time, so only a
  // single page bitmap is held in memory rather than all of them at once.
  const slice = document.createElement("canvas");
  slice.width = canvas.width;
  const sliceContext = slice.getContext("2d");
  if (!sliceContext) {
    throw new ConvertError("Could not create a canvas.", "encode-failed");
  }

  try {
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      if (signal?.aborted) {
        throw new ConvertError("Conversion cancelled.", "cancelled");
      }

      const sourceY = pageIndex * pageHeightSource;
      const sourceHeight = Math.min(pageHeightSource, canvas.height - sourceY);

      slice.height = sourceHeight;
      sliceContext.fillStyle = background;
      sliceContext.fillRect(0, 0, slice.width, sourceHeight);
      sliceContext.drawImage(
        canvas,
        0,
        sourceY,
        canvas.width,
        sourceHeight,
        0,
        0,
        canvas.width,
        sourceHeight,
      );

      // JPEG at high quality is a fraction of PNG's size for a page of text
      // and colour, which matters because every page is a full-page image.
      const quality = Math.min(
        1,
        Math.max(0.5, (request.options.quality ?? 92) / 100),
      );
      const dataUrl = slice.toDataURL("image/jpeg", quality);

      if (pageIndex > 0) pdf.addPage();

      // The last page is usually shorter than a full sheet. Painting the page
      // in the document's colour first stops a white band appearing beneath
      // the image on a tinted document.
      const rgb = parseRgb(background);
      if (rgb) {
        pdf.setFillColor(rgb[0], rgb[1], rgb[2]);
        pdf.rect(0, 0, PAGE_WIDTH_PT, PAGE_HEIGHT_PT, "F");
      }

      // A short final page must keep its aspect ratio rather than stretching
      // to fill the sheet.
      const renderedHeight = (sourceHeight / pageHeightSource) * PAGE_HEIGHT_PT;
      pdf.addImage(
        dataUrl,
        "JPEG",
        0,
        0,
        PAGE_WIDTH_PT,
        renderedHeight,
        undefined,
        "FAST",
      );

      onProgress(70 + (25 * (pageIndex + 1)) / pageCount);
    }
  } finally {
    // Release both bitmaps; a long document at 2x is tens of megabytes.
    slice.width = 0;
    slice.height = 0;
    canvas.width = 0;
    canvas.height = 0;
  }

  const bytes = new Uint8Array(pdf.output("arraybuffer"));
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return [
    {
      buffer: copy.buffer,
      fileName: `${baseName(request.fileName)}.pdf`,
      mime: mimeForFormat("pdf"),
    },
  ];
}
