import { resolveSize } from "./image-canvas";
import {
  ConvertError,
  mimeForFormat,
  type ConvertOptions,
  type ConvertOutput,
  type ConvertRequest,
} from "./types";
import { baseName } from "@/lib/utils";

/**
 * Decodes formats the WASM image engine cannot read, using the browser itself.
 *
 * ImageMagick's `supportedFormats` *claims* SVG and ICO support, but the WASM
 * build has neither decoder: SVG is delegated to an external `inkscape` binary
 * that obviously does not exist, and ICO fails with
 * "NoDecodeDelegateForThisImageFormat". Both errors only appear at runtime, on
 * a real file — the capability list lies.
 *
 * Every browser, however, decodes both natively in an `<img>`. So these sources
 * are rasterised here and only then handed on. This has to run on the main
 * thread: `Image` does not exist in a worker, and `createImageBitmap` is
 * unreliable for SVG outside Chrome.
 *
 * Note that *encoding* ICO works fine in ImageMagick — only decoding is broken —
 * so png → ico still takes the normal path.
 */

type ProgressFn = (value: number, note?: string) => void;

/** Canvas can only encode these; anything else is finished by ImageMagick. */
const CANVAS_ENCODABLE = new Set(["png", "jpg", "webp"]);

/** Vector sources have no inherent pixel size, so one has to be chosen. */
const DEFAULT_VECTOR_WIDTH = 1024;

/** Targets with no alpha channel need an opaque backdrop or they go black. */
const OPAQUE_TARGETS = new Set(["jpg", "bmp"]);

interface SvgDimensions {
  width: number;
  height: number;
}

/**
 * Works out how large to rasterise an SVG.
 *
 * An SVG may declare width/height, only a viewBox, or neither. Without an
 * explicit size the browser falls back to 300x150, which produces a blurry
 * thumbnail of what is meant to be a scalable graphic.
 */
function readSvgSize(source: string): SvgDimensions {
  // Only the root <svg> tag's attributes count. Searching the whole document
  // would happily match the first <rect width="…">, which is a shape's size,
  // not the canvas — and would rasterise the whole graphic at that scale.
  const root = source.match(/<svg\b[^>]*>/i)?.[0] ?? "";

  const widthAttr = root.match(/\bwidth\s*=\s*["']([\d.]+)(px)?["']/i);
  const heightAttr = root.match(/\bheight\s*=\s*["']([\d.]+)(px)?["']/i);

  if (widthAttr && heightAttr) {
    return { width: Number(widthAttr[1]), height: Number(heightAttr[1]) };
  }

  const viewBox = root.match(
    /\bviewBox\s*=\s*["']\s*[-\d.]+[,\s]+[-\d.]+[,\s]+([\d.]+)[,\s]+([\d.]+)/i,
  );
  if (viewBox) {
    // A viewBox gives proportions but no resolution, so pick one large enough
    // that the result still looks sharp.
    const ratio = Number(viewBox[2]) / Number(viewBox[1]);
    return {
      width: DEFAULT_VECTOR_WIDTH,
      height: Math.max(1, Math.round(DEFAULT_VECTOR_WIDTH * ratio)),
    };
  }

  return { width: DEFAULT_VECTOR_WIDTH, height: DEFAULT_VECTOR_WIDTH };
}

/**
 * Gives an SVG explicit pixel dimensions.
 *
 * Without them the browser rasterises at its 300x150 default regardless of how
 * large the destination canvas is, so the output is upscaled and soft.
 */
function sizeSvgMarkup(source: string, size: SvgDimensions): string {
  return source.replace(
    /<svg\b([^>]*)>/i,
    (_match, attrs: string) =>
      `<svg${attrs
        .replace(/\swidth\s*=\s*["'][^"']*["']/gi, "")
        .replace(/\sheight\s*=\s*["'][^"']*["']/gi, "")} width="${size.width}" height="${size.height}">`,
  );
}

/** Loads bytes into an <img>, which is what actually decodes SVG and ICO. */
function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new ConvertError(
          "This image could not be decoded — it may be damaged.",
          "decode-failed",
        ),
      );
    };

    image.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new ConvertError("Encoding failed.", "encode-failed")),
      mime,
      quality,
    );
  });
}

export async function convertRasterSource(
  request: ConvertRequest,
  onProgress: ProgressFn,
  signal?: AbortSignal,
): Promise<ConvertOutput[]> {
  const { from, to, options, buffer, fileName } = request;
  onProgress(15, "Decoding image");

  let blob: Blob;
  let intrinsic: SvgDimensions | undefined;

  if (from === "svg") {
    const source = new TextDecoder().decode(buffer);
    const declared = readSvgSize(source);
    // Honour an explicit resize request; otherwise rasterise at the SVG's own
    // size, or the vector default when it declares none.
    intrinsic = resolveSize(declared.width, declared.height, options);
    blob = new Blob([sizeSvgMarkup(source, intrinsic)], {
      type: "image/svg+xml",
    });
  } else {
    blob = new Blob([buffer], { type: mimeForFormat(from) });
  }

  const image = await loadImage(blob);

  if (signal?.aborted) {
    throw new ConvertError("Conversion cancelled.", "cancelled");
  }
  onProgress(50);

  const sourceWidth = intrinsic?.width || image.naturalWidth || image.width;
  const sourceHeight = intrinsic?.height || image.naturalHeight || image.height;

  if (!sourceWidth || !sourceHeight) {
    throw new ConvertError(
      "This image has no readable dimensions.",
      "decode-failed",
    );
  }

  const { width, height } = intrinsic
    ? intrinsic
    : resolveSize(sourceWidth, sourceHeight, options);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new ConvertError("Could not create a canvas.", "encode-failed");
  }

  if (OPAQUE_TARGETS.has(to)) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);

  onProgress(70);

  const quality =
    options.quality === undefined
      ? undefined
      : Math.min(1, Math.max(0.01, options.quality / 100));

  try {
    // Canvas can finish the job directly for the common targets.
    if (CANVAS_ENCODABLE.has(to)) {
      const encoded = await canvasToBlob(canvas, mimeForFormat(to), quality);
      return [
        {
          buffer: await encoded.arrayBuffer(),
          fileName: `${baseName(fileName)}.${to}`,
          mime: mimeForFormat(to),
        },
      ];
    }

    // Otherwise hand the decoded pixels to ImageMagick as PNG, which it reads
    // perfectly well — it was only the original format it could not open.
    onProgress(80, "Encoding");
    const png = await canvasToBlob(canvas, "image/png");
    const { convertWithMagick } = await import("./image-magick");
    const result = await convertWithMagick(
      await png.arrayBuffer(),
      "png",
      to,
      // Resizing already happened on the canvas; passing it again would
      // shrink the image twice.
      stripSizing(options),
    );

    return [
      {
        buffer: result.buffer,
        fileName: `${baseName(fileName)}.${to}`,
        mime: result.mime,
      },
    ];
  } finally {
    // Release the backing bitmap immediately rather than waiting for GC.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Drops the resize request before handing off to ImageMagick.
 *
 * The canvas has already been drawn at the target size, so passing the
 * dimensions on would scale the image a second time.
 */
function stripSizing(options: ConvertOptions): ConvertOptions {
  const forwarded: ConvertOptions = { ...options };
  delete forwarded.width;
  delete forwarded.height;
  return forwarded;
}
