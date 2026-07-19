import { baseName } from "@/lib/utils";

import { documentToHtml } from "./document-html";
import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "./types";

/**
 * Renders a document to PDF **looking like the original** — fonts, sizes,
 * colours, alignment, rules and page breaks all preserved.
 *
 * Two different paths, because the sources are genuinely different:
 *
 * - **DOCX** is rendered by `docx-preview`, which reads the OOXML formatting
 *   directly and lays the document out into real page-sized sections. Each of
 *   those becomes one PDF page, so pagination matches Word rather than being
 *   re-flowed. (mammoth is *not* used here: it deliberately produces clean
 *   semantic HTML and discards direct formatting — colour, font, size,
 *   alignment and Word's border-based horizontal rules all vanish. It is still
 *   the right tool for docx → md/txt, where semantics are what matter.)
 *
 * - **HTML/Markdown/RTF** flow as a continuous document and are sliced into
 *   A4 pages, since they have no intrinsic page size.
 *
 * Both run on the main thread: a worker has no DOM, and this needs a real
 * layout engine. The trade-off is that page text is an image and therefore not
 * selectable — unavoidable client-side, since no browser API emits a styled
 * text-based PDF. Plain `.txt` skips this module entirely and keeps real text.
 */

type ProgressFn = (value: number, note?: string) => void;

/** A4 at 96dpi (CSS pixels) for flow documents, and the same page in points. */
const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;
const PAGE_WIDTH_PT = 595.28;
const PAGE_HEIGHT_PT = 841.89;

/** CSS pixels are 96dpi; PDF points are 72dpi. */
const PX_TO_PT = 72 / 96;

/** 2x supersampling keeps text crisp; beyond this, memory outruns the gain. */
const RENDER_SCALE = 2;

interface RenderedPage {
  canvas: HTMLCanvasElement;
  widthPt: number;
  heightPt: number;
  background: string;
}

/**
 * Removes anything executable before untrusted markup enters the DOM.
 *
 * The iframe is sandboxed without `allow-scripts`, which is the real
 * protection; this is a second layer so a single misconfiguration cannot turn
 * "convert this HTML file" into script execution on our own origin.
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

/**
 * Normalisations that only fill in browser defaults html2canvas fails to draw.
 *
 * Injected as the *first* stylesheet so any author rule of equal specificity
 * still wins. `hr` is the reason this exists: its default border style is
 * `inset`, which html2canvas does not render at all, so rules silently vanish
 * from the output.
 */
const RENDER_FIXES = `
  hr { border: none; border-top: 1px solid #9ca3af; height: 0;
       color: inherit; background: transparent; box-sizing: content-box; }
  img { image-rendering: auto; }
`;

function createFrame(width: number): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  // `allow-same-origin` *without* `allow-scripts`: the DOM stays readable so
  // it can be measured and painted, while the document's scripts never run.
  iframe.setAttribute("sandbox", "allow-same-origin");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = [
    "position:fixed",
    "left:-20000px",
    "top:0",
    `width:${width}px`,
    "height:100px",
    "border:0",
    "visibility:hidden",
  ].join(";");
  document.body.appendChild(iframe);
  return iframe;
}

function waitForFrame(iframe: HTMLIFrameElement): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    iframe.addEventListener("load", () => resolve(), { once: true });
    setTimeout(
      () =>
        reject(
          new ConvertError(
            "The document took too long to lay out.",
            "encode-failed",
          ),
        ),
      30_000,
    );
  });
}

