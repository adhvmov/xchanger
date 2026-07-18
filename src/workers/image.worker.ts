/// <reference lib="webworker" />

import { convertWithCanvas } from "@/lib/convert/image-canvas";
import {
  ConvertError,
  mimeForFormat,
  type ConvertErrorCode,
  type ConvertOutput,
  type WorkerRequest,
  type WorkerResponse,
} from "@/lib/convert/types";
import { baseName } from "@/lib/utils";

/**
 * The image conversion worker.
 *
 * Every image job enters here regardless of engine. Source normalisation
 * (HEIC in particular) happens *inside* this worker rather than being modelled
 * as a multi-engine pipeline: heic2any only emits JPEG/PNG/WebP, so a request
 * like heic->tiff is served by unpacking to PNG first and then handing the
 * result to ImageMagick. Keeping that fan-in local means routing stays a
 * simple one-engine-per-pair lookup.
 */

const cancelled = new Set<string>();

function post(message: WorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

function checkCancelled(jobId: string): void {
  if (cancelled.has(jobId)) {
    cancelled.delete(jobId);
    throw new ConvertError("Conversion cancelled.", "cancelled");
  }
}

/**
 * Unpacks HEIC/HEIF into PNG bytes that the other paths can consume.
 * Lazily imported so the libheif payload is only fetched by users who
 * actually drop an iPhone photo in.
 */
async function normaliseHeic(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const { default: heic2any } = await import("heic2any");
  const result = await heic2any({
    blob: new Blob([buffer], { type: "image/heic" }),
    toType: "image/png",
  });
  // heic2any returns an array for multi-image HEICs (e.g. burst photos);
  // we take the primary image.
  const blob = Array.isArray(result) ? result[0] : result;
  return blob.arrayBuffer();
}

async function runJob(
  jobId: string,
  buffer: ArrayBuffer,
  fileName: string,
  from: string,
  to: string,
  options: import("@/lib/convert/types").ConvertOptions,
): Promise<ConvertOutput[]> {
  post({ kind: "progress", jobId, value: 5 });

  let workingBuffer = buffer;
  let workingFormat = from;

  if (from === "heic") {
    post({ kind: "progress", jobId, value: 15, note: "Unpacking HEIC" });
    workingBuffer = await normaliseHeic(buffer);
    workingFormat = "png";
    checkCancelled(jobId);
  }

  post({ kind: "progress", jobId, value: 45 });

  const canUseCanvas =
    ["png", "jpg", "webp"].includes(to) &&
    ["png", "jpg", "webp", "gif", "bmp", "avif"].includes(workingFormat);

  let output: { buffer: ArrayBuffer; mime: string };
  if (canUseCanvas) {
    output = await convertWithCanvas(
      workingBuffer,
      mimeForFormat(workingFormat),
      to,
      options,
    );
  } else {
    const { convertWithMagick } = await import("@/lib/convert/image-magick");
    output = await convertWithMagick(workingBuffer, workingFormat, to, options);
  }

  checkCancelled(jobId);
  post({ kind: "progress", jobId, value: 95 });

  return [
    {
      buffer: output.buffer,
      fileName: `${baseName(fileName)}.${to}`,
      mime: output.mime,
    },
  ];
}

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;

  if (message.kind === "cancel") {
    cancelled.add(message.jobId);
    return;
  }

  const { jobId, buffer, fileName, from, to, options } = message.request;

  void runJob(jobId, buffer, fileName, from, to, options)
    .then((outputs) => {
      // Transfer the output buffers rather than copying them: a batch of
      // large images would otherwise be duplicated in memory on every hop.
      post({ kind: "done", jobId, outputs }, outputs.map((o) => o.buffer));
    })
    .catch((error: unknown) => {
      const code: ConvertErrorCode =
        error instanceof ConvertError ? error.code : "unknown";
      const detail =
        error instanceof Error ? error.message : "Unexpected converter error.";
      post({ kind: "error", jobId, message: detail, code });
    })
    .finally(() => {
      cancelled.delete(jobId);
    });
});
