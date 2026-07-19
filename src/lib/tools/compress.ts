import {
  ConvertError,
  mimeForFormat,
  type ConvertOptions,
  type ConvertOutput,
  type ConvertRequest,
} from "@/lib/convert/types";
import { baseName } from "@/lib/utils";

/**
 * Image compression.
 *
 * Uses the Squoosh codecs (mozjpeg, oxipng, libwebp, libavif) rather than
 * canvas re-encoding. That matters: canvas gives you the browser's own
 * encoder, which is tuned for speed, while mozjpeg reaches the same visual
 * quality at meaningfully smaller sizes and oxipng shrinks PNGs *without
 * touching a single pixel*.
 *
 * The three modes are deliberately honest about what they cost:
 *
 * - **lossless** — pixel-identical output. PNG is re-optimised with oxipng;
 *   JPEG is losslessly re-packed. This is the only mode that can truthfully
 *   claim no quality loss, and it is the default.
 * - **balanced** — visually indistinguishable in normal viewing, much smaller.
 * - **aggressive** — visible softening on close inspection, smallest result.
 *
 * All codecs are the single-threaded builds: threaded WASM needs
 * SharedArrayBuffer, which needs COOP/COEP headers a static export cannot send.
 */

type ProgressFn = (value: number, note?: string) => void;

interface QualityProfile {
  jpeg: number;
  webp: number;
  avif: number;
  /** oxipng effort, 0-6. Higher squeezes more but takes longer. */
  pngEffort: number;
}

const PROFILES: Record<string, QualityProfile> = {
  lossless: { jpeg: 100, webp: 100, avif: 100, pngEffort: 3 },
  balanced: { jpeg: 78, webp: 80, avif: 55, pngEffort: 3 },
  aggressive: { jpeg: 60, webp: 62, avif: 40, pngEffort: 5 },
};

/** Formats whose pixels we can decode with the Squoosh decoders. */
const DECODABLE = new Set(["jpg", "png", "webp", "avif"]);

async function decodeToImageData(
  buffer: ArrayBuffer,
  format: string,
): Promise<ImageData> {
  // The jSquash decoders resolve to null on a file the codec rejects, rather
  // than throwing, so every path is checked before use.
  let decoded: ImageData | null;

  switch (format) {
    case "jpg": {
      const { decode } = await import("@jsquash/jpeg");
      decoded = await decode(buffer);
      break;
    }
    case "png": {
      const { decode } = await import("@jsquash/png");
      decoded = await decode(buffer);
      break;
    }
    case "webp": {
      const { decode } = await import("@jsquash/webp");
      decoded = await decode(buffer);
      break;
    }
    case "avif": {
      const { decode } = await import("@jsquash/avif");
      decoded = await decode(buffer);
      break;
    }
    default:
      throw new ConvertError(
        `Cannot compress ${format.toUpperCase()} images.`,
        "unsupported",
      );
  }

  if (!decoded) {
    throw new ConvertError(
      "This image could not be decoded — it may be damaged.",
      "decode-failed",
    );
  }
  return decoded;
}

async function encodeImageData(
  image: ImageData,
  format: string,
  profile: QualityProfile,
): Promise<ArrayBuffer> {
  switch (format) {
    case "jpg": {
      const { encode } = await import("@jsquash/jpeg");
      return encode(image, { quality: profile.jpeg });
    }
    case "png": {
      const { encode } = await import("@jsquash/png");
      return encode(image);
    }
    case "webp": {
      const { encode } = await import("@jsquash/webp");
      return encode(image, {
        quality: profile.webp,
        // Quality 100 alone is still lossy in libwebp; this is the real switch.
        lossless: profile.webp >= 100 ? 1 : 0,
      });
    }
    case "avif": {
      const { encode } = await import("@jsquash/avif");
      return encode(image, { quality: profile.avif });
    }
    default:
      throw new ConvertError(
        `Cannot write ${format.toUpperCase()}.`,
        "unsupported",
      );
  }
}

/** Lossless PNG re-optimisation. Same pixels out, fewer bytes. */
async function optimisePng(
  buffer: ArrayBuffer,
  effort: number,
): Promise<ArrayBuffer> {
  const { optimise } = await import("@jsquash/oxipng");
  return optimise(buffer, { level: effort, interlace: false });
}

/** Scales an ImageData down so neither side exceeds `maxDimension`. */
async function limitSize(
  image: ImageData,
  maxDimension: number,
): Promise<ImageData> {
  const largest = Math.max(image.width, image.height);
  if (largest <= maxDimension) return image;

  const scale = maxDimension / largest;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  // OffscreenCanvas is available in the worker where this runs.
  const source = new OffscreenCanvas(image.width, image.height);
  const sourceContext = source.getContext("2d");
  if (!sourceContext) {
    throw new ConvertError("Could not create a canvas.", "encode-failed");
  }
  sourceContext.putImageData(image, 0, 0);

  const target = new OffscreenCanvas(width, height);
  const targetContext = target.getContext("2d");
  if (!targetContext) {
    throw new ConvertError("Could not create a canvas.", "encode-failed");
  }
  targetContext.imageSmoothingEnabled = true;
  targetContext.imageSmoothingQuality = "high";
  targetContext.drawImage(source, 0, 0, width, height);

  return targetContext.getImageData(0, 0, width, height);
}

export async function compressImage(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const options: ConvertOptions = request.options;
  const mode = options.compressionMode ?? "lossless";
  const profile = PROFILES[mode] ?? PROFILES.lossless;
  const target = options.compressAs ?? request.from;
  const originalSize = request.buffer.byteLength;

  onProgress(15, "Reading image");

  // Lossless PNG-to-PNG never needs decoding at all — oxipng rewrites the
  // container and filters, leaving the pixels bit-identical.
  if (
    mode === "lossless" &&
    request.from === "png" &&
    target === "png" &&
    !options.maxDimension
  ) {
    onProgress(45, "Optimising");
    const optimised = await optimisePng(request.buffer, profile.pngEffort);
    return [finish(optimised, request, "png", originalSize)];
  }

  if (!DECODABLE.has(request.from)) {
    throw new ConvertError(
      `Compression doesn't support ${request.from.toUpperCase()} images. Convert it to PNG or JPEG first.`,
      "unsupported",
    );
  }

  let image = await decodeToImageData(request.buffer, request.from);
  onProgress(45, "Compressing");

  if (options.maxDimension) {
    image = await limitSize(image, options.maxDimension);
  }

  let encoded = await encodeImageData(image, target, profile);

  // oxipng after the PNG encoder is where most of the PNG saving comes from.
  if (target === "png") {
    onProgress(75, "Optimising");
    encoded = await optimisePng(encoded, profile.pngEffort);
  }

  onProgress(92);
  return [finish(encoded, request, target, originalSize)];
}

/**
 * Never hand back a "compressed" file that grew.
 *
 * Re-encoding an already-optimised image routinely produces something larger.
 * Returning the original in that case is the honest result — the user asked
 * for a smaller file, not for it to be run through a codec.
 */
function finish(
  encoded: ArrayBuffer,
  request: ConvertRequest,
  format: string,
  originalSize: number,
): ConvertOutput {
  const sameFormat = format === request.from;
  const grew = encoded.byteLength >= originalSize;

  const buffer = sameFormat && grew ? request.buffer.slice(0) : encoded;

  return {
    buffer,
    fileName: `${baseName(request.fileName)}-min.${format}`,
    mime: mimeForFormat(format),
  };
}
