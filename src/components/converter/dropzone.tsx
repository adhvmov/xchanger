"use client";

import { motion } from "framer-motion";
import { ShieldCheck, UploadCloud } from "lucide-react";
import * as React from "react";

import { buttonVariants } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";

interface DropzoneProps {
  dictionary: Dictionary;
  onFiles: (files: File[]) => void;
  /** Shrinks to a slim bar once the queue has files in it. */
  compact?: boolean;
}

export function Dropzone({ dictionary, onFiles, compact }: DropzoneProps) {
  const [isDragging, setIsDragging] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  // Drag events fire for every child element, so a plain boolean would flicker
  // as the pointer moves across the zone's contents. Counting enter/leave
  // pairs is what keeps the highlight stable.
  const dragDepth = React.useRef(0);

  const handleFiles = React.useCallback(
    (list: FileList | null) => {
      if (!list || list.length === 0) return;
      onFiles(Array.from(list));
    },
    [onFiles],
  );

  // Pasting a screenshot straight into the page is the fastest path from
  // "I have an image" to "it's converted", so it is wired at the document level.
  React.useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length > 0) {
        event.preventDefault();
        onFiles(files);
      }
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [onFiles]);

  const openPicker = () => inputRef.current?.click();

  return (
    <div
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setIsDragging(true);
      }}
      onDragOver={(event) => {
        // Without this the browser navigates to the dropped file instead.
        event.preventDefault();
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        dragDepth.current -= 1;
        if (dragDepth.current <= 0) {
          dragDepth.current = 0;
          setIsDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setIsDragging(false);
        handleFiles(event.dataTransfer.files);
      }}
      className={cn(
        "group relative w-full rounded-2xl border-2 border-dashed transition-colors",
        "bg-card/40 hover:border-primary/60",
        isDragging ? "border-primary bg-accent/40" : "border-border",
        compact ? "p-6" : "p-10 sm:p-16",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={(event) => {
          handleFiles(event.target.files);
          // Reset so re-picking the same file still fires a change event.
          event.target.value = "";
        }}
      />

      <button
        type="button"
        onClick={openPicker}
        className="flex w-full flex-col items-center gap-4 text-center"
        // The whole zone is one big control; the input itself is visually hidden.
        aria-label={dictionary.hero.browse}
      >
        <motion.span
          animate={{ y: isDragging ? -4 : 0, scale: isDragging ? 1.06 : 1 }}
          transition={{ type: "spring", stiffness: 320, damping: 22 }}
          className={cn(
            "flex items-center justify-center rounded-2xl bg-accent text-accent-foreground",
            compact ? "size-11" : "size-16",
          )}
        >
          <UploadCloud className={compact ? "size-5" : "size-7"} aria-hidden />
        </motion.span>

        <span className="space-y-1.5">
          <span
            className={cn(
              "block font-semibold tracking-tight",
              compact ? "text-base" : "text-xl sm:text-2xl",
            )}
          >
            {isDragging ? dictionary.hero.dropActive : dictionary.hero.dropzone}
          </span>
          <span className="block text-sm text-muted-foreground">
            {dictionary.hero.dropzoneHint}
          </span>
        </span>

        {/* A span, not a Button: the whole zone is already the control, and
            nesting a button inside a button is invalid and breaks screen
            readers' interaction model. */}
        {!compact && (
          <span
            className={cn(
              buttonVariants({ variant: "primary", size: "lg" }),
              "pointer-events-none",
            )}
          >
            {dictionary.hero.browse}
          </span>
        )}
      </button>

      {!compact && (
        <p className="mt-6 flex items-center justify-center gap-2 text-xs font-medium text-muted-foreground">
          <ShieldCheck className="size-4 text-primary" aria-hidden />
          {dictionary.hero.privacyBadge}
        </p>
      )}
    </div>
  );
}