/** Waits for webfonts, so text is not painted in a fallback face. */
async function settleFonts(frameDocument: Document): Promise<void> {
  if (!frameDocument.fonts?.ready) return;
  await Promise.race([
    frameDocument.fonts.ready,
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}

function readBackground(frameDocument: Document, element: HTMLElement): string {
  const view = frameDocument.defaultView;
  const declared = view?.getComputedStyle(element).backgroundColor ?? "";
  const isTransparent =
    declared === "" ||
    declared === "transparent" ||
    /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(declared);
  return isTransparent ? "#ffffff" : declared;
}

// ---------------------------------------------------------------- docx path

/**
 * Renders a DOCX into one canvas per page, preserving Word's own page size,
 * margins and pagination.
 */
async function renderDocxPages(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<RenderedPage[]> {
  // Wide enough for any page size, including landscape A3, so docx-preview's
  // fixed-width sections are never squeezed.
  const iframe = createFrame(1800);

  try {
    const ready = waitForFrame(iframe);
    iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${RENDER_FIXES}
      body{margin:0;background:#ffffff}</style></head><body></body></html>`;
    await ready;

    const frameDocument = iframe.contentDocument;
    if (!frameDocument?.body) {
      throw new ConvertError(
        "The document could not be laid out for rendering.",
        "encode-failed",
      );
    }

    const container = frameDocument.createElement("div");
    frameDocument.body.appendChild(container);

    onProgress(30, "Reading Word document");

    const { renderAsync } = await import("docx-preview");
    await renderAsync(
      new Blob([request.buffer]),
      container,
      // Styles land in the frame's <head> so they apply to the adopted nodes.
      frameDocument.head,
      {
        // One <section> per page is exactly the pagination we want to mirror.
        breakPages: true,
        inWrapper: false,
        // Honour the document's declared page size and margins.
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        renderHeaders: true,
        renderFooters: true,
        experimental: true,
      },
    );

    // Give layout and any embedded images a frame to settle.
    iframe.style.height = `${Math.max(frameDocument.body.scrollHeight, 1200)}px`;
    await settleFonts(frameDocument);
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

    const sections = [
      ...container.querySelectorAll<HTMLElement>("section"),
    ].filter((section) => section.getBoundingClientRect().height > 1);

    if (sections.length === 0) {
      throw new ConvertError(
        "This Word document could not be rendered.",
        "decode-failed",
      );
    }

    onProgress(45, `Rendering ${sections.length} page(s)`);

    const { default: html2canvas } = await import("html2canvas-pro");
    const pages: RenderedPage[] = [];

    for (const [index, section] of sections.entries()) {
      if (signal?.aborted) {
        throw new ConvertError("Conversion cancelled.", "cancelled");
      }

      // A document with no <w:sectPr> declares no page size, so the section
      // collapses to its content and would produce an absurd page shape (very
      // wide and short). Constrain those to A4 rather than trusting the
      // measured box.
      const measured = section.getBoundingClientRect();
      const looksPaged =
        measured.width > 200 &&
        measured.height > 200 &&
        measured.height / measured.width > 0.6;

      if (!looksPaged) {
        section.style.width = `${PAGE_WIDTH_PX}px`;
        section.style.minHeight = `${PAGE_HEIGHT_PX}px`;
        section.style.boxSizing = "border-box";
        if (!section.style.padding) section.style.padding = "56px 48px";
      }

      const rect = section.getBoundingClientRect();
      const background = readBackground(frameDocument, section);

      const canvas = await html2canvas(section, {
        scale: RENDER_SCALE,
        backgroundColor: background,
        width: rect.width,
        height: rect.height,
        windowWidth: Math.max(rect.width, 1800),
        windowHeight: Math.max(rect.height, 1200),
        useCORS: true,
        logging: false,
      });

      pages.push({
        canvas,
        // The section carries the document's real page dimensions, so the PDF
        // page matches Word's rather than being forced to A4.
        widthPt: rect.width * PX_TO_PT,
        heightPt: rect.height * PX_TO_PT,
        background,
      });

      onProgress(45 + (30 * (index + 1)) / sections.length);
    }

    return pages;
  } finally {
    iframe.remove();
  }
}

// ---------------------------------------------------------------- flow path

/** Lays out a continuous document and slices it into A4 pages. */
async function renderFlowPages(
  html: string,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<RenderedPage[]> {
  const iframe = createFrame(PAGE_WIDTH_PX);

  try {
    const ready = waitForFrame(iframe);
    iframe.srcdoc = stripActiveContent(html);
    await ready;

    const frameDocument = iframe.contentDocument;
    if (!frameDocument?.body) {
      throw new ConvertError(
        "The document could not be laid out for rendering.",
        "encode-failed",
      );
    }

    // Prepended so author rules of equal specificity still win.
    const fixes = frameDocument.createElement("style");
    fixes.textContent = RENDER_FIXES;
    frameDocument.head.prepend(fixes);

    const view = iframe.contentWindow;
    const computed = view?.getComputedStyle(frameDocument.body);
    const background = readBackground(frameDocument, frameDocument.body);

    // Only impose page margins when the author set none, so their spacing is
    // never silently replaced by ours.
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
    frameDocument.body.style.background = background;

    // Grow the frame to the full content height, or the capture is clipped to
    // the viewport.
    const contentHeight = Math.max(
      frameDocument.body.scrollHeight,
      frameDocument.documentElement.scrollHeight,
      PAGE_HEIGHT_PX,
    );
    iframe.style.height = `${contentHeight}px`;

    await settleFonts(frameDocument);
    onProgress(45, "Rendering layout");

    const { default: html2canvas } = await import("html2canvas-pro");
    const full = await html2canvas(frameDocument.body, {
      scale: RENDER_SCALE,
      backgroundColor: background,
      width: PAGE_WIDTH_PX,
      height: contentHeight,
      windowWidth: PAGE_WIDTH_PX,
      windowHeight: contentHeight,
      useCORS: true,
      logging: false,
    });

    // Slice the tall render into page-sized canvases.
    const sliceHeight = Math.floor(PAGE_HEIGHT_PX * RENDER_SCALE);
    const pageCount = Math.max(1, Math.ceil(full.height / sliceHeight));
    const pages: RenderedPage[] = [];

    for (let index = 0; index < pageCount; index += 1) {
      if (signal?.aborted) {
        throw new ConvertError("Conversion cancelled.", "cancelled");
      }

      const sourceY = index * sliceHeight;
      const sourceHeight = Math.min(sliceHeight, full.height - sourceY);

      const slice = document.createElement("canvas");
      slice.width = full.width;
      slice.height = sourceHeight;

      const context = slice.getContext("2d");
      if (!context) {
        throw new ConvertError("Could not create a canvas.", "encode-failed");
      }
      context.fillStyle = background;
      context.fillRect(0, 0, slice.width, sourceHeight);
      context.drawImage(
        full,
        0,
        sourceY,
        full.width,
        sourceHeight,
        0,
        0,
        full.width,
        sourceHeight,
      );

      pages.push({
        canvas: slice,
        widthPt: PAGE_WIDTH_PT,
        // A short final page keeps its aspect ratio instead of stretching.
        heightPt: (sourceHeight / sliceHeight) * PAGE_HEIGHT_PT,
        background,
      });

      onProgress(45 + (30 * (index + 1)) / pageCount);
    }

    // The tall source canvas can be tens of megabytes; release it now.
    full.width = 0;
    full.height = 0;

    return pages;
  } finally {
    iframe.remove();
  }
}

// ------------------------------------------------------------------ assembly

/** Parses the "rgb(r, g, b)" / "#rrggbb" that getComputedStyle returns. */
function parseRgb(color: string): [number, number, number] | undefined {
  const functional = color.match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i,
  );
  if (functional) {
    return [Number(functional[1]), Number(functional[2]), Number(functional[3])];
  }

  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const value = parseInt(hex[1], 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }

  // Named colours and modern syntaxes are already baked into the bitmap.
  return undefined;
}

export async function convertHtmlToPdf(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  onProgress(10, "Preparing document");

  const pages =
    request.from === "docx"
      ? await renderDocxPages(request, onProgress, signal)
      : await renderFlowPages(
          await documentToHtml(request, onProgress),
          onProgress,
          signal,
        );

  if (signal?.aborted) {
    throw new ConvertError("Conversion cancelled.", "cancelled");
  }

  onProgress(80, "Building PDF");

  const { jsPDF } = await import("jspdf");
  const first = pages[0];
  const pdf = new jsPDF({
    unit: "pt",
    format: [first.widthPt, first.heightPt],
    orientation: first.widthPt > first.heightPt ? "landscape" : "portrait",
    compress: true,
  });

  const quality = Math.min(
    1,
    Math.max(0.5, (request.options.quality ?? 92) / 100),
  );

  try {
    for (const [index, page] of pages.entries()) {
      if (signal?.aborted) {
        throw new ConvertError("Conversion cancelled.", "cancelled");
      }

      if (index > 0) {
        pdf.addPage(
          [page.widthPt, page.heightPt],
          page.widthPt > page.heightPt ? "landscape" : "portrait",
        );
      }

      // Paint the page colour first so a short page has no white band.
      const rgb = parseRgb(page.background);
      if (rgb) {
        pdf.setFillColor(rgb[0], rgb[1], rgb[2]);
        pdf.rect(0, 0, page.widthPt, page.heightPt, "F");
      }

      pdf.addImage(
        page.canvas.toDataURL("image/jpeg", quality),
        "JPEG",
        0,
        0,
        page.widthPt,
        page.heightPt,
        undefined,
        "FAST",
      );

      onProgress(80 + (15 * (index + 1)) / pages.length);
    }
  } finally {
    // Release every page bitmap; a long document at 2x is large.
    for (const page of pages) {
      page.canvas.width = 0;
      page.canvas.height = 0;
    }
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
