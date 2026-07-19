"use client";

import { create } from "zustand";

import { runConversion } from "@/lib/convert/run";
import { ConvertError, type ConvertOptions } from "@/lib/convert/types";
import { detectFormat } from "@/lib/formats/detect";
import { getFormat, type FormatDef } from "@/lib/formats/catalog";
import { getTargets, suggestAlternative } from "@/lib/formats/matrix";
import {
  parseTarget,
  toolsFor,
  type ToolDef,
  type ToolId,
} from "@/lib/tools/registry";

import { clearOutputs, putOutput, removeOutputs } from "./session-storage";

export type JobStatus =
  | "queued"
  | "converting"
  | "done"
  | "error"
  | "cancelled";

export interface JobOutput {
  fileName: string;
  blob: Blob;
  /** Object URL, created lazily and revoked when the job is removed. */
  url: string;
}

export interface QueueJob {
  id: string;
  file: File;
  fileName: string;
  size: number;
  /** Detected source format; undefined when we can't identify the file. */
  from: FormatDef | undefined;
  detectionSource: "magic" | "extension" | "mime" | "unknown";
  to: string | undefined;
  /** Set when the job runs a tool instead of converting format. */
  tool?: ToolId;
  status: JobStatus;
  progress: number;
  note?: string;
  options: ConvertOptions;
  outputs: JobOutput[];
  error?: { message: string; suggestion?: string };
  startedAt?: number;
  durationMs?: number;
}

/**
 * Parallel conversions. Three keeps a multi-core machine busy while leaving
 * headroom for the UI; higher values make large batches feel *slower* because
 * the engines contend for memory and the main thread stops painting smoothly.
 */
const MAX_CONCURRENT = 3;

/** Beyond this we warn the user rather than silently freezing for minutes. */
export const LARGE_FILE_BYTES = 250 * 1024 * 1024;

interface QueueState {
  jobs: QueueJob[];
  addFiles: (files: File[]) => Promise<void>;
  setTarget: (id: string, to: string) => void;
  setTargetForAll: (to: string) => void;
  setOptions: (id: string, options: Partial<ConvertOptions>) => void;
  convert: (id: string) => void;
  convertAll: () => void;
  /** Combines every finished-or-queued PDF in the queue into a single file. */
  mergePdfs: () => Promise<void>;
  cancel: (id: string) => void;
  retry: (id: string) => void;
  remove: (id: string) => void;
  clearAll: () => void;
}

/** AbortControllers live outside the store — they aren't renderable state. */
const controllers = new Map<string, AbortController>();

/**
 * Sensible starting options per tool.
 *
 * Compression defaults to lossless: the user asked to shrink the file, not to
 * trade away quality, so anything lossy should be a deliberate choice.
 */
function defaultToolOptions(tool: ToolId): ConvertOptions {
  switch (tool) {
    case "compress":
      return { compressionMode: "lossless" };
    case "pdf-compress":
      return { compressionMode: "balanced" };
    case "transform":
      return { rotate: 90, quality: 92 };
    case "watermark":
      return {
        watermarkText: "CONFIDENTIAL",
        watermarkOpacity: 35,
        watermarkSize: 6,
        watermarkPosition: "bottom-right",
        watermarkColor: "#ffffff",
        quality: 92,
      };
    case "remove-background":
      return { backgroundTolerance: 32, backgroundFeather: 1 };
    case "ocr":
      return { ocrLanguage: "eng" };
    case "pdf-rotate":
      return { rotate: 90 };
    default:
      return {};
  }
}

let idCounter = 0;
function nextId(): string {
  idCounter += 1;
  return `job-${Date.now().toString(36)}-${idCounter}`;
}

