import { baseName } from "@/lib/utils";

import { ConvertError, type ConvertRequest } from "./types";

/**
 * Normalises every document format into HTML, which is the hub all document
 * conversions route through.
 *
 * Lives in its own module because both sides need it: the data worker uses it
 * for html/md/txt output, and the main thread uses it for PDF, where the HTML
 * has to be rendered by a real browser engine to keep its styling.
 */

type ProgressFn = (value: number, note?: string) => void;

const decoder = new TextDecoder();

export function decodeText(buffer: ArrayBuffer): string {
  return decoder.decode(buffer);
}

/** Strips RTF control words. Best-effort: styling is intentionally dropped. */
export function rtfToText(source: string): string {
  return source
    .replace(/\\'([0-9a-f]{2})/gi, (_m, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/\\par[d]?/g, "\n")
    .replace(/\{\\\*[^}]*\}/g, "")
    .replace(/\\[a-z]+-?\d*\s?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, "")
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

/**
 * Wraps bare markup in a styled document.
 *
 * These styles are what a converted Markdown or DOCX file inherits, so they
 * are also what the PDF ends up looking like — worth keeping readable rather
 * than leaving the browser defaults.
 */
export function wrapHtmlDocument(body: string, title: string): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
         line-height: 1.65; color: #1f2933; margin: 0; padding: 0; }
  h1, h2, h3 { line-height: 1.25; margin-top: 1.6em; }
  h1 { font-size: 1.9rem; }
  h2 { font-size: 1.45rem; }
  h3 { font-size: 1.2rem; }
  p, li { font-size: 0.98rem; }
  a { color: #0b6bcb; }
  img { max-width: 100%; height: auto; }
  pre { overflow-x: auto; padding: .9rem; background: #f4f4f5;
        border-radius: .5rem; font-size: .88rem; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  blockquote { margin: 1.2em 0; padding-left: 1em;
               border-left: 4px solid #d4d4d8; color: #52525b; }
  table { border-collapse: collapse; margin: 1em 0; }
  td, th { border: 1px solid #d4d4d8; padding: .4rem .7rem; text-align: left; }
  th { background: #f4f4f5; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

/** Turns any supported document source into a full HTML document. */
export async function documentToHtml(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<string> {
  const { from, buffer, fileName } = request;

  switch (from) {
    case "docx": {
      const mammoth = await import("mammoth");
      onProgress(40, "Reading document");
      const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
      return wrapHtmlDocument(result.value, baseName(fileName));
    }
    case "md": {
      const { marked } = await import("marked");
      const rendered = await marked.parse(decodeText(buffer), { async: true });
      return wrapHtmlDocument(rendered, baseName(fileName));
    }
    case "odt": {
      const { odtToHtml } = await import("./office-xml");
      onProgress(40, "Reading document");
      return wrapHtmlDocument(await odtToHtml(buffer), baseName(fileName));
    }
    case "pptx": {
      const { pptxToHtml } = await import("./office-xml");
      onProgress(40, "Reading slides");
      return wrapHtmlDocument(await pptxToHtml(buffer), baseName(fileName));
    }
    case "odp": {
      const { odpToHtml } = await import("./office-xml");
      onProgress(40, "Reading slides");
      return wrapHtmlDocument(await odpToHtml(buffer), baseName(fileName));
    }
    case "html":
      // Already a document; preserved verbatim so the author's own CSS wins.
      return decodeText(buffer);
    case "txt":
      return wrapHtmlDocument(
        decodeText(buffer)
          .split(/\n{2,}/)
          .map(
            (para) =>
              `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`,
          )
          .join("\n"),
        baseName(fileName),
      );
    case "rtf":
      return wrapHtmlDocument(
        rtfToText(decodeText(buffer))
          .split(/\n{2,}/)
          .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
          .join("\n"),
        baseName(fileName),
      );
    default:
      throw new ConvertError(
        `Cannot read ${from.toUpperCase()} documents.`,
        "unsupported",
      );
  }
}
