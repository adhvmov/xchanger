import {
  FORMATS,
  formatsInCategory,
  getFormat,
  type FormatCategory,
  type FormatDef,
} from "./catalog";

/**
 * Which conversions exist, and which engine performs each one.
 *
 * Rules are written as explicit `from -> to` sets rather than a symmetric
 * category product, because most real support is one-way (HEIC in but never
 * out, PDF to images but images to PDF via a different engine entirely).
 * `getTargets()` is the only thing the UI calls, so an unsupported direction
 * simply never appears in a dropdown.
 */

/**
 * PDF is split across two engines because the two directions have opposite
 * constraints: writing a PDF is pure JS (pdf-lib) and runs happily in a
 * worker, while rasterising one needs a canvas and pdf.js's own worker, so it
 * stays on the main thread.
 */
export type EngineId =
  | "canvas"
  | "magick"
  | "heic"
  | "raster"
  | "pdf-create"
  | "pdf-render"
  | "document"
  | "document-pdf"
  | "spreadsheet"
  | "data"
  | "ffmpeg"
  | "archive";

export interface ConversionRule {
  from: readonly string[];
  to: readonly string[];
  engine: EngineId;
}

const ids = (category: FormatCategory, pick: "decode" | "encode"): string[] =>
  formatsInCategory(category)
    .filter((f) => f[pick])
    .map((f) => f.id);

const IMAGE_SOURCES = ids("image", "decode");
const IMAGE_TARGETS = ids("image", "encode");
const SHEET_SOURCES = ids("spreadsheet", "decode");
const SHEET_TARGETS = ids("spreadsheet", "encode");
const AUDIO_SOURCES = ids("audio", "decode");
const AUDIO_TARGETS = ids("audio", "encode");
const VIDEO_SOURCES = ids("video", "decode");
const VIDEO_TARGETS = ids("video", "encode");
const DATA_FORMATS = ["json", "yaml", "xml", "toml", "csv"] as const;

export const CONVERSION_RULES: readonly ConversionRule[] = [
  // Images convert freely among themselves; the engine picked per pair below.
  { from: IMAGE_SOURCES, to: IMAGE_TARGETS, engine: "magick" },
  // Any image can be laid into a PDF page.
  { from: IMAGE_SOURCES, to: ["pdf"], engine: "pdf-create" },
  // ...and any PDF page can be rasterised back out.
  { from: ["pdf"], to: ["jpg", "png", "webp"], engine: "pdf-render" },
  // Extracting a PDF's text layer needs the same parser as rendering.
  { from: ["pdf"], to: ["txt"], engine: "pdf-render" },

  /**
   * Documents that carry styling are rendered to PDF by a real layout engine
   * so colours, tables and layout survive. This rule is listed first because
   * `resolveEngine` takes the first match, and the rules below also mention
   * these formats.
   *
   * `txt` is deliberately absent: plain text has no design to preserve, so it
   * goes down the text path instead and comes out as real selectable text
   * rather than a picture of text.
   */
  {
    from: ["docx", "md", "html", "rtf", "odt", "pptx", "odp"],
    to: ["pdf"],
    engine: "document-pdf",
  },

  // Documents route through HTML as the common intermediate representation.
  { from: ["docx"], to: ["html", "md", "txt"], engine: "document" },
  { from: ["odt", "pptx", "odp"], to: ["html", "md", "txt"], engine: "document" },
  { from: ["md"], to: ["html", "txt"], engine: "document" },
  { from: ["html"], to: ["md", "txt"], engine: "document" },
  { from: ["txt"], to: ["md", "html", "pdf"], engine: "document" },
  { from: ["rtf"], to: ["txt", "html", "md"], engine: "document" },

  // Spreadsheets interconvert, and can spill into data formats.
  { from: SHEET_SOURCES, to: SHEET_TARGETS, engine: "spreadsheet" },
  { from: SHEET_SOURCES, to: ["json", "html"], engine: "spreadsheet" },

  // Structured data interconversion.
  { from: DATA_FORMATS, to: DATA_FORMATS, engine: "data" },

  // Audio and video both run through ffmpeg.
  { from: AUDIO_SOURCES, to: AUDIO_TARGETS, engine: "ffmpeg" },
  { from: VIDEO_SOURCES, to: VIDEO_TARGETS, engine: "ffmpeg" },
  // Stripping the video track is one of the most-wanted conversions (mp4->mp3).
  { from: VIDEO_SOURCES, to: AUDIO_TARGETS, engine: "ffmpeg" },
  // ...and the reverse direction, video -> animated GIF.
  { from: VIDEO_SOURCES, to: ["gif"], engine: "ffmpeg" },

  { from: ["zip", "tar", "gz"], to: ["zip", "tar", "gz"], engine: "archive" },
] as const;

