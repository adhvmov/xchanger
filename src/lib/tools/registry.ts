import type { FormatDef, FormatCategory } from "@/lib/formats/catalog";

/**
 * Tools are operations on files, as opposed to format conversions.
 *
 * They need a separate axis from the conversion matrix because most of them
 * are *same-format*: compressing a JPEG produces a JPEG, stripping metadata
 * changes no pixels at all. `resolveEngine` deliberately returns undefined
 * when `from === to`, so none of these could ever route through it.
 *
 * Everything else is shared — tools run as ordinary queue jobs, through the
 * same scheduler, progress reporting, cancellation and download plumbing.
 */

export type ToolId =
  | "compress"
  | "strip-metadata"
  | "transform"
  | "watermark"
  | "remove-background"
  | "ocr"
  | "pdf-rotate"
  | "pdf-split"
  | "pdf-extract"
  | "pdf-compress"
  | "pdf-merge";

export interface ToolDef {
  id: ToolId;
  label: string;
  /** One line, shown under the tool in the picker. */
  description: string;
  /** Categories this tool can operate on. */
  categories: readonly FormatCategory[];
  /** Narrower than `categories` when only some formats qualify. */
  accepts?: (format: FormatDef) => boolean;
  /**
   * Tools needing a DOM (canvas, Image) or an engine that threads internally.
   * Everything else runs in the shared worker.
   */
  mainThread?: boolean;
  /** Combines several files into one, rather than acting per file. */
  multiInput?: boolean;
  /** Produces several outputs from one input. */
  multiOutput?: boolean;
  /** Appended to the output filename, before the extension. */
  suffix?: string;
}

export const TOOLS: readonly ToolDef[] = [
  {
    id: "compress",
    label: "Compress",
    description: "Shrink the file. Lossless keeps every pixel identical.",
    categories: ["image"],
    // Vector and container formats have nothing to re-encode.
    accepts: (format) => !["svg", "ico"].includes(format.id),
    mainThread: false,
    suffix: "-min",
  },
  {
    id: "strip-metadata",
    label: "Remove metadata",
    description: "Strip GPS location, camera details and timestamps.",
    categories: ["image"],
    accepts: (format) => ["jpg", "png", "webp", "tiff"].includes(format.id),
    mainThread: false,
    suffix: "-clean",
  },
  {
    id: "transform",
    label: "Rotate, flip or crop",
    description: "Rotate in 90° steps, mirror, or crop to a region.",
    categories: ["image"],
    accepts: (format) => format.id !== "svg",
    mainThread: true,
    suffix: "-edited",
  },
  {
    id: "watermark",
    label: "Add watermark",
    description: "Overlay text across the image.",
    categories: ["image"],
    accepts: (format) => format.id !== "svg",
    mainThread: true,
    suffix: "-watermarked",
  },
  {
    id: "remove-background",
    label: "Remove background",
    description: "Erase a solid or near-solid background to transparency.",
    categories: ["image"],
    accepts: (format) => format.id !== "svg",
    mainThread: true,
    suffix: "-nobg",
  },
  {
    id: "ocr",
    label: "Extract text (OCR)",
    description: "Read printed text out of an image or scanned PDF.",
    categories: ["image", "document"],
    accepts: (format) =>
      format.category === "image"
        ? format.id !== "svg"
        : format.id === "pdf",
    mainThread: true,
  },
  {
    id: "pdf-compress",
    label: "Compress PDF",
    description: "Re-encode pages at a lower resolution to shrink the file.",
    categories: ["document"],
    accepts: (format) => format.id === "pdf",
    mainThread: true,
    suffix: "-min",
  },
  {
    id: "pdf-rotate",
    label: "Rotate PDF",
    description: "Turn every page 90°, 180° or 270°.",
    categories: ["document"],
    accepts: (format) => format.id === "pdf",
    mainThread: false,
    suffix: "-rotated",
  },
  {
    id: "pdf-extract",
    label: "Extract pages",
    description: "Keep only a chosen page range.",
    categories: ["document"],
    accepts: (format) => format.id === "pdf",
    mainThread: false,
    suffix: "-pages",
  },
  {
    id: "pdf-split",
    label: "Split into pages",
    description: "Produce one PDF per page.",
    categories: ["document"],
    accepts: (format) => format.id === "pdf",
    mainThread: false,
    multiOutput: true,
  },
  {
    id: "pdf-merge",
    label: "Merge PDFs",
    description: "Combine every PDF in the queue into one.",
    categories: ["document"],
    accepts: (format) => format.id === "pdf",
    mainThread: false,
    multiInput: true,
  },
] as const;

const BY_ID = new Map(TOOLS.map((tool) => [tool.id, tool]));

export function getTool(id: string): ToolDef | undefined {
  return BY_ID.get(id as ToolId);
}

/** Tools that can operate on a given source format. */
export function toolsFor(format: FormatDef | undefined): ToolDef[] {
  if (!format || !format.decode) return [];
  return TOOLS.filter(
    (tool) =>
      tool.categories.includes(format.category) &&
      (tool.accepts?.(format) ?? true) &&
      // Merge is a queue-wide action, not a per-file target.
      !tool.multiInput,
  );
}

/**
 * Select values are namespaced so one dropdown can offer both conversions and
 * tools without their ids colliding (a "compress" tool vs. a hypothetical
 * "compress" format).
 */
export const TOOL_VALUE_PREFIX = "tool:";

export function toolValue(id: ToolId): string {
  return `${TOOL_VALUE_PREFIX}${id}`;
}

export function parseTarget(value: string):
  | { kind: "format"; id: string }
  | { kind: "tool"; id: ToolId } {
  if (value.startsWith(TOOL_VALUE_PREFIX)) {
    return { kind: "tool", id: value.slice(TOOL_VALUE_PREFIX.length) as ToolId };
  }
  return { kind: "format", id: value };
}
