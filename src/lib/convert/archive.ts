import { baseName, fileExtension } from "@/lib/utils";

import {
  ConvertError,
  mimeForFormat,
  type ConvertOutput,
  type ConvertRequest,
} from "./types";

/**
 * ZIP, TAR and GZIP.
 *
 * fflate covers ZIP and GZIP; TAR is implemented here because fflate has no
 * tar support and the format is genuinely simple — a 512-byte header per entry
 * followed by null-padded content.
 */

type ProgressFn = (value: number, note?: string) => void;

export interface ArchiveEntry {
  name: string;
  data: Uint8Array;
}

const BLOCK = 512;
const TAR_MAGIC = "ustar";

// ----------------------------------------------------------------------- tar

function octal(value: number, length: number): string {
  // Tar stores numbers as null-terminated octal, right-aligned with zeros.
  return value.toString(8).padStart(length - 1, "0") + "\0";
}

function writeString(
  block: Uint8Array,
  offset: number,
  value: string,
  length: number,
): void {
  const bytes = new TextEncoder().encode(value);
  block.set(bytes.subarray(0, length), offset);
}

export function createTar(entries: ArchiveEntry[]): Uint8Array {
  const chunks: Uint8Array[] = [];

  for (const entry of entries) {
    const header = new Uint8Array(BLOCK);
    writeString(header, 0, entry.name, 100);
    writeString(header, 100, "0000644\0", 8); // mode
    writeString(header, 108, "0000000\0", 8); // uid
    writeString(header, 116, "0000000\0", 8); // gid
    writeString(header, 124, octal(entry.data.length, 12), 12);
    writeString(header, 136, octal(Math.floor(Date.now() / 1000), 12), 12);
    writeString(header, 148, "        ", 8); // checksum placeholder (spaces)
    writeString(header, 156, "0", 1); // typeflag: regular file
    writeString(header, 257, `${TAR_MAGIC}\0`, 6);
    writeString(header, 263, "00", 2);

    // The checksum is the sum of every header byte, computed with the
    // checksum field itself treated as spaces.
    let sum = 0;
    for (const byte of header) sum += byte;
    writeString(header, 148, `${sum.toString(8).padStart(6, "0")}\0 `, 8);

    chunks.push(header, entry.data);

    // Content is padded out to a block boundary.
    const remainder = entry.data.length % BLOCK;
    if (remainder !== 0) chunks.push(new Uint8Array(BLOCK - remainder));
  }

  // An archive ends with two zero blocks.
  chunks.push(new Uint8Array(BLOCK * 2));

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export function extractTar(data: Uint8Array): ArchiveEntry[] {
  const decoder = new TextDecoder();
  const entries: ArchiveEntry[] = [];
  let offset = 0;

  while (offset + BLOCK <= data.length) {
    const header = data.subarray(offset, offset + BLOCK);
    // Two consecutive zero blocks mark the end; a single one ends the scan.
    if (header.every((byte) => byte === 0)) break;

    const name = decoder.decode(header.subarray(0, 100)).replace(/\0.*$/, "");
    const sizeField = decoder
      .decode(header.subarray(124, 136))
      .replace(/\0.*$/, "")
      .trim();
    const size = parseInt(sizeField, 8) || 0;
    const typeFlag = String.fromCharCode(header[156]);

    offset += BLOCK;

    // Only regular files ("0" or NUL) carry content we want to keep.
    if (name && (typeFlag === "0" || typeFlag === "\0")) {
      entries.push({ name, data: data.slice(offset, offset + size) });
    }

    offset += Math.ceil(size / BLOCK) * BLOCK;
  }

  return entries;
}

function looksLikeTar(data: Uint8Array): boolean {
  if (data.length < 265) return false;
  return new TextDecoder().decode(data.subarray(257, 262)) === TAR_MAGIC;
}

// ----------------------------------------------------------------------- zip

async function createZip(entries: ArchiveEntry[]): Promise<Uint8Array> {
  const { zipSync } = await import("fflate");
  const tree: Record<string, Uint8Array> = {};
  for (const entry of entries) tree[entry.name] = entry.data;
  return zipSync(tree, { level: 6 });
}

async function extractZip(data: Uint8Array): Promise<ArchiveEntry[]> {
  const { unzipSync } = await import("fflate");
  const tree = unzipSync(data);
  return Object.entries(tree)
    // Directory records have no content and would become empty files.
    .filter(([name]) => !name.endsWith("/"))
    .map(([name, content]) => ({ name, data: content }));
}

// -------------------------------------------------------------------- engine

/** Reads any supported archive into a flat entry list. */
async function readArchive(
  data: Uint8Array,
  from: string,
  fileName: string,
): Promise<ArchiveEntry[]> {
  switch (from) {
    case "zip":
      return extractZip(data);
    case "tar":
      return extractTar(data);
    case "gz": {
      const { gunzipSync } = await import("fflate");
      const inflated = gunzipSync(data);
      // A .tar.gz is by far the most common gzip payload, so unwrap it into
      // its real entries rather than emitting one opaque blob.
      if (looksLikeTar(inflated)) return extractTar(inflated);
      return [{ name: baseName(fileName) || "file", data: inflated }];
    }
    default:
      throw new ConvertError(
        `Cannot read ${from.toUpperCase()} archives.`,
        "unsupported",
      );
  }
}

export async function convertArchive(
  request: ConvertRequest,
  onProgress: ProgressFn,
): Promise<ConvertOutput[]> {
  const data = new Uint8Array(request.buffer);
  onProgress(25, "Reading archive");

  const entries = await readArchive(data, request.from, request.fileName);
  if (entries.length === 0) {
    throw new ConvertError("This archive is empty.", "decode-failed");
  }

  onProgress(60, "Repacking");

  const stem = baseName(request.fileName);
  let repacked: Uint8Array;
  let extension = request.to;

  switch (request.to) {
    case "zip":
      repacked = await createZip(entries);
      break;
    case "tar":
      repacked = createTar(entries);
      break;
    case "gz": {
      const { gzipSync } = await import("fflate");
      // Gzip is a single-stream format, so multiple entries are tarred first —
      // producing the .tar.gz everyone actually expects.
      if (entries.length > 1) {
        repacked = gzipSync(createTar(entries), { level: 6 });
        extension = "tar.gz";
      } else {
        repacked = gzipSync(entries[0].data, { level: 6 });
        extension = `${fileExtension(entries[0].name) || "bin"}.gz`;
      }
      break;
    }
    default:
      throw new ConvertError(
        `Cannot write ${request.to.toUpperCase()} archives.`,
        "unsupported",
      );
  }

  const copy = new Uint8Array(repacked.length);
  copy.set(repacked);

  return [
    {
      buffer: copy.buffer,
      fileName: `${stem}.${extension}`,
      mime: mimeForFormat(request.to),
    },
  ];
}
