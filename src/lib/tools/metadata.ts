import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "@/lib/convert/types";
import { baseName } from "@/lib/utils";

/**
 * Strips metadata from images without touching the pixels.
 *
 * Photos routinely carry GPS coordinates, the device serial, and timestamps.
 * For a privacy-first tool this is one of the most directly useful things on
 * offer — and it is the sort of data people are most surprised to find they
 * have been publishing.
 *
 * This edits the container rather than re-encoding: the image data is copied
 * across byte for byte, so removing metadata costs nothing in quality. The
 * usual shortcut of "draw it to a canvas and re-export" *does* drop metadata,
 * but it also re-compresses the whole image, which is a real quality loss for
 * an operation that should have none.
 */

interface StripResult {
  buffer: ArrayBuffer;
  removedBytes: number;
}

/**
 * JPEG is a sequence of marker segments. Everything the user cares about
 * lives in APPn segments (EXIF is APP1, ICC is APP2, Photoshop/IPTC is APP13)
 * and COM comments, all of which can be dropped without affecting decoding.
 */
function stripJpeg(bytes: Uint8Array): StripResult {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new ConvertError("This is not a valid JPEG.", "decode-failed");
  }

  const kept: Uint8Array[] = [bytes.subarray(0, 2)]; // SOI
  let offset = 2;
  let removed = 0;

  while (offset < bytes.length - 1) {
    if (bytes[offset] !== 0xff) break;

    const marker = bytes[offset + 1];

    // Start of scan: the entropy-coded image data runs to the end, so copy
    // the remainder verbatim and stop parsing.
    if (marker === 0xda) {
      kept.push(bytes.subarray(offset));
      break;
    }

    // Standalone markers carry no length field.
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
      kept.push(bytes.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }

    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    const segmentEnd = offset + 2 + length;

    const isAppSegment = marker >= 0xe0 && marker <= 0xef;
    const isComment = marker === 0xfe;

    if (isAppSegment || isComment) {
      removed += segmentEnd - offset;
    } else {
      kept.push(bytes.subarray(offset, segmentEnd));
    }

    offset = segmentEnd;
  }

  const total = kept.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const part of kept) {
    output.set(part, cursor);
    cursor += part.length;
  }

  return { buffer: output.buffer, removedBytes: removed };
}

/**
 * PNG is a chunk stream. The pixel data (IHDR/PLTE/IDAT/IEND and the
 * transparency and colour-space chunks the renderer needs) is kept; textual
 * and timestamp chunks are dropped.
 */
function stripPng(bytes: Uint8Array): StripResult {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (const [index, value] of signature.entries()) {
    if (bytes[index] !== value) {
      throw new ConvertError("This is not a valid PNG.", "decode-failed");
    }
  }

  // Everything required to render the image identically.
  const ESSENTIAL = new Set([
    "IHDR",
    "PLTE",
    "IDAT",
    "IEND",
    "tRNS",
    "gAMA",
    "cHRM",
    "sRGB",
    "iCCP",
    "sBIT",
    "bKGD",
    "pHYs",
    "acTL",
    "fcTL",
    "fdAT",
  ]);

  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let removed = 0;

  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    // 4 length + 4 type + data + 4 CRC
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > bytes.length) break;

    if (ESSENTIAL.has(type)) {
      kept.push(bytes.subarray(offset, chunkEnd));
    } else {
      removed += chunkEnd - offset;
    }

    offset = chunkEnd;
    if (type === "IEND") break;
  }

  const total = kept.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const part of kept) {
    output.set(part, cursor);
    cursor += part.length;
  }

  return { buffer: output.buffer, removedBytes: removed };
}

export async function stripMetadata(
  request: ConvertRequest,
): Promise<ConvertOutput[]> {
  const bytes = new Uint8Array(request.buffer);

  let result: StripResult;
  switch (request.from) {
    case "jpg":
      result = stripJpeg(bytes);
      break;
    case "png":
      result = stripPng(bytes);
      break;
    default: {
      // WebP and TIFF have their own container rules; rather than write a
      // half-correct parser, re-encode losslessly through the PNG path.
      throw new ConvertError(
        `Metadata removal supports JPEG and PNG. Convert this ${request.from.toUpperCase()} first.`,
        "unsupported",
      );
    }
  }

  return [
    {
      buffer: result.buffer,
      fileName: `${baseName(request.fileName)}-clean.${request.from}`,
      mime: mimeForFormat(request.from),
    },
  ];
}
