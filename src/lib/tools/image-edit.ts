import {
  ConvertError,
  mimeForFormat,
  type ConvertOptions,
  type ConvertOutput,
  type ConvertRequest,
} from "@/lib/convert/types";
import { baseName } from "@/lib/utils";

/**
 * Canvas-based image editing: rotate, flip, crop, watermark and background
 * removal.
 *
 * These run on the main thread because background removal and watermarking
 * both need to read pixels back, and because `Image` decodes every format the
 * browser knows — including the ones ImageMagick's WASM build cannot.
 */

type ProgressFn = (value: number, note?: string) => void;

/** Formats canvas can hand back; anything else falls back to PNG. */
const CANVAS_ENCODABLE = new Set(["png", "jpg", "webp"]);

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
        new ConvertError("This image could not be decoded.", "decode-failed"),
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

/** Decides the output format: keep the source unless canvas cannot write it. */
function outputFormat(from: string, needsAlpha: boolean): string {
  if (needsAlpha) return "png";
  return CANVAS_ENCODABLE.has(from) ? from : "png";
}

async function finish(
  canvas: HTMLCanvasElement,
  request: ConvertRequest,
  format: string,
  suffix: string,
): Promise<ConvertOutput[]> {
  const quality =
    request.options.quality === undefined
      ? undefined
      : Math.min(1, Math.max(0.01, request.options.quality / 100));

  const blob = await canvasToBlob(canvas, mimeForFormat(format), quality);
  const buffer = await blob.arrayBuffer();

  canvas.width = 0;
  canvas.height = 0;

  return [
    {
      buffer,
      fileName: `${baseName(request.fileName)}${suffix}.${format}`,
      mime: mimeForFormat(format),
    },
  ];
}

// ------------------------------------------------------------- transform

export async function transformImage(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const options: ConvertOptions = request.options;
  const image = await loadImage(
    new Blob([request.buffer], { type: mimeForFormat(request.from) }),
  );
  onProgress(40);

  // Crop is stored as fractions so it stays correct whatever the pixel size.
  const crop = options.crop;
  const sourceX = crop ? Math.round(crop.x * image.naturalWidth) : 0;
  const sourceY = crop ? Math.round(crop.y * image.naturalHeight) : 0;
  const sourceWidth = crop
    ? Math.max(1, Math.round(crop.width * image.naturalWidth))
    : image.naturalWidth;
  const sourceHeight = crop
    ? Math.max(1, Math.round(crop.height * image.naturalHeight))
    : image.naturalHeight;

  const rotate = ((options.rotate ?? 0) % 360) as 0 | 90 | 180 | 270;
  const swapAxes = rotate === 90 || rotate === 270;

  const canvas = document.createElement("canvas");
  canvas.width = swapAxes ? sourceHeight : sourceWidth;
  canvas.height = swapAxes ? sourceWidth : sourceHeight;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new ConvertError("Could not create a canvas.", "encode-failed");
  }

  // JPEG has no alpha, so rotation would otherwise expose black corners.
  const format = outputFormat(request.from, false);
  if (format === "jpg") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((rotate * Math.PI) / 180);
  context.scale(options.flipHorizontal ? -1 : 1, options.flipVertical ? -1 : 1);
  context.drawImage(
    image,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    -sourceWidth / 2,
    -sourceHeight / 2,
    sourceWidth,
    sourceHeight,
  );
  context.restore();

  onProgress(80);
  return finish(canvas, request, format, "-edited");
}

// ------------------------------------------------------------- watermark

const WATERMARK_POSITIONS = {
  center: [0.5, 0.5],
  "top-left": [0.08, 0.1],
  "top-right": [0.92, 0.1],
  "bottom-left": [0.08, 0.92],
  "bottom-right": [0.92, 0.92],
} as const;

export async function watermarkImage(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const options: ConvertOptions = request.options;
  const text = options.watermarkText?.trim();
  if (!text) {
    throw new ConvertError(
      "Enter the watermark text first.",
      "unsupported",
    );
  }

  const image = await loadImage(
    new Blob([request.buffer], { type: mimeForFormat(request.from) }),
  );
  onProgress(40);

  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new ConvertError("Could not create a canvas.", "encode-failed");
  }

  context.drawImage(image, 0, 0);

  // Size relative to the image, so the same settings look right on a thumbnail
  // and on a 6000px photo.
  const scale = (options.watermarkSize ?? 6) / 100;
  const fontSize = Math.max(12, Math.round(canvas.width * scale));
  context.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  context.fillStyle = options.watermarkColor ?? "#ffffff";
  context.globalAlpha = Math.min(1, Math.max(0.02, (options.watermarkOpacity ?? 35) / 100));
  context.textBaseline = "middle";

  // A soft shadow keeps light text readable over a light photo.
  context.shadowColor = "rgba(0,0,0,0.45)";
  context.shadowBlur = Math.max(2, fontSize * 0.08);

  const position = options.watermarkPosition ?? "bottom-right";

  if (position === "tile") {
    const metrics = context.measureText(text);
    const stepX = metrics.width + fontSize * 2;
    const stepY = fontSize * 3;

    context.save();
    context.rotate((-30 * Math.PI) / 180);
    // The rotated grid must over-cover the canvas, hence the generous bounds.
    for (let y = -canvas.height; y < canvas.height * 2; y += stepY) {
      for (let x = -canvas.width; x < canvas.width * 2; x += stepX) {
        context.fillText(text, x, y);
      }
    }
    context.restore();
  } else {
    const [fx, fy] = WATERMARK_POSITIONS[position] ?? WATERMARK_POSITIONS.center;
    context.textAlign = fx > 0.6 ? "right" : fx < 0.4 ? "left" : "center";
    context.fillText(text, canvas.width * fx, canvas.height * fy);
  }

  onProgress(80);
  return finish(canvas, request, outputFormat(request.from, false), "-watermarked");
}

