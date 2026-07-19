"use client";

import { Field, Input, Select, Slider } from "@/components/ui/controls";
import type { ToolId } from "@/lib/tools/registry";
import { useQueue, type QueueJob } from "@/lib/store/queue";
import { cn } from "@/lib/utils";

/**
 * Settings for tool jobs.
 *
 * The compression modes are labelled with what they actually cost. "Compress
 * without losing quality" is only true of one of them, so lossless is the
 * default and says so plainly, and the lossy modes are an explicit choice with
 * their trade-off written on the button rather than buried in a tooltip.
 */
export function ToolOptions({ job, tool }: { job: QueueJob; tool: ToolId }) {
  const setOptions = useQueue((state) => state.setOptions);
  const options = job.options;
  const set = (patch: Partial<typeof options>) => setOptions(job.id, patch);

  if (tool === "compress" || tool === "pdf-compress") {
    const isImage = tool === "compress";
    const modes = [
      {
        id: "lossless" as const,
        label: "Lossless",
        hint: isImage
          ? "Pixel-for-pixel identical. Smaller file, nothing lost."
          : "Highest quality re-encode.",
      },
      {
        id: "balanced" as const,
        label: "Balanced",
        hint: "Visually identical in normal viewing. Much smaller.",
      },
      {
        id: "aggressive" as const,
        label: "Smallest",
        hint: "Visible softening up close. Smallest file.",
      },
    ];
    const active =
      options.compressionMode ?? (isImage ? "lossless" : "balanced");

    return (
      <div className="mt-2 space-y-3 rounded-xl bg-secondary/60 p-3">
        <div className="grid gap-1.5 sm:grid-cols-3">
          {modes.map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => set({ compressionMode: mode.id })}
              aria-pressed={active === mode.id}
              className={cn(
                "rounded-lg border p-2 text-start transition-colors",
                active === mode.id
                  ? "border-primary bg-accent"
                  : "border-border hover:border-primary/50",
              )}
            >
              <span className="block text-xs font-medium">{mode.label}</span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                {mode.hint}
              </span>
            </button>
          ))}
        </div>

        {isImage && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Also convert to"
              hint="WebP and AVIF are usually far smaller than JPEG or PNG."
            >
              <Select
                value={options.compressAs ?? ""}
                onChange={(event) =>
                  set({ compressAs: event.target.value || undefined })
                }
              >
                <option value="">Keep original format</option>
                <option value="webp">WebP</option>
                <option value="avif">AVIF</option>
                <option value="jpg">JPEG</option>
                <option value="png">PNG</option>
              </Select>
            </Field>
            <Field
              label="Max width or height (px)"
              hint="Leave blank to keep full size."
            >
              <Input
                type="number"
                min={16}
                inputMode="numeric"
                placeholder="Original"
                value={options.maxDimension ?? ""}
                onChange={(event) =>
                  set({
                    maxDimension: event.target.value
                      ? Number(event.target.value)
                      : undefined,
                  })
                }
              />
            </Field>
          </div>
        )}
      </div>
    );
  }

  if (tool === "transform") {
    // Crop is offered as centred aspect-ratio presets rather than a drag
    // handle: it covers the common cases (square avatar, 16:9 cover) without
    // needing an interactive editor, and works the same on touch.
    const ratios = [
      { id: "", label: "No crop" },
      { id: "1:1", label: "Square 1:1" },
      { id: "4:5", label: "Portrait 4:5" },
      { id: "16:9", label: "Wide 16:9" },
      { id: "4:3", label: "Classic 4:3" },
    ];

    const activeRatio = options.crop
      ? (ratios.find((r) => {
          if (!r.id || !options.crop) return false;
          const [w, h] = r.id.split(":").map(Number);
          // Compare the stored fractions back to the preset that produced them.
          return (
            Math.abs(options.crop.width / options.crop.height - w / h) < 0.01
          );
        })?.id ?? "")
      : "";

    const applyRatio = (value: string) => {
      if (!value) {
        set({ crop: undefined });
        return;
      }
      const [w, h] = value.split(":").map(Number);
      // Stored as fractions of the image so the crop survives any resize.
      const ratio = w / h;
      const width = ratio >= 1 ? 1 : ratio;
      const height = ratio >= 1 ? 1 / ratio : 1;
      set({
        crop: {
          x: (1 - width) / 2,
          y: (1 - height) / 2,
          width,
          height,
        },
      });
    };

    return (
      <div className="mt-2 grid gap-3 rounded-xl bg-secondary/60 p-3 sm:grid-cols-2">
        <Field label="Crop" hint="Centred on the image.">
          <Select
            value={activeRatio}
            onChange={(event) => applyRatio(event.target.value)}
          >
            {ratios.map((ratio) => (
              <option key={ratio.id} value={ratio.id}>
                {ratio.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Rotate">
          <Select
            value={String(options.rotate ?? 0)}
            onChange={(event) =>
              set({ rotate: Number(event.target.value) as 0 | 90 | 180 | 270 })
            }
          >
            <option value="0">None</option>
            <option value="90">90° clockwise</option>
            <option value="180">180°</option>
            <option value="270">270° clockwise</option>
          </Select>
        </Field>
        <div className="space-y-2 self-end">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={options.flipHorizontal ?? false}
              onChange={(event) => set({ flipHorizontal: event.target.checked })}
              className="size-4 accent-primary"
            />
            Mirror horizontally
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={options.flipVertical ?? false}
              onChange={(event) => set({ flipVertical: event.target.checked })}
              className="size-4 accent-primary"
            />
            Flip vertically
          </label>
        </div>
      </div>
    );
  }

  if (tool === "watermark") {
    return (
      <div className="mt-2 grid gap-3 rounded-xl bg-secondary/60 p-3 sm:grid-cols-2">
        <Field label="Text" htmlFor={`wm-${job.id}`}>
          <Input
            id={`wm-${job.id}`}
            value={options.watermarkText ?? ""}
            onChange={(event) => set({ watermarkText: event.target.value })}
            placeholder="CONFIDENTIAL"
          />
        </Field>
        <Field label="Position">
          <Select
            value={options.watermarkPosition ?? "bottom-right"}
            onChange={(event) =>
              set({
                watermarkPosition: event.target
                  .value as typeof options.watermarkPosition,
              })
            }
          >
            <option value="bottom-right">Bottom right</option>
            <option value="bottom-left">Bottom left</option>
            <option value="top-right">Top right</option>
            <option value="top-left">Top left</option>
            <option value="center">Center</option>
            <option value="tile">Tiled across</option>
          </Select>
        </Field>
        <Slider
          label="Opacity"
          min={5}
          max={100}
          value={options.watermarkOpacity ?? 35}
          display={`${options.watermarkOpacity ?? 35}%`}
          onValueChange={(watermarkOpacity) => set({ watermarkOpacity })}
        />
        <Slider
          label="Size"
          min={2}
          max={20}
          value={options.watermarkSize ?? 6}
          display={`${options.watermarkSize ?? 6}%`}
          onValueChange={(watermarkSize) => set({ watermarkSize })}
        />
        <Field label="Colour">
          <input
            type="color"
            value={options.watermarkColor ?? "#ffffff"}
            onChange={(event) => set({ watermarkColor: event.target.value })}
            className="h-9 w-20 cursor-pointer rounded-md border border-input bg-background p-1"
          />
        </Field>
      </div>
    );
  }

  if (tool === "remove-background") {
    return (
      <div className="mt-2 space-y-3 rounded-xl bg-secondary/60 p-3">
        <p className="text-[11px] leading-snug text-muted-foreground">
          Erases the background inwards from the edges, so it handles plain or
          near-plain backdrops well — product shots, logos, screenshots. A busy
          photographic background will not separate cleanly.
        </p>
        <Slider
          label="Tolerance"
          min={5}
          max={120}
          value={options.backgroundTolerance ?? 32}
          display={String(options.backgroundTolerance ?? 32)}
          onValueChange={(backgroundTolerance) => set({ backgroundTolerance })}
        />
        <Slider
          label="Edge softness"
          min={0}
          max={4}
          value={options.backgroundFeather ?? 1}
          display={`${options.backgroundFeather ?? 1}px`}
          onValueChange={(backgroundFeather) => set({ backgroundFeather })}
        />
      </div>
    );
  }

  if (tool === "ocr") {
    return (
      <div className="mt-2 rounded-xl bg-secondary/60 p-3">
        <Field
          label="Language"
          hint="The language pack loads once, then works offline."
        >
          <Select
            value={options.ocrLanguage ?? "eng"}
            onChange={(event) => set({ ocrLanguage: event.target.value })}
          >
            <option value="eng">English</option>
            <option value="ara">العربية</option>
          </Select>
        </Field>
      </div>
    );
  }

  if (tool === "pdf-rotate") {
    return (
      <div className="mt-2 rounded-xl bg-secondary/60 p-3">
        <Field label="Rotate every page">
          <Select
            value={String(options.rotate ?? 90)}
            onChange={(event) =>
              set({ rotate: Number(event.target.value) as 90 | 180 | 270 })
            }
          >
            <option value="90">90° clockwise</option>
            <option value="180">180°</option>
            <option value="270">270° clockwise</option>
          </Select>
        </Field>
      </div>
    );
  }

  if (tool === "pdf-extract") {
    return (
      <div className="mt-2 grid gap-3 rounded-xl bg-secondary/60 p-3 sm:grid-cols-2">
        <Field label="From page">
          <Input
            type="number"
            min={1}
            inputMode="numeric"
            placeholder="1"
            value={options.pageFrom ?? ""}
            onChange={(event) =>
              set({
                pageFrom: event.target.value
                  ? Number(event.target.value)
                  : undefined,
              })
            }
          />
        </Field>
        <Field label="To page">
          <Input
            type="number"
            min={1}
            inputMode="numeric"
            placeholder="Last"
            value={options.pageTo ?? ""}
            onChange={(event) =>
              set({
                pageTo: event.target.value
                  ? Number(event.target.value)
                  : undefined,
              })
            }
          />
        </Field>
      </div>
    );
  }

  // Tools with nothing to configure (metadata stripping, PDF split).
  return null;
}
