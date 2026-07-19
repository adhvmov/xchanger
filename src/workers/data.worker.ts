/// <reference lib="webworker" />

import {
  ConvertError,
  type ConvertErrorCode,
  type ConvertOutput,
  type WorkerRequest,
  type WorkerResponse,
} from "@/lib/convert/types";

/**
 * Worker for the text-shaped engines: documents, spreadsheets, structured data
 * and archives.
 *
 * They share one worker because each is small, pure-JS and cheap to keep warm —
 * unlike the image engine, whose ImageMagick heap is worth isolating.
 */

const cancelled = new Set<string>();

function post(message: WorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

async function runJob(
  jobId: string,
  request: import("@/lib/convert/types").ConvertRequest,
): Promise<ConvertOutput[]> {
  post({ kind: "progress", jobId, value: 10 });

  const report = (value: number, note?: string) =>
    post({ kind: "progress", jobId, value, note });

  // Tools bypass the conversion matrix entirely — most of them are
  // same-format operations, which `resolveEngine` treats as unsupported.
  if (request.tool) {
    const { runWorkerTool } = await import("@/lib/tools/run");
    const outputs = await runWorkerTool(
      request.tool as import("@/lib/tools/registry").ToolId,
      request,
      report,
    );

    if (cancelled.has(jobId)) {
      throw new ConvertError("Conversion cancelled.", "cancelled");
    }
    return outputs;
  }

  const { convertData } = await import("@/lib/convert/data-engines");
  const outputs = await convertData(request, report);

  if (cancelled.has(jobId)) {
    throw new ConvertError("Conversion cancelled.", "cancelled");
  }
  return outputs;
}

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;

  if (message.kind === "cancel") {
    cancelled.add(message.jobId);
    return;
  }

  const { jobId } = message.request;

  void runJob(jobId, message.request)
    .then((outputs) => {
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