// ----------------------------------------------------- background removal

/**
 * Removes a solid or near-solid background by flood-filling inwards from the
 * edges.
 *
 * This is deliberately the algorithmic approach rather than a segmentation
 * model: it is instant, needs no multi-megabyte download, and handles the case
 * people overwhelmingly want — product shots, logos and screenshots on a plain
 * backdrop. Starting from the border rather than matching colour globally is
 * what keeps a white shirt in the middle of the photo from being erased along
 * with a white background.
 */
export async function removeBackground(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const options: ConvertOptions = request.options;
  const image = await loadImage(
    new Blob([request.buffer], { type: mimeForFormat(request.from) }),
  );
  onProgress(30);

  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new ConvertError("Could not create a canvas.", "encode-failed");
  }
  context.drawImage(image, 0, 0);

  const { width, height } = canvas;
  const frame = context.getImageData(0, 0, width, height);
  const pixels = frame.data;

  // Tolerance is squared once here rather than per comparison.
  const tolerance = options.backgroundTolerance ?? 32;
  const threshold = tolerance * tolerance * 3;

  // Seed from the four corners; averaging them tolerates a subtle gradient.
  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + width - 1) * 4,
  ];
  const seed = [0, 0, 0];
  for (const corner of corners) {
    seed[0] += pixels[corner];
    seed[1] += pixels[corner + 1];
    seed[2] += pixels[corner + 2];
  }
  seed[0] /= corners.length;
  seed[1] /= corners.length;
  seed[2] /= corners.length;

  const matchesBackground = (index: number): boolean => {
    const dr = pixels[index] - seed[0];
    const dg = pixels[index + 1] - seed[1];
    const db = pixels[index + 2] - seed[2];
    return dr * dr + dg * dg + db * db <= threshold;
  };

  // Iterative flood fill with an explicit stack — recursion would blow the
  // call stack on any real photograph.
  const visited = new Uint8Array(width * height);
  const stack: number[] = [];

  for (let x = 0; x < width; x += 1) {
    stack.push(x, x + (height - 1) * width);
  }
  for (let y = 0; y < height; y += 1) {
    stack.push(y * width, y * width + width - 1);
  }

  onProgress(55, "Separating background");

  while (stack.length > 0) {
    const pixel = stack.pop()!;
    if (visited[pixel]) continue;

    const index = pixel * 4;
    if (!matchesBackground(index)) continue;

    visited[pixel] = 1;
    pixels[index + 3] = 0;

    const x = pixel % width;
    const y = (pixel - x) / width;

    if (x > 0) stack.push(pixel - 1);
    if (x < width - 1) stack.push(pixel + 1);
    if (y > 0) stack.push(pixel - width);
    if (y < height - 1) stack.push(pixel + width);
  }

  // If nothing matched, the image has no uniform border colour to key on —
  // a gradient or a busy photograph. Returning the untouched image would look
  // like the tool silently did nothing, so say what happened and what to try.
  let removedPixels = 0;
  for (const flag of visited) removedPixels += flag;

  if (removedPixels === 0) {
    throw new ConvertError(
      "No background could be separated — the edges of this image aren't a single colour. This works best on a plain backdrop; raising the tolerance may help.",
      "unsupported",
    );
  }

  // Feather the boundary so the cut-out does not look like a paper cut.
  const feather = options.backgroundFeather ?? 1;
  if (feather > 0) {
    softenEdges(pixels, visited, width, height, feather);
  }

  context.putImageData(frame, 0, 0);
  onProgress(85);

  // Transparency means PNG or WebP; PNG is the safe universal choice.
  return finish(canvas, request, "png", "-nobg");
}

/**
 * Fades alpha on pixels adjacent to removed ones, which hides the hard
 * stair-stepped edge that a binary cut leaves behind.
 */
function softenEdges(
  pixels: Uint8ClampedArray,
  removed: Uint8Array,
  width: number,
  height: number,
  radius: number,
): void {
  const original = new Uint8Array(removed);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      if (original[pixel]) continue;

      let neighbours = 0;
      let total = 0;

      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          total += 1;
          if (original[ny * width + nx]) neighbours += 1;
        }
      }

      if (neighbours > 0) {
        const keep = 1 - neighbours / total;
        pixels[pixel * 4 + 3] = Math.round(pixels[pixel * 4 + 3] * keep);
      }
    }
  }
}
