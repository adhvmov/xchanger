import {
  ImageMagick,
  MagickFormat,
  initializeImageMagick,
  type IMagickImage,
} from "@imagemagick/magick-wasm";

import { resolveSize } from "./image-canvas";
import { ConvertError, mimeForFormat, type ConvertOptions } from "./types";

/**
 * ImageMagick handles everything the canvas fast path cannot: TIFF, ICO, SVG
 * rasterisation, and any target beyond PNG/JPEG/WebP.
 *
 * The WASM binary is self-hosted from /wasm/ rather than pulled from a CDN.
 * That is a privacy requirement (no third party learns what you convert), and
 * it is also what lets the service worker precache the engine for offline use.
 */

let initPromise: Promise<void> | undefined;

/** Initialised once per worker; repeat calls await the same promise. */
function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const response = await fetch("/wasm/magick.wasm");
      if (!response.ok) {
        throw new ConvertError(
          "Could not load the image engine.",
          "engine-load-failed",
        );
      }
      await initializeImageMagick(await response.arrayBuffer());
    })().catch((error: unknown) => {
      // Don't cache a rejected promise, or a transient network blip would
      // permanently disable the engine for the rest of the session.
      initPromise = undefined;
      throw error;
    });
  }
  return initPromise;
}

const FORMAT_MAP: Record<string, MagickFormat> = {
  png: MagickFormat.Png,
  jpg: MagickFormat.Jpeg,
  webp: MagickFormat.WebP,
  gif: MagickFormat.Gif,
  bmp: MagickFormat.Bmp,
  tiff: MagickFormat.Tiff,
  ico: MagickFormat.Ico,
  svg: MagickFormat.Svg,
  avif: MagickFormat.Avif,
  heic: MagickFormat.Heic,
};

/** ICO is a container of small icons; anything larger is invalid. */
const ICO_MAX_DIMENSION = 256;

export async function convertWithMagick(
  buffer: ArrayBuffer,
  from: string,
  to: string,
  options: ConvertOptions,
): Promise<{ buffer: ArrayBuffer; mime: string }> {
  await ensureInitialized();

  const targetFormat = FORMAT_MAP[to];
  if (!targetFormat) {
    throw new ConvertError(
      `${to.toUpperCase()} is not a supported image output.`,
      "unsupported",
    );
  }

  return new Promise((resolve, reject) => {
    try {
      ImageMagick.read(new Uint8Array(buffer), (image: IMagickImage) => {
        let { width, height } = resolveSize(image.width, image.height, options);

        if (to === "ico") {
          const scale = Math.min(
            1,
            ICO_MAX_DIMENSION / Math.max(width, height),
          );
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }

        if (width !== image.width || height !== image.height) {
          image.resize(width, height);
        }

        if (options.quality !== undefined) {
          image.quality = Math.min(100, Math.max(1, options.quality));
        }

        // JPEG and BMP have no alpha channel; without flattening, transparent
        // regions come out as noise rather than white.
        if (to === "jpg" || to === "bmp") {
          image.alpha(4 /* AlphaOption.Remove */);
        }

        image.write(targetFormat, (data: Uint8Array) => {
          // `data` is a view onto WASM heap memory that is freed as soon as
          // this callback returns, so it must be copied out, not referenced.
          const copy = new Uint8Array(data.length);
          copy.set(data);
          resolve({ buffer: copy.buffer, mime: mimeForFormat(to) });
        });
      });
    } catch (error: unknown) {
      const detail =
        error instanceof Error ? error.message : "Image conversion failed.";
      reject(
        new ConvertError(
          `Could not convert this ${from.toUpperCase()} image: ${detail}`,
          "decode-failed",
        ),
      );
    }
  });
}
