"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "framer-motion";
import { Combine, FileArchive, Loader2, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/controls";
import { downloadAllAsZip } from "@/lib/convert/download";
import { toolValue, type ToolId } from "@/lib/tools/registry";
import { CATEGORY_LABELS } from "@/lib/formats/catalog";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { commonTargets, commonTools, summarise, useQueue } from "@/lib/store/queue";
import { cn } from "@/lib/utils";

import { Dropzone } from "./dropzone";
import { JobCard } from "./job-card";

/** Above this many rows the list is virtualized; below it, plain DOM is faster. */
const VIRTUALIZE_THRESHOLD = 40;

interface ConverterProps {
  dictionary: Dictionary;
  /** Preselects a target, used by the /convert/x-to-y landing pages. */
  presetTarget?: string;
  /** Preselects a tool, used by the /tools/* landing pages. */
  presetTool?: string;
  className?: string;
}

export function Converter({
  dictionary,
  presetTarget,
  presetTool,
  className,
}: ConverterProps) {
  const jobs = useQueue((state) => state.jobs);
  const { addFiles, convertAll, clearAll, setTargetForAll, mergePdfs } =
    useQueue();
  const [isZipping, setIsZipping] = React.useState(false);
  const [isMerging, setIsMerging] = React.useState(false);

  // Merge is offered only when it could actually do something.
  const pdfCount = jobs.filter((job) => job.from?.id === "pdf").length;

  const stats = summarise(jobs);
  const bulkTargets = commonTargets(jobs);
  const bulkTools = commonTools(jobs);
  const hasResults = jobs.some((job) => job.outputs.length > 0);

  const handleFiles = React.useCallback(
    async (files: File[]) => {
      await addFiles(files);
      // A landing page has already told the user what they came to do, so
      // honour that instead of the auto-picked default.
      if (presetTool) setTargetForAll(toolValue(presetTool as ToolId));
      else if (presetTarget) setTargetForAll(presetTarget);
      toast.success(dictionary.queue.files(files.length));
    },
    [addFiles, presetTarget, presetTool, setTargetForAll, dictionary.queue],
  );

  const handleMerge = async () => {
    setIsMerging(true);
    try {
      await mergePdfs();
    } finally {
      setIsMerging(false);
    }
  };

  const handleZip = async () => {
    setIsZipping(true);
    try {
      await downloadAllAsZip(jobs);
    } catch {
      toast.error(dictionary.errors.engineFailed);
    } finally {
      setIsZipping(false);
    }
  };

  return (
    <div className={cn("space-y-5", className)}>
      <Dropzone
        dictionary={dictionary}
        onFiles={handleFiles}
        compact={jobs.length > 0}
      />

      <AnimatePresence initial={false}>
        {jobs.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="space-y-4"
          >
            <Toolbar
              dictionary={dictionary}
              stats={stats}
              bulkTargets={bulkTargets}
              bulkTools={bulkTools}
              hasResults={hasResults}
              isZipping={isZipping}
              canMerge={pdfCount > 1}
              isMerging={isMerging}
              onConvertAll={convertAll}
              onClearAll={clearAll}
              onTargetAll={setTargetForAll}
              onZip={handleZip}
              onMerge={handleMerge}
            />
            <QueueList jobs={jobs} dictionary={dictionary} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Toolbar({
  dictionary,
  stats,
  bulkTargets,
  bulkTools,
  hasResults,
  isZipping,
  canMerge,
  isMerging,
  onConvertAll,
  onClearAll,
  onTargetAll,
  onZip,
  onMerge,
}: {
  dictionary: Dictionary;
  stats: ReturnType<typeof summarise>;
  bulkTargets: ReturnType<typeof commonTargets>;
  bulkTools: ReturnType<typeof commonTools>;
  hasResults: boolean;
  isZipping: boolean;
  canMerge: boolean;
  isMerging: boolean;
  onConvertAll: () => void;
  onClearAll: () => void;
  onTargetAll: (to: string) => void;
  onZip: () => void;
  onMerge: () => void;
}) {
  const grouped = React.useMemo(() => {
    const map = new Map<string, typeof bulkTargets>();
    for (const format of bulkTargets) {
      const bucket = map.get(format.category);
      if (bucket) bucket.push(format);
      else map.set(format.category, [format]);
    }
    return map;
  }, [bulkTargets]);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3">
      <p className="me-auto text-sm text-muted-foreground">
        {dictionary.queue.files(stats.total)}
        {stats.done > 0 ? ` · ${stats.done} ${dictionary.status.done}` : ""}
        {stats.failed > 0 ? ` · ${stats.failed} ${dictionary.status.error}` : ""}
      </p>

      {/* Only offered when every queued source can reach the same target —
          otherwise "convert all to X" would silently skip files. */}
      {(grouped.size > 0 || bulkTools.length > 0) && (
        <>
          <label className="sr-only" htmlFor="bulk-target">
            {dictionary.queue.convertAllTo}
          </label>
          <Select
            id="bulk-target"
            defaultValue=""
            onChange={(event) => {
              if (event.target.value) onTargetAll(event.target.value);
            }}
            className="h-9 w-auto min-w-40"
          >
            <option value="" disabled>
              {dictionary.queue.convertAllTo}…
            </option>

            {/* Batch-compressing a folder of photos is one of the most useful
                things here, so tools belong in the bulk menu too. */}
            {bulkTools.length > 0 && (
              <optgroup label={dictionary.queue.tools}>
                {bulkTools.map((tool) => (
                  <option key={tool.id} value={toolValue(tool.id)}>
                    {tool.label}
                  </option>
                ))}
              </optgroup>
            )}
            {[...grouped.entries()].map(([category, formats]) => (
              <optgroup
                key={category}
                label={
                  CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]
                }
              >
                {formats.map((format) => (
                  <option key={format.id} value={format.id}>
                    {format.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </>
      )}

      <Button
        variant="primary"
        onClick={onConvertAll}
        disabled={stats.convertible === 0}
      >
        <Play aria-hidden />
        {dictionary.queue.convertAll}
      </Button>

      {/* N-to-1, so it lives here rather than in a per-file target menu. */}
      {canMerge && (
        <Button variant="outline" onClick={onMerge} disabled={isMerging}>
          {isMerging ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <Combine aria-hidden />
          )}
          Merge PDFs
        </Button>
      )}

      {hasResults && (
        <Button variant="outline" onClick={onZip} disabled={isZipping}>
          {isZipping ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <FileArchive aria-hidden />
          )}
          {dictionary.queue.downloadZip}
        </Button>
      )}

      <Button variant="ghost" onClick={onClearAll}>
        <Trash2 aria-hidden />
        {dictionary.queue.clearAll}
      </Button>
    </div>
  );
}

/**
 * Renders the queue, switching to windowed rendering for big batches.
 *
 * Job cards vary in height (options panels, error text, result chips), so the
 * virtualizer measures rows rather than trusting a fixed estimate.
 */
function QueueList({
  jobs,
  dictionary,
}: {
  jobs: ReturnType<typeof useQueue.getState>["jobs"];
  dictionary: Dictionary;
}) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const shouldVirtualize = jobs.length > VIRTUALIZE_THRESHOLD;

  const virtualizer = useVirtualizer({
    count: jobs.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 116,
    overscan: 6,
    enabled: shouldVirtualize,
  });

  if (!shouldVirtualize) {
    return (
      <ul className="space-y-2.5">
        {jobs.map((job) => (
          <li key={job.id}>
            <JobCard job={job} dictionary={dictionary} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="max-h-[70vh] overflow-y-auto rounded-2xl"
      // A big batch needs its own scroll container for windowing to work.
      tabIndex={0}
      aria-label={dictionary.queue.files(jobs.length)}
    >
      <ul
        className="relative w-full"
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <li
            key={jobs[item.index].id}
            ref={virtualizer.measureElement}
            data-index={item.index}
            className="absolute inset-x-0 top-0 pb-2.5"
            style={{ transform: `translateY(${item.start}px)` }}
          >
            <JobCard job={jobs[item.index]} dictionary={dictionary} />
          </li>
        ))}
      </ul>
    </div>
  );
}
