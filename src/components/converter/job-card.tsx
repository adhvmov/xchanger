"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Progress, Select } from "@/components/ui/controls";
import {
  CATEGORY_LABELS,
  type FormatCategory,
  type FormatDef,
} from "@/lib/formats/catalog";
import { getTargetsByCategory } from "@/lib/formats/matrix";
import { getTool, toolValue, toolsFor } from "@/lib/tools/registry";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { LARGE_FILE_BYTES, useQueue, type QueueJob } from "@/lib/store/queue";
import { cn, formatBytes, formatDuration } from "@/lib/utils";

import { JobOptions } from "./job-options";

const STATUS_STYLES: Record<QueueJob["status"], string> = {
  queued: "text-muted-foreground",
  converting: "text-primary",
  done: "text-[color:var(--success)]",
  error: "text-destructive",
  cancelled: "text-muted-foreground",
};

/** A small preview for image sources; other types show a format badge. */
function Thumbnail({ job }: { job: QueueJob }) {
  // HEIC has no browser decoder, so an <img> would render a broken icon.
  const canPreview = job.from?.category === "image" && job.from.id !== "heic";

  // Derived during render rather than assigned via an effect, so the preview
  // is present on the first paint instead of appearing a frame later. The
  // effect below exists purely to release the handle.
  const url = React.useMemo(
    () => (canPreview ? URL.createObjectURL(job.file) : undefined),
    [canPreview, job.file],
  );

  React.useEffect(() => {
    if (!url) return;
    // Object URLs are never garbage collected — without this, scrolling a
    // few hundred queued images pins every one of them in memory.
    return () => URL.revokeObjectURL(url);
  }, [url]);

  if (url) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element --
         next/image cannot load a blob: URL, and its optimizer is disabled
         under static export regardless. */
      <img
        src={url}
        alt=""
        className="size-full rounded-lg object-cover"
        loading="lazy"
      />
    );
  }

  return (
    <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
      {job.from?.id ?? "?"}
    </span>
  );
}

