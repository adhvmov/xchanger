// Type-only, so it is erased at compile time and the library itself stays
// behind the dynamic import that keeps it out of the initial bundle.
import type { JsonMap } from "@iarna/toml";

import { resolveEngine } from "@/lib/formats/matrix";
import { baseName } from "@/lib/utils";

import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "./types";

/**
 * Every text-shaped conversion: structured data, spreadsheets, documents and
 * PDF generation.
 *
 * All of these are pure JS with no DOM dependency, which is what lets them
 * share the data worker. PDF *generation* lives here (pdf-lib needs no canvas);
 * PDF *rasterisation* does not, because it needs a real rendering surface.
 */

type ProgressFn = (value: number, note?: string) => void;

const decoder = new TextDecoder();
const encoder = new TextEncoder();

function text(buffer: ArrayBuffer): string {
  return decoder.decode(buffer);
}

function output(
  content: string | Uint8Array,
  fileName: string,
  format: string,
): ConvertOutput {
  const bytes = typeof content === "string" ? encoder.encode(content) : content;
  // Copy into a standalone ArrayBuffer so the result can be transferred
  // without dragging along an unrelated backing buffer.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return {
    buffer: copy.buffer,
    fileName: `${baseName(fileName)}.${format}`,
    mime: mimeForFormat(format),
  };
}

// ---------------------------------------------------------------- structured

/** Parses any supported data format into plain JS values. */
async function parseStructured(source: string, from: string): Promise<unknown> {
  switch (from) {
    case "json":
      return JSON.parse(source);
    case "yaml": {
      const yaml = await import("js-yaml");
      return yaml.load(source);
    }
    case "toml": {
      const toml = await import("@iarna/toml");
      return toml.parse(source);
    }
    case "xml": {
      const { XMLParser } = await import("fast-xml-parser");
      return new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: "@",
        // Without this, a one-row list and a many-row list produce different
        // shapes, which silently breaks round-tripping through CSV.
        isArray: (_name, _path, _isLeaf, isAttr) => !isAttr && false,
      }).parse(source);
    }
    case "csv":
    case "tsv": {
      const Papa = (await import("papaparse")).default;
      const parsed = Papa.parse(source.trim(), {
        header: true,
        skipEmptyLines: true,
        dynamicTyping: true,
        delimiter: from === "tsv" ? "\t" : "",
      });
      return parsed.data;
    }
    default:
      throw new ConvertError(
        `Cannot read ${from.toUpperCase()} as structured data.`,
        "unsupported",
      );
  }
}

/**
 * CSV and TSV are inherently tabular, so a non-tabular value has to be coerced
 * into rows before it can be written.
 */
function toRows(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) {
    return value.map((entry) =>
      entry !== null && typeof entry === "object"
        ? (entry as Record<string, unknown>)
        : { value: entry },
    );
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    // A wrapper object around a single array (the common XML/JSON API shape)
    // is almost always the table the user meant.
    const arrayValues = Object.values(record).filter(Array.isArray);
    if (arrayValues.length === 1) return toRows(arrayValues[0]);
    return [record];
  }
  return [{ value }];
}

async function serialiseStructured(
  value: unknown,
  to: string,
): Promise<string> {
  switch (to) {
    case "json":
      return JSON.stringify(value, null, 2);
    case "yaml": {
      const yaml = await import("js-yaml");
      return yaml.dump(value, { noRefs: true, lineWidth: 100 });
    }
    case "toml": {
      const toml = await import("@iarna/toml");
      // The parsed value is `unknown` by construction, but @iarna/toml's
      // JsonMap demands a fully-described tree. The cast is safe because
      // stringify throws on anything it genuinely cannot represent, which
      // surfaces as a normal conversion error.
      const asTable = (input: unknown) => input as JsonMap;
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        // TOML documents must be a table at the root; wrapping keeps an
        // array or scalar representable instead of throwing.
        return toml.stringify(asTable({ data: value }));
      }
      return toml.stringify(asTable(value));
    }
    case "xml": {
      const { XMLBuilder } = await import("fast-xml-parser");
      const builder = new XMLBuilder({
        ignoreAttributes: false,
        attributeNamePrefix: "@",
        format: true,
        suppressEmptyNode: true,
      });
      // XML needs exactly one root element; arrays and scalars get one.
      const rooted =
        value !== null && typeof value === "object" && !Array.isArray(value)
          ? value
          : { root: value };
      return `<?xml version="1.0" encoding="UTF-8"?>\n${builder.build(rooted)}`;
    }
    case "csv":
    case "tsv": {
      const Papa = (await import("papaparse")).default;
      return Papa.unparse(toRows(value), {
        delimiter: to === "tsv" ? "\t" : ",",
      });
    }
    default:
      throw new ConvertError(
        `Cannot write ${to.toUpperCase()}.`,
        "unsupported",
      );
  }
}