export const useQueue = create<QueueState>((set, get) => {
  /** Patches one job without disturbing the others' identities. */
  function patch(id: string, changes: Partial<QueueJob>): void {
    set((state) => ({
      jobs: state.jobs.map((job) =>
        job.id === id ? { ...job, ...changes } : job,
      ),
    }));
  }

  async function execute(job: QueueJob): Promise<void> {
    // A tool job needs no target format; a conversion job does.
    if (!job.from || (!job.to && !job.tool)) return;

    const controller = new AbortController();
    controllers.set(job.id, controller);

    patch(job.id, {
      status: "converting",
      progress: 0,
      error: undefined,
      startedAt: performance.now(),
    });

    try {
      const outputs = await runConversion({
        jobId: job.id,
        file: job.file,
        from: job.from.id,
        to: job.to ?? job.from.id,
        tool: job.tool,
        options: job.options,
        signal: controller.signal,
        onProgress: (value, note) => patch(job.id, { progress: value, note }),
      });

      const materialised: JobOutput[] = outputs.map((output) => {
        const blob = new Blob([output.buffer], { type: output.mime });
        return {
          fileName: output.fileName,
          blob,
          url: URL.createObjectURL(blob),
        };
      });

      // Mirror into IndexedDB so a refresh doesn't lose finished work.
      void Promise.all(
        materialised.map((output, index) =>
          putOutput(`${job.id}:${index}`, output.blob),
        ),
      );

      const started = get().jobs.find((j) => j.id === job.id)?.startedAt;
      patch(job.id, {
        status: "done",
        progress: 100,
        note: undefined,
        outputs: materialised,
        durationMs: started ? performance.now() - started : undefined,
      });
    } catch (error: unknown) {
      const isCancelled =
        error instanceof ConvertError && error.code === "cancelled";

      if (isCancelled) {
        patch(job.id, { status: "cancelled", progress: 0, note: undefined });
      } else {
        // Suggesting a different target format only makes sense for a
        // conversion; a failed tool has no alternative format to offer.
        const alternative =
          job.from && job.to && !job.tool
            ? suggestAlternative(job.from.id, job.to)
            : undefined;
        patch(job.id, {
          status: "error",
          progress: 0,
          note: undefined,
          error: {
            message:
              error instanceof Error
                ? error.message
                : "Something went wrong during conversion.",
            suggestion:
              alternative && alternative.id !== job.to
                ? `Try ${alternative.label} instead.`
                : undefined,
          },
        });
      }
    } finally {
      controllers.delete(job.id);
      pump();
    }
  }

  /** Starts queued jobs until the concurrency limit is reached. */
  function pump(): void {
    const jobs = get().jobs;
    const running = jobs.filter((job) => job.status === "converting").length;
    if (running >= MAX_CONCURRENT) return;

    // A tool job has no target format, so `to` alone is not what makes a job
    // runnable — either a target or a tool will do.
    const next = jobs.find(
      (job) => job.status === "queued" && job.from && (job.to || job.tool),
    );
    if (!next) return;

    // Mark it immediately so a synchronous second pump() can't double-start it.
    patch(next.id, { status: "converting" });
    void execute(next);

    if (running + 1 < MAX_CONCURRENT) pump();
  }

  return {
    jobs: [],

    async addFiles(files) {
      // Detection reads only the first few KB, so this stays fast even when
      // someone drops several hundred files at once.
      const detected = await Promise.all(
        files.map(async (file) => {
          const { format, source } = await detectFormat(file);
          const targets = format ? getTargets(format.id) : [];
          return { file, format, source, targets };
        }),
      );

      const jobs: QueueJob[] = detected.map(
        ({ file, format, source, targets }) => ({
          id: nextId(),
          file,
          fileName: file.name,
          size: file.size,
          from: format,
          detectionSource: source,
          // Preselect a sensible target so the common case is one click.
          to: targets[0]?.id,
          status: "queued",
          progress: 0,
          options: { quality: 82, keepAspect: true },
          outputs: [],
        }),
      );

      set((state) => ({ jobs: [...state.jobs, ...jobs] }));
    },

    /**
     * Accepts either a format id or a namespaced tool value, since both come
     * from the same dropdown. Setting one always clears the other.
     */
    setTarget(id, value) {
      const parsed = parseTarget(value);
      patch(id, {
        to: parsed.kind === "format" ? parsed.id : undefined,
        tool: parsed.kind === "tool" ? parsed.id : undefined,
        options:
          parsed.kind === "tool"
            ? defaultToolOptions(parsed.id)
            : { quality: 82, keepAspect: true },
        status: "queued",
        outputs: [],
        error: undefined,
      });
    },

    setTargetForAll(value) {
      const parsed = parseTarget(value);

      set((state) => ({
        jobs: state.jobs.map((job) => {
          if (!job.from) return job;

          // Only retarget files the choice actually applies to, so a mixed
          // queue doesn't end up with jobs configured to do the impossible.
          const applies =
            parsed.kind === "tool"
              ? toolsFor(job.from).some((tool) => tool.id === parsed.id)
              : getTargets(job.from.id).some((f) => f.id === parsed.id);

          if (!applies) return job;

          return {
            ...job,
            to: parsed.kind === "format" ? parsed.id : undefined,
            tool: parsed.kind === "tool" ? parsed.id : undefined,
            options:
              parsed.kind === "tool"
                ? defaultToolOptions(parsed.id)
                : { quality: 82, keepAspect: true },
            status: "queued" as const,
            outputs: [],
            error: undefined,
          };
        }),
      }));
    },

    setOptions(id, options) {
      set((state) => ({
        jobs: state.jobs.map((job) =>
          job.id === id
            ? { ...job, options: { ...job.options, ...options } }
            : job,
        ),
      }));
    },

    convert(id) {
      const job = get().jobs.find((j) => j.id === id);
      if (!job || job.status === "converting") return;
      patch(id, { status: "queued", error: undefined });
      pump();
    },

    convertAll() {
      set((state) => ({
        jobs: state.jobs.map((job) =>
          job.status === "done" || job.status === "converting"
            ? job
            : { ...job, status: "queued", error: undefined },
        ),
      }));
      pump();
    },

    /**
     * Merge is the one N-to-1 operation, so it is a queue-wide action rather
     * than a per-file target. The result is appended as its own finished job,
     * which keeps it inside the normal download and ZIP plumbing.
     */
    async mergePdfs() {
      const pdfs = get().jobs.filter((job) => job.from?.id === "pdf");
      if (pdfs.length < 2) return;

      const id = nextId();
      const merged: QueueJob = {
        id,
        file: pdfs[0].file,
        fileName: "merged.pdf",
        size: pdfs.reduce((sum, job) => sum + job.size, 0),
        from: pdfs[0].from,
        detectionSource: "magic",
        to: undefined,
        tool: "pdf-merge",
        status: "converting",
        progress: 0,
        options: {},
        outputs: [],
        startedAt: performance.now(),
      };

      set((state) => ({ jobs: [...state.jobs, merged] }));

      try {
        const buffers = await Promise.all(
          pdfs.map((job) => job.file.arrayBuffer()),
        );

        const { mergePdfs: run } = await import("@/lib/tools/pdf-tools");
        const outputs = await run(buffers, "merged.pdf", (value, note) =>
          patch(id, { progress: value, note }),
        );

        const materialised: JobOutput[] = outputs.map((output) => {
          const blob = new Blob([output.buffer], { type: output.mime });
          return {
            fileName: output.fileName,
            blob,
            url: URL.createObjectURL(blob),
          };
        });

        patch(id, {
          status: "done",
          progress: 100,
          note: undefined,
          outputs: materialised,
        });
      } catch (error: unknown) {
        patch(id, {
          status: "error",
          progress: 0,
          error: {
            message:
              error instanceof Error ? error.message : "Merging failed.",
          },
        });
      }
    },

    cancel(id) {
      controllers.get(id)?.abort();
      patch(id, { status: "cancelled", progress: 0, note: undefined });
    },

    retry(id) {
      patch(id, { status: "queued", error: undefined, progress: 0 });
      pump();
    },

    remove(id) {
      const job = get().jobs.find((j) => j.id === id);
      if (job) {
        controllers.get(id)?.abort();
        // Object URLs are not garbage collected; leaking them on a large
        // batch is a real memory leak, not a theoretical one.
        for (const output of job.outputs) URL.revokeObjectURL(output.url);
        void removeOutputs(job.outputs.map((_, index) => `${id}:${index}`));
      }
      set((state) => ({ jobs: state.jobs.filter((j) => j.id !== id) }));
    },

    clearAll() {
      for (const job of get().jobs) {
        controllers.get(job.id)?.abort();
        for (const output of job.outputs) URL.revokeObjectURL(output.url);
      }
      controllers.clear();
      void clearOutputs();
      set({ jobs: [] });
    },
  };
});

