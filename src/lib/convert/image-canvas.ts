import { ConvertError, mimeForFormat } from "./types";
import type { ConvertOptions } from "./types";

/**
 * The zero-WASM fast path for raster images.
 *
 * Runs inside a worker, so this is `OffscreenCanvas` rather than a DOM canvas:
 * decode is `createImageBitmap()` and encode is `convertToBlob()`, since
 * `toBlob()` simply does not exist off the main thread.
 */

export interface TargetSize {
  width: number;
  height: number;
}

/**
 * Resolves requested dimensions against the source, honouring aspect ratio.
 * Omitting both dimensions keeps the original size.
 */
export function resolveSize(
  sourceWidth: number,
  sourceHeight: number,
  options: ConvertOptions,
): TargetSize {
  const { width, height, keepAspect = true } = options;
  if (!width && !height) {
    return { width: sourceWidth, height: sourceHeight };
  }

  if (keepAspect) {
    const ratio = sourceWidth / sourceHeight;
    // Whichever dimension was given drives the other. When both are given,
    // fit inside the box so nothing is cropped or stretched.
    if (width && height) {
      const scale = Math.min(width / sourceWidth, height / sourceHeight);
      return {
        width: Math.max(1, Math.round(sourceWidth * scale)),
        height: Math.max(1, Math.round(sourceHeight * scale)),
      };
    }
    if (width) {
      return { width, height: Math.max(1, Math.round(width / ratio)) };
    }
    return { width: Math.max(1, Math.round(height! * ratio)), height: height! };
  }

  return {
    width: width ?? sourceWidth,
    height: height ?? sourceHeight,
  };
}

/** Formats with no alpha channel need an opaque backdrop, or they go black. */
const OPAQUE_TARGETS = new Set(["jpg", "bmp"]);

export async function convertWithCanvas(
  buffer: ArrayBuffer,
  sourceMime: string,
  target: string,
  options: ConvertOptions,
): Promise<{ buffer: ArrayBuffer; mime: string }> {
  const blob = new Blob([buffer], { type: sourceMime });

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new ConvertError(
      "The image could not be decoded — it may be damaged or in an unexpected format.",
      "decode-failed",
    );
  }

  try {
    const { width, height } = resolveSize(
      bitmap.width,
      bitmap.height,
      options,
    );
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ConvertError(
        "Could not create a drawing context.",
        "encode-failed",
      );
    }

    if (OPAQUE_TARGETS.has(target)) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);

    const mime = mimeForFormat(target);
    // convertToBlob takes 0-1; the UI speaks in percent.
    const quality =
      options.quality === undefined
        ? undefined
        : Math.min(1, Math.max(0.01, options.quality / 100));

    const out = await canvas.convertToBlob({ type: mime, quality });

    // A browser that cannot encode the requested type silently hands back a
    // PNG instead. Catching that here keeps us from writing a mislabelled file.
    if (out.type !== mime) {
      throw new ConvertError(
        `This browser cannot encode ${target.toUpperCase()} images.`,
        "encode-failed",
      );
    }

    return { buffer: await out.arrayBuffer(), mime };
  } finally {
    // ImageBitmaps hold full decoded frames; on a large batch, not closing
    // them is what pushes the tab into an out-of-memory crash.
    bitmap.close();
  }
}