export function JobCard({
  job,
  dictionary,
}: {
  job: QueueJob;
  dictionary: Dictionary;
}) {
  const { setTarget, convert, cancel, retry, remove } = useQueue();
  const [showOptions, setShowOptions] = React.useState(false);

  // Annotated explicitly: an untyped `new Map()` fallback would widen the
  // whole expression to Map<any, any> and lose the category key type.
  const targetsByCategory: Map<FormatCategory, FormatDef[]> = job.from
    ? getTargetsByCategory(job.from.id)
    : new Map();
  const availableTools = toolsFor(job.from);
  const activeTool = job.tool ? getTool(job.tool) : undefined;

  const outputBytes = job.outputs.reduce(
    (sum, output) => sum + output.blob.size,
    0,
  );
  const savedBytes = job.size > 0 ? job.size - outputBytes : 0;
  const savedPercent = job.size > 0 ? Math.round((savedBytes / job.size) * 100) : 0;
  const isBusy = job.status === "converting";
  const isLarge = job.size > LARGE_FILE_BYTES;

  const statusLabel = {
    queued: dictionary.status.queued,
    converting: job.note ?? dictionary.status.converting,
    done: dictionary.status.done,
    error: dictionary.status.error,
    cancelled: dictionary.status.cancelled,
  }[job.status];

  // A div, not an li: the virtualized list supplies its own li wrapper, so
  // owning the list semantics here would nest one li inside another.
  return (
    <div className="rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4">
      <div className="flex items-start gap-3 sm:gap-4">
        <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-secondary sm:size-14">
          <Thumbnail job={job} />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium" title={job.fileName}>
                {job.fileName}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatBytes(job.size)}
                {job.from ? ` · ${job.from.label}` : ""}
                {job.durationMs
                  ? ` · ${formatDuration(job.durationMs)}`
                  : ""}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <span
                className={cn(
                  "flex items-center gap-1 text-xs font-medium",
                  STATUS_STYLES[job.status],
                )}
              >
                {job.status === "done" && (
                  <CheckCircle2 className="size-3.5" aria-hidden />
                )}
                {job.status === "error" && (
                  <AlertCircle className="size-3.5" aria-hidden />
                )}
                {statusLabel}
              </span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => remove(job.id)}
                aria-label={`${dictionary.queue.remove}: ${job.fileName}`}
              >
                <X aria-hidden />
              </Button>
            </div>
          </div>

          {/*
            Three distinct dead ends, each with its own explanation. A single
            generic "unsupported" leaves the user unable to tell whether the
            app is broken, the file is corrupt, or the format simply needs
            re-saving — which is the one case they can actually act on.
          */}
          {!job.from ? (
            <p className="text-xs text-destructive">
              {dictionary.errors.unknownType}
            </p>
          ) : targetsByCategory.size === 0 && availableTools.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-destructive">
                {dictionary.errors.noTargets(job.from.label)}
              </span>
              {job.from.note ? ` ${job.from.note}` : ""}
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor={`target-${job.id}`}>
                {dictionary.queue.convertTo}
              </label>
              <Select
                id={`target-${job.id}`}
                value={job.tool ? toolValue(job.tool) : (job.to ?? "")}
                disabled={isBusy}
                onChange={(event) => setTarget(job.id, event.target.value)}
                className="h-8 w-auto min-w-32"
              >
                {[...targetsByCategory.entries()].map(([category, formats]) => (
                  <optgroup key={category} label={CATEGORY_LABELS[category]}>
                    {formats.map((format) => (
                      <option key={format.id} value={format.id}>
                        {format.label}
                      </option>
                    ))}
                  </optgroup>
                ))}

                {/* Tools live in the same control as conversions: one target
                    picker, rather than a mode switch the user has to discover. */}
                {availableTools.length > 0 && (
                  <optgroup label={dictionary.queue.tools}>
                    {availableTools.map((tool) => (
                      <option key={tool.id} value={toolValue(tool.id)}>
                        {tool.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </Select>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowOptions((open) => !open)}
                aria-expanded={showOptions}
                aria-controls={`options-${job.id}`}
              >
                <Settings2 aria-hidden />
                {dictionary.queue.options}
              </Button>

              {isBusy ? (
                <Button variant="outline" size="sm" onClick={() => cancel(job.id)}>
                  {dictionary.queue.cancel}
                </Button>
              ) : job.status === "error" || job.status === "cancelled" ? (
                <Button variant="outline" size="sm" onClick={() => retry(job.id)}>
                  <RotateCcw aria-hidden />
                  {dictionary.queue.retry}
                </Button>
              ) : job.status !== "done" ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => convert(job.id)}
                  disabled={!job.to && !job.tool}
                >
                  {activeTool
                    ? activeTool.label
                    : `${dictionary.queue.convertTo} ${job.to?.toUpperCase() ?? ""}`}
                </Button>
              ) : null}
            </div>
          )}

          {/* What the selected tool does, so the choice isn't a guess. */}
          {activeTool && !isBusy && (
            <p className="text-xs text-muted-foreground">
              {activeTool.description}
            </p>
          )}

          {showOptions && job.from && (job.to || job.tool) && (
            <div id={`options-${job.id}`}>
              <JobOptions job={job} dictionary={dictionary} />
            </div>
          )}

          {isLarge && job.status === "queued" && (
            <p className="text-xs text-[color:var(--warning)]">
              {dictionary.errors.tooLarge}
            </p>
          )}

          {isBusy && (
            <Progress
              value={job.progress}
              // Some engines can't report real progress; a moving bar beats
              // one frozen at zero.
              indeterminate={job.progress === 0}
            />
          )}

          {job.status === "error" && job.error && (
            <p className="text-xs text-destructive">
              {job.error.message}
              {job.error.suggestion ? ` ${job.error.suggestion}` : ""}
            </p>
          )}

          {/* The whole point of compressing is the number that comes back, so
              show it rather than making the user compare file sizes by hand. */}
          {job.status === "done" && savedBytes > 0 && (
            <p className="text-xs font-medium text-[color:var(--success)]">
              {formatBytes(savedBytes)} smaller ({savedPercent}% off
              {job.options.compressionMode === "lossless"
                ? ", pixel-identical"
                : ""}
              )
            </p>
          )}

          {job.status === "done" && job.outputs.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {job.outputs.map((output) => (
                <li key={output.url}>
                  <a
                    href={output.url}
                    download={output.fileName}
                    className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2.5 py-1 text-xs font-medium hover:bg-accent"
                  >
                    <Download className="size-3.5" aria-hidden />
                    <span className="max-w-56 truncate">{output.fileName}</span>
                    <span className="text-muted-foreground">
                      {formatBytes(output.blob.size)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
