/**
 * The single source of truth for every format OmniConvert knows about.
 *
 * The important idea here is that `decode` and `encode` are tracked
 * *separately*. Conversion support is directional, not symmetric: we can read
 * an AVIF or an SVG but we cannot write one in a browser, and pretending
 * otherwise would surface targets that always fail. Everything downstream —
 * the target-format dropdown, the SEO matrix, the sitemap — is derived from
 * these two booleans, so an unsupported direction can never be offered.
 */

export type FormatCategory =
  | "image"
  | "document"
  | "spreadsheet"
  | "data"
  | "audio"
  | "video"
  | "archive";

export interface FormatDef {
  /** Stable slug. Also used verbatim in SEO URLs (/convert/heic-to-jpg/). */
  id: string;
  /** Human-facing name, e.g. "JPEG". */
  label: string;
  category: FormatCategory;
  /** Lowercase, dot-less. First entry is the canonical output extension. */
  extensions: string[];
  mime: string[];
  /** Can we read this format as a conversion *source*? */
  decode: boolean;
  /** Can we write this format as a conversion *target*? */
  encode: boolean;
  /** Shown in the UI when a user picks an unsupported direction. */
  note?: string;
}

export const FORMATS: readonly FormatDef[] = [
  // ---------------------------------------------------------------- images
  {
    id: "jpg",
    label: "JPEG",
    category: "image",
    extensions: ["jpg", "jpeg", "jpe"],
    mime: ["image/jpeg"],
    decode: true,
    encode: true,
  },
  {
    id: "png",
    label: "PNG",
    category: "image",
    extensions: ["png"],
    mime: ["image/png"],
    decode: true,
    encode: true,
  },
  {
    id: "webp",
    label: "WebP",
    category: "image",
    extensions: ["webp"],
    mime: ["image/webp"],
    decode: true,
    encode: true,
  },
  {
    id: "gif",
    label: "GIF",
    category: "image",
    extensions: ["gif"],
    mime: ["image/gif"],
    decode: true,
    encode: true,
  },
  {
    id: "bmp",
    label: "BMP",
    category: "image",
    extensions: ["bmp"],
    mime: ["image/bmp"],
    decode: true,
    encode: true,
  },
  {
    id: "tiff",
    label: "TIFF",
    category: "image",
    extensions: ["tiff", "tif"],
    mime: ["image/tiff"],
    decode: true,
    encode: true,
  },
  {
    id: "ico",
    label: "ICO",
    category: "image",
    extensions: ["ico"],
    mime: ["image/x-icon", "image/vnd.microsoft.icon"],
    decode: true,
    encode: true,
  },
  {
    id: "heic",
    label: "HEIC",
    category: "image",
    extensions: ["heic", "heif"],
    mime: ["image/heic", "image/heif"],
    decode: true,
    // No browser ships a HEIC encoder, and HEVC patent licensing keeps one
    // out of WASM builds too. Reading is the direction people actually want
    // (iPhone photos -> JPG), so this asymmetry costs nothing in practice.
    encode: false,
    note: "HEIC can be read but not written in the browser.",
  },
  {
    id: "avif",
    label: "AVIF",
    category: "image",
    extensions: ["avif"],
    mime: ["image/avif"],
    decode: true,
    // Chrome can *decode* AVIF via <img>, but canvas.toBlob('image/avif')
    // is unimplemented everywhere and magick-wasm ships without the AOM
    // encoder. Offered as a source only.
    encode: false,
    note: "AVIF can be read but not written in the browser.",
  },
  {
    id: "svg",
    label: "SVG",
    category: "image",
    extensions: ["svg"],
    mime: ["image/svg+xml"],
    decode: true,
    // Rasterising SVG is easy; going the other way is vectorisation, which is
    // a genuinely different (and lossy, heuristic) problem. Excluded honestly
    // rather than faked with an embedded bitmap.
    encode: false,
    note: "SVG can be rasterised, but tracing a bitmap back to vectors is out of scope.",
  },

  // ------------------------------------------------------------- documents
  {
    id: "pdf",
    label: "PDF",
    category: "document",
    extensions: ["pdf"],
    mime: ["application/pdf"],
    decode: true,
    encode: true,
  },
  {
    id: "docx",
    label: "DOCX",
    category: "document",
    extensions: ["docx"],
    mime: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    decode: true,
    // Writing a valid OOXML package is a large job with no good client-side
    // library; reading via mammoth is well supported.
    encode: false,
    note: "DOCX can be read but not generated.",
  },
  {
    id: "txt",
    label: "Plain text",
    category: "document",
    extensions: ["txt"],
    mime: ["text/plain"],
    decode: true,
    encode: true,
  },
  {
    id: "md",
    label: "Markdown",
    category: "document",
    extensions: ["md", "markdown"],
    mime: ["text/markdown"],
    decode: true,
    encode: true,
  },
  {
    id: "html",
    label: "HTML",
    category: "document",
    extensions: ["html", "htm"],
    mime: ["text/html"],
    decode: true,
    encode: true,
  },
  {
    id: "rtf",
    label: "RTF",
    category: "document",
    extensions: ["rtf"],
    mime: ["application/rtf", "text/rtf"],
    decode: true,
    encode: true,
    note: "RTF support is best-effort: formatting beyond basic styling may be lost.",
  },
  {
    id: "odt",
    label: "OpenDocument Text",
    category: "document",
    extensions: ["odt"],
    mime: ["application/vnd.oasis.opendocument.text"],
    decode: true,
    encode: false,
    note: "ODT can be read but not generated.",
  },
  {
    id: "pptx",
    label: "PowerPoint (PPTX)",
    category: "document",
    extensions: ["pptx"],
    mime: [
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
    decode: true,
    encode: false,
    note: "Slide text is extracted; slide layouts and graphics are not reproduced.",
  },
  {
    id: "odp",
    label: "OpenDocument Presentation",
    category: "document",
    extensions: ["odp"],
    mime: ["application/vnd.oasis.opendocument.presentation"],
    decode: true,
    encode: false,
    note: "Slide text is extracted; slide layouts and graphics are not reproduced.",
  },

  /*
   * The legacy binary Office formats.
   *
   * These are OLE2 compound documents, not zipped XML — a completely different
   * container with no viable client-side parser. They are listed with
   * `decode: false` on purpose: recognising the file and explaining exactly
   * what to do is far more useful than a generic "unsupported file" that
   * leaves the user guessing whether the app is broken.
   */
  {
    id: "doc",
    label: "Word 97-2003 (DOC)",
    category: "document",
    extensions: ["doc"],
    mime: ["application/msword"],
    decode: false,
    encode: false,
    note: "Legacy .doc is a binary format with no browser-based reader. Open it in Word or LibreOffice and save as .docx, which converts fully.",
  },
  {
    id: "ppt",
    label: "PowerPoint 97-2003 (PPT)",
    category: "document",
    extensions: ["ppt"],
    mime: ["application/vnd.ms-powerpoint"],
    decode: false,
    encode: false,
    note: "Legacy .ppt is a binary format with no browser-based reader. Open it in PowerPoint or LibreOffice and save as .pptx.",
  },

  // ---------------------------------------------------------- spreadsheets
  {
    id: "xlsx",
    label: "Excel (XLSX)",
    category: "spreadsheet",
    extensions: ["xlsx"],
    mime: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    decode: true,
    encode: true,
  },
  {
    id: "xls",
    label: "Excel 97-2003 (XLS)",
    category: "spreadsheet",
    extensions: ["xls"],
    mime: ["application/vnd.ms-excel"],
    decode: true,
    encode: true,
  },
  {
    id: "csv",
    label: "CSV",
    category: "spreadsheet",
    extensions: ["csv"],
    mime: ["text/csv"],
    decode: true,
    encode: true,
  },
  {
    id: "tsv",
    label: "TSV",
    category: "spreadsheet",
    extensions: ["tsv", "tab"],
    mime: ["text/tab-separated-values"],
    decode: true,
    encode: true,
  },
  {
    id: "ods",
    label: "OpenDocument Sheet",
    category: "spreadsheet",
    extensions: ["ods"],
    mime: ["application/vnd.oasis.opendocument.spreadsheet"],
    decode: true,
    encode: true,
  },

  // ----------------------------------------------------------------- data
  {
    id: "json",
    label: "JSON",
    category: "data",
    extensions: ["json"],
    mime: ["application/json"],
    decode: true,
    encode: true,
  },
  {
    id: "yaml",
    label: "YAML",
    category: "data",
    extensions: ["yaml", "yml"],
    mime: ["application/yaml", "text/yaml"],
    decode: true,
    encode: true,
  },
  {
    id: "xml",
    label: "XML",
    category: "data",
    extensions: ["xml"],
    mime: ["application/xml", "text/xml"],
    decode: true,
    encode: true,
  },
  {
    id: "toml",
    label: "TOML",
    category: "data",
    extensions: ["toml"],
    mime: ["application/toml"],
    decode: true,
    encode: true,
  },

  // ---------------------------------------------------------------- audio
  {
    id: "mp3",
    label: "MP3",
    category: "audio",
    extensions: ["mp3"],
    mime: ["audio/mpeg"],
    decode: true,
    encode: true,
  },
  {
    id: "wav",
    label: "WAV",
    category: "audio",
    extensions: ["wav"],
    mime: ["audio/wav", "audio/x-wav"],
    decode: true,
    encode: true,
  },
  {
    id: "ogg",
    label: "OGG Vorbis",
    category: "audio",
    extensions: ["ogg", "oga"],
    mime: ["audio/ogg"],
    decode: true,
    encode: true,
  },
  {
    id: "flac",
    label: "FLAC",
    category: "audio",
    extensions: ["flac"],
    mime: ["audio/flac"],
    decode: true,
    encode: true,
  },
  {
    id: "aac",
    label: "AAC",
    category: "audio",
    extensions: ["aac"],
    mime: ["audio/aac"],
    decode: true,
    encode: true,
  },
  {
    id: "m4a",
    label: "M4A",
    category: "audio",
    extensions: ["m4a"],
    mime: ["audio/mp4", "audio/x-m4a"],
    decode: true,
    encode: true,
  },
  {
    id: "opus",
    label: "Opus",
    category: "audio",
    extensions: ["opus"],
    mime: ["audio/opus"],
    decode: true,
    encode: true,
  },

  // ---------------------------------------------------------------- video
  {
    id: "mp4",
    label: "MP4",
    category: "video",
    extensions: ["mp4", "m4v"],
    mime: ["video/mp4"],
    decode: true,
    encode: true,
  },
  {
    id: "webm",
    label: "WebM",
    category: "video",
    extensions: ["webm"],
    mime: ["video/webm"],
    decode: true,
    encode: true,
  },
  {
    id: "mov",
    label: "QuickTime (MOV)",
    category: "video",
    extensions: ["mov", "qt"],
    mime: ["video/quicktime"],
    decode: true,
    encode: true,
  },
  {
    id: "avi",
    label: "AVI",
    category: "video",
    extensions: ["avi"],
    mime: ["video/x-msvideo"],
    decode: true,
    encode: true,
  },
  {
    id: "mkv",
    label: "Matroska (MKV)",
    category: "video",
    extensions: ["mkv"],
    mime: ["video/x-matroska"],
    decode: true,
    encode: true,
  },
  {
    id: "wmv",
    label: "Windows Media (WMV)",
    category: "video",
    extensions: ["wmv", "asf"],
    mime: ["video/x-ms-wmv", "video/x-ms-asf"],
    decode: true,
    // The ffmpeg build carries the wmv/vc1 decoders and the asf demuxer, but
    // no WMV *encoder* — and nobody wants to convert *to* WMV anyway.
    encode: false,
    note: "WMV can be read but not written; convert to MP4 instead.",
  },
  {
    id: "flv",
    label: "Flash Video (FLV)",
    category: "video",
    extensions: ["flv", "f4v"],
    mime: ["video/x-flv"],
    decode: true,
    encode: false,
    note: "FLV can be read but not written; convert to MP4 instead.",
  },
  {
    id: "mpeg",
    label: "MPEG",
    category: "video",
    extensions: ["mpeg", "mpg", "m2v"],
    mime: ["video/mpeg"],
    decode: true,
    encode: false,
    note: "MPEG can be read but not written; convert to MP4 instead.",
  },
  {
    id: "3gp",
    label: "3GP",
    category: "video",
    extensions: ["3gp", "3g2"],
    mime: ["video/3gpp"],
    decode: true,
    encode: false,
    note: "3GP can be read but not written; convert to MP4 instead.",
  },
  {
    id: "wma",
    label: "Windows Media Audio",
    category: "audio",
    extensions: ["wma"],
    mime: ["audio/x-ms-wma"],
    decode: true,
    encode: false,
    note: "WMA can be read but not written; convert to MP3 instead.",
  },

  // -------------------------------------------------------------- archives
  {
    id: "zip",
    label: "ZIP",
    category: "archive",
    extensions: ["zip"],
    mime: ["application/zip"],
    decode: true,
    encode: true,
  },
  {
    id: "tar",
    label: "TAR",
    category: "archive",
    extensions: ["tar"],
    mime: ["application/x-tar"],
    decode: true,
    encode: true,
  },
  {
    id: "gz",
    label: "Gzip",
    category: "archive",
    extensions: ["gz", "tgz"],
    mime: ["application/gzip", "application/x-gzip"],
    decode: true,
    encode: true,
  },
] as const;

const BY_ID = new Map(FORMATS.map((f) => [f.id, f]));

/** Extensions and MIME types both map many-to-one onto a format. */
const BY_EXTENSION = new Map<string, FormatDef>();
const BY_MIME = new Map<string, FormatDef>();
for (const format of FORMATS) {
  for (const ext of format.extensions) {
    // First format to claim an extension wins, which is why the canonical
    // owner is listed before any format that merely accepts the alias.
    if (!BY_EXTENSION.has(ext)) BY_EXTENSION.set(ext, format);
  }
  for (const mime of format.mime) {
    if (!BY_MIME.has(mime)) BY_MIME.set(mime, format);
  }
}

export function getFormat(id: string): FormatDef | undefined {
  return BY_ID.get(id.toLowerCase());
}

export function getFormatByExtension(ext: string): FormatDef | undefined {
  return BY_EXTENSION.get(ext.toLowerCase().replace(/^\./, ""));
}

export function getFormatByMime(mime: string): FormatDef | undefined {
  return BY_MIME.get(mime.toLowerCase().split(";")[0].trim());
}

export function formatsInCategory(category: FormatCategory): FormatDef[] {
  return FORMATS.filter((f) => f.category === category);
}

/** Formats that may appear as a conversion target. */
export function encodableFormats(): FormatDef[] {
  return FORMATS.filter((f) => f.encode);
}

export const CATEGORY_LABELS: Record<FormatCategory, string> = {
  image: "Images",
  document: "Documents",
  spreadsheet: "Spreadsheets",
  data: "Data",
  audio: "Audio",
  video: "Video",
  archive: "Archives",
};

/** Order used everywhere categories are listed, most-used first. */
export const CATEGORY_ORDER: readonly FormatCategory[] = [
  "image",
  "document",
  "spreadsheet",
  "data",
  "audio",
  "video",
  "archive",
] as const;
