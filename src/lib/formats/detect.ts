import {
  getFormatByExtension,
  getFormatByMime,
  type FormatDef,
} from "./catalog";

/**
 * Works out what a file actually is.
 *
 * Extensions lie — renamed files, `.jpg` that are really PNGs, iPhone `.heic`
 * served as `image/jpeg` — so magic bytes win wherever they disagree. Sniffing
 * only needs the head of the file, so we never read a multi-gigabyte video
 * into memory just to identify it.
 */

const SNIFF_BYTES = 4100;

/** Formats magic-byte sniffing can't distinguish, where the extension decides. */
const TEXT_FORMATS = new Set([
  "txt",
  "md",
  "html",
  "csv",
  "tsv",
  "json",
  "yaml",
  "xml",
  "toml",
  "svg",
  "rtf",
]);

export interface DetectionResult {
  format: FormatDef | undefined;
  /** How we worked it out — surfaced in the UI when it contradicts the name. */
  source: "magic" | "extension" | "mime" | "unknown";
}

export async function detectFormat(file: File): Promise<DetectionResult> {
  const byExtension = getFormatByExtension(
    file.name.slice(file.name.lastIndexOf(".") + 1),
  );

  // Text-based formats have no reliable signature (a .json and a .yaml are
  // both just UTF-8), so the extension is genuinely the best evidence.
  if (byExtension && TEXT_FORMATS.has(byExtension.id)) {
    return { format: byExtension, source: "extension" };
  }

  try {
    const { fileTypeFromBuffer } = await import("file-type");
    const head = await file.slice(0, SNIFF_BYTES).arrayBuffer();
    const sniffed = await fileTypeFromBuffer(new Uint8Array(head));

    if (sniffed) {
      const byMagic =
        getFormatByExtension(sniffed.ext) ?? getFormatByMime(sniffed.mime);
      if (byMagic) return { format: byMagic, source: "magic" };
    }
  } catch {
    // Sniffing is an optimisation, never a hard requirement — fall through
    // to the name-based guess rather than rejecting the file.
  }

  if (byExtension) return { format: byExtension, source: "extension" };

  const byMime = file.type ? getFormatByMime(file.type) : undefined;
  if (byMime) return { format: byMime, source: "mime" };

  return { format: undefined, source: "unknown" };
}
