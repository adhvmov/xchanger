/** Shared vocabulary between the main thread and every conversion worker. */

export interface ConvertOptions {
  /** 1-100. Applies to lossy encoders (JPEG, WebP, audio/video bitrate hints). */
  quality?: number;
  /** Target pixel dimensions. Either may be omitted when keepAspect is set. */
  width?: number;
  height?: number;
  keepAspect?: boolean;
  /** Audio/video. */
  bitrateKbps?: number;
  sampleRateHz?: number;
  /** Seconds. Undefined means "from the start" / "to the end". */
  trimStart?: number;
  trimEnd?: number;
  /** PDF: 1-based, inclusive; undefined means every page. */
  pageFrom?: number;
  pageTo?: number;
}

export interface ConvertRequest {
  jobId: string;
  /** The source bytes. Sent as an ArrayBuffer so it can be transferred. */
  buffer: ArrayBuffer;
  fileName: string;
  from: string;
  to: string;
  options: ConvertOptions;
}

/**
 * A job can legitimately produce several files — a 10-page PDF rasterised to
 * PNG is ten images — so results are always a list, even when it has one entry.
 */
export interface ConvertOutput {
  buffer: ArrayBuffer;
  fileName: string;
  mime: string;
}

export type WorkerRequest =
  | { kind: "convert"; request: ConvertRequest }
  | { kind: "cancel"; jobId: string };

export type WorkerResponse =
  | { kind: "progress"; jobId: string; value: number; note?: string }
  | { kind: "done"; jobId: string; outputs: ConvertOutput[] }
  | { kind: "error"; jobId: string; message: string; code: ConvertErrorCode };

export type ConvertErrorCode =
  | "unsupported"
  | "decode-failed"
  | "encode-failed"
  | "engine-load-failed"
  | "cancelled"
  | "out-of-memory"
  | "unknown";

/**
 * Errors that carry a code so the UI can show specific, actionable copy
 * instead of dumping a stack trace at the user.
 */
export class ConvertError extends Error {
  constructor(
    message: string,
    readonly code: ConvertErrorCode = "unknown",
  ) {
    super(message);
    this.name = "ConvertError";
  }
}

/** Canonical MIME for a target format, used when building output blobs. */
export function mimeForFormat(formatId: string): string {
  const map: Record<string, string> = {
    jpg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
    tiff: "image/tiff",
    ico: "image/x-icon",
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    html: "text/html",
    rtf: "application/rtf",
    json: "application/json",
    yaml: "application/yaml",
    xml: "application/xml",
    toml: "application/toml",
    csv: "text/csv",
    tsv: "text/tab-separated-values",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    xls: "application/vnd.ms-excel",
    ods: "application/vnd.oasis.opendocument.spreadsheet",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    flac: "audio/flac",
    aac: "audio/aac",
    m4a: "audio/mp4",
    opus: "audio/opus",
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    avi: "video/x-msvideo",
    mkv: "video/x-matroska",
    zip: "application/zip",
    tar: "application/x-tar",
    gz: "application/gzip",
  };
  return map[formatId] ?? "application/octet-stream";
}