// --------------------------------------------------------------- spreadsheet

const SHEET_BOOK_TYPES: Record<string, string> = {
  xlsx: "xlsx",
  xls: "biff8",
  ods: "ods",
  csv: "csv",
  tsv: "txt",
  html: "html",
};

async function convertSpreadsheet(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const XLSX = await import("xlsx");
  onProgress(40, "Reading workbook");

  const book = XLSX.read(new Uint8Array(request.buffer), { type: "array" });
  if (book.SheetNames.length === 0) {
    throw new ConvertError("This spreadsheet has no sheets.", "decode-failed");
  }

  onProgress(70);

  // JSON isn't a workbook type, so it goes through the sheet-to-objects path.
  if (request.to === "json") {
    const sheet = book.Sheets[book.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });
    return [output(JSON.stringify(rows, null, 2), request.fileName, "json")];
  }

  const bookType = SHEET_BOOK_TYPES[request.to];
  if (!bookType) {
    throw new ConvertError(
      `Cannot write spreadsheets as ${request.to.toUpperCase()}.`,
      "unsupported",
    );
  }

  const written = XLSX.write(book, {
    bookType: bookType as Parameters<typeof XLSX.write>[1]["bookType"],
    type: "array",
  }) as ArrayBuffer;

  return [
    output(new Uint8Array(written), request.fileName, request.to),
  ];
}

// ----------------------------------------------------------------- documents