/** Convenience selector used by the toolbar and bulk actions. */
export function summarise(jobs: QueueJob[]) {
  return {
    total: jobs.length,
    done: jobs.filter((j) => j.status === "done").length,
    converting: jobs.filter((j) => j.status === "converting").length,
    failed: jobs.filter((j) => j.status === "error").length,
    convertible: jobs.filter((j) => j.from && (j.to || j.tool)).length,
  };
}

/**
 * Tools that apply to every file in the queue.
 *
 * Batch compression is one of the most useful things the app does — a folder
 * of photos in one action — so the bulk menu offers tools alongside formats
 * rather than making the user set each file individually.
 */
export function commonTools(jobs: QueueJob[]): ToolDef[] {
  const sources = jobs
    .map((job) => job.from)
    .filter((format): format is FormatDef => Boolean(format));
  if (sources.length === 0) return [];

  const counts = new Map<string, { tool: ToolDef; count: number }>();
  for (const format of sources) {
    for (const tool of toolsFor(format)) {
      const entry = counts.get(tool.id);
      if (entry) entry.count += 1;
      else counts.set(tool.id, { tool, count: 1 });
    }
  }

  return [...counts.values()]
    .filter((entry) => entry.count === sources.length)
    .map((entry) => entry.tool);
}

/** Formats every source in the queue can be converted to, for "convert all to". */
export function commonTargets(jobs: QueueJob[]): FormatDef[] {
  const sources = new Set(
    jobs.map((job) => job.from?.id).filter((id): id is string => Boolean(id)),
  );
  if (sources.size === 0) return [];

  const counts = new Map<string, number>();
  for (const source of sources) {
    for (const target of getTargets(source)) {
      counts.set(target.id, (counts.get(target.id) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .filter(([, count]) => count === sources.size)
    .map(([id]) => getFormat(id))
    .filter((format): format is FormatDef => Boolean(format));
}
