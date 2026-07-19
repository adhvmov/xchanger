"use client";

import { Field, Input, Slider } from "@/components/ui/controls";
import { getFormat } from "@/lib/formats/catalog";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { useQueue, type QueueJob } from "@/lib/store/queue";

import { ToolOptions } from "./tool-options";

/**
 * Per-file conversion settings.
 *
 * Only options that actually affect the chosen target are shown — a quality
 * slider on a PNG or a bitrate field on a CSV is noise that makes users
 * distrust the ones that do matter.
 */

const LOSSY_TARGETS = new Set(["jpg", "webp", "avif"]);

export function JobOptions({
  job,
  dictionary,
}: {
  job: QueueJob;
  dictionary: Dictionary;
}) {
  const setOptions = useQueue((state) => state.setOptions);

  // Tools have their own settings; a target format is irrelevant to them.
  if (job.tool) {
    return <ToolOptions job={job} tool={job.tool} />;
  }

  const target = job.to ? getFormat(job.to) : undefined;
  if (!target) return null;

  const isImageOut = target.category === "image";
  const isMedia = target.category === "audio" || target.category === "video";
  const isPdfSource = job.from?.id === "pdf";

  return (
    <div className="mt-2 grid gap-3 rounded-xl bg-secondary/60 p-3 sm:grid-cols-2">
      {LOSSY_TARGETS.has(target.id) && (
        <Slider
          label={dictionary.options.quality}
          min={10}
          max={100}
          step={1}
          value={job.options.quality ?? 82}
          display={`${job.options.quality ?? 82}%`}
          onValueChange={(quality) => setOptions(job.id, { quality })}
          className="sm:col-span-2"
        />
      )}

      {isImageOut && (
        <>
          <Field label={dictionary.options.width}>
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              placeholder={dictionary.options.original}
              value={job.options.width ?? ""}
              onChange={(event) =>
                setOptions(job.id, {
                  // An empty field means "keep the original", which is not
                  // the same as zero.
                  width: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </Field>
          <Field label={dictionary.options.height}>
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              placeholder={dictionary.options.original}
              value={job.options.height ?? ""}
              onChange={(event) =>
                setOptions(job.id, {
                  height: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-2">
            <input
              type="checkbox"
              checked={job.options.keepAspect ?? true}
              onChange={(event) =>
                setOptions(job.id, { keepAspect: event.target.checked })
              }
              className="size-4 accent-primary"
            />
            {dictionary.options.keepAspect}
          </label>
        </>
      )}

      {isMedia && (
        <>
          <Field label={`${dictionary.options.bitrate} (kbps)`}>
            <Input
              type="number"
              min={32}
              step={32}
              inputMode="numeric"
              placeholder={dictionary.options.original}
              value={job.options.bitrateKbps ?? ""}
              onChange={(event) =>
                setOptions(job.id, {
                  bitrateKbps: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </Field>
          {target.category === "audio" && (
            <Field label={`${dictionary.options.sampleRate} (Hz)`}>
              <Input
                type="number"
                min={8000}
                step={100}
                inputMode="numeric"
                placeholder={dictionary.options.original}
                value={job.options.sampleRateHz ?? ""}
                onChange={(event) =>
                  setOptions(job.id, {
                    sampleRateHz: event.target.value
                      ? Number(event.target.value)
                      : undefined,
                  })
                }
              />
            </Field>
          )}
          <Field label={`${dictionary.options.trimStart} (s)`}>
            <Input
              type="number"
              min={0}
              step={0.1}
              inputMode="decimal"
              placeholder="0"
              value={job.options.trimStart ?? ""}
              onChange={(event) =>
                setOptions(job.id, {
                  trimStart: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </Field>
          <Field label={`${dictionary.options.trimEnd} (s)`}>
            <Input
              type="number"
              min={0}
              step={0.1}
              inputMode="decimal"
              placeholder={dictionary.options.original}
              value={job.options.trimEnd ?? ""}
              onChange={(event) =>
                setOptions(job.id, {
                  trimEnd: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </Field>
        </>
      )}

      {isPdfSource && (
        <>
          <Field label={`${dictionary.options.pageRange} — from`}>
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              placeholder="1"
              value={job.options.pageFrom ?? ""}
              onChange={(event) =>
                setOptions(job.id, {
                  pageFrom: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </Field>
          <Field label={`${dictionary.options.pageRange} — to`}>
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              placeholder={dictionary.options.original}
              value={job.options.pageTo ?? ""}
              onChange={(event) =>
                setOptions(job.id, {
                  pageTo: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </Field>
        </>
      )}
    </div>
  );
}