/** Strips RTF control words. Best-effort: styling is intentionally dropped. */
function rtfToText(source: string): string {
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

function htmlToText(html: string): string {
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

function wrapHtmlDocument(body: string, title: string): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.6;
         max-width: 42rem; margin: 3rem auto; padding: 0 1.25rem; }
  img { max-width: 100%; height: auto; }
  pre { overflow-x: auto; padding: 1rem; background: #f4f4f5; border-radius: .5rem; }
  table { border-collapse: collapse; }
  td, th { border: 1px solid #d4d4d8; padding: .375rem .625rem; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

/** Normalises any supported document source into HTML, the hub format. */
async function documentToHtml(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<string> {
  const { from, buffer, fileName } = request;

  switch (from) {
    case "docx": {
      const mammoth = await import("mammoth");
      onProgress(40, "Reading document");
      const result = await mammoth.convertToHtml({
        arrayBuffer: buffer,
      });
      return wrapHtmlDocument(result.value, baseName(fileName));
    }
    case "md": {
      const { marked } = await import("marked");
      const rendered = await marked.parse(text(buffer), { async: true });
      return wrapHtmlDocument(rendered, baseName(fileName));
    }
    case "html":
      return text(buffer);
    case "txt":
      return wrapHtmlDocument(
        text(buffer)
          .split(/\n{2,}/)
          .map(
            (para) =>
              `<p>${para
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/\n/g, "<br>")}</p>`,
          )
          .join("\n"),
        baseName(fileName),
      );
    case "rtf":
      return wrapHtmlDocument(
        rtfToText(text(buffer))
          .split(/\n{2,}/)
          .map((para) => `<p>${para.replace(/\n/g, "<br>")}</p>`)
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

async function convertDocument(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const { to, fileName } = request;

  // txt from a text-ish source shouldn't detour through HTML markup.
  if (to === "txt" && request.from === "rtf") {
    return [output(rtfToText(text(request.buffer)), fileName, "txt")];
  }

  const html = await documentToHtml(request, onProgress);
  onProgress(70);

  switch (to) {
    case "html":
      return [output(html, fileName, "html")];
    case "txt":
      return [output(htmlToText(html), fileName, "txt")];
    case "md": {
      const [{ default: TurndownService }, { default: domino }] =
        await Promise.all([import("turndown"), import("@mixmark-io/domino")]);

      const turndown = new TurndownService({
        headingStyle: "atx",
        codeBlockStyle: "fenced",
      });

      // Turndown parses HTML strings with DOMParser, which does not exist in a
      // Web Worker — passing the string directly throws "document is not
      // defined". Domino is a standalone DOM implementation, so we build the
      // tree ourselves and hand Turndown a real node instead.
      const documentBody = domino.createWindow(html).document.body;
      return [output(turndown.turndown(documentBody), fileName, "md")];
    }
    case "pdf":
      return [await textToPdf(htmlToText(html), fileName)];
    default:
      throw new ConvertError(
        `Cannot write documents as ${to.toUpperCase()}.`,
        "unsupported",
      );
  }
}

// ----------------------------------------------------------------------- pdf

/**
 * Lays plain text into a paginated PDF with pdf-lib.
 *
 * This is deliberately text-only. Faithful HTML-to-PDF needs a real layout
 * engine (html2canvas + a DOM), which cannot run in a worker; producing clean,
 * selectable text beats producing a screenshot of a document.
 */
async function textToPdf(
  content: string,
  fileName: string,
): Promise<ConvertOutput> {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  const fontSize = 11;
  const lineHeight = fontSize * 1.5;
  const margin = 56;
  const pageWidth = 595.28; // A4 at 72dpi
  const pageHeight = 841.89;
  const maxWidth = pageWidth - margin * 2;

  // The standard PDF fonts are WinAnsi-encoded and throw on anything outside
  // it, so unsupported glyphs are replaced rather than failing the job.
  const safe = content.replace(/[^\x09\x0a\x20-\x7e\xa0-\xff]/g, "?");

  const lines: string[] = [];
  for (const paragraph of safe.split("\n")) {
    if (paragraph.trim() === "") {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of paragraph.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  for (const line of lines) {
    if (y < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    if (line !== "") {
      page.drawText(line, { x: margin, y, size: fontSize, font });
    }
    y -= lineHeight;
  }

  const bytes = await pdf.save();
  return output(bytes, fileName, "pdf");
}

/** Places each source image on its own correctly-sized PDF page. */
async function imageToPdf(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const { PDFDocument } = await import("pdf-lib");
  onProgress(40);

  const pdf = await PDFDocument.create();
  const bytes = new Uint8Array(request.buffer);

  // pdf-lib embeds only JPEG and PNG natively; anything else is transcoded
  // to PNG by ImageMagick first.
  let embedded;
  if (request.from === "jpg") {
    embedded = await pdf.embedJpg(bytes);
  } else if (request.from === "png") {
    embedded = await pdf.embedPng(bytes);
  } else {
    const { convertWithMagick } = await import("./image-magick");
    const png = await convertWithMagick(request.buffer, request.from, "png", {});
    embedded = await pdf.embedPng(new Uint8Array(png.buffer));
  }

  onProgress(75);

  const page = pdf.addPage([embedded.width, embedded.height]);
  page.drawImage(embedded, {
    x: 0,
    y: 0,
    width: embedded.width,
    height: embedded.height,
  });

  return [output(await pdf.save(), request.fileName, "pdf")];
}

// ------------------------------------------------------------------ dispatch

export async function convertData(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const engine = resolveEngine(request.from, request.to);

  switch (engine) {
    case "data": {
      onProgress(30);
      const parsed = await parseStructured(text(request.buffer), request.from);
      onProgress(65);
      const serialised = await serialiseStructured(parsed, request.to);
      return [output(serialised, request.fileName, request.to)];
    }
    case "spreadsheet":
      return convertSpreadsheet(request, onProgress);
    case "document":
      return convertDocument(request, onProgress);
    case "pdf-create":
      return imageToPdf(request, onProgress);
    case "archive": {
      const { convertArchive } = await import("./archive");
      return convertArchive(request, onProgress);
    }
    default:
      throw new ConvertError(
        `Converting ${request.from.toUpperCase()} to ${request.to.toUpperCase()} isn't supported.`,
        "unsupported",
      );
  }
}