/**
 * Canvas can *decode* far more than it can encode. `toBlob()` is only
 * guaranteed for PNG/JPEG/WebP, so those three are the fast path that avoids
 * loading ImageMagick's WASM at all.
 */
const CANVAS_ENCODABLE = new Set(["png", "jpg", "webp"]);
/**
 * Deliberately excludes SVG: `createImageBitmap()` on an SVG blob is
 * unreliable outside Chrome, so vector sources are rasterised by ImageMagick
 * instead. AVIF decode is Chrome/Safari-16+ only, which is an acceptable
 * fast-path miss — other browsers simply fall through to magick.
 */
const CANVAS_DECODABLE = new Set(["png", "jpg", "webp", "gif", "bmp", "avif"]);

/**
 * Sources only the browser can read.
 *
 * ImageMagick reports SVG and ICO as supported but its WASM build has no
 * decoder for either — SVG is delegated to an external `inkscape` binary, and
 * ICO raises "NoDecodeDelegateForThisImageFormat". Both fail only at runtime,
 * so the capability list cannot be trusted here.
 */
const BROWSER_ONLY_SOURCES = new Set(["svg", "ico"]);

/**
 * Picks the cheapest engine that can do the job.
 *
 * Order matters: HEIC must be unpacked by libheif before anything else can
 * touch it, and the canvas path is preferred over ImageMagick whenever both
 * could work, because it needs no WASM download.
 */
export function resolveEngine(from: string, to: string): EngineId | undefined {
  const source = getFormat(from);
  const target = getFormat(to);
  if (!source || !target || !source.decode || !target.encode) return undefined;
  if (from === to) return undefined;

  if (source.category === "image" && target.category === "image") {
    if (from === "heic") return "heic";
    // ImageMagick's WASM build cannot decode these at all, despite listing
    // them as supported; the browser decodes both natively instead.
    if (BROWSER_ONLY_SOURCES.has(from)) return "raster";
    if (CANVAS_DECODABLE.has(from) && CANVAS_ENCODABLE.has(to)) return "canvas";
    return "magick";
  }

  const rule = CONVERSION_RULES.find(
    (r) => r.from.includes(from) && r.to.includes(to),
  );
  return rule?.engine;
}

export function canConvert(from: string, to: string): boolean {
  return resolveEngine(from, to) !== undefined;
}

const targetCache = new Map<string, FormatDef[]>();

/**
 * Every format `from` can be converted into, grouped-ready for the UI.
 * Memoised because the queue re-renders this per file on every state change.
 */
export function getTargets(from: string): FormatDef[] {
  const cached = targetCache.get(from);
  if (cached) return cached;

  const seen = new Set<string>();
  for (const rule of CONVERSION_RULES) {
    if (!rule.from.includes(from)) continue;
    for (const to of rule.to) {
      if (to !== from && canConvert(from, to)) seen.add(to);
    }
  }

  const result = FORMATS.filter((f) => seen.has(f.id));
  targetCache.set(from, result);
  return result;
}

/** Targets bucketed by category, for grouped `<optgroup>`-style menus. */
export function getTargetsByCategory(
  from: string,
): Map<FormatCategory, FormatDef[]> {
  const grouped = new Map<FormatCategory, FormatDef[]>();
  for (const format of getTargets(from)) {
    const bucket = grouped.get(format.category);
    if (bucket) bucket.push(format);
    else grouped.set(format.category, [format]);
  }
  return grouped;
}

/**
 * The best stand-in when a user asks for something we cannot do — used by the
 * "unsupported pair" message so it always suggests a real alternative instead
 * of dead-ending.
 */
export function suggestAlternative(
  from: string,
  to: string,
): FormatDef | undefined {
  const targets = getTargets(from);
  if (targets.length === 0) return undefined;

  const desired = getFormat(to);
  return (
    targets.find((f) => f.category === desired?.category) ??
    targets.find((f) => ["png", "pdf", "mp3", "mp4"].includes(f.id)) ??
    targets[0]
  );
}

/** Every supported pair. Drives the SEO page generator and the sitemap. */
export function allSupportedPairs(): Array<{ from: string; to: string }> {
  const pairs: Array<{ from: string; to: string }> = [];
  for (const source of FORMATS) {
    if (!source.decode) continue;
    for (const target of getTargets(source.id)) {
      pairs.push({ from: source.id, to: target.id });
    }
  }
  return pairs;
}
